import { Inject, Injectable, Optional } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import {
  DRIZZLE,
  type DrizzleClient,
} from '../../../infrastructure/adapters/drizzle/drizzle.client';
import { AppException } from '../../../common/errors/app.exception';
import {
  calculateUbudDraftQuote,
  ubudQuoteRateVersion,
  thailandQuoteRateVersion,
  type UbudDraftQuotePrice,
} from '../domain/ubud-draft-quote';

export type TripDraftRow = {
  id: string;
  destinationId: string | null;
  title: string | null;
  constraints: Record<string, unknown>;
  status: 'draft';
  createdAt: string;
  updatedAt: string;
};

export type CreateTripDraftInput = {
  userId: string;
  destinationId?: string | null;
  title?: string | null;
  constraints?: Record<string, unknown>;
  /** Owner-scoped idempotency key; replay returns the original draft. */
  clientRequestKey?: string;
};

export type UpdateTripDraftInput = {
  userId: string;
  id: string;
  destinationId?: string | null;
  title?: string | null;
  constraints?: Record<string, unknown>;
  patchDestinationId: boolean;
  patchTitle: boolean;
  patchConstraints: boolean;
};

export type TripDraftItineraryItem = {
  id: string;
  position: number;
  title: string | null;
  notes: string | null;
};

export type TripDraftItineraryDay = {
  id: string;
  position: number;
  label: string | null;
  items: TripDraftItineraryItem[];
};

export type TripDraftItinerary = {
  days: TripDraftItineraryDay[];
};

export type TripDraftQuote = UbudDraftQuotePrice & {
  id: string;
  draftId: string;
  createdAt: string;
  expiresAt: string;
};

const quoteProjection = sql`
  q.price_json || jsonb_build_object(
    'id', q.id, 'draftId', q.draft_id,
    'createdAt', q.created_at, 'expiresAt', q.expires_at
  ) as quote
`;

/**
 * Owner-scoped trip draft persistence.
 * Nest uses the table owner role (bypasses RLS), so every query filters by JWT subject.
 */
@Injectable()
export class TripDraftsRepository {
  constructor(@Optional() @Inject(DRIZZLE) private readonly db?: DrizzleClient) {}

  private requireDb(): DrizzleClient {
    if (!this.db) {
      throw AppException.validation(
        'Trip drafts database is not configured (DATABASE_URL)',
      );
    }
    return this.db;
  }

  private async readRates(
    db: Pick<DrizzleClient, 'execute'>,
    country: 'TH' | 'ID',
  ) {
    const [catalog] = await db.execute<{
      flights: { code: string; amount: number }[];
      places: {
        slug: string; area: string; areaName: string;
        name: string; category: string; amount: number;
      }[];
    }>(sql`
      select
        coalesce((
          select jsonb_agg(jsonb_build_object('code', f.code, 'amount', f.amount_egp))
          from catalog.flight_demo_rates f where f.country_code = ${country}
        ), '[]'::jsonb) as flights,
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'slug', p.slug, 'area', d.slug, 'areaName', d.name_en,
            'name', p.name_en, 'category', p.category, 'amount', r.amount_egp
          ))
          from catalog.place_demo_rates r
          join catalog.places p on p.id = r.place_id
          join catalog.destinations d on d.id = p.destination_id
          where d.country_code = ${country}
            and d.lifecycle_status = 'published' and p.lifecycle_status = 'published'
        ), '[]'::jsonb) as places
    `);
    const places = catalog?.places ?? [];
    return {
      flights: new Map(catalog?.flights.map(({ code, amount }) => [code, amount])),
      stays: new Map(places.filter((place) => place.category === 'accommodation').map(
        ({ slug, name, area, areaName, amount }) =>
          [slug, { name, area, areaName, amountEgp: amount }],
      )),
      activities: new Map(places.filter((place) =>
        !['accommodation', 'transport'].includes(place.category),
      ).map(({ slug, amount }) => [slug, amount])),
    };
  }

  private async priceQuote(
    db: Pick<DrizzleClient, 'execute'>,
    constraints: unknown,
  ): Promise<UbudDraftQuotePrice> {
    const destination = (constraints as { answers?: { destination?: unknown } } | null)
      ?.answers?.destination;
    return calculateUbudDraftQuote(
      constraints,
      await this.readRates(db, destination === 'thailand' ? 'TH' : 'ID'),
    );
  }

