import { Inject, Injectable, Optional } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../common/errors/app.exception';
import { DRIZZLE, type DrizzleClient } from '../../infrastructure/adapters/drizzle/drizzle.client';
import { APP_ENV, type AppEnv } from '../../infrastructure/config/env';
import { CLOCK_PORT, type ClockPort } from '../../infrastructure/ports/clock.port';
import type { AuthPrincipal } from '../../infrastructure/ports/auth.port';
import { AuditService } from '../audit/audit.service';
import {
  STAFF_ISSUED_STAY_QUOTE_KIND,
  isQuoteExpired,
  staffQuoteDraftConstraints,
  staffQuoteView,
  travelerQuoteView,
  type IssueStaffStayQuote,
  type ReviseStaffStayQuote,
  type StaffStayQuoteRow,
} from './domain/staff-stay-quote';

const THEANNA_EXTERNAL_KEY = 'canggu--theanna-villa-and-spa-canggu';
const STAFF = ['operator', 'administrator', 'super-administrator'] as const;
const QUOTABLE_PLACE_STATUSES = ['draft', 'pending_verification', 'quality_hold', 'verified', 'approved', 'published'];

type Tx = Pick<DrizzleClient, 'execute'>;

const quoteColumns = sql`
  q.id::text as id,
  q.traveler_user_id::text as "travelerUserId",
  q.place_id::text as "placeId",
  q.destination_id::text as "destinationId",
  q.draft_id::text as "draftId",
  q.property_name as "propertyName",
  q.destination_slug as "destinationSlug",
  q.check_in::text as "checkIn",
  q.check_out::text as "checkOut",
  q.adults,
  q.children,
  q.traveler_total_minor::int as "travelerTotalMinor",
  q.currency::text as currency,
  q.included_terms as "includedTerms",
  q.included_terms_unknown as "includedTermsUnknown",
  q.cancellation_terms as "cancellationTerms",
  q.cancellation_terms_unknown as "cancellationTermsUnknown",
  to_char(q.expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "expiresAt",
  q.revision,
  q.accepted_revision as "acceptedRevision",
  case when q.accepted_at is null then null
    else to_char(q.accepted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end as "acceptedAt",
  q.internal_cost_minor::int as "internalCostMinor",
  q.internal_cost_currency::text as "internalCostCurrency",
  q.internal_notes as "internalNotes",
  q.status,
  q.issued_by::text as "issuedBy"
`;

/**
 * Staff-issued property-level hotel quotes for one traveler. The place may be an unpublished
 * catalog draft. Issuing a quote does not publish it, map a supplier, or contact anyone.
 * Checkout later freezes the accepted traveler terms. Internal cost and notes stay on this table.
 */
@Injectable()
export class StaffStayQuotesService {
  constructor(
    @Optional() @Inject(DRIZZLE) private readonly db: DrizzleClient | null,
    @Inject(APP_ENV) private readonly env: AppEnv,
    @Inject(AuditService) private readonly audit: AuditService,
    @Optional() @Inject(CLOCK_PORT) private readonly clock?: ClockPort,
  ) {}

  requireEnabled() {
    const sandboxPayments = this.env.PAYMENT_PROVIDER === 'mock' || this.env.PAYMENT_PROVIDER === 'paymob_sandbox';
    if (this.env.NODE_ENV !== 'test' || !sandboxPayments ||
        this.env.PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED !== 'true') {
      throw AppException.notFound('Staff-issued stay quotes are disabled');
    }
  }

  isTheannaScoped(): boolean {
    return this.env.PAYMENT_PROVIDER === 'paymob_live' || this.env.PLANNER_THEANNA_SANDBOX_APPROVAL != null;
  }

  /** Injected by the operator of the isolated backend, never by the traveler or quote issuer. */
  private theannaScope() {
    const liveApproval = this.env.PAYMENT_PROVIDER === 'paymob_live'
      ? this.env.PLANNER_THEANNA_PAYMOB_LIVE_APPROVAL : undefined;
    const approval = liveApproval ?? this.env.PLANNER_THEANNA_SANDBOX_APPROVAL;
    if (!approval) throw AppException.notFound('Theanna pilot is disabled');
    return sql`q.id = ${approval.quoteId}::uuid and q.traveler_user_id = ${approval.travelerId}::uuid
      and q.revision = ${approval.revision} and q.status in ('issued', 'accepted', 'paid')
      ${liveApproval ? sql`and q.traveler_total_minor = ${liveApproval.totalMinor}` : sql``}
      and exists (select 1 from catalog.places p where p.id = q.place_id
        and p.external_key = ${THEANNA_EXTERNAL_KEY} and p.lifecycle_status = 'draft')`;
  }

