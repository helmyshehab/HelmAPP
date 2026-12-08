import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../../common/errors/app.exception';
import {
  DRIZZLE,
  type DrizzleClient,
} from '../../../infrastructure/adapters/drizzle/drizzle.client';
import type {
  PlannerScheduleStop,
  PlannerSelectedInventory,
} from '../domain/types';

export type PlannerDraftRow = {
  id: string;
  destinationId: string | null;
  title: string | null;
  constraints: Record<string, unknown>;
  planVersion: number;
  plannerSource: string | null;
  estimateSnapshotId: string | null;
  selectedCheckIn: string | null;
  selectedCheckOut: string | null;
  plannerVersions: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
};

export type PlannerItineraryItemRow = {
  id: string;
  position: number;
  title: string | null;
  notes: string | null;
  role: string | null;
  placeId: string | null;
  experienceId: string | null;
  accommodationUnitId: string | null;
  offerId: string | null;
  startLocal: string | null;
  endLocal: string | null;
  durationMinutes: number | null;
  areaSlug: string | null;
};

export type PlannerItineraryDayRow = {
  id: string;
  position: number;
  label: string | null;
  localDate: string | null;
  items: PlannerItineraryItemRow[];
};

export type EstimateSnapshotInsert = {
  calculationVersion: string;
  commercialSettingsId: string;
  fxReferenceId: string | null;
  displayCurrency: string;
  normalizedInputs: Record<string, unknown>;
  selectedInventory: Record<string, unknown>;
  rateVersions: Record<string, unknown>;
  lineItems: unknown[];
  totals: Record<string, unknown>;
  completeness: Record<string, unknown>;
  availability: Record<string, unknown>;
  quoteExpiresAt: string | null;
  isComplete: boolean;
  hardBudgetEligible: boolean;
  createdBy: string;
};

export type SavePlannerDraftInput = {
  userId: string;
  clientRequestKey?: string;
  requestFingerprint: string;
  destinationId: string;
  title?: string;
  plannerSource: 'phuket_deterministic' | 'phuket_personalized';
  selectedCheckIn: string;
  selectedCheckOut: string;
  plannerVersions: Record<string, unknown>;
  constraints: Record<string, unknown>;
  estimate: EstimateSnapshotInsert;
  schedule: PlannerScheduleStop[];
  previewTokenHash: string;
};

