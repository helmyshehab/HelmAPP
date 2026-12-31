import { Inject, Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { AppException } from '../../common/errors/app.exception';
import { postgresErrorFields } from '../../common/errors/postgres-error';
import { DRIZZLE, type DrizzleClient } from '../../infrastructure/adapters/drizzle/drizzle.client';

type DbExecutor = Pick<DrizzleClient, 'execute'>;
import {
  BOOKING_DOCUMENTS_BUCKET,
  BOOKING_DOCUMENT_MAX_BYTES,
  BOOKING_DOCUMENT_MIME_TYPES,
  BOOKING_DOCUMENT_URL_TTL_SECONDS,
  STORAGE_PORT,
  type BookingDocumentMimeType,
  type StoragePort,
} from '../../infrastructure/ports/storage.port';
import {
  ubudFlightIncludesDomestic,
  ubudQuoteRateVersion,
} from '../trip_builder/domain/ubud-draft-quote';
import type { TripDraftQuote } from '../trip_builder/infrastructure/trip-drafts.repository';
import {
  demoBookingServiceKinds,
  parseServiceDetails,
  type DemoBookingServiceKind,
  type DemoBookingServiceStatus,
} from './demo-booking-service-details';
import { MANUAL_HOTEL_BOOKING_KINDS, documentContentMatches } from './domain/manual-stay-reservation';
import { supersededThailandStay } from './thailand-stay-cancellation.service';
import { canCollectPlannerBalance } from './domain/phuket-deposit';
import { thailandComboTripModeItinerary } from './domain/thailand-combo-trip-mode';

export type DemoBookingServiceItem = {
  id: string;
  kind: DemoBookingServiceKind;
  activitySlug: string | null;
  lodgingSlug: string | null;
  serviceKey: string | null;
  status: DemoBookingServiceStatus;
  details: Record<string, unknown>;
  attentionNote: string | null;
  document: {
    available: boolean;
    fileName: string | null;
    contentType: string | null;
  };
  confirmedAt: string | null;
  /** The stay's latest supplier booking was cancelled and the service is not confirmed again. */
  cancelled: boolean;
};

type DemoTripBooking = {
  id: string;
  draftId: string;
  title: string | null;
  status: 'pending_confirmation' | 'confirmed';
  services: DemoBookingServiceItem[];
  quote: TripDraftQuote;
  constraints: Record<string, unknown>;
  createdAt: string;
  bookingKind?: 'ubud_demo' | 'phuket_planner' | 'thailand_combo' | 'bali_stay_mock';
  paymentStatus?: 'awaiting_payment' | 'deposit_paid' | 'paid_in_full';
  fulfillmentStatus?: 'awaiting_operations' | 'confirmed';
  currency?: string;
  totalMinor?: number;
  depositMinor?: number;
  balanceMinor?: number;
  amountPaidMinor?: number;
  balanceDueDate?: string | null;
  amountRefundedMinor?: number;
  refundPendingMinor?: number;
  canPayBalance?: boolean;
  syntheticPricing?: boolean;
  mockPayment?: boolean;
};

type StaffDemoTripBooking = Pick<
  DemoTripBooking,
  | 'id'
  | 'title'
  | 'status'
  | 'services'
  | 'quote'
  | 'constraints'
  | 'createdAt'
  | 'bookingKind'
  | 'paymentStatus'
  | 'fulfillmentStatus'
  | 'currency'
  | 'totalMinor'
  | 'amountPaidMinor'
  | 'balanceDueDate'
  | 'syntheticPricing'
  | 'mockPayment'
>;

type ServiceRow = {
  id: string;
  kind: DemoBookingServiceKind;
  activity_slug: string | null;
  lodging_slug: string | null;
  service_key: string | null;
  status: DemoBookingServiceStatus;
  details: Record<string, unknown>;
  attention_note: string | null;
  document_file_name: string | null;
  document_content_type: string | null;
  document_bucket: string | null;
  document_path: string | null;
  confirmed_at: string | null;
  supplier_cancelled?: boolean;
  superseded: boolean;
};

const bookingHeaderProjection = sql`
  id::text as id,
  draft_id::text as "draftId",
  title,
  case when booking_kind in ('phuket_planner', 'thailand_combo', 'bali_stay_mock')
    then quote_json || jsonb_build_object('id', quote_id::text)
    else quote_json end as quote,
  constraints_json as constraints,
  to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "createdAt",
  booking_kind as "bookingKind",
  payment_status as "paymentStatus",
  currency,
  total_minor::int as "totalMinor",
  deposit_minor::int as "depositMinor",
  balance_minor::int as "balanceMinor",
  amount_paid_minor::int as "amountPaidMinor",
  balance_due_date::text as "balanceDueDate",
  amount_refunded_minor::int as "amountRefundedMinor",
  (select coalesce(sum(r.amount_minor), 0) from bookings.payment_refunds r
    where r.booking_id = demo_trip_bookings.id and r.status = 'requested')::int as "refundPendingMinor",
  synthetic_pricing as "syntheticPricing",
  mock_payment as "mockPayment"
`;

function mapService(row: ServiceRow): DemoBookingServiceItem {
  return {
    id: row.id,
    kind: row.kind,
    activitySlug: row.activity_slug,
    lodgingSlug: row.lodging_slug,
    serviceKey: row.service_key,
    status: row.status,
    details: row.details ?? {},
    attentionNote: row.attention_note,
    document: {
      available: Boolean(row.document_path),
      fileName: row.document_file_name,
      contentType: row.document_content_type,
    },
    confirmedAt: row.confirmed_at,
    cancelled: row.supplier_cancelled === true && row.status !== 'confirmed',
  };
}

function bookingStatus(services: DemoBookingServiceItem[]): DemoTripBooking['status'] {
  if (services.length === 0) return 'pending_confirmation';
  return services.every((s) => s.status === 'confirmed')
    ? 'confirmed'
    : 'pending_confirmation';
}

type ServiceSeed = {
  kind: DemoBookingServiceKind;
  activitySlug: string | null;
  lodgingSlug: string | null;
  details: Record<string, unknown>;
};

function seedKindsFromSnapshot(
  quote: TripDraftQuote,
  constraints: Record<string, unknown>,
): ServiceSeed[] {
  const seeds: ServiceSeed[] = [];
  if (quote.flightTotalEgp > 0) {
    seeds.push({ kind: 'flights', activitySlug: null, lodgingSlug: null, details: {} });
  }
  const selections = (constraints.selections ?? {}) as Record<string, unknown>;
  const flightId = typeof selections.flightId === 'string' ? selections.flightId : '';
  if (ubudFlightIncludesDomestic(flightId)) {
    seeds.push({
      kind: 'domestic_flights',
      activitySlug: null,
      lodgingSlug: null,
      details: {},
    });
  }

  const lineItems = Array.isArray(quote.lodgingLineItems) ? quote.lodgingLineItems : [];
  if (lineItems.length > 0) {
    for (const line of lineItems) {
      const lodgingSlug =
        typeof line.lodgingSlug === 'string' && line.lodgingSlug.trim().length > 0
          ? line.lodgingSlug.trim()
          : null;
      seeds.push({
        kind: 'stay',
        activitySlug: null,
        lodgingSlug,
        details: {
          lodgingSlug,
          overnightStopId:
            typeof line.overnightStopId === 'string' ? line.overnightStopId : null,
          propertyName:
            typeof line.propertyName === 'string' ? line.propertyName : lodgingSlug,
          nights: typeof line.nights === 'number' ? line.nights : null,
          amountEgp: typeof line.amountEgp === 'number' ? line.amountEgp : null,
          fromNight: typeof line.fromNight === 'number' ? line.fromNight : null,
          toNight: typeof line.toNight === 'number' ? line.toNight : null,
          ...(typeof line.areaLabel === 'string' ? { areaLabel: line.areaLabel } : {}),
        },
      });
    }
  } else if (quote.lodgingTotalEgp > 0) {
    const hotelSlug =
      typeof selections.hotelSlug === 'string' && selections.hotelSlug.trim().length > 0
        ? selections.hotelSlug.trim()
        : null;
    seeds.push({
      kind: 'stay',
      activitySlug: null,
      lodgingSlug: hotelSlug,
      details: hotelSlug ? { lodgingSlug: hotelSlug } : {},
    });
  }

  const activities = Array.isArray(selections.includedActivitySlugs)
    ? selections.includedActivitySlugs.filter((s): s is string => typeof s === 'string' && s.length > 0)
    : [];
  for (const activitySlug of activities) {
    seeds.push({
      kind: 'activity',
      activitySlug,
      lodgingSlug: null,
      details: { activityName: activitySlug },
    });
  }
  if ((quote.transferTotalEgp ?? 0) > 0) {
    seeds.push({ kind: 'transfers', activitySlug: null, lodgingSlug: null, details: {} });
  }
  return seeds;
}

@Injectable()
export class DemoTripBookingsService {
  constructor(
    @Optional() @Inject(DRIZZLE) private readonly db?: DrizzleClient,
    @Optional() @Inject(STORAGE_PORT) private readonly storage?: StoragePort,
  ) {}

  private requireDb(): DrizzleClient {
    if (!this.db) throw AppException.validation('Bookings database is not configured');
    return this.db;
  }

  private requireStorage(): StoragePort {
    if (!this.storage) throw AppException.validation('Bookings storage is not configured');
    return this.storage;
  }

  private async assertStayNotManuallyCancelled(tx: DbExecutor, serviceId: string) {
    const [record] = await tx.execute(sql`
      select 1 from bookings.thailand_stay_cancellations where service_id = ${serviceId}::uuid
    `);
    if (record) throw AppException.conflict('This manually cancelled Thailand stay cannot be reopened');
  }

  private async loadServices(bookingId: string, tx?: DbExecutor) {
    const db = tx ?? this.requireDb();
    const rows = await db.execute<ServiceRow>(sql`
      select
        id::text as id,
        kind,
        activity_slug,
        lodging_slug,
        service_key,
        status,
        details,
        attention_note,
        document_file_name,
        document_content_type,
        document_bucket,
        document_path,
        case when confirmed_at is null then null
          else to_char(confirmed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
        end as confirmed_at,
        (
          coalesce((
            select sb.status = 'cancelled' from bookings.supplier_bookings sb
            where sb.service_id = demo_booking_services.id
            order by sb.attempt_no desc limit 1
          ), false)
          or exists (
            select 1 from bookings.thailand_stay_cancellations c
            where c.service_id = demo_booking_services.id
          )
          or exists (
            select 1 from bookings.manual_stay_reservations r
            where r.service_id = demo_booking_services.id and r.status = 'cancelled'
              and not exists (
                select 1 from bookings.manual_stay_reservations live
                where live.service_id = demo_booking_services.id and live.status = 'confirmed'
              )
          )
        ) as supplier_cancelled,
        ${supersededThailandStay} as superseded
      from bookings.demo_booking_services
      where booking_id = ${bookingId}::uuid
      order by
        case service_key
          when 'combo-flight-outbound' then 0
          when 'combo-flight-domestic' then 1
          when 'combo-flight-return' then 2
          else 3
        end,
        case kind
          when 'flights' then 1
          when 'domestic_flights' then 2
          when 'stay' then 3
          when 'activity' then 4
          when 'transfers' then 5
          else 9
        end,
        lodging_slug nulls first,
        activity_slug nulls first,
        service_key nulls first,
        id
    `);
    return rows;
  }

  private async hydrate(
    header: Omit<DemoTripBooking, 'services' | 'status' | 'fulfillmentStatus'>,
    { tx, asStaff = false }: { tx?: DbExecutor; asStaff?: boolean } = {},
  ): Promise<DemoTripBooking> {
    const rows = await this.loadServices(header.id, tx);
    const currentServices = rows.filter(({ superseded }) => !superseded).map(mapService);
    const services = asStaff ? rows.map(mapService) : currentServices;
    const status = bookingStatus(currentServices);
    const quote = { ...header.quote, transferTotalEgp: header.quote.transferTotalEgp ?? 0 };
    if (header.bookingKind === 'phuket_planner' || header.bookingKind === 'thailand_combo' ||
        header.bookingKind === 'bali_stay_mock') {
      const itinerary = header.constraints.itinerary as {
        nights: number;
        answers: { adults: number; childrenAges?: number[] };
      };
      // Keep the legacy quote envelope readable. Payment amounts use the
      // authoritative minor-unit fields and itemized prices in the frozen snapshot.
      Object.assign(quote, {
        draftId: header.draftId,
        source: 'demo',
        travelerCount: itinerary.answers.adults + (itinerary.answers.childrenAges?.length ??
          (typeof (itinerary.answers as { children?: number }).children === 'number'
            ? (itinerary.answers as { children?: number }).children! : 0)),
        nights: itinerary.nights,
        flightTotalEgp: 0,
        lodgingTotalEgp: 0,
        activitiesTotalEgp: 0,
        totalEgp: Math.round((header.totalMinor ?? 0) / 100),
        createdAt: header.createdAt,
        expiresAt: header.createdAt,
        lodgingLineItems: [],
      });
    }
    const tripModeItinerary = header.bookingKind === 'thailand_combo' && header.constraints.expansionDemo !== true
      ? thailandComboTripModeItinerary(
          header.constraints.itinerary,
          services.some((service) => service.kind === 'flights'),
        )
      : null;
    return {
      ...header,
      ...(tripModeItinerary ? { constraints: { ...header.constraints, itinerary: tripModeItinerary } } : {}),
      quote,
      services: services.map((service) =>
        asStaff || service.status === 'confirmed'
          ? service
          : {
              ...service,
              details: {},
              document: { available: false, fileName: null, contentType: null },
            },
      ),
      status,
      fulfillmentStatus: status === 'confirmed' ? 'confirmed' : 'awaiting_operations',
      canPayBalance: canCollectPlannerBalance({
        bookingKind: header.bookingKind,
        paymentStatus: header.paymentStatus,
        totalMinor: header.totalMinor ?? 0,
        amountPaidMinor: header.amountPaidMinor ?? 0,
        amountRefundedMinor: header.amountRefundedMinor ?? 0,
        refundPendingMinor: header.refundPendingMinor ?? 0,
        allServicesConfirmed: status === 'confirmed',
      }),
    };
  }

  async list(userId: string): Promise<{ items: DemoTripBooking[] }> {
    const rows = await this.requireDb().execute<Omit<DemoTripBooking, 'services' | 'status'>>(sql`
      select ${bookingHeaderProjection}
      from bookings.demo_trip_bookings
      where user_id = ${userId}::uuid
        and payment_status in ('deposit_paid', 'paid_in_full')
      order by created_at desc, id desc
    `);
    const items = [];
    for (const row of rows) {
      items.push(await this.hydrate(row));
    }
    return { items };
  }

  async getForOwner(userId: string, id: string): Promise<DemoTripBooking> {
    const rows = await this.requireDb().execute<Omit<DemoTripBooking, 'services' | 'status'>>(sql`
      select ${bookingHeaderProjection}
      from bookings.demo_trip_bookings
      where id = ${id}::uuid and user_id = ${userId}::uuid
    `);
    if (!rows[0]) throw AppException.notFound('Demo booking not found');
    // Traveler Trips list hides unpaid rows; direct get still allows payment retries.
    return this.hydrate(rows[0]);
  }

  async listForStaff(id?: string): Promise<{ items: StaffDemoTripBooking[] }> {
    // Admission rule: Operations sees a booking only after successful initial payment.
    // awaiting_payment rows (failed/abandoned checkout) stay internal for payment retries.
    const rows = await this.requireDb().execute<Omit<DemoTripBooking, 'services' | 'status'>>(sql`
      select ${bookingHeaderProjection}
      from bookings.demo_trip_bookings
      where payment_status in ('deposit_paid', 'paid_in_full')
      ${id ? sql`and id = ${id}::uuid` : sql``}
      order by created_at desc, id desc
      limit 25
    `);
    const items: StaffDemoTripBooking[] = [];
    for (const row of rows) {
      const full = await this.hydrate(row, { asStaff: true });
      items.push({
        id: full.id,
        title: full.title,
        status: full.status,
        services: full.services,
        quote: full.quote,
        constraints: full.constraints,
        createdAt: full.createdAt,
        bookingKind: full.bookingKind,
        paymentStatus: full.paymentStatus,
        fulfillmentStatus: full.fulfillmentStatus,
        currency: full.currency,
        totalMinor: full.totalMinor,
        amountPaidMinor: full.amountPaidMinor,
        balanceDueDate: full.balanceDueDate,
        syntheticPricing: full.syntheticPricing,
        mockPayment: full.mockPayment,
      });
    }
    return { items };
  }

  async updateService(
    bookingId: string,
    serviceId: string,
    staffId: string,
    input: {
      status: DemoBookingServiceStatus;
      details?: Record<string, unknown>;
      attentionNote?: string | null;
    },
  ): Promise<DemoTripBooking> {
    return this.requireDb().transaction(async (tx) => {
      const admitted = await tx.execute<{ paymentStatus: string }>(sql`
        select payment_status as "paymentStatus"
        from bookings.demo_trip_bookings
        where id = ${bookingId}::uuid
        for update
      `);
      if (
        !admitted[0] ||
        (admitted[0].paymentStatus !== 'deposit_paid' &&
          admitted[0].paymentStatus !== 'paid_in_full')
      ) {
        throw AppException.notFound('Demo booking not found');
      }

      const rows = await tx.execute<ServiceRow & { booking_exists: boolean; thailand_replacement: boolean }>(sql`
        select
          s.id::text as id,
          s.kind,
          s.activity_slug,
          s.lodging_slug,
          s.status,
          s.details,
          s.attention_note,
          s.document_file_name,
          s.document_content_type,
          s.document_bucket,
          s.document_path,
          case when s.confirmed_at is null then null
            else to_char(s.confirmed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
          end as confirmed_at,
          s.replaces_thailand_stay_cancellation_id is not null as thailand_replacement,
          true as booking_exists
        from bookings.demo_booking_services s
        join bookings.demo_trip_bookings b on b.id = s.booking_id
        where s.id = ${serviceId}::uuid and s.booking_id = ${bookingId}::uuid
        for update of s
      `);
      const current = rows[0];
      if (!current) throw AppException.notFound('Demo booking service not found');
      if (current.kind === 'stay') await this.assertStayNotManuallyCancelled(tx, serviceId);
      if (current.thailand_replacement) throw AppException.conflict('Cancel the replacement stay before changing it');

      if (input.status === 'confirmed') {
        const { label, ...savedDetails } = current.details ?? {};
        const sampleLabel = typeof label === 'string' && label.startsWith('Sample ') ? label : undefined;
        const details = parseServiceDetails(current.kind, input.details ?? (sampleLabel ? savedDetails : current.details));
        const detailsJson = JSON.stringify(sampleLabel ? { ...details, label: sampleLabel } : details);
        const sameConfirmed =
          current.status === 'confirmed'
          && JSON.stringify(current.details ?? {}) === detailsJson;
        if (!sameConfirmed) {
          try {
            await tx.execute(sql`
              update bookings.demo_booking_services
              set status = 'confirmed',
                  details = ${detailsJson}::jsonb,
                  attention_note = null,
                  confirmed_at = coalesce(confirmed_at, clock_timestamp()),
                  confirmed_by = coalesce(confirmed_by, ${staffId}::uuid),
                  updated_at = clock_timestamp()
              where id = ${serviceId}::uuid
            `);
          } catch (err) {
            const fields = postgresErrorFields(err);
            if (fields?.pgCode === '23514' &&
                (fields.pgMessage?.includes('supplier booking') || fields.pgMessage?.includes('hotel reservation'))) {
              throw AppException.conflict(fields.pgMessage);
            }
            throw err;
          }
        }
      } else if (input.status === 'needs_attention') {
        // Traveler-facing update only — do not require confirmation details yet.
        const note = (input.attentionNote ?? '').trim();
        if (!note) {
          throw AppException.validation('Needs attention requires a note visible to the traveler');
        }
        try {
          await tx.execute(sql`
            update bookings.demo_booking_services
            set status = 'needs_attention',
                attention_note = ${note},
                confirmed_at = null,
                confirmed_by = null,
                updated_at = clock_timestamp()
            where id = ${serviceId}::uuid
          `);
        } catch (err) {
          const fields = postgresErrorFields(err);
          if (fields?.pgCode === '23514' &&
              (fields.pgMessage?.includes('supplier booking') || fields.pgMessage?.includes('hotel reservation'))) {
            throw AppException.conflict(fields.pgMessage);
          }
          throw err;
        }
      } else {
        try {
          await tx.execute(sql`
            update bookings.demo_booking_services
            set status = 'pending',
                attention_note = null,
                confirmed_at = null,
                confirmed_by = null,
                updated_at = clock_timestamp()
            where id = ${serviceId}::uuid
          `);
        } catch (err) {
          const fields = postgresErrorFields(err);
          if (fields?.pgCode === '23514' &&
              (fields.pgMessage?.includes('supplier booking') || fields.pgMessage?.includes('hotel reservation'))) {
            throw AppException.conflict(fields.pgMessage);
          }
          throw err;
        }
      }

      const headers = await tx.execute<Omit<DemoTripBooking, 'services' | 'status'>>(sql`
        select ${bookingHeaderProjection}
        from bookings.demo_trip_bookings
        where id = ${bookingId}::uuid
      `);
      if (!headers[0]) throw AppException.notFound('Demo booking not found');
      return this.hydrate(headers[0], { tx, asStaff: true });
    });
  }

  async uploadDocument(
    bookingId: string,
    serviceId: string,
    staffId: string,
    file: { buffer: Buffer; mimetype: string; originalname: string; size: number },
  ): Promise<DemoTripBooking> {
    if (!BOOKING_DOCUMENT_MIME_TYPES.includes(file.mimetype as BookingDocumentMimeType)) {
      throw AppException.validation('Booking documents must be PDF, JPEG, PNG, or WebP');
    }
    if (file.size <= 0 || file.size > BOOKING_DOCUMENT_MAX_BYTES) {
      throw AppException.validation(
        `Booking document exceeds maximum size of ${BOOKING_DOCUMENT_MAX_BYTES} bytes`,
      );
    }
    if (!documentContentMatches(file.buffer, file.mimetype)) {
      throw AppException.validation('The document content does not match its file type');
    }
    const storage = this.requireStorage();
    const path = `${bookingId}/${serviceId}/${randomUUID()}`;
    const fileName = (file.originalname || 'document').slice(0, 200);

    return this.requireDb().transaction(async (tx) => {
      const rows = await tx.execute<{
        id: string;
        document_bucket: string | null;
        document_path: string | null;
        manual_stay: boolean;
        kind: string;
      }>(sql`
        select s.id::text as id, s.kind, s.document_bucket, s.document_path,
          (s.kind = 'stay' and b.booking_kind in (select value from jsonb_array_elements_text(${JSON.stringify(MANUAL_HOTEL_BOOKING_KINDS)}::jsonb))) as manual_stay
        from bookings.demo_booking_services s
        join bookings.demo_trip_bookings b on b.id = s.booking_id
        where s.id = ${serviceId}::uuid and s.booking_id = ${bookingId}::uuid
        for update of s
      `);
      if (!rows[0]) throw AppException.notFound('Demo booking service not found');
      if (rows[0].kind === 'stay') await this.assertStayNotManuallyCancelled(tx, serviceId);
      if (rows[0].manual_stay) {
        throw AppException.conflict('Attach this stay\'s voucher from the hotel booking queue');
      }

      await storage.uploadPrivateObject({
        bucket: BOOKING_DOCUMENTS_BUCKET,
        path,
        body: file.buffer,
        contentType: file.mimetype,
        upsert: true,
      });

      const previousBucket = rows[0].document_bucket;
      const previousPath = rows[0].document_path;

      await tx.execute(sql`
        update bookings.demo_booking_services
        set document_bucket = ${BOOKING_DOCUMENTS_BUCKET},
            document_path = ${path},
            document_file_name = ${fileName},
            document_content_type = ${file.mimetype},
            document_byte_size = ${file.size},
            updated_at = clock_timestamp()
        where id = ${serviceId}::uuid
      `);

      if (previousBucket && previousPath && previousPath !== path) {
        try {
          await storage.removeObject(previousBucket, previousPath);
        } catch {
          // Keep the new document even if the previous object cleanup fails.
        }
      }

      void staffId;
      const headers = await tx.execute<Omit<DemoTripBooking, 'services' | 'status'>>(sql`
        select ${bookingHeaderProjection}
        from bookings.demo_trip_bookings
        where id = ${bookingId}::uuid
      `);
      if (!headers[0]) throw AppException.notFound('Demo booking not found');
      return this.hydrate(headers[0], { tx, asStaff: true });
    });
  }

  async createDocumentDownloadUrl(opts: {
    bookingId: string;
    serviceId: string;
    userId: string;
    asStaff: boolean;
  }): Promise<{ url: string; expiresInSeconds: number; fileName: string; contentType: string }> {
    const rows = await this.requireDb().execute<{
      document_bucket: string | null;
      document_path: string | null;
      document_file_name: string | null;
      document_content_type: string | null;
      owner_id: string;
      status: DemoBookingServiceStatus;
    }>(sql`
      select
        s.document_bucket,
        s.document_path,
        s.document_file_name,
        s.document_content_type,
        s.status,
        b.user_id::text as owner_id
      from bookings.demo_booking_services s
      join bookings.demo_trip_bookings b on b.id = s.booking_id
      where s.id = ${opts.serviceId}::uuid and s.booking_id = ${opts.bookingId}::uuid
    `);
    const row = rows[0];
    if (!row) throw AppException.notFound('Demo booking service not found');
    if (!opts.asStaff && row.owner_id !== opts.userId) {
      throw AppException.notFound('Demo booking service not found');
    }
    if (!opts.asStaff && row.status !== 'confirmed') {
      throw AppException.notFound('Booking document not found');
    }
    if (!row.document_bucket || !row.document_path || !row.document_file_name || !row.document_content_type) {
      throw AppException.notFound('Booking document not found');
    }
    const url = await this.requireStorage().createSignedDownloadUrl(
      row.document_path,
      BOOKING_DOCUMENT_URL_TTL_SECONDS,
      row.document_bucket,
    );
    return {
      url,
      expiresInSeconds: BOOKING_DOCUMENT_URL_TTL_SECONDS,
      fileName: row.document_file_name,
      contentType: row.document_content_type,
    };
  }

  async checkout(userId: string, draftId: string, quoteId: string): Promise<DemoTripBooking> {
    return this.requireDb().transaction(async (tx) => {
      const owned = await tx.execute(sql`
        select id from trips.trip_drafts
        where id = ${draftId}::uuid and user_id = ${userId}::uuid
          and deleted_at is null
        for update
      `);
      if (!owned[0]) throw AppException.notFound('Trip draft not found');

      const existing = await tx.execute<Omit<DemoTripBooking, 'services' | 'status'>>(sql`
        select ${bookingHeaderProjection}
        from bookings.demo_trip_bookings
        where user_id = ${userId}::uuid and draft_id = ${draftId}::uuid
          and quote_id = ${quoteId}::uuid
      `);
      if (existing[0]) return this.hydrate(existing[0], { tx });

      const booked = await tx.execute<Omit<DemoTripBooking, 'services' | 'status'>>(sql`
        insert into bookings.demo_trip_bookings (
          user_id, draft_id, quote_id, title, quote_json, constraints_json
        )
        select d.user_id, d.id, q.id, d.title,
          q.price_json || jsonb_build_object(
            'id', q.id, 'draftId', d.id,
            'createdAt', q.created_at, 'expiresAt', q.expires_at
          ),
          d.constraints_json
        from trips.trip_drafts d
        join trips.trip_draft_quotes q on q.draft_id = d.id
        where d.id = ${draftId}::uuid and d.user_id = ${userId}::uuid
          and d.deleted_at is null
          and q.id = ${quoteId}::uuid
          and q.draft_updated_at = d.updated_at
          and q.expires_at > statement_timestamp()
          and q.price_json ->> 'rateVersion' = ${ubudQuoteRateVersion}
          and q.price_json ->> 'source' = 'demo'
        returning ${bookingHeaderProjection}
      `);
      if (!booked[0]) throw AppException.conflict('Request a current quote before checkout');

      const quote = booked[0].quote as TripDraftQuote;
      const constraints = booked[0].constraints;
      const seeds = seedKindsFromSnapshot(quote, constraints);
      for (const seed of seeds) {
        await tx.execute(sql`
          insert into bookings.demo_booking_services (
            booking_id, kind, activity_slug, lodging_slug, status, details
          ) values (
            ${booked[0].id}::uuid,
            ${seed.kind},
            ${seed.activitySlug},
            ${seed.lodgingSlug},
            'pending',
            ${JSON.stringify(seed.details)}::jsonb
          )
          on conflict do nothing
        `);
      }

      return this.hydrate(booked[0], { tx });
    });
  }
}

export { demoBookingServiceKinds };
