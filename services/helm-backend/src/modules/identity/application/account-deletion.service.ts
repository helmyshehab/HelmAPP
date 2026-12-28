import { Inject, Injectable, Optional } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../../common/errors/app.exception';
import { postgresErrorFields } from '../../../common/errors/postgres-error';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import {
  DRIZZLE,
  type DrizzleClient,
} from '../../../infrastructure/adapters/drizzle/drizzle.client';

type DeletionRequest = {
  userId: string;
  requestedAt: string;
  status: 'pending' | 'processing' | 'completed';
};

const requestColumns = sql`
  user_id::text as "userId",
  to_char(requested_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "requestedAt",
  case when completed_at is not null then 'completed'
       when processing_at is not null then 'processing' else 'pending' end as status
`;

@Injectable()
export class AccountDeletionService {
  constructor(
    @Optional() @Inject(DRIZZLE) private readonly database: DrizzleClient | undefined,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  private get db(): DrizzleClient {
    if (!this.database) throw AppException.notReady('Account deletion is unavailable');
    return this.database;
  }

  async getRequest(userId: string) {
    const [row] = await this.db.execute<DeletionRequest>(sql`
      select ${requestColumns} from identity.account_deletion_requests where user_id = ${userId}::uuid
    `);
    return row ? { requestedAt: row.requestedAt, status: row.status } : null;
  }

  async request(userId: string) {
    return this.db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${userId}, 0))`);
      await this.assertTraveler(tx, userId);
      await tx.execute(sql`
        insert into identity.account_deletion_requests (user_id) values (${userId}::uuid)
        on conflict (user_id) do nothing
      `);
      const [row] = await tx.execute<DeletionRequest>(sql`
        select ${requestColumns} from identity.account_deletion_requests where user_id = ${userId}::uuid
      `);
      if (!row) throw AppException.notReady('Could not record the deletion request');
      return { status: row.status, requestedAt: row.requestedAt };
    });
  }

  async listOpen() {
    const rows = await this.db.execute<DeletionRequest>(sql`
      select ${requestColumns} from identity.account_deletion_requests
      where completed_at is null order by requested_at, user_id limit 100
    `);
    return { items: Array.from(rows) };
  }

  async fulfill(userId: string, adminId: string): Promise<{ status: 'completed' }> {
    const { AUTH_PROVIDER, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = this.env;
    if (AUTH_PROVIDER !== 'supabase_jwt' || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      throw AppException.notReady('Account deletion fulfillment is unavailable');
    }

    const completed = await this.db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${userId}, 0))`);
      const [adminRole] = await tx.execute(sql`
        select 1 from identity.user_roles where user_id = ${adminId}::uuid
          and role in ('administrator', 'super-administrator') and revoked_at is null
        limit 1 for share
      `);
      if (!adminRole) throw AppException.forbidden('An administrator must fulfill the request');
      const [row] = await tx.execute<DeletionRequest>(sql`
        select ${requestColumns} from identity.account_deletion_requests where user_id = ${userId}::uuid for update
      `);
      if (!row) throw AppException.notFound('Account deletion request not found');
      if (row.status === 'completed') return true;
      if (row.status === 'processing') return false;

      // Lock the parent before checking dependent records so a concurrent insert
      // cannot sneak in a new booking and then be erased by a cascading delete.
      await tx.execute(sql`select id from identity.user_accounts where id = ${userId}::uuid for update`);
      await this.assertTraveler(tx, userId);
      const [history] = await tx.execute<{ protectedHistory: boolean }>(sql`
        select exists(select 1 from bookings.demo_trip_bookings where user_id = ${userId}::uuid)
            or exists(select 1 from bookings.payment_intents where user_id = ${userId}::uuid)
            or exists(select 1 from bookings.staff_stay_quotes where traveler_user_id = ${userId}::uuid)
          as "protectedHistory"
      `);
      if (history?.protectedHistory) {
        throw AppException.conflict('This account has booking or quote records and needs retention review');
      }

      await tx.execute(sql`delete from identity.user_accounts where id = ${userId}::uuid`);
      await tx.execute(sql`
        update identity.account_deletion_requests
        set processing_at = now(), processing_by = ${adminId}::uuid where user_id = ${userId}::uuid
      `);
      return false;
    }).catch(error => {
      if (postgresErrorFields(error)?.pgCode === '23503') {
        throw AppException.conflict('This account has related records and needs retention review');
      }
      throw error;
    });

    if (completed) return { status: 'completed' };

    // Start only after the local transaction commits. A lost response keeps the
    // request retryable, and the processing record blocks still-valid JWTs.
    try {
      const response = await fetch(new URL('/auth/v1/admin/users/' + userId, SUPABASE_URL), {
        method: 'DELETE',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: 'Bearer ' + SUPABASE_SERVICE_ROLE_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ should_soft_delete: false }),
        signal: AbortSignal.timeout(10000),
      });
      const problem: unknown = response.status === 404
        ? await response.json().catch(() => null)
        : null;
      const missingUser = problem !== null && typeof problem === 'object' &&
        'error_code' in problem && problem.error_code === 'user_not_found';
      if (!response.ok && !missingUser) throw new Error('Auth deletion failed');
    } catch {
      throw AppException.notReady('Sign-in removal is pending. Retry this request.');
    }
    await this.db.execute(sql`
      update identity.account_deletion_requests set completed_at = coalesce(completed_at, now())
      where user_id = ${userId}::uuid
    `);
    return { status: 'completed' };
  }

  private async assertTraveler(
    tx: Pick<DrizzleClient, 'execute'>,
    userId: string,
  ): Promise<void> {
    const [staff] = await tx.execute(sql`
      select 1 from identity.user_roles where user_id = ${userId}::uuid
        and role <> 'customer' and revoked_at is null limit 1
    `);
    if (staff) throw AppException.forbidden('Staff accounts require a separate deletion process');
  }
}