  async thailandPricingCoverage() {
    const rates = await this.readRates(this.requireDb(), 'TH');
    return {
      lodgingRatesEgp: Object.fromEntries(
        [...rates.stays.entries()].map(([slug, rate]) => [slug, rate.amountEgp]),
      ),
      activitySlugs: [...rates.activities.keys()],
    };
  }

  async estimateQuote(constraints: Record<string, unknown>) {
    return this.priceQuote(this.requireDb(), constraints);
  }

  async createQuoteForOwner(
    userId: string,
    id: string,
    expectedConstraints?: Record<string, unknown>,
  ): Promise<TripDraftQuote | null> {
    const expectedJson = expectedConstraints === undefined ? null : JSON.stringify(expectedConstraints);
    return this.requireDb().transaction(async (tx) => {
      const drafts = await tx.execute<{ constraints: unknown; revision: string; matches: boolean }>(sql`
        select constraints_json as constraints, updated_at::text as revision,
          (${expectedJson}::jsonb is null or constraints_json = ${expectedJson}::jsonb) as matches
        from trips.trip_drafts
        where id = ${id}::uuid and user_id = ${userId}::uuid
          and deleted_at is null
        for update
      `);
      const draft = drafts[0];
      if (!draft) return null;
      if (!draft.matches) throw AppException.conflict('The saved draft changed. Save your selections and request a new quote.');
      const price = await this.priceQuote(tx, draft.constraints);
      const rows = await tx.execute<{ quote: TripDraftQuote }>(sql`
        insert into trips.trip_draft_quotes as q (
          draft_id, draft_updated_at, price_json, created_at, expires_at
        ) values (
          ${id}::uuid, ${draft.revision}::timestamptz, ${JSON.stringify(price)}::jsonb,
          statement_timestamp(), statement_timestamp() + interval '30 minutes'
        )
        on conflict (draft_id) do update set
          id = excluded.id,
          draft_updated_at = excluded.draft_updated_at,
          price_json = excluded.price_json,
          created_at = excluded.created_at,
          expires_at = excluded.expires_at
        returning ${quoteProjection}
      `);
      const saved = rows[0];
      if (!saved) throw new Error('Trip draft quote write returned no row');
      return saved.quote;
    });
  }

  async getQuoteForOwner(userId: string, id: string): Promise<TripDraftQuote | null> {
    const rows = await this.requireDb().execute<{ quote: TripDraftQuote }>(sql`
      select ${quoteProjection}
      from trips.trip_drafts d
      join trips.trip_draft_quotes q on q.draft_id = d.id
      where d.id = ${id}::uuid and d.user_id = ${userId}::uuid
        and d.deleted_at is null
        and q.draft_updated_at = d.updated_at
        and q.expires_at > statement_timestamp()
        and q.price_json ->> 'rateVersion' in (${ubudQuoteRateVersion}, ${thailandQuoteRateVersion})
    `);
    return rows[0]?.quote ?? null;
  }

  async create(input: CreateTripDraftInput): Promise<TripDraftRow> {
    const db = this.requireDb();
    const destinationId =
      input.destinationId === undefined ? null : input.destinationId;
    const title = input.title === undefined ? null : input.title;
    const constraints = input.constraints ?? {};
    const constraintsJson = JSON.stringify(constraints);
    const clientRequestKey =
      input.clientRequestKey === undefined || input.clientRequestKey === ''
        ? null
        : input.clientRequestKey;

    const destinationSql =
      destinationId === null ? sql`null` : sql`${destinationId}::uuid`;
    const titleSql = title === null ? sql`null` : sql`${title}`;
    const clientRequestKeySql =
      clientRequestKey === null ? sql`null` : sql`${clientRequestKey}`;

    try {
      const rows = await db.execute(sql`
        insert into trips.trip_drafts (
          user_id,
          destination_id,
          title,
          constraints_json,
          status,
          client_request_key
        )
        values (
          ${input.userId}::uuid,
          ${destinationSql},
          ${titleSql},
          ${constraintsJson}::jsonb,
          'draft'::trips.trip_draft_status,
          ${clientRequestKeySql}
        )
        returning
          id::text as "id",
          destination_id::text as "destinationId",
          title as "title",
          constraints_json as "constraints",
          status::text as "status",
          created_at as "createdAt",
          updated_at as "updatedAt"
      `);
      const row = mapRow(asRowArray(rows)[0]);
      if (!row) {
        throw new Error('Trip draft insert returned no row');
      }
      return row;
    } catch (err) {
      if (err instanceof AppException) throw err;
      if (
        clientRequestKey !== null &&
        isUniqueViolation(err)
      ) {
        const existing = await this.getForOwnerByClientRequestKey(
          input.userId,
          clientRequestKey,
        );
        if (existing) return existing;
      }
      if (isForeignKeyViolation(err)) {
        throw AppException.validation(
          'Invalid destination or missing customer account for trip draft',
        );
      }
      throw err instanceof Error ? err : new Error(collectErrorText(err));
    }
  }