@Injectable()
export class PlannerDraftsRepository {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleClient) {}

  async findIdempotentDraft(
    userId: string,
    clientRequestKey: string,
    requestFingerprint: string,
  ): Promise<PlannerDraftRow | null> {
    const rows = await this.db.execute<Record<string, unknown>>(sql`
      select
        id::text as id,
        destination_id::text as "destinationId",
        title,
        constraints_json as constraints,
        plan_version as "planVersion",
        planner_source as "plannerSource",
        estimate_snapshot_id::text as "estimateSnapshotId",
        selected_check_in::text as "selectedCheckIn",
        selected_check_out::text as "selectedCheckOut",
        planner_versions as "plannerVersions",
        created_at as "createdAt",
        updated_at as "updatedAt"
      from trips.trip_drafts
      where user_id = ${userId}::uuid
        and client_request_key = ${clientRequestKey}
        and deleted_at is null
        and planner_source is not null
      limit 1
    `);
    const row = mapPlannerDraftRow(rows[0]);
    if (!row) return null;
    const stored = row.constraints.phuket as Record<string, unknown> | undefined;
    const fp = stored?.saveFingerprint;
    if (fp === requestFingerprint) return row;
    if (fp != null) {
      throw AppException.conflict(
        'clientRequestKey was already used with a different planner save fingerprint',
      );
    }
    return null;
  }

  async getForOwner(userId: string, draftId: string): Promise<PlannerDraftRow | null> {
    const rows = await this.db.execute<Record<string, unknown>>(sql`
      select
        id::text as id,
        destination_id::text as "destinationId",
        title,
        constraints_json as constraints,
        plan_version as "planVersion",
        planner_source as "plannerSource",
        estimate_snapshot_id::text as "estimateSnapshotId",
        selected_check_in::text as "selectedCheckIn",
        selected_check_out::text as "selectedCheckOut",
        planner_versions as "plannerVersions",
        created_at as "createdAt",
        updated_at as "updatedAt"
      from trips.trip_drafts
      where id = ${draftId}::uuid
        and user_id = ${userId}::uuid
        and deleted_at is null
        and planner_source is not null
      limit 1
    `);
    return mapPlannerDraftRow(rows[0]);
  }

  async getItineraryForOwner(
    userId: string,
    draftId: string,
  ): Promise<PlannerItineraryDayRow[] | null> {
    const owned = await this.getForOwner(userId, draftId);
    if (!owned) return null;

    const rows = await this.db.execute<Record<string, unknown>>(sql`
      select
        d.id::text as "dayId",
        d.position as "dayPosition",
        d.label as "dayLabel",
        d.local_date::text as "localDate",
        i.id::text as "itemId",
        i.position as "itemPosition",
        i.title as "itemTitle",
        i.notes as "itemNotes",
        i.role as "itemRole",
        i.place_id::text as "placeId",
        i.experience_id::text as "experienceId",
        i.accommodation_unit_id::text as "accommodationUnitId",
        i.offer_id::text as "offerId",
        i.start_local as "startLocal",
        i.end_local as "endLocal",
        i.duration_minutes as "durationMinutes",
        i.area_slug as "areaSlug"
      from trips.itinerary_days d
      left join trips.itinerary_items i on i.day_id = d.id
      where d.draft_id = ${draftId}::uuid
      order by d.position asc, i.position asc nulls last
    `);
    return assemblePlannerItineraryDays(asRowArray(rows));
  }

  async saveFromPreview(input: SavePlannerDraftInput): Promise<PlannerDraftRow> {
    return this.db.transaction(async (tx) => {
      const clientKey =
        input.clientRequestKey && input.clientRequestKey.length >= 1
          ? input.clientRequestKey
          : null;

      const lockedPreview = await tx.execute<{
        id: string;
        consumed_at: string | null;
        request_fingerprint: string;
      }>(sql`
        select s.id::text as id,
          s.consumed_at::text as consumed_at,
          s.request_fingerprint
        from planner.preview_session_tokens t
        join planner.preview_sessions s on s.id = t.preview_session_id
        where t.token_hash = ${input.previewTokenHash}
          and s.user_id = ${input.userId}::uuid
          and s.expires_at > now()
          and s.status = 'ready'
        for update of s
      `);
      const preview = lockedPreview[0];
      if (!preview) {
        throw AppException.notFound('Planner preview not found or expired');
      }
      if (preview.request_fingerprint !== input.requestFingerprint) {
        throw AppException.conflict('Preview fingerprint mismatch');
      }

      if (preview.consumed_at) {
        const existingByPreview = await tx.execute<Record<string, unknown>>(sql`
          select
            id::text as id,
            destination_id::text as "destinationId",
            title,
            constraints_json as constraints,
            plan_version as "planVersion",
            planner_source as "plannerSource",
            estimate_snapshot_id::text as "estimateSnapshotId",
            selected_check_in::text as "selectedCheckIn",
            selected_check_out::text as "selectedCheckOut",
            planner_versions as "plannerVersions",
            created_at as "createdAt",
            updated_at as "updatedAt"
          from trips.trip_drafts
          where preview_session_id = ${preview.id}::uuid
            and user_id = ${input.userId}::uuid
            and deleted_at is null
          limit 1
        `);
        const row = mapPlannerDraftRow(existingByPreview[0]);
        if (row) return row;
        throw AppException.conflict('Planner preview was already consumed');
      }

      if (clientKey) {
        const existingKey = await tx.execute<Record<string, unknown>>(sql`
          select
            id::text as id,
            destination_id::text as "destinationId",
            title,
            constraints_json as constraints,
            plan_version as "planVersion",
            planner_source as "plannerSource",
            estimate_snapshot_id::text as "estimateSnapshotId",
            selected_check_in::text as "selectedCheckIn",
            selected_check_out::text as "selectedCheckOut",
            planner_versions as "plannerVersions",
            created_at as "createdAt",
            updated_at as "updatedAt"
          from trips.trip_drafts
          where user_id = ${input.userId}::uuid
            and client_request_key = ${clientKey}
            and deleted_at is null
          for update
        `);
        if (existingKey[0]) {
          const row = mapPlannerDraftRow(existingKey[0]);
          if (!row) throw AppException.conflict('Could not load existing draft');
          const phuket = row.constraints.phuket as Record<string, unknown> | undefined;
          if (phuket?.saveFingerprint === input.requestFingerprint) {
            await tx.execute(sql`
              update planner.preview_sessions
              set consumed_at = coalesce(consumed_at, now())
              where id = ${preview.id}::uuid
                and consumed_at is null
            `);
            return row;
          }
          throw AppException.conflict(
            'clientRequestKey was already used with a different planner save fingerprint',
          );
        }
      }

      const est = input.estimate;
      const fxSql =
        est.fxReferenceId == null ? sql`null::uuid` : sql`${est.fxReferenceId}::uuid`;
      const expiresSql =
        est.quoteExpiresAt == null
          ? sql`null::timestamptz`
          : sql`${est.quoteExpiresAt}::timestamptz`;
      const snap = await tx.execute<{ id: string }>(sql`
        insert into pricing.estimate_snapshots (
          calculation_version, commercial_settings_id, fx_reference_id, display_currency,
          normalized_inputs, selected_inventory, rate_versions, line_items, totals,
          completeness, availability, quote_expires_at, is_complete, hard_budget_eligible,
          created_by
        ) values (
          ${est.calculationVersion},
          ${est.commercialSettingsId}::uuid,
          ${fxSql},
          ${est.displayCurrency},
          ${JSON.stringify(est.normalizedInputs)}::jsonb,
          ${JSON.stringify(est.selectedInventory)}::jsonb,
          ${JSON.stringify(est.rateVersions)}::jsonb,
          ${JSON.stringify(est.lineItems)}::jsonb,
          ${JSON.stringify(est.totals)}::jsonb,
          ${JSON.stringify(est.completeness)}::jsonb,
          ${JSON.stringify(est.availability)}::jsonb,
          ${expiresSql},
          ${est.isComplete},
          ${est.hardBudgetEligible},
          ${est.createdBy}::uuid
        )
        returning id::text as id
      `);
      const estimateSnapshotId = String(snap[0]!.id);

      await tx.execute(sql`savepoint planner_draft_insert`);
      let inserted: Record<string, unknown>[] = [];
      try {
        inserted = (await tx.execute<Record<string, unknown>>(sql`
          insert into trips.trip_drafts (
            user_id,
            destination_id,
            title,
            constraints_json,
            status,
            client_request_key,
            plan_version,
            planner_source,
            estimate_snapshot_id,
            selected_check_in,
            selected_check_out,
            planner_versions,
            preview_session_id
          ) values (
            ${input.userId}::uuid,
            ${input.destinationId}::uuid,
            ${input.title ?? 'Phuket planner'},
            ${JSON.stringify(input.constraints)}::jsonb,
            'draft'::trips.trip_draft_status,
            ${clientKey},
            1,
            ${input.plannerSource},
            ${estimateSnapshotId}::uuid,
            ${input.selectedCheckIn}::date,
            ${input.selectedCheckOut}::date,
            ${JSON.stringify(input.plannerVersions)}::jsonb,
            ${preview.id}::uuid
          )
          returning
            id::text as id,
            destination_id::text as "destinationId",
            title,
            constraints_json as constraints,
            plan_version as "planVersion",
            planner_source as "plannerSource",
            estimate_snapshot_id::text as "estimateSnapshotId",
            selected_check_in::text as "selectedCheckIn",
            selected_check_out::text as "selectedCheckOut",
            planner_versions as "plannerVersions",
            created_at as "createdAt",
            updated_at as "updatedAt"
        `)) as unknown as Record<string, unknown>[];
        await tx.execute(sql`release savepoint planner_draft_insert`);
      } catch (error) {
        await tx.execute(sql`rollback to savepoint planner_draft_insert`);
        if (!isUniqueViolation(error)) throw error;
        const raced = await tx.execute<Record<string, unknown>>(sql`
          select
            id::text as id,
            destination_id::text as "destinationId",
            title,
            constraints_json as constraints,
            plan_version as "planVersion",
            planner_source as "plannerSource",
            estimate_snapshot_id::text as "estimateSnapshotId",
            selected_check_in::text as "selectedCheckIn",
            selected_check_out::text as "selectedCheckOut",
            planner_versions as "plannerVersions",
            created_at as "createdAt",
            updated_at as "updatedAt"
          from trips.trip_drafts
          where preview_session_id = ${preview.id}::uuid
            and user_id = ${input.userId}::uuid
          limit 1
        `);
        const racedDraft = mapPlannerDraftRow(raced[0]);
        if (!racedDraft) throw AppException.conflict('Could not create planner draft');
        return racedDraft;
      }

      const draft = mapPlannerDraftRow(inserted[0]);
      if (!draft) throw AppException.conflict('Could not create planner draft');

      await replaceItineraryInTx(tx as SqlExecutor, draft.id, input.selectedCheckIn, input.schedule);

      await tx.execute(sql`
        update planner.preview_sessions
        set consumed_at = now()
        where id = ${preview.id}::uuid
          and consumed_at is null
      `);

      return draft;
    });
  }

  async findByPreviewSessionId(
    userId: string,
    previewSessionId: string,
  ): Promise<PlannerDraftRow | null> {
    const rows = await this.db.execute<Record<string, unknown>>(sql`
      select
        id::text as id,
        destination_id::text as "destinationId",
        title,
        constraints_json as constraints,
        plan_version as "planVersion",
        planner_source as "plannerSource",
        estimate_snapshot_id::text as "estimateSnapshotId",
        selected_check_in::text as "selectedCheckIn",
        selected_check_out::text as "selectedCheckOut",
        planner_versions as "plannerVersions",
        created_at as "createdAt",
        updated_at as "updatedAt"
      from trips.trip_drafts
      where preview_session_id = ${previewSessionId}::uuid
        and user_id = ${userId}::uuid
        and deleted_at is null
      limit 1
    `);
    return mapPlannerDraftRow(rows[0]);
  }

  async getEstimateSnapshotLineItems(estimateSnapshotId: string): Promise<unknown[]> {
    const rows = await this.db.execute<{ lineItems: unknown[] }>(sql`
      select line_items as "lineItems"
      from pricing.estimate_snapshots
      where id = ${estimateSnapshotId}::uuid
    `);
    return rows[0]?.lineItems ?? [];
  }

  async getEstimateSnapshotSelectedInventory(
    estimateSnapshotId: string,
  ): Promise<Record<string, unknown> | null> {
    const rows = await this.db.execute<{ selectedInventory: Record<string, unknown> | null }>(sql`
      select selected_inventory as "selectedInventory"
      from pricing.estimate_snapshots
      where id = ${estimateSnapshotId}::uuid
      limit 1
    `);
    return rows[0]?.selectedInventory ?? null;
  }

  async applyPlanUpdate(args: {
    userId: string;
    draftId: string;
    expectedPlanVersion: number;
    refreshPreviewId?: string;
    constraints: Record<string, unknown>;
    plannerVersions: Record<string, unknown>;
    estimate: EstimateSnapshotInsert;
    selectedCheckIn: string;
    selectedCheckOut: string;
    schedule: PlannerScheduleStop[];
    selected: PlannerSelectedInventory;
  }): Promise<{ ok: true; row: PlannerDraftRow } | { ok: false; current: PlannerDraftRow }> {
    return this.db.transaction(async (tx) => {
      const locked = await tx.execute<Record<string, unknown>>(sql`
        select
          id::text as id,
          destination_id::text as "destinationId",
          title,
          constraints_json as constraints,
          plan_version as "planVersion",
          planner_source as "plannerSource",
          estimate_snapshot_id::text as "estimateSnapshotId",
          selected_check_in::text as "selectedCheckIn",
          selected_check_out::text as "selectedCheckOut",
          planner_versions as "plannerVersions",
          created_at as "createdAt",
          updated_at as "updatedAt"
        from trips.trip_drafts
        where id = ${args.draftId}::uuid
          and user_id = ${args.userId}::uuid
          and deleted_at is null
          and planner_source is not null
        for update
      `);
      const current = mapPlannerDraftRow(locked[0]);
      if (!current) {
        throw AppException.notFound('Planner draft not found');
      }
      if (current.planVersion !== args.expectedPlanVersion) {
        return { ok: false, current };
      }

      if (args.refreshPreviewId) {
        const consumed = await tx.execute<{ id: string }>(sql`
          update planner.preview_sessions
          set consumed_at = now()
          where id = ${args.refreshPreviewId}::uuid
            and user_id = ${args.userId}::uuid
            and consumed_at is null
            and expires_at > clock_timestamp()
          returning id::text as id
        `);
        if (!consumed[0]) {
          throw AppException.conflict('Refresh preview expired or was already used');
        }
      }

      const est = args.estimate;
      const fxSql =
        est.fxReferenceId == null ? sql`null::uuid` : sql`${est.fxReferenceId}::uuid`;
      const expiresSql =
        est.quoteExpiresAt == null
          ? sql`null::timestamptz`
          : sql`${est.quoteExpiresAt}::timestamptz`;
      const snap = await tx.execute<{ id: string }>(sql`
        insert into pricing.estimate_snapshots (
          calculation_version, commercial_settings_id, fx_reference_id, display_currency,
          normalized_inputs, selected_inventory, rate_versions, line_items, totals,
          completeness, availability, quote_expires_at, is_complete, hard_budget_eligible,
          created_by
        ) values (
          ${est.calculationVersion},
          ${est.commercialSettingsId}::uuid,
          ${fxSql},
          ${est.displayCurrency},
          ${JSON.stringify(est.normalizedInputs)}::jsonb,
          ${JSON.stringify(est.selectedInventory)}::jsonb,
          ${JSON.stringify(est.rateVersions)}::jsonb,
          ${JSON.stringify(est.lineItems)}::jsonb,
          ${JSON.stringify(est.totals)}::jsonb,
          ${JSON.stringify(est.completeness)}::jsonb,
          ${JSON.stringify(est.availability)}::jsonb,
          ${expiresSql},
          ${est.isComplete},
          ${est.hardBudgetEligible},
          ${est.createdBy}::uuid
        )
        returning id::text as id
      `);
      const estimateSnapshotId = String(snap[0]!.id);

      const nextVersion = current.planVersion + 1;
      const updated = await tx.execute<Record<string, unknown>>(sql`
        update trips.trip_drafts
        set constraints_json = ${JSON.stringify(args.constraints)}::jsonb,
            planner_versions = ${JSON.stringify(args.plannerVersions)}::jsonb,
            estimate_snapshot_id = ${estimateSnapshotId}::uuid,
            selected_check_in = ${args.selectedCheckIn}::date,
            selected_check_out = ${args.selectedCheckOut}::date,
            plan_version = ${nextVersion}
        where id = ${args.draftId}::uuid
        returning
          id::text as id,
          destination_id::text as "destinationId",
          title,
          constraints_json as constraints,
          plan_version as "planVersion",
          planner_source as "plannerSource",
          estimate_snapshot_id::text as "estimateSnapshotId",
          selected_check_in::text as "selectedCheckIn",
          selected_check_out::text as "selectedCheckOut",
          planner_versions as "plannerVersions",
          created_at as "createdAt",
          updated_at as "updatedAt"
      `);
      const row = mapPlannerDraftRow(updated[0]);
      if (!row) throw new Error('Planner draft update returned no row');

      await replaceItineraryInTx(tx as SqlExecutor, args.draftId, args.selectedCheckIn, args.schedule);
      return { ok: true, row };
    });
  }
}

