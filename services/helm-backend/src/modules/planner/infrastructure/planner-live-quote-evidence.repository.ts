import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import {
  DRIZZLE,
  type DrizzleClient,
} from '../../../infrastructure/adapters/drizzle/drizzle.client';
import type { LiveSearchMetrics } from '../domain/quotes/live-search-metrics';
import type { PlannerGenerateResponse } from '../domain/types';

export type ProviderKind = 'google_hotels' | 'google_flights' | 'hotel_unit_rates';

export type LiveSearchStatus =
  | 'comparing'
  | 'complete'
  | 'expired'
  | 'quota_exhausted'
  | 'deadline_reached'
  | 'cancelled';

export type LiveSearchAlternateOption = {
  selectedCheckIn: string;
  selectedCheckOut: string;
  totalMinor: number;
  currency: string;
  previewToken?: string;
  selectionKey: string;
  preferenceScore?: number;
};

export type LiveSearchSessionRow = {
  id: string;
  userId: string;
  status: LiveSearchStatus;
  datesPending: string[];
  datesChecked: string[];
  primaryPlan: PlannerGenerateResponse | null;
  alternateOptions: LiveSearchAlternateOption[];
  /** Full validated plans keyed by selectionKey (server-only; stripped from poll). */
  alternatePlans: Record<string, PlannerGenerateResponse>;
  requestPayload: Record<string, unknown> | null;
  inputFingerprint: string | null;
  selectionReason: string | null;
  metrics: LiveSearchMetrics | Record<string, unknown>;
  comparisonVisible: boolean;
  expiresAt: string;
};

@Injectable()
export class PlannerLiveQuoteEvidenceRepository {
  private readonly inFlightEvidence = new Map<string, Promise<Record<string, unknown> | null>>();

  constructor(@Inject(DRIZZLE) private readonly db: DrizzleClient) {}

  monthWindow(now = new Date()): string {
    return now.toISOString().slice(0, 7);
  }

  /**
   * Atomically reserve provider call capacity for the current month.
   * Returns null when the monthly cap would be exceeded.
   */
  async reserveCapacity(args: {
    provider: ProviderKind;
    units: number;
    monthlyLimit: number;
    metadata?: Record<string, unknown>;
    now?: Date;
  }): Promise<{ reservationId: string } | null> {
    if (args.units < 1) return { reservationId: 'noop' };
    const windowStart = this.monthWindow(args.now);
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`
        insert into planner.provider_call_counters
          (provider, window_start, reserved_count, used_count)
        values (${args.provider}, ${windowStart}, 0, 0)
        on conflict (provider, window_start) do nothing
      `);

      const locked = await tx.execute<{ reserved_count: number }>(sql`
        select reserved_count
        from planner.provider_call_counters
        where provider = ${args.provider}
          and window_start = ${windowStart}
        for update
      `);
      const current = Number(locked[0]?.reserved_count ?? 0);
      if (current + args.units > args.monthlyLimit) {
        return null;
      }

      await tx.execute(sql`
        update planner.provider_call_counters
        set reserved_count = reserved_count + ${args.units},
            updated_at = now()
        where provider = ${args.provider}
          and window_start = ${windowStart}
      `);