  async getForOwnerByClientRequestKey(
    userId: string,
    clientRequestKey: string,
  ): Promise<TripDraftRow | null> {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        id::text as "id",
        destination_id::text as "destinationId",
        title as "title",
        constraints_json as "constraints",
        status::text as "status",
        created_at as "createdAt",
        updated_at as "updatedAt"
      from trips.trip_drafts
      where user_id = ${userId}::uuid
        and client_request_key = ${clientRequestKey}
        and deleted_at is null
      limit 1
    `);
    return mapRow(asRowArray(rows)[0]);
  }

  async listForOwner(userId: string): Promise<TripDraftRow[]> {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        id::text as "id",
        destination_id::text as "destinationId",
        title as "title",
        constraints_json as "constraints",
        status::text as "status",
        created_at as "createdAt",
        updated_at as "updatedAt"
      from trips.trip_drafts
      where user_id = ${userId}::uuid
        and deleted_at is null
      order by updated_at desc, created_at desc
    `);
    return asRowArray(rows)
      .map((r) => mapRow(r))
      .filter((r): r is TripDraftRow => r !== null);
  }

  async getForOwner(userId: string, id: string): Promise<TripDraftRow | null> {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        id::text as "id",
        destination_id::text as "destinationId",
        title as "title",
        constraints_json as "constraints",
        status::text as "status",
        created_at as "createdAt",
        updated_at as "updatedAt"
      from trips.trip_drafts
      where id = ${id}::uuid
        and user_id = ${userId}::uuid
        and deleted_at is null
      limit 1
    `);
    return mapRow(asRowArray(rows)[0]);
  }

  /**
   * Soft-delete an owned draft unless a simulated paid booking exists for it.
   * Submitted unpaid trip requests do not block deletion (request snapshot stays).
   * Returns `not_found`, `protected`, `deleted`, or `already_deleted`.
   */
  async softDeleteForOwner(
    userId: string,
    id: string,
  ): Promise<'not_found' | 'protected' | 'deleted' | 'already_deleted'> {
    const db = this.requireDb();
    return db.transaction(async (tx) => {
      const owned = await tx.execute<{ id: string; deletedAt: string | null }>(sql`
        select id::text as id,
          to_char(deleted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "deletedAt"
        from trips.trip_drafts
        where id = ${id}::uuid
          and user_id = ${userId}::uuid
        for update
      `);
      if (!owned[0]) return 'not_found';
      if (owned[0].deletedAt != null) return 'already_deleted';

      const booking = await tx.execute<{ id: string }>(sql`
        select id::text as id
        from bookings.demo_trip_bookings
        where draft_id = ${id}::uuid
        limit 1
      `);
      if (booking[0]) return 'protected';

      const deleted = await tx.execute<{ id: string }>(sql`
        update trips.trip_drafts
        set deleted_at = statement_timestamp()
        where id = ${id}::uuid
          and user_id = ${userId}::uuid
          and deleted_at is null
          and not exists (
            select 1
            from bookings.demo_trip_bookings b
            where b.draft_id = trips.trip_drafts.id
          )
        returning id::text as id
      `);
      if (deleted[0]) return 'deleted';

      // Booking inserted while we held the draft lock (should be rare with FOR UPDATE).
      const raced = await tx.execute<{ id: string }>(sql`
        select id::text as id
        from bookings.demo_trip_bookings
        where draft_id = ${id}::uuid
        limit 1
      `);
      return raced[0] ? 'protected' : 'not_found';
    });
  }

  /**
   * Owner-scoped itinerary read. Returns null when the draft is missing or
   * not owned. An owned draft with no days returns `{ days: [] }`.
   * Uses a fixed query count (ownership + one days/items join).
   */
  async getItineraryForOwner(
    userId: string,
    draftId: string,
  ): Promise<TripDraftItinerary | null> {
    const owned = await this.getForOwner(userId, draftId);
    if (!owned) return null;

    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        d.id::text as "dayId",
        d.position as "dayPosition",
        d.label as "dayLabel",
        i.id::text as "itemId",
        i.position as "itemPosition",
        i.title as "itemTitle",
        i.notes as "itemNotes"
      from trips.itinerary_days d
      left join trips.itinerary_items i on i.day_id = d.id
      where d.draft_id = ${draftId}::uuid
      order by d.position asc, i.position asc nulls last
    `);

    return { days: assembleItineraryDays(asRowArray(rows)) };
  }

  async updateForOwner(input: UpdateTripDraftInput): Promise<TripDraftRow | null> {
    const db = this.requireDb();
    if (!input.patchDestinationId && !input.patchTitle && !input.patchConstraints) {
      return this.getForOwner(input.userId, input.id);
    }

    const sets: ReturnType<typeof sql>[] = [];
    if (input.patchDestinationId) {
      const destinationSql =
        input.destinationId == null
          ? sql`null`
          : sql`${input.destinationId}::uuid`;
      sets.push(sql`destination_id = ${destinationSql}`);
    }
    if (input.patchTitle) {
      const titleSql = input.title == null ? sql`null` : sql`${input.title}`;
      sets.push(sql`title = ${titleSql}`);
    }
    if (input.patchConstraints) {
      const constraintsJson = JSON.stringify(input.constraints ?? {});
      sets.push(sql`constraints_json = ${constraintsJson}::jsonb`);
    }

    try {
      const rows = await db.execute(sql`
        update trips.trip_drafts
        set ${sql.join(sets, sql`, `)}
        where id = ${input.id}::uuid
          and user_id = ${input.userId}::uuid
          and deleted_at is null
        returning
          id::text as "id",
          destination_id::text as "destinationId",
          title as "title",
          constraints_json as "constraints",
          status::text as "status",
          created_at as "createdAt",
          updated_at as "updatedAt"
      `);
      return mapRow(asRowArray(rows)[0]);
    } catch (err) {
      if (err instanceof AppException) throw err;
      if (isForeignKeyViolation(err)) {
        throw AppException.validation('Invalid destination for trip draft');
      }
      throw err instanceof Error ? err : new Error(collectErrorText(err));
    }
  }
}