  private travelerScope(userId: string) {
    if (this.isTheannaScoped()) {
      if (this.env.PAYMENT_PROVIDER === 'paymob_live' && this.env.PLANNER_THEANNA_PAYMOB_LIVE_ENABLED !== 'true') {
        throw AppException.notFound('Theanna live checkout is disabled');
      }
      return sql`q.traveler_user_id = ${userId}::uuid and ${this.theannaScope()}`;
    }
    this.requireEnabled();
    return sql`q.traveler_user_id = ${userId}::uuid`;
  }

  /** Take the quote lock before settlement locks the booking, in the same order as scoped checkout. */
  async lockTheannaSettlement(tx: Tx, merchantReference: string): Promise<boolean> {
    const [quote] = await tx.execute(sql`
      select q.id from bookings.staff_stay_quotes q
      join bookings.demo_trip_bookings b on b.draft_id = q.draft_id and b.user_id = q.traveler_user_id
      join bookings.payment_intents i on i.booking_id = b.id
      where i.merchant_reference = ${merchantReference} and i.provider = ${this.env.PAYMENT_PROVIDER} and not i.mock
        and ${this.theannaScope()}
        and q.status in ('accepted', 'paid') and q.accepted_revision = q.revision
        and b.constraints_json->>'staffIssuedStayQuote' = 'true'
        and b.constraints_json->'sampleRequest'->>'quoteId' = q.id::text
        and b.constraints_json->'sampleRequest'->>'revision' = q.revision::text
        and b.constraints_json->'sampleRequest'->>'placeId' = q.place_id::text
        and b.total_minor = q.traveler_total_minor and i.amount_minor = q.traveler_total_minor
        and b.currency = q.currency and i.currency = q.currency
      for update of q`);
    return quote != null;
  }

  private now(): Date {
    return this.clock?.now() ?? new Date();
  }

  private requireDb(): DrizzleClient {
    if (!this.db) throw AppException.validation('Database is not configured');
    return this.db;
  }

  async issue(actor: AuthPrincipal, body: IssueStaffStayQuote) {
    this.requireEnabled();
    this.assertStaff(actor);
    const now = this.now();
    if (isQuoteExpired(body.expiresAt, now)) {
      throw AppException.validation('Quote expiry must be in the future');
    }
    const db = this.requireDb();
    const created = await db.transaction(async (tx) => {
      await this.assertCurrentStaff(tx, actor);
      const travelerId = await this.resolveTraveler(tx, body);
      const place = await this.loadQuotablePlace(tx, body.placeId);
      const draft = await tx.execute<{ id: string }>(sql`
        insert into trips.trip_drafts (user_id, destination_id, title, constraints_json, status, plan_version)
        values (
          ${travelerId}::uuid,
          ${place.destinationId}::uuid,
          ${place.nameEn + ' stay'},
          ${JSON.stringify({ kind: STAFF_ISSUED_STAY_QUOTE_KIND })}::jsonb,
          'draft'::trips.trip_draft_status,
          1
        )
        returning id::text as id
      `);
      const draftId = draft[0]?.id;
      if (!draftId) throw AppException.conflict('Could not save the traveler draft for this quote');
      await tx.execute(sql`
        insert into bookings.staff_stay_quotes (
          traveler_user_id, place_id, destination_id, draft_id, property_name, destination_slug,
          check_in, check_out, adults, children, traveler_total_minor, currency,
          included_terms, included_terms_unknown, cancellation_terms, cancellation_terms_unknown,
          expires_at, internal_cost_minor, internal_cost_currency, internal_notes, issued_by
        ) values (
          ${travelerId}::uuid, ${place.id}::uuid, ${place.destinationId}::uuid, ${draftId}::uuid,
          ${place.nameEn}, ${place.destinationSlug},
          ${body.checkIn}::date, ${body.checkOut}::date, ${body.adults}, ${body.children},
          ${body.travelerTotalMinor}, ${body.currency},
          ${body.includedTermsUnknown ? null : body.includedTerms ?? null}, ${body.includedTermsUnknown},
          ${body.cancellationTermsUnknown ? null : body.cancellationTerms ?? null}, ${body.cancellationTermsUnknown},
          ${body.expiresAt}::timestamptz,
          ${body.internalCostMinor ?? null}, ${body.internalCostCurrency ?? null}, ${body.internalNotes ?? null},
          ${actor.userId}::uuid
        )
      `);
      const [row] = await tx.execute<StaffStayQuoteRow>(sql`
        select ${quoteColumns} from bookings.staff_stay_quotes q where q.draft_id = ${draftId}::uuid
      `);
      if (!row) throw AppException.conflict('Could not save the staff quote');
      await tx.execute(sql`
        update trips.trip_drafts
        set constraints_json = ${JSON.stringify(staffQuoteDraftConstraints(row))}::jsonb,
            selected_check_in = ${row.checkIn}::date,
            selected_check_out = ${row.checkOut}::date
        where id = ${draftId}::uuid
      `);
      await this.audit.record({
        actorUserId: actor.userId,
        action: 'staff_stay_quote.issued',
        entityType: 'staff_stay_quote',
        entityId: row.id,
        after: this.auditPayload(row),
      }, tx);
      return row;
    });
    return staffQuoteView(created, now);
  }