      const inserted = await tx.execute<{ id: string }>(sql`
        insert into planner.provider_call_reservations (
          provider, window_start, status, reserved_units, metadata
        ) values (
          ${args.provider},
          ${windowStart},
          'reserved',
          ${args.units},
          ${JSON.stringify(args.metadata ?? {})}::jsonb
        )
        returning id::text as id
      `);
      return { reservationId: String(inserted[0]!.id) };
    });
  }

  async consumeReservation(args: {
    reservationId: string;
    usedUnits: number;
  }): Promise<void> {
    if (args.reservationId === 'noop') return;
    await this.db.transaction(async (tx) => {
      const rows = await tx.execute<{
        provider: string;
        window_start: string;
        status: string;
        reserved_units: number;
        used_units: number;
      }>(sql`
        select provider, window_start, status::text as status,
          reserved_units, used_units
        from planner.provider_call_reservations
        where id = ${args.reservationId}::uuid
        for update
      `);
      const row = rows[0];
      if (!row || row.status !== 'reserved') return;

      const used = Math.min(Math.max(0, args.usedUnits), Number(row.reserved_units));
      const refund = Number(row.reserved_units) - used;

      await tx.execute(sql`
        update planner.provider_call_reservations
        set status = 'reconciled',
            used_units = ${used},
            reconciled_at = now()
        where id = ${args.reservationId}::uuid
      `);

      await tx.execute(sql`
        update planner.provider_call_counters
        set used_count = used_count + ${used},
            reserved_count = greatest(0, reserved_count - ${refund}),
            updated_at = now()
        where provider = ${row.provider}
          and window_start = ${row.window_start}
      `);
    });
  }

  async refundReservation(reservationId: string): Promise<void> {
    if (reservationId === 'noop') return;
    await this.db.transaction(async (tx) => {
      const rows = await tx.execute<{
        provider: string;
        window_start: string;
        status: string;
        reserved_units: number;
      }>(sql`
        select provider, window_start, status::text as status, reserved_units
        from planner.provider_call_reservations
        where id = ${reservationId}::uuid
        for update
      `);
      const row = rows[0];
      if (!row || row.status !== 'reserved') return;

      await tx.execute(sql`
        update planner.provider_call_reservations
        set status = 'refunded',
            used_units = 0,
            reconciled_at = now()
        where id = ${reservationId}::uuid
      `);

      await tx.execute(sql`
        update planner.provider_call_counters
        set reserved_count = greatest(0, reserved_count - ${Number(row.reserved_units)}),
            updated_at = now()
        where provider = ${row.provider}
          and window_start = ${row.window_start}
      `);
    });
  }

  /** Fresh evidence keys among the supplied quote identities. Expired rows are omitted. */
  async listFreshQuoteKeys(quoteKeys: string[]): Promise<Set<string>> {
    const unique = [...new Set(quoteKeys.filter((key) => key.length > 0))];
    if (unique.length === 0) return new Set();
    const rows = await this.db.execute<{ quote_key: string }>(sql`
      select quote_key
      from planner.provider_quote_evidence
      where expires_at > now()
        and quote_key in (${sql.join(unique.map((key) => sql`${key}`), sql`, `)})
    `);
    return new Set(rows.map((row) => String(row.quote_key)));
  }

  async getFreshEvidence(
    quoteKey: string, executor: Pick<DrizzleClient, 'execute'> = this.db,
  ): Promise<Record<string, unknown> | null> {
    const rows = await executor.execute<{ payload: Record<string, unknown> }>(sql`
      select payload
      from planner.provider_quote_evidence
      where quote_key = ${quoteKey}
        and expires_at > now()
    `);
    return rows[0]?.payload ?? null;
  }

  async putEvidence(args: {
    quoteKey: string;
    provider: ProviderKind;
    payload: Record<string, unknown>;
    ttlMinutes: number;
  }): Promise<void> {
    const ttl = Math.max(1, args.ttlMinutes);
    await this.db.execute(sql`
      insert into planner.provider_quote_evidence
        (quote_key, provider, payload, fetched_at, expires_at)
      values (
        ${args.quoteKey},
        ${args.provider},
        ${JSON.stringify(args.payload)}::jsonb,
        now(),
        now() + (${ttl} || ' minutes')::interval
      )
      on conflict (quote_key) do update set
        payload = excluded.payload,
        fetched_at = excluded.fetched_at,
        expires_at = excluded.expires_at
    `);
  }

  async putEvidenceUntil(args: {
    quoteKey: string;
    provider: ProviderKind;
    payload: Record<string, unknown>;
    expiresAt: string;
  }, executor: Pick<DrizzleClient, 'execute'> = this.db): Promise<void> {
    await executor.execute(sql`
      insert into planner.provider_quote_evidence
        (quote_key, provider, payload, fetched_at, expires_at)
      values (${args.quoteKey}, ${args.provider}, ${JSON.stringify(args.payload)}::jsonb, now(),
        ${args.expiresAt}::timestamptz)
      on conflict (quote_key) do update set
        provider = excluded.provider,
        payload = excluded.payload,
        fetched_at = excluded.fetched_at,
        expires_at = excluded.expires_at
    `);
  }

  /**
   * Deduplicate identical evidence fetches across concurrent requests.
   * L1: process map; L2: fresh Postgres row.
   */
  async getOrFetchEvidence(
    quoteKey: string,
    fetch: () => Promise<Record<string, unknown> | null>,
    put?: { provider: ProviderKind; ttlMinutes: number },
  ): Promise<Record<string, unknown> | null> {
    const existing = this.inFlightEvidence.get(quoteKey);
    if (existing) return existing;

    const run = (async () => {
      const cached = await this.getFreshEvidence(quoteKey);
      if (cached) return cached;
      const fresh = await fetch();
      if (fresh && put) {
        await this.putEvidence({
          quoteKey,
          provider: put.provider,
          payload: fresh,
          ttlMinutes: put.ttlMinutes,
        });
      }
      return fresh;
    })().finally(() => {
      this.inFlightEvidence.delete(quoteKey);
    });

    this.inFlightEvidence.set(quoteKey, run);
    return run;
  }

  async createLiveSearchSession(args: {
    userId: string;
    datesPending: string[];
    expiresAt: Date;
    metrics?: LiveSearchMetrics | Record<string, unknown>;
    requestPayload?: Record<string, unknown> | null;
    inputFingerprint?: string | null;
  }): Promise<string> {
    const rows = await this.db.execute<{ id: string }>(sql`
      insert into planner.live_search_sessions (
        user_id, status, dates_pending, dates_checked, metrics, expires_at,
        request_payload, input_fingerprint, alternate_plans
      ) values (
        ${args.userId}::uuid,
        'comparing',
        ${JSON.stringify(args.datesPending)}::jsonb,
        '[]'::jsonb,
        ${JSON.stringify(args.metrics ?? {})}::jsonb,
        ${args.expiresAt.toISOString()}::timestamptz,
        ${args.requestPayload ? JSON.stringify(args.requestPayload) : null}::jsonb,
        ${args.inputFingerprint ?? null},
        '{}'::jsonb
      )
      returning id::text as id
    `);
    return String(rows[0]!.id);
  }

  async getLiveSearchSession(args: {
    sessionId: string;
    userId?: string;
  }): Promise<LiveSearchSessionRow | null> {
    const rows = args.userId
      ? await this.db.execute<{
          id: string;
          user_id: string;
          status: LiveSearchStatus;
          dates_pending: string[];
          dates_checked: string[];
          primary_plan: PlannerGenerateResponse | null;
          alternate_options: LiveSearchAlternateOption[];
          alternate_plans: Record<string, PlannerGenerateResponse>;
          request_payload: Record<string, unknown> | null;
          input_fingerprint: string | null;
          selection_reason: string | null;
          metrics: Record<string, unknown>;
          comparison_visible: boolean;
          expires_at: string;
        }>(sql`
          select id::text as id,
            user_id::text as user_id,
            status::text as status,
            dates_pending,
            dates_checked,
            primary_plan,
            alternate_options,
            coalesce(alternate_plans, '{}'::jsonb) as alternate_plans,
            request_payload,
            input_fingerprint,
            selection_reason,
            metrics,
            comparison_visible,
            expires_at::text as expires_at
          from planner.live_search_sessions
          where id = ${args.sessionId}::uuid
            and user_id = ${args.userId}::uuid
        `)
      : await this.db.execute<{
          id: string;
          user_id: string;
          status: LiveSearchStatus;
          dates_pending: string[];
          dates_checked: string[];
          primary_plan: PlannerGenerateResponse | null;
          alternate_options: LiveSearchAlternateOption[];
          alternate_plans: Record<string, PlannerGenerateResponse>;
          request_payload: Record<string, unknown> | null;
          input_fingerprint: string | null;
          selection_reason: string | null;
          metrics: Record<string, unknown>;
          comparison_visible: boolean;
          expires_at: string;
        }>(sql`
          select id::text as id,
            user_id::text as user_id,
            status::text as status,
            dates_pending,
            dates_checked,
            primary_plan,
            alternate_options,
            coalesce(alternate_plans, '{}'::jsonb) as alternate_plans,
            request_payload,
            input_fingerprint,
            selection_reason,
            metrics,
            comparison_visible,
            expires_at::text as expires_at
          from planner.live_search_sessions
          where id = ${args.sessionId}::uuid
        `);
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      status: row.status,
      datesPending: row.dates_pending ?? [],
      datesChecked: row.dates_checked ?? [],
      primaryPlan: row.primary_plan,
      alternateOptions: row.alternate_options ?? [],
      alternatePlans: row.alternate_plans ?? {},
      requestPayload: row.request_payload,
      inputFingerprint: row.input_fingerprint,
      selectionReason: row.selection_reason,
      metrics: row.metrics ?? {},
      comparisonVisible: row.comparison_visible,
      expiresAt: row.expires_at,
    };
  }

  async touchLiveSearchVisibility(sessionId: string, visible: boolean): Promise<void> {
    await this.db.execute(sql`
      update planner.live_search_sessions
      set comparison_visible = ${visible},
          updated_at = now()
      where id = ${sessionId}::uuid
    `);
  }

  async updateLiveSearchSession(args: {
    sessionId: string;
    expectedPrimaryToken?: string | null;
    status?: LiveSearchStatus;
    datesPending?: string[];
    datesChecked?: string[];
    primaryPlan?: PlannerGenerateResponse | null;
    alternateOptions?: LiveSearchAlternateOption[];
    alternatePlans?: Record<string, PlannerGenerateResponse>;
    selectionReason?: string | null;
    metrics?: LiveSearchMetrics | Record<string, unknown>;
    comparisonVisible?: boolean;
  }): Promise<boolean> {
    const sets: ReturnType<typeof sql>[] = [sql`updated_at = now()`];
    if (args.status !== undefined) {
      sets.push(sql`status = ${args.status}::planner.live_search_status`);
    }
    if (args.datesPending !== undefined) {
      sets.push(sql`dates_pending = ${JSON.stringify(args.datesPending)}::jsonb`);
    }
    if (args.datesChecked !== undefined) {
      sets.push(sql`dates_checked = ${JSON.stringify(args.datesChecked)}::jsonb`);
    }
    if (args.primaryPlan !== undefined) {
      sets.push(
        args.primaryPlan === null
          ? sql`primary_plan = null`
          : sql`primary_plan = ${JSON.stringify(args.primaryPlan)}::jsonb`,
      );
    }
    if (args.alternateOptions !== undefined) {
      sets.push(sql`alternate_options = ${JSON.stringify(args.alternateOptions)}::jsonb`);
    }
    if (args.alternatePlans !== undefined) {
      sets.push(sql`alternate_plans = ${JSON.stringify(args.alternatePlans)}::jsonb`);
    }
    if (args.selectionReason !== undefined) {
      sets.push(
        args.selectionReason === null
          ? sql`selection_reason = null`
          : sql`selection_reason = ${args.selectionReason}`,
      );
    }
    if (args.metrics !== undefined) {
      sets.push(sql`metrics = ${JSON.stringify(args.metrics)}::jsonb`);
    }
    if (args.comparisonVisible !== undefined) {
      sets.push(sql`comparison_visible = ${args.comparisonVisible}`);
    }

    const primaryGuard = args.expectedPrimaryToken === undefined
      ? sql``
      : sql`and (primary_plan->>'previewToken') is not distinct from ${args.expectedPrimaryToken}::text
          and expires_at > now() and status not in ('expired', 'cancelled')`;
    const rows = await this.db.execute(sql`
      update planner.live_search_sessions
      set ${sql.join(sets, sql`, `)}
      where id = ${args.sessionId}::uuid
      ${primaryGuard}
      returning id
    `);
    return rows.length > 0;
  }

  /** Test seam: clear in-flight evidence dedupe map. */
  clearInFlightForTests(): void {
    this.inFlightEvidence.clear();
  }
}
