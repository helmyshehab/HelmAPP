import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import {
  DRIZZLE,
  type DrizzleClient,
} from '../../../infrastructure/adapters/drizzle/drizzle.client';

export type PlannerUsageOperation = 'full_generate' | 'day_regen';

@Injectable()
export class PlannerQuotaRepository {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleClient) {}

  /**
   * Atomically reserve quota for an operation. Returns null when the daily cap is hit.
   */
  async reserve(args: {
    userId: string;
    operation: PlannerUsageOperation;
    dailyLimit: number;
    worstCaseCostUnits?: number;
    metadata?: Record<string, unknown>;
  }): Promise<{ reservationId: string } | null> {
    const windowStart = new Date().toISOString().slice(0, 10);
    const cost = args.worstCaseCostUnits ?? 1;
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`
        insert into planner.usage_counters (user_id, operation, window_start, reserved_count, reconciled_count)
        values (
          ${args.userId}::uuid,
          ${args.operation}::planner.usage_operation,
          ${windowStart}::date,
          0,
          0
        )
        on conflict (user_id, operation, window_start) do nothing
      `);

      const locked = await tx.execute<{ reserved_count: number }>(sql`
        select reserved_count
        from planner.usage_counters
        where user_id = ${args.userId}::uuid
          and operation = ${args.operation}::planner.usage_operation
          and window_start = ${windowStart}::date
        for update
      `);
      const current = Number(locked[0]?.reserved_count ?? 0);
      if (current + cost > args.dailyLimit) {
        return null;
      }

      await tx.execute(sql`
        update planner.usage_counters
        set reserved_count = reserved_count + ${cost},
            updated_at = now()
        where user_id = ${args.userId}::uuid
          and operation = ${args.operation}::planner.usage_operation
          and window_start = ${windowStart}::date
      `);

      const inserted = await tx.execute<{ id: string }>(sql`
        insert into planner.usage_reservations (
          user_id, operation, status, window_start, worst_case_cost_units, metadata
        ) values (
          ${args.userId}::uuid,
          ${args.operation}::planner.usage_operation,
          'reserved',
          ${windowStart}::date,
          ${cost},
          ${JSON.stringify(args.metadata ?? {})}::jsonb
        )
        returning id::text as id
      `);
      return { reservationId: String(inserted[0]!.id) };
    });
  }

  async reconcile(args: {
    reservationId: string;
    status: 'reconciled' | 'failed' | 'expired';
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    await this.db.transaction(async (tx) => {
      const rows = await tx.execute<{
        user_id: string;
        operation: string;
        window_start: string;
        status: string;
        worst_case_cost_units: number;
      }>(sql`
        select user_id::text as user_id,
          operation::text as operation,
          window_start::text as window_start,
          status::text as status,
          worst_case_cost_units
        from planner.usage_reservations
        where id = ${args.reservationId}::uuid
        for update
      `);
      const row = rows[0];
      if (!row || row.status !== 'reserved') return;

      await tx.execute(sql`
        update planner.usage_reservations
        set status = ${args.status}::planner.usage_reservation_status,
            reconciled_at = now(),
            metadata = coalesce(metadata, '{}'::jsonb) || ${JSON.stringify(args.metadata ?? {})}::jsonb
        where id = ${args.reservationId}::uuid
      `);

      if (args.status === 'reconciled') {
        await tx.execute(sql`
          update planner.usage_counters
          set reconciled_count = reconciled_count + ${Number(row.worst_case_cost_units)},
              updated_at = now()
          where user_id = ${row.user_id}::uuid
            and operation = ${row.operation}::planner.usage_operation
            and window_start = ${row.window_start}::date
        `);
      }
    });
  }
}