  async listForStaff(actor: AuthPrincipal, placeId?: string) {
    this.requireEnabled();
    this.assertStaff(actor);
    const now = this.now();
    const rows = placeId
      ? await this.requireDb().execute<StaffStayQuoteRow>(sql`
          select ${quoteColumns} from bookings.staff_stay_quotes q
          where q.place_id = ${placeId}::uuid
          order by q.created_at desc
        `)
      : await this.requireDb().execute<StaffStayQuoteRow>(sql`
          select ${quoteColumns} from bookings.staff_stay_quotes q
          order by q.created_at desc
        `);
    return { items: rows.map((row) => staffQuoteView(row, now)) };
  }

  async getForStaff(actor: AuthPrincipal, quoteId: string) {
    this.requireEnabled();
    this.assertStaff(actor);
    return staffQuoteView(await this.loadQuote(quoteId), this.now());
  }

  async revise(actor: AuthPrincipal, quoteId: string, body: ReviseStaffStayQuote) {
    this.requireEnabled();
    this.assertStaff(actor);
    const now = this.now();
    if (isQuoteExpired(body.expiresAt, now)) {
      throw AppException.validation('Quote expiry must be in the future');
    }
    const updated = await this.requireDb().transaction(async (tx) => {
      await this.assertCurrentStaff(tx, actor);
      const [current] = await tx.execute<StaffStayQuoteRow>(sql`
        select ${quoteColumns} from bookings.staff_stay_quotes q
        where q.id = ${quoteId}::uuid
        for update
      `);
      if (!current) throw AppException.notFound('Staff stay quote not found');
      if (current.status === 'paid') throw AppException.conflict('A paid quote cannot be edited');
      if (current.revision !== body.expectedRevision) {
        throw AppException.conflict('Quote revision changed; reload before editing');
      }
      const nextRevision = current.revision + 1;
      await tx.execute(sql`
        update bookings.staff_stay_quotes set
          check_in = ${body.checkIn}::date,
          check_out = ${body.checkOut}::date,
          adults = ${body.adults},
          children = ${body.children},
          traveler_total_minor = ${body.travelerTotalMinor},
          currency = ${body.currency},
          included_terms = ${body.includedTermsUnknown ? null : body.includedTerms ?? null},
          included_terms_unknown = ${body.includedTermsUnknown},
          cancellation_terms = ${body.cancellationTermsUnknown ? null : body.cancellationTerms ?? null},
          cancellation_terms_unknown = ${body.cancellationTermsUnknown},
          expires_at = ${body.expiresAt}::timestamptz,
          internal_cost_minor = ${body.internalCostMinor ?? null},
          internal_cost_currency = ${body.internalCostCurrency ?? null},
          internal_notes = ${body.internalNotes ?? null},
          revision = ${nextRevision},
          accepted_revision = null,
          accepted_at = null,
          accepted_by = null,
          status = 'issued',
          updated_at = now()
        where id = ${quoteId}::uuid
      `);
      const [row] = await tx.execute<StaffStayQuoteRow>(sql`
        select ${quoteColumns} from bookings.staff_stay_quotes q where q.id = ${quoteId}::uuid
      `);
      if (!row) throw AppException.notFound('Staff stay quote not found');
      await tx.execute(sql`
        update trips.trip_drafts
        set constraints_json = ${JSON.stringify(staffQuoteDraftConstraints(row))}::jsonb,
            selected_check_in = ${row.checkIn}::date,
            selected_check_out = ${row.checkOut}::date,
            plan_version = plan_version + 1
        where id = ${row.draftId}::uuid
      `);
      await this.audit.record({
        actorUserId: actor.userId,
        action: 'staff_stay_quote.revised',
        entityType: 'staff_stay_quote',
        entityId: row.id,
        before: this.auditPayload(current),
        after: this.auditPayload(row),
      }, tx);
      return row;
    });
    return staffQuoteView(updated, now);
  }

