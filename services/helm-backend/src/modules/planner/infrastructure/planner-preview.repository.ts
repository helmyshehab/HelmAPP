import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../../common/errors/app.exception';
import {
  DRIZZLE,
  type DrizzleClient,
} from '../../../infrastructure/adapters/drizzle/drizzle.client';

export type PlannerPreviewRow = {
  id: string;
  userId: string;
  expiresAt: string;
  requestFingerprint: string;
  payload: Record<string, unknown>;
  consumedAt: string | null;
  clientRequestKey: string | null;
  status: 'pending' | 'ready' | 'failed';
};

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  while (current && typeof current === 'object') {
    const code = (current as { code?: string }).code;
    if (code === '23505') return true;
    const message = String((current as { message?: string }).message ?? '');
    if (/duplicate key|unique constraint|23505/i.test(message)) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

@Injectable()
export class PlannerPreviewRepository {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleClient) {}

  async findByOwnerClientKey(
    userId: string,
    clientRequestKey: string,
  ): Promise<PlannerPreviewRow | null> {
    const rows = await this.db.execute<PreviewSqlRow>(sql`
      select id::text as id,
        user_id::text as user_id,
        expires_at::text as expires_at,
        request_fingerprint,
        payload,
        consumed_at::text as consumed_at,
        client_request_key,
        status
      from planner.preview_sessions
      where user_id = ${userId}::uuid
        and client_request_key = ${clientRequestKey}
      limit 1
    `);
    return mapPreview(rows[0]);
  }

  /**
   * Claim (user_id, clientRequestKey) before quota/AI.
   * Winner generates; losers wait for ready and replay without invalidating prior tokens.
   */
  async claimOrAwait(args: {
    userId: string;
    clientRequestKey: string;
    requestFingerprint: string;
    timeoutMs?: number;
  }): Promise<{ kind: 'generate' } | { kind: 'replay'; row: PlannerPreviewRow }> {
    try {
      await this.db.execute(sql`
        insert into planner.client_request_claims (
          user_id, client_request_key, request_fingerprint, status
        ) values (
          ${args.userId}::uuid,
          ${args.clientRequestKey},
          ${args.requestFingerprint},
          'generating'
        )
      `);
      return { kind: 'generate' };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }

    const deadline = Date.now() + (args.timeoutMs ?? 60_000);
    while (Date.now() < deadline) {
      const claim = await this.db.execute<{
        request_fingerprint: string;
        status: string;
        preview_session_id: string | null;
      }>(sql`
        select request_fingerprint, status, preview_session_id::text as preview_session_id
        from planner.client_request_claims
        where user_id = ${args.userId}::uuid
          and client_request_key = ${args.clientRequestKey}
        limit 1
      `);
      const row = claim[0];
      if (!row) {
        // Claim vanished — try to become generator.
        try {
          await this.db.execute(sql`
            insert into planner.client_request_claims (
              user_id, client_request_key, request_fingerprint, status
            ) values (
              ${args.userId}::uuid,
              ${args.clientRequestKey},
              ${args.requestFingerprint},
              'generating'
            )
          `);
          return { kind: 'generate' };
        } catch (error) {
          if (!isUniqueViolation(error)) throw error;
          await sleep(40);
          continue;
        }
      }
      if (row.request_fingerprint !== args.requestFingerprint) {
        throw AppException.conflict(
          'clientRequestKey was already used with a different planner request',
        );
      }
      if (row.status === 'ready' && row.preview_session_id) {
        const preview = await this.getByIdForOwner(args.userId, row.preview_session_id);
        if (preview?.status === 'ready') {
          return { kind: 'replay', row: preview };
        }
      }
      if (row.status === 'failed') {
        throw AppException.conflict('Previous planner request for this key failed; use a new key');
      }
      // Still generating — wait without holding a DB lock across AI work.
      await sleep(40);
    }
    throw AppException.conflict('Timed out waiting for an in-flight planner request');
  }

  async completeClaim(args: {
    userId: string;
    clientRequestKey: string;
    previewSessionId: string;
  }): Promise<void> {
    await this.db.execute(sql`
      update planner.client_request_claims
      set status = 'ready',
          preview_session_id = ${args.previewSessionId}::uuid,
          updated_at = now()
      where user_id = ${args.userId}::uuid
        and client_request_key = ${args.clientRequestKey}
    `);
  }

  async failClaim(args: { userId: string; clientRequestKey: string }): Promise<void> {
    await this.db.execute(sql`
      update planner.client_request_claims
      set status = 'failed',
          updated_at = now()
      where user_id = ${args.userId}::uuid
        and client_request_key = ${args.clientRequestKey}
        and status = 'generating'
    `);
  }

  /**
   * Create a ready preview session and register the first usable token.
   * Concurrent same-key inserts fall through to replay.
   */
  async createReady(args: {
    userId: string;
    tokenHash: string;
    expiresAt: string;
    clientRequestKey?: string;
    requestFingerprint: string;
    payload: Record<string, unknown>;
  }): Promise<{ kind: 'created'; id: string } | { kind: 'replay'; row: PlannerPreviewRow }> {
    if (args.clientRequestKey) {
      const existing = await this.findByOwnerClientKey(args.userId, args.clientRequestKey);
      if (existing?.status === 'ready') {
        if (existing.requestFingerprint !== args.requestFingerprint) {
          throw AppException.conflict(
            'clientRequestKey was already used with a different planner request',
          );
        }
        return { kind: 'replay', row: existing };
      }
    }

    try {
      const inserted = await this.db.execute<{ id: string }>(sql`
        insert into planner.preview_sessions (
          user_id, token_hash, expires_at, client_request_key, request_fingerprint, payload, status
        ) values (
          ${args.userId}::uuid,
          ${args.tokenHash},
          ${args.expiresAt}::timestamptz,
          ${args.clientRequestKey ?? null},
          ${args.requestFingerprint},
          ${JSON.stringify(args.payload)}::jsonb,
          'ready'
        )
        returning id::text as id
      `);
      const id = String(inserted[0]!.id);
      await this.addToken({ previewSessionId: id, tokenHash: args.tokenHash });
      return { kind: 'created', id };
    } catch (error) {
      if (isUniqueViolation(error) && args.clientRequestKey) {
        const existing = await this.findByOwnerClientKey(args.userId, args.clientRequestKey);
        if (existing && existing.requestFingerprint === args.requestFingerprint) {
          return { kind: 'replay', row: existing };
        }
        throw AppException.conflict(
          'clientRequestKey was already used with a different planner request',
        );
      }
      throw error;
    }
  }

  /** Add a usable token without invalidating previously issued tokens. */
  async addToken(args: { previewSessionId: string; tokenHash: string }): Promise<void> {
    await this.db.execute(sql`
      insert into planner.preview_session_tokens (token_hash, preview_session_id)
      values (${args.tokenHash}, ${args.previewSessionId}::uuid)
      on conflict (token_hash) do nothing
    `);
  }

  async issueReplayToken(args: {
    previewId: string;
    userId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<PlannerPreviewRow | null> {
    const rows = await this.db.execute<PreviewSqlRow>(sql`
      update planner.preview_sessions
      set expires_at = greatest(expires_at, ${args.expiresAt}::timestamptz)
      where id = ${args.previewId}::uuid
        and user_id = ${args.userId}::uuid
        and expires_at > now()
        and status = 'ready'
      returning id::text as id,
        user_id::text as user_id,
        expires_at::text as expires_at,
        request_fingerprint,
        payload,
        consumed_at::text as consumed_at,
        client_request_key,
        status
    `);
    const row = mapPreview(rows[0]);
    if (!row) return null;
    await this.addToken({ previewSessionId: row.id, tokenHash: args.tokenHash });
    return row;
  }

  async getValidForOwner(userId: string, tokenHash: string): Promise<PlannerPreviewRow | null> {
    const rows = await this.db.execute<PreviewSqlRow>(sql`
      select s.id::text as id,
        s.user_id::text as user_id,
        s.expires_at::text as expires_at,
        s.request_fingerprint,
        s.payload,
        s.consumed_at::text as consumed_at,
        s.client_request_key,
        s.status
      from planner.preview_session_tokens t
      join planner.preview_sessions s on s.id = t.preview_session_id
      where t.token_hash = ${tokenHash}
        and s.user_id = ${userId}::uuid
        and s.expires_at > now()
        and s.status = 'ready'
      limit 1
    `);
    return mapPreview(rows[0]);
  }

  async getByIdForOwner(userId: string, previewId: string): Promise<PlannerPreviewRow | null> {
    const rows = await this.db.execute<PreviewSqlRow>(sql`
      select id::text as id,
        user_id::text as user_id,
        expires_at::text as expires_at,
        request_fingerprint,
        payload,
        consumed_at::text as consumed_at,
        client_request_key,
        status
      from planner.preview_sessions
      where id = ${previewId}::uuid
        and user_id = ${userId}::uuid
      limit 1
    `);
    return mapPreview(rows[0]);
  }

}

type PreviewSqlRow = {
  id: string;
  user_id: string;
  expires_at: string;
  request_fingerprint: string;
  payload: Record<string, unknown>;
  consumed_at: string | null;
  client_request_key: string | null;
  status: string;
};

function mapPreview(row: PreviewSqlRow | undefined): PlannerPreviewRow | null {
  if (!row) return null;
  const status =
    row.status === 'pending' || row.status === 'failed' || row.status === 'ready'
      ? row.status
      : 'ready';
  return {
    id: row.id,
    userId: row.user_id,
    expiresAt: row.expires_at,
    requestFingerprint: row.request_fingerprint,
    payload: row.payload,
    consumedAt: row.consumed_at,
    clientRequestKey: row.client_request_key,
    status,
  };
}