type SqlExecutor = { execute: DrizzleClient['execute'] };

async function replaceItineraryInTx(
  tx: SqlExecutor,
  draftId: string,
  checkIn: string,
  schedule: PlannerScheduleStop[],
) {
  await tx.execute(sql`
    delete from trips.itinerary_items
    where day_id in (
      select id from trips.itinerary_days where draft_id = ${draftId}::uuid
    )
  `);
  await tx.execute(sql`
    delete from trips.itinerary_days where draft_id = ${draftId}::uuid
  `);

  const dayNumbers = [...new Set(schedule.map((s) => s.dayNumber))].sort((a, b) => a - b);
  const dayIdByNumber = new Map<number, string>();

  for (const dayNumber of dayNumbers) {
    const localDate = addDays(checkIn, dayNumber - 1);
    const inserted = await tx.execute<{ id: string }>(sql`
      insert into trips.itinerary_days (draft_id, position, label, local_date)
      values (
        ${draftId}::uuid,
        ${dayNumber},
        ${`Day ${dayNumber}`},
        ${localDate}::date
      )
      returning id::text as id
    `);
    dayIdByNumber.set(dayNumber, String(inserted[0]!.id));
  }

  const stopsByDay = new Map<number, PlannerScheduleStop[]>();
  for (const stop of schedule) {
    const bucket = stopsByDay.get(stop.dayNumber) ?? [];
    bucket.push(stop);
    stopsByDay.set(stop.dayNumber, bucket);
  }

  for (const [dayNumber, stops] of stopsByDay) {
    const dayId = dayIdByNumber.get(dayNumber);
    if (!dayId) continue;
  stops.sort((a, b) => a.startLocal.localeCompare(b.startLocal));
    let position = 1;
    for (const stop of stops) {
      await tx.execute(sql`
        insert into trips.itinerary_items (
          day_id, position, title, role, place_id, experience_id,
          accommodation_unit_id, offer_id, start_local, end_local,
          duration_minutes, area_slug
        ) values (
          ${dayId}::uuid,
          ${position},
          ${stop.label},
          ${stop.role},
          ${stop.placeId ?? null}::uuid,
          ${stop.experienceId ?? null}::uuid,
          ${stop.accommodationUnitId ?? null}::uuid,
          ${stop.offerId ?? null}::uuid,
          ${stop.startLocal},
          ${stop.endLocal},
          ${stop.durationMinutes},
          ${stop.areaSlug ?? null}
        )
      `);
      position += 1;
    }
  }
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function mapPlannerDraftRow(raw: unknown): PlannerDraftRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string') return null;
  return {
    id: r.id,
    destinationId:
      r.destinationId == null || r.destinationId === '' ? null : String(r.destinationId),
    title: r.title == null ? null : String(r.title),
    constraints: normalizeJsonObject(r.constraints),
    planVersion: toInt(r.planVersion, 1),
    plannerSource: r.plannerSource == null ? null : String(r.plannerSource),
    estimateSnapshotId:
      r.estimateSnapshotId == null || r.estimateSnapshotId === ''
        ? null
        : String(r.estimateSnapshotId),
    selectedCheckIn: r.selectedCheckIn == null ? null : String(r.selectedCheckIn).slice(0, 10),
    selectedCheckOut: r.selectedCheckOut == null ? null : String(r.selectedCheckOut).slice(0, 10),
    plannerVersions:
      r.plannerVersions == null ? null : (normalizeJsonObject(r.plannerVersions) as Record<string, unknown>),
    createdAt: toIso(r.createdAt),
    updatedAt: toIso(r.updatedAt),
  };
}