  private travelerView(row: StaffStayQuoteRow, now: Date) {
    return {
      ...travelerQuoteView(row, now),
      ...(this.env.PAYMENT_PROVIDER === 'paymob_live' ? { livePayment: true } : {}),
    };
  }

  async listForTraveler(userId: string) {
    const scope = this.travelerScope(userId);
    const now = this.now();
    const rows = await this.requireDb().execute<StaffStayQuoteRow>(sql`
      select ${quoteColumns} from bookings.staff_stay_quotes q
      where ${scope}
      order by q.created_at desc
    `);
    return { items: rows.map((row) => this.travelerView(row, now)) };
  }

  async getForTraveler(userId: string, quoteId: string) {
    const row = await this.loadOwnedQuote(userId, quoteId);
    return this.travelerView(row, this.now());
  }

  async accept(userId: string, quoteId: string, revision: number) {
    const scope = this.travelerScope(userId);
    const now = this.now();
    const accepted = await this.requireDb().transaction(async (tx) => {
      const [current] = await tx.execute<StaffStayQuoteRow>(sql`
        select ${quoteColumns} from bookings.staff_stay_quotes q
        where q.id = ${quoteId}::uuid and ${scope}
        for update
      `);
      if (!current) throw AppException.notFound('Staff stay quote not found');
      if (current.status === 'paid') throw AppException.conflict('This quote has already been paid');
      if (current.revision !== revision) {
        throw AppException.conflict('This quote was updated; review the current terms before accepting');
      }
      if (isQuoteExpired(current.expiresAt, now)) {
        throw AppException.conflict('This quote has expired');
      }
      if (current.acceptedRevision === current.revision && current.status === 'accepted') {
        return current;
      }
      await tx.execute(sql`
        update bookings.staff_stay_quotes
        set accepted_revision = revision,
            accepted_at = ${now.toISOString()}::timestamptz,
            accepted_by = ${userId}::uuid,
            status = 'accepted',
            updated_at = now()
        where id = ${quoteId}::uuid
      `);
      const [row] = await tx.execute<StaffStayQuoteRow>(sql`
        select ${quoteColumns} from bookings.staff_stay_quotes q where q.id = ${quoteId}::uuid
      `);
      if (!row) throw AppException.notFound('Staff stay quote not found');
      await tx.execute(sql`
        update trips.trip_drafts
        set constraints_json = ${JSON.stringify(staffQuoteDraftConstraints(row))}::jsonb,
            plan_version = plan_version + 1
        where id = ${row.draftId}::uuid
      `);
      await this.audit.record({
        actorUserId: userId,
        action: 'staff_stay_quote.accepted',
        entityType: 'staff_stay_quote',
        entityId: row.id,
        after: { revision: row.revision, draftId: row.draftId },
      }, tx);
      return row;
    });
    return this.travelerView(accepted, now);
  }

  /** Current accepted, unexpired quote for checkout. Internal cost is never returned. */
  async requireAcceptedQuoteForCheckout(userId: string, draftId: string, tx?: Tx): Promise<StaffStayQuoteRow> {
    const scope = this.travelerScope(userId);
    const [row] = await (tx ?? this.requireDb()).execute<StaffStayQuoteRow>(sql`
      select ${quoteColumns} from bookings.staff_stay_quotes q
      where q.draft_id = ${draftId}::uuid and ${scope}
      ${tx ? sql`for update of q` : sql``}
    `);
    if (!row) throw AppException.notFound('Staff stay quote not found');
    if (row.status === 'paid') {
      // Paid quotes can still be re-read for an idempotent checkout replay through the existing booking.
    } else if (row.acceptedRevision !== row.revision || row.status !== 'accepted') {
      throw AppException.conflict('Accept the current quote before checkout');
    }
    if (row.status !== 'paid' && isQuoteExpired(row.expiresAt, this.now())) {
      throw AppException.conflict('This quote has expired');
    }
    return row;
  }