function mapRow(raw: unknown): TripDraftRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string') return null;
  return {
    id: r.id,
    destinationId:
      r.destinationId == null || r.destinationId === ''
        ? null
        : String(r.destinationId),
    title: r.title == null ? null : String(r.title),
    constraints: normalizeConstraints(r.constraints),
    status: 'draft',
    createdAt: toIso(r.createdAt),
    updatedAt: toIso(r.updatedAt),
  };
}

function assembleItineraryDays(rawRows: unknown[]): TripDraftItineraryDay[] {
  const days: TripDraftItineraryDay[] = [];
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
        position: toPositiveInt(r.dayPosition),
        label: r.dayLabel == null ? null : String(r.dayLabel),
        items: [],
      });
    }

    const itemId =
      r.itemId == null || r.itemId === '' ? null : String(r.itemId);
    if (!itemId) continue;

    days[dayIndex]!.items.push({
      id: itemId,
      position: toPositiveInt(r.itemPosition),
      title: r.itemTitle == null ? null : String(r.itemTitle),
      notes: r.itemNotes == null ? null : String(r.itemNotes),
    });
  }

  return days;
}

function toPositiveInt(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.trunc(value);
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return Math.trunc(parsed);
  }
  return 0;
}

function normalizeConstraints(value: unknown): Record<string, unknown> {
  if (value == null) return {};
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      return {};
    } catch {
      return {};
    }
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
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

function isForeignKeyViolation(err: unknown): boolean {
  return collectErrorCode(err) === '23503';
}

function isUniqueViolation(err: unknown): boolean {
  return collectErrorCode(err) === '23505';
}

function collectErrorText(err: unknown): string {
  const parts: string[] = [];
  let cur: unknown = err;
  for (let depth = 0; cur && depth < 5; depth += 1) {
    if (cur instanceof Error) {
      parts.push(cur.message);
      cur = cur.cause;
      continue;
    }
    if (cur && typeof cur === 'object' && 'message' in cur) {
      parts.push(String((cur as { message: unknown }).message));
    }
    break;
  }
  return parts.join('\n');
}

function collectErrorCode(err: unknown): string {
  let cur: unknown = err;
  for (let depth = 0; cur && depth < 5; depth += 1) {
    if (cur && typeof cur === 'object' && 'code' in cur && (cur as { code: unknown }).code) {
      return String((cur as { code: unknown }).code);
    }
    cur = cur instanceof Error ? cur.cause : undefined;
  }
  return '';
}