function assemblePlannerItineraryDays(rawRows: unknown[]): PlannerItineraryDayRow[] {
  const days: PlannerItineraryDayRow[] = [];
  const indexByDayId = new Map<string, number>();

  for (const raw of rawRows) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const dayId = typeof r.dayId === 'string' ? r.dayId : '';
    if (!dayId) continue;

    let dayIndex = indexByDayId.get(dayId);
    if (dayIndex === undefined) {
      dayIndex = days.length;
      indexByDayId.set(dayId, dayIndex);
      days.push({
        id: dayId,
        position: toInt(r.dayPosition, 0),
        label: r.dayLabel == null ? null : String(r.dayLabel),
        localDate: r.localDate == null ? null : String(r.localDate).slice(0, 10),
        items: [],
      });
    }

    const itemId = r.itemId == null || r.itemId === '' ? null : String(r.itemId);
    if (!itemId) continue;

    days[dayIndex]!.items.push({
      id: itemId,
      position: toInt(r.itemPosition, 0),
      title: r.itemTitle == null ? null : String(r.itemTitle),
      notes: r.itemNotes == null ? null : String(r.itemNotes),
      role: r.itemRole == null ? null : String(r.itemRole),
      placeId: r.placeId == null ? null : String(r.placeId),
      experienceId: r.experienceId == null ? null : String(r.experienceId),
      accommodationUnitId:
        r.accommodationUnitId == null ? null : String(r.accommodationUnitId),
      offerId: r.offerId == null ? null : String(r.offerId),
      startLocal: r.startLocal == null ? null : String(r.startLocal),
      endLocal: r.endLocal == null ? null : String(r.endLocal),
      durationMinutes: r.durationMinutes == null ? null : toInt(r.durationMinutes, 0),
      areaSlug: r.areaSlug == null ? null : String(r.areaSlug),
    });
  }

  return days;
}

function normalizeJsonObject(value: unknown): Record<string, unknown> {
  if (value == null) return {};
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function toInt(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return Math.trunc(n);
  }
  return fallback;
}

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return String(value ?? '');
}

function asRowArray(result: unknown): unknown[] {
  if (Array.isArray(result)) return result;
  if (result && typeof result === 'object' && Array.isArray((result as { rows?: unknown[] }).rows)) {
    return (result as { rows: unknown[] }).rows;
  }
  return [];
}

function isUniqueViolation(err: unknown): boolean {
  let cur: unknown = err;
  for (let depth = 0; cur && depth < 5; depth += 1) {
    if (cur && typeof cur === 'object' && 'code' in cur) {
      if (String((cur as { code: unknown }).code) === '23505') return true;
    }
    cur = cur instanceof Error ? cur.cause : undefined;
  }
  return false;
}