  async markPaid(tx: Tx, draftId: string) {
    await tx.execute(sql`
      update bookings.staff_stay_quotes
      set status = 'paid', updated_at = now()
      where draft_id = ${draftId}::uuid and status = 'accepted'
    `);
  }

  private async loadQuote(quoteId: string): Promise<StaffStayQuoteRow> {
    const [row] = await this.requireDb().execute<StaffStayQuoteRow>(sql`
      select ${quoteColumns} from bookings.staff_stay_quotes q where q.id = ${quoteId}::uuid
    `);
    if (!row) throw AppException.notFound('Staff stay quote not found');
    return row;
  }

  private async loadOwnedQuote(userId: string, quoteId: string): Promise<StaffStayQuoteRow> {
    const scope = this.travelerScope(userId);
    const [row] = await this.requireDb().execute<StaffStayQuoteRow>(sql`
      select ${quoteColumns} from bookings.staff_stay_quotes q
      where q.id = ${quoteId}::uuid and ${scope}
    `);
    if (!row) throw AppException.notFound('Staff stay quote not found');
    return row;
  }

  private async resolveTraveler(tx: Tx, body: IssueStaffStayQuote): Promise<string> {
    if (body.travelerUserId) {
      const [row] = await tx.execute<{ id: string }>(sql`
        select u.id::text as id
        from identity.user_accounts u
        where u.id = ${body.travelerUserId}::uuid and u.status = 'active'
          and exists (
            select 1 from identity.user_roles r
            where r.user_id = u.id and r.role = 'customer' and r.revoked_at is null
          )
      `);
      if (!row) throw AppException.validation('Choose an active traveler account');
      return row.id;
    }
    const email = body.travelerEmail!.toLowerCase();
    const [traveler] = await tx.execute<{ id: string }>(sql`
      select u.id::text as id
      from identity.user_accounts u
      where lower(u.primary_email) = ${email} and u.status = 'active'
        and exists (
          select 1 from identity.user_roles r
          where r.user_id = u.id and r.role = 'customer' and r.revoked_at is null
        )
    `);
    if (!traveler) throw AppException.validation('No active traveler uses that email');
    return traveler.id;
  }

  private async loadQuotablePlace(tx: Tx, placeId: string) {
    const [place] = await tx.execute<{
      id: string; nameEn: string; destinationId: string; destinationSlug: string;
      category: string; lifecycleStatus: string;
    }>(sql`
      select p.id::text as id, p.name_en as "nameEn", p.destination_id::text as "destinationId",
        d.slug as "destinationSlug", p.category::text as category, p.lifecycle_status::text as "lifecycleStatus"
      from catalog.places p
      join catalog.destinations d on d.id = p.destination_id
      where p.id = ${placeId}::uuid
    `);
    if (!place) throw AppException.notFound('Place not found');
    if (place.category !== 'accommodation') {
      throw AppException.validation('Staff stay quotes are for accommodation places');
    }
    if (!QUOTABLE_PLACE_STATUSES.includes(place.lifecycleStatus)) {
      throw AppException.conflict('This place cannot be quoted');
    }
    return place;
  }

  private assertStaff(actor: AuthPrincipal) {
    if (actor.rolesSource !== 'database' || !actor.roles.some((role) => STAFF.includes(role as typeof STAFF[number]))) {
      throw AppException.forbidden();
    }
  }

  private async assertCurrentStaff(tx: Tx, actor: AuthPrincipal) {
    const rows = await tx.execute<{ role: string }>(sql`
      select role::text as role from identity.user_roles
      where user_id = ${actor.userId}::uuid
        and role in ('operator', 'administrator', 'super-administrator')
        and revoked_at is null
    `);
    if (!rows[0]) throw AppException.forbidden();
  }

  private auditPayload(row: StaffStayQuoteRow) {
    return {
      revision: row.revision,
      travelerUserId: row.travelerUserId,
      placeId: row.placeId,
      draftId: row.draftId,
      checkIn: row.checkIn,
      checkOut: row.checkOut,
      travelerTotalMinor: row.travelerTotalMinor,
      currency: row.currency,
      expiresAt: row.expiresAt,
      status: row.status,
    };
  }
}
