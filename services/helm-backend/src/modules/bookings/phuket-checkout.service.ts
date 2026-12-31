import {
  previewThailandExpansion, priceThailandExpansionDemo, thailandExpansionRequest, THAILAND_EXPANSION_DEMO_KIND,
} from '../planner/domain/thailand-expansion-preview';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../common/errors/app.exception';
import type { AuthPrincipal } from '../../infrastructure/ports/auth.port';
import { DRIZZLE, type DrizzleClient } from '../../infrastructure/adapters/drizzle/drizzle.client';
import { APP_ENV, isPaymobProvider, type AppEnv } from '../../infrastructure/config/env';
import { CLOCK_PORT, type ClockPort } from '../../infrastructure/ports/clock.port';
import { PAYMENT_PORT, type PaymentIntent, type PaymentPort, type ProviderPaymentSnapshot } from '../../infrastructure/ports/payment.port';
import {
  extractPhuketPlannerDraftContent,
  PHUKET_PLANNER_REQUEST_KIND,
  type PhuketPlannerDraftContent,
} from '../planner/domain/planner-draft-content';
import { normalizePlannerRequest } from '../planner/domain/normalize';
import { filterExperienceCandidates, filterStayCandidates } from '../planner/domain/hard-filters';
import type { PlannerGenerateRequest } from '../planner/domain/types';
import { PlannerAssemblyService } from '../planner/application/planner-assembly.service';
import { buildThailandExpansionItinerary, type EstimatedSpendingAbroad } from '../planner/application/thailand-expansion-itinerary';
import { ThailandExpansionLiveService } from '../planner/application/thailand-expansion-live.service';
import { BaliStayMockService } from '../planner/application/bali-stay-mock.service';
import { ThailandComboQuoteValidator } from '../planner/application/thailand-combo-quote.validator';
import { BALI_STAY_MOCK_KIND, baliStayMockRequest, baliStayTripModeDays } from '../planner/domain/bali-stay-mock';
import { STAFF_ISSUED_STAY_QUOTE_KIND } from './domain/staff-stay-quote';
import { StaffStayQuotesService } from './staff-stay-quotes.service';
import type { LivePilotProviderEvidence } from '../planner/domain/quotes/compose-live-pilot-estimate';
import {
  publicEstimateSummary,
  PlannerDraftsService,
} from '../planner/application/planner-drafts.service';
import { PlannerRepository } from '../planner/infrastructure/planner.repository';
import { supersededThailandStay } from './thailand-stay-cancellation.service';
import { canCollectPlannerBalance, splitDepositBalance } from './domain/phuket-deposit';
import { DemoTripBookingsService } from './demo-trip-bookings.service';
import { thailandComboFlightLegs } from './domain/thailand-combo-flight-legs';

type CheckoutItinerary = Pick<PhuketPlannerDraftContent,
  'selectedCheckIn' | 'selectedCheckOut' | 'nights' | 'schedule' | 'limitations' | 'estimateSummary'> & {
  answers: Omit<PhuketPlannerDraftContent['answers'], 'destination'> & { destination: string; children?: number };
  estimatedSpendingAbroad?: EstimatedSpendingAbroad;
  tripMode?: Pick<NonNullable<Awaited<ReturnType<typeof buildThailandExpansionItinerary>>>, 'days' | 'flexibleDays'>;
  includedTerms?: string | null;
  includedTermsUnknown?: boolean;
  cancellationTerms?: string | null;
  cancellationTermsUnknown?: boolean;
};
type SampleService = {
  key: string;
  kind: 'stay' | 'flights' | 'domestic_flights' | 'transfers' | 'activity';
  label: string;
};

type OfferPayment = {
  mode: 'deposit' | 'full';
  currency: string;
  totalMinor: number;
  dueNowMinor: number;
  balanceMinor: number;
  balanceDueDate: string | null;
  mockPayment: boolean;
  syntheticPricing: boolean;
};

type OwnedDraft = {
  id: string;
  planVersion: number;
  estimateSnapshotId: string | null;
  constraints: Record<string, unknown>;
};

type DraftQuote = {
  draftId: string;
  planVersion: number;
  estimateSnapshotId: string | null;
  itinerary: CheckoutItinerary;
  estimateSummary: Record<string, unknown>;
  payment: OfferPayment;
  offerFingerprint: string;
  priceLines: Array<{ key: string; kind?: string; label: string; totalMinor: number | null; currency: string }>;
  sampleServices: SampleService[];
  quoteExpiresAt: string | null | undefined;
  requiresAcceptance: boolean;
  previousTotalMinor: number | undefined;
  tripStart: string;
  syntheticPricing: boolean;
  bookingKind: 'bali_stay_mock' | 'thailand_combo' | 'phuket_planner';
  expansionDemo: boolean;
  baliStayMock: boolean;
  staffIssuedStayQuote: boolean;
};

export type PhuketCheckoutOffer = {
  offerToken: string;
  expiresAt: string;
  draftId: string | null;
  planVersion: number;
  estimateSnapshotId: string | null;
  offerFingerprint: string;
  requiresAcceptance: boolean;
  previousTotalMinor?: number;
  tripStartDate: string;
  itinerary: CheckoutItinerary;
  estimateSummary: Record<string, unknown>;
  payment: OfferPayment;
  limitations: Array<{ code: string; message: string; field?: string }>;
  frozenPreview: Record<string, unknown>;
};

export type PhuketBookingPaymentView = {
  paymentStatus: 'awaiting_payment' | 'deposit_paid' | 'paid_in_full';
  fulfillmentStatus: 'awaiting_operations' | 'confirmed';
  currency: string;
  totalMinor: number;
  depositMinor: number;
  balanceMinor: number;
  amountPaidMinor: number;
  /** Succeeded refunds; amountPaidMinor still counts what was charged. */
  amountRefundedMinor: number;
  /** Refunds sent to the provider whose answer is not yet known. */
  refundPendingMinor: number;
  remainingMinor: number;
  balanceDueDate: string | null;
  canPayBalance: boolean;
  mockPayment: boolean;
  syntheticPricing: boolean;
};

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function fingerprintOffer(parts: unknown): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function todayIn(timeZone: string, now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

const PHUKET_TIME_ZONE = 'Asia/Bangkok';
const BALI_TIME_ZONE = 'Asia/Makassar';

function majorFromMinor(minor: number): string {
  return (minor / 100).toFixed(2);
}

@Injectable()
export class PhuketCheckoutService {
  constructor(
    @Optional() @Inject(DRIZZLE) private readonly db: DrizzleClient | null,
    @Inject(APP_ENV) private readonly env: AppEnv,
    @Inject(PlannerAssemblyService) private readonly assembly: PlannerAssemblyService,
    @Inject(PlannerRepository) private readonly plannerRepo: PlannerRepository,
    @Inject(PlannerDraftsService) private readonly drafts: PlannerDraftsService,
    @Inject(DemoTripBookingsService) private readonly demoBookings: DemoTripBookingsService,
    @Inject(PAYMENT_PORT) private readonly payments: PaymentPort,
    @Optional() @Inject(ThailandExpansionLiveService) private readonly thailandLive?: ThailandExpansionLiveService,
    @Optional() @Inject(BaliStayMockService) private readonly baliStay?: BaliStayMockService,
    @Optional() @Inject(ThailandComboQuoteValidator) private readonly comboQuotes?: ThailandComboQuoteValidator,
    @Optional() @Inject(StaffStayQuotesService) private readonly staffQuotes?: StaffStayQuotesService,
    @Optional() @Inject(CLOCK_PORT) private readonly clock?: ClockPort,
  ) {}

  /** Calendar date for payment schedules. Offer expiry stays on wall time because Postgres compares it with now(). */
  private checkoutToday(timeZone: string): string {
    return todayIn(timeZone, this.clock?.now() ?? new Date());
  }

  private requireBaliStayMock(): BaliStayMockService {
    if (!this.baliStay) throw AppException.notFound('Bali mock stay quote is disabled');
    this.baliStay.requireEnabled();
    return this.baliStay;
  }

  private requireStaffIssuedQuote(): StaffStayQuotesService {
    if (!this.staffQuotes) throw AppException.notFound('Staff-issued stay quotes are disabled');
    return this.staffQuotes;
  }

  private requireDb(): DrizzleClient {
    if (!this.db) throw AppException.validation('Database is not configured');
    return this.db;
  }

  private requireEnabled() {
    if (!this.env.PHUKET_BOOKING_CHECKOUT_ENABLED) {
      throw AppException.notFound('Phuket booking checkout is not enabled');
    }
    if (!this.env.PLANNER_DETERMINISTIC_ENABLED) {
      throw AppException.notFound('Phuket booking checkout is not enabled');
    }
  }

  private requireExpansionMockCheckout() {
    if (this.env.NODE_ENV !== 'test' || this.env.PAYMENT_PROVIDER !== 'mock' ||
        this.env.PLANNER_THAILAND_EXPANSION_MOCK_CHECKOUT_ENABLED !== 'true') {
      throw AppException.notFound('Thailand sample checkout is disabled');
    }
  }

  /**
   * Revalidate itinerary + pricing and mint a checkout offer bound to the exact quote.
   */
  async prepareOffer(
    principal: AuthPrincipal,
    input: {
      draftId?: string;
      previewToken?: string;
      expectedPlanVersion?: number;
      clientRequestKey: string;
      title?: string;
    },
  ): Promise<PhuketCheckoutOffer> {
    this.requireEnabled();

    let draftId = input.draftId ?? null;

    if (input.previewToken && !draftId) {
      const liveItinerary =
        this.env.PLANNER_LIVE_ITINERARY_ENABLED === 'true' &&
        this.env.HOTEL_LIVE_QUOTES_ENABLED === 'true';
      if (!this.env.PLANNER_PERSONALIZATION_ENABLED && !liveItinerary) {
        throw AppException.notFound('Phuket booking checkout is not enabled');
      }
      // Persist preview as a draft first so checkout shares draft freeze semantics.
      const saved = await this.drafts.saveFromPreview(principal, {
        previewToken: input.previewToken,
        clientRequestKey: `checkout-save:${input.clientRequestKey}`,
        title: input.title,
      });
      draftId = saved.draft.id;
    }

    if (!draftId) {
      throw AppException.validation('draftId or previewToken is required');
    }

    const row = await this.loadOwnedDraft(principal.userId, draftId);
    if (!row) throw AppException.notFound('Phuket planner draft not found');
    if (
      input.expectedPlanVersion != null &&
      Number(row.planVersion) !== input.expectedPlanVersion
    ) {
      throw AppException.conflict(
        'Plan version changed; accept the refreshed offer before payment',
      );
    }
    return this.storeOffer(principal.userId, row, await this.quoteDraft(principal, row));
  }

  private async loadOwnedDraft(userId: string, draftId: string): Promise<OwnedDraft | undefined> {
    const owned = await this.requireDb().execute<OwnedDraft>(sql`
      select
        id::text as id,
        plan_version as "planVersion",
        estimate_snapshot_id::text as "estimateSnapshotId",
        constraints_json as constraints
      from trips.trip_drafts
      where id = ${draftId}::uuid and user_id = ${userId}::uuid
        and deleted_at is null
        and (planner_source is not null
          or constraints_json->>'kind' in (${THAILAND_EXPANSION_DEMO_KIND}, ${BALI_STAY_MOCK_KIND}, ${STAFF_ISSUED_STAY_QUOTE_KIND}))
    `);
    return owned[0];
  }

  /** Prices a draft from its current sources; prepare and pay must agree on the result. */
  private async quoteDraft(principal: AuthPrincipal, row: OwnedDraft): Promise<DraftQuote> {
    const draftId = row.id;
    const planVersion = Number(row.planVersion);
    const estimateSnapshotId = row.estimateSnapshotId;
    let itinerary: CheckoutItinerary;
    let estimateSummary: Record<string, unknown>;
    let liveFingerprintParts: unknown;
    const plannerDraft = extractPhuketPlannerDraftContent(row.constraints);
    const expansionDemo = row.constraints.kind === THAILAND_EXPANSION_DEMO_KIND;
    const baliStayMock = row.constraints.kind === BALI_STAY_MOCK_KIND;
    const staffIssuedStayQuote = row.constraints.kind === STAFF_ISSUED_STAY_QUOTE_KIND;
    if (this.env.PAYMENT_PROVIDER === 'paymob_live' && !staffIssuedStayQuote) {
      throw AppException.notFound('Paymob live checkout is limited to the approved Theanna quote');
    }
    if (!plannerDraft && !expansionDemo && !baliStayMock && !staffIssuedStayQuote) {
      throw AppException.validation('Draft is not a Phuket planner draft');
    }
    const thailandCombo = expansionDemo || (!baliStayMock && !staffIssuedStayQuote && isThailandComboConstraints(row.constraints));
    const bookingKind = baliStayMock || staffIssuedStayQuote ? 'bali_stay_mock' : thailandCombo ? 'thailand_combo' : 'phuket_planner';
    const comboState = thailandCombo ? row.constraints.thailandCombo as { quoteExpiresAt?: string } | undefined : null;
    const liveThailandCombo = !expansionDemo && typeof comboState?.quoteExpiresAt === 'string';
    let sampleServices: SampleService[] = [];
    let requiresAcceptance = false;
    let previousTotalMinor: number | undefined;
    let priceLines: Array<{
      key: string;
      kind?: string;
      label: string;
      totalMinor: number | null;
      currency: string;
    }> = [];
    let quoteExpiresAt: string | null | undefined;
    let expansionLive = false;

    if (staffIssuedStayQuote) {
      const quotes = this.requireStaffIssuedQuote();
      const quote = await quotes.requireAcceptedQuoteForCheckout(principal.userId, draftId);
      const nights = Math.round((Date.parse(quote.checkOut) - Date.parse(quote.checkIn)) / 86_400_000);
      const live = this.env.PAYMENT_PROVIDER === 'paymob_live';
      const summary: CheckoutItinerary['estimateSummary'] = {
        currency: quote.currency, groupTotalMinor: quote.travelerTotalMinor, groupSubtotalMinor: quote.travelerTotalMinor,
        isComplete: true, hardBudgetEligible: false, hardBudgetFit: null, supplierConfirmationRequired: true,
        syntheticPricing: !live, missingCodes: [], inclusionNotes: [],
      };
      itinerary = {
        selectedCheckIn: quote.checkIn,
        selectedCheckOut: quote.checkOut,
        nights,
        answers: {
          destination: quote.destinationSlug, adults: quote.adults, children: quote.children,
          budgetInclusions: ['stays'],
        },
        estimateSummary: summary,
        schedule: [{
          dayNumber: 1, role: 'accommodation', label: quote.propertyName, placeId: quote.placeId,
          areaSlug: quote.destinationSlug, startLocal: '15:00', endLocal: '15:30', durationMinutes: 30,
        }],
        includedTerms: quote.includedTermsUnknown ? null : quote.includedTerms,
        includedTermsUnknown: quote.includedTermsUnknown,
        cancellationTerms: quote.cancellationTermsUnknown ? null : quote.cancellationTerms,
        cancellationTermsUnknown: quote.cancellationTermsUnknown,
        limitations: live ? [] : [{
          code: 'synthetic_test_pricing',
          message: this.env.PAYMENT_PROVIDER === 'paymob_sandbox'
            ? 'Staff-issued stay quote for sandbox testing. Payment stays pending until Paymob confirms it.'
            : 'MOCK staff-issued stay quote for testing only. Payment is simulated.',
        }],
      };
      estimateSummary = summary;
      priceLines = [{
        key: 'stay:staff-issued', kind: 'accommodation_night', label: live ? 'Accepted Theanna stay total' : 'MOCK staff-issued stay total',
        totalMinor: quote.travelerTotalMinor, currency: quote.currency,
      }];
      quoteExpiresAt = quote.expiresAt;
      liveFingerprintParts = {
        quoteId: quote.id, revision: quote.revision, totalMinor: quote.travelerTotalMinor, currency: quote.currency,
        checkIn: quote.checkIn, checkOut: quote.checkOut, adults: quote.adults, children: quote.children,
        includedTerms: quote.includedTerms, cancellationTerms: quote.cancellationTerms, expiresAt: quote.expiresAt,
      };
      sampleServices = [{
        key: 'staff-stay-' + quote.placeId, kind: 'stay', label: quote.propertyName + ' · ' + quote.destinationSlug,
      }];
    } else if (baliStayMock) {
      const bali = this.requireBaliStayMock();
      const parsed = baliStayMockRequest.safeParse(row.constraints.request);
      if (!parsed.success) throw AppException.validation('The Bali draft needs a valid mock stay request');
      const request = parsed.data;
      const quote = await bali.quote(request);
      if (!quote.packageTotal) {
        throw AppException.conflict('The Bali stay quote is incomplete: ' + quote.missing.join(', '));
      }
      if (!quote.packageTotal.checkoutAllowed) {
        throw AppException.conflict('Accept the hotel upgrade before checkout');
      }
      const currentTotal = quote.packageTotal.totalMinor;
      if (request.reviewedTotalMinor != null && request.reviewedTotalMinor !== currentTotal) {
        previousTotalMinor = request.reviewedTotalMinor;
        requiresAcceptance = true;
      }
      const hotel = quote.hotelOptions.find((option) => option.selected)!;
      const summary: CheckoutItinerary['estimateSummary'] = {
        currency: 'EGP', groupTotalMinor: currentTotal, groupSubtotalMinor: currentTotal, isComplete: true,
        hardBudgetEligible: false, hardBudgetFit: null, supplierConfirmationRequired: true,
        syntheticPricing: true, missingCodes: [], inclusionNotes: [],
      };
      itinerary = {
        selectedCheckIn: request.checkIn,
        selectedCheckOut: request.checkOut,
        nights: Math.round((Date.parse(request.checkOut) - Date.parse(request.checkIn)) / 86_400_000),
        answers: { destination: request.destination, adults: request.adults, budgetInclusions: ['stays', 'transfers'] },
        estimateSummary: summary,
        schedule: [{
          dayNumber: 1, role: 'accommodation', label: hotel.name, placeId: hotel.placeId,
          accommodationUnitId: hotel.unitId, areaSlug: hotel.areaSlug ?? request.destination,
          startLocal: '15:00', endLocal: '15:30', durationMinutes: 30,
        }],
        tripMode: { days: baliStayTripModeDays(request, hotel.areaSlug ?? request.destination), flexibleDays: [] },
        limitations: [{ code: 'synthetic_test_pricing', message: 'Mock Bali supplier quote for testing only. Payment is simulated.' }],
      };
      estimateSummary = summary;
      priceLines = quote.lines;
      liveFingerprintParts = {
        request,
        lines: quote.lines.map(({ key, totalMinor, reference }) => ({ key, totalMinor, reference })),
      };
      sampleServices = [
        { key: 'bali-stay-' + hotel.unitId, kind: 'stay', label: hotel.name + ' · ' + (hotel.areaSlug ?? request.destination) },
        ...quote.lines
          .filter((line) => line.kind === 'transport')
          .map((line) => ({ key: 'bali-' + line.key.replace(/:/g, '-'), kind: 'transfers' as const, label: line.label })),
      ];
    } else if (expansionDemo) {
      this.requireExpansionMockCheckout();
      const parsed = thailandExpansionRequest.safeParse(row.constraints.request);
      if (!parsed.success || !parsed.data.mockPricing) {
        throw AppException.validation('The sample draft needs a valid mock itinerary');
      }
      const request = parsed.data;
      expansionLive = request.segments.length === 3 && this.env.PLANNER_THAILAND_EXPANSION_LIVE_QUOTES_ENABLED === 'true';
      if ((expansionLive && !this.thailandLive) || (!expansionLive && request.liveQuoteId)) {
        throw AppException.conflict('Live Thailand checkout is unavailable');
      }
      const live = expansionLive ? await this.thailandLive!.checkoutSnapshot(principal.userId, request) : undefined;
      const priced = live ?? await (async () => {
        const plan = previewThailandExpansion(request, await this.plannerRepo.listThailandStagedTransferEstimates());
        const phuket = plan.stays.find(({ city }) => city === 'phuket');
        const tourPrices = parsed.data.mockPricing!.rankedActivities && phuket
          ? await this.plannerRepo.listRankedThailandTourPrices(phuket.checkIn, phuket.checkOut) : undefined;
        return priceThailandExpansionDemo(plan, request.adults, parsed.data.mockPricing!, tourPrices);
      })();
      const mock = 'packageTotal' in priced ? priced : null;
      if (mock && !mock.packageTotal.checkoutAllowed) {
        if (!mock.selectionComplete) throw AppException.conflict('Review the selected activities and their current prices');
        throw AppException.conflict(mock.rankedActivities && !mock.hasTopTierActivity
          ? 'The recommended trip needs a top-tier activity within budget'
          : 'The sample trip exceeds the saved budget or accepted hotel upgrade limit');
      }
      const currentTotal = live?.totalMinor ?? mock!.packageTotal.totalMinor;
      if (request.reviewedTotalMinor != null && request.reviewedTotalMinor !== currentTotal) {
        previousTotalMinor = request.reviewedTotalMinor;
        requiresAcceptance = true;
      }
      const finalStay = priced.stays.at(-1)!;
      const tripModeRequest = { ...request, itinerary: request.itinerary ?? { pace: 'balanced' as const, interests: [] } };
      const plannedDays = live ? live.itinerary :
        await buildThailandExpansionItinerary(mock!, tripModeRequest, this.plannerRepo, this.env, false);
      const summary: CheckoutItinerary['estimateSummary'] = {
        currency: 'EGP', groupTotalMinor: currentTotal,
        groupSubtotalMinor: currentTotal, isComplete: true,
        hardBudgetEligible: expansionLive, hardBudgetFit: expansionLive ? true : null, supplierConfirmationRequired: true,
        syntheticPricing: !expansionLive, missingCodes: [], inclusionNotes: [],
      };
      const inclusions = ['stays', 'flights', 'transfers', ...(priced.activities.length ? ['activities'] : [])];
      itinerary = {
        selectedCheckIn: request.checkIn, selectedCheckOut: finalStay.checkOut,
        nights: priced.stays.reduce((sum, stay) => sum + stay.nights, 0),
        answers: { destination: 'phuket', adults: request.adults, budgetInclusions: inclusions },
        estimateSummary: summary,
        estimatedSpendingAbroad: plannedDays?.estimatedSpendingAbroad,
        tripMode: plannedDays && { days: plannedDays.days, flexibleDays: plannedDays.flexibleDays },
        schedule: plannedDays?.days.flatMap(({ dayNumber, city, stops }) =>
          stops.map(({ gateAdmissionMinor, ...block }) => ({ ...block, dayNumber, areaSlug: city,
            label: gateAdmissionMinor == null ? block.label : block.label + ' (pay at the gate)',
          }))) ?? mock?.days.map((day, index) => ({
          dayNumber: index + 1, role: day.experience ? 'experience' : 'rest',
          label: day.experience ?? 'Sample itinerary · ' + day.city, areaSlug: day.city,
          startLocal: '10:00', endLocal: '11:00', durationMinutes: 60,
        })) ?? [],
        limitations: [{ code: expansionLive ? 'mock_payment' : 'synthetic_test_pricing',
          message: expansionLive ? 'Live supplier prices. Payment is simulated.' : 'Sample rates and supplier confirmations for testing only.' }],
      };
      estimateSummary = summary;
      priceLines = priced.lines;
      quoteExpiresAt = live?.expiresAt;
      liveFingerprintParts = live ? { liveQuoteId: request.liveQuoteId, expiresAt: live.expiresAt } : request;
      sampleServices = [
        ...priced.stays.map(({ city, hotelName }) => ({
          key: 'sample-stay-' + city, kind: 'stay' as const, label: (hotelName ?? 'Sample stay') + ' · ' + city,
        })),
        ...priced.international.map(({ from, to }, i) => ({ key: 'sample-international-' + i, kind: 'flights' as const, label: 'Flight · ' + from + ' → ' + to })),
        ...priced.legs.map((leg, i) => ({
          key: 'sample-intercity-' + i,
          kind: leg.mode === 'domestic_flight' ? 'domestic_flights' as const : 'transfers' as const,
          label: leg.mode.replace(/_/g, ' ') + ' · ' + leg.from + ' → ' + leg.to,
        })),
        ...priced.airportTransfers.map((transfer, i) => ({
          key: 'sample-airport-transfer-' + i, kind: 'transfers' as const,
          label: 'Airport transfer · ' + transfer.city + ' · ' + transfer.direction,
        })),
        ...priced.activities.map((item) => ({ key: item.id, kind: 'activity' as const, label: item.name })),
      ];
    } else if (thailandCombo && plannerDraft) {
      estimateSummary = (plannerDraft.estimateSummary ?? {}) as Record<string, unknown>;
      // Staged live combo offers are valid only for the observed quote window.
      if (liveThailandCombo) {
        if (!this.comboQuotes) throw AppException.conflict('Live Thailand trip checks are not configured');
        const [snap] = estimateSnapshotId ? await this.requireDb().execute<{ evidence: unknown }>(sql`
          select selected_inventory->'comboQuoteEvidence' as evidence
          from pricing.estimate_snapshots
          where id = ${estimateSnapshotId}::uuid
        `) : [];
        await this.comboQuotes.assertCurrent(snap?.evidence, undefined, {
          currency: String(estimateSummary.currency), totalMinor: Number(estimateSummary.groupTotalMinor),
        });
      }
      itinerary = plannerDraft;
      liveFingerprintParts = {
        kind: 'thailand_combo_v1',
        estimateSnapshotId,
        groupTotalMinor: estimateSummary.groupTotalMinor ?? null,
        quoteExpiresAt: comboState?.quoteExpiresAt ?? null,
      };
      priceLines = Array.isArray(estimateSummary.lineItems)
        ? (estimateSummary.lineItems as typeof priceLines)
        : [];
      quoteExpiresAt = comboState?.quoteExpiresAt ?? null;
    } else if (plannerDraft) {
      const revalidated = await this.revalidateDraft(plannerDraft, estimateSnapshotId);
      itinerary = {
        ...plannerDraft,
        estimateSummary: revalidated.estimateSummary as PhuketPlannerDraftContent['estimateSummary'],
      };
      estimateSummary = revalidated.estimateSummary;
      liveFingerprintParts = revalidated.fingerprintParts;
      requiresAcceptance = revalidated.drift;
      priceLines = revalidated.assembled.estimate!.lineItems.map(
        ({ key, kind, label, totalMinor, currency }) => ({ key, kind, label, totalMinor, currency }),
      );
      quoteExpiresAt = revalidated.assembled.estimate!.quoteExpiresAt;
    } else {
      throw AppException.validation('Draft itinerary is missing');
    }

    const totalMinor = Number(estimateSummary.groupTotalMinor);
    if (!Number.isInteger(totalMinor) || totalMinor < 1 || estimateSummary.isComplete !== true) {
      throw AppException.conflict(
        'Trip estimate is incomplete; resolve missing costs before checkout',
      );
    }
    const quoteCurrency = String(estimateSummary.currency);
    if (quoteCurrency !== 'EGP') {
      throw AppException.conflict('Phuket checkout requires a complete quote in EGP');
    }

    const tripStart = itinerary.selectedCheckIn;
    const checkoutDate = this.checkoutToday(baliStayMock || staffIssuedStayQuote ? BALI_TIME_ZONE : PHUKET_TIME_ZONE);
    if (tripStart < checkoutDate) {
      throw AppException.conflict('The selected trip start has passed. Choose new dates before checkout');
    }
    const split = staffIssuedStayQuote
      ? {
          totalMinor,
          depositMinor: totalMinor,
          balanceMinor: 0,
          collectFullUpfront: true,
          balanceDueDate: null,
        }
      : splitDepositBalance({
          totalMinor,
          tripStartYmd: tripStart,
          checkoutYmd: checkoutDate,
        });
    const syntheticPricing =
      estimateSummary.syntheticPricing === true || (thailandCombo && !liveThailandCombo && !expansionLive);
    const payment: OfferPayment = {
      mode: split.collectFullUpfront ? 'full' : 'deposit',
      currency: 'EGP',
      totalMinor: split.totalMinor,
      dueNowMinor: split.depositMinor,
      balanceMinor: split.balanceMinor,
      balanceDueDate: split.balanceDueDate,
      mockPayment: this.env.PAYMENT_PROVIDER === 'mock',
      syntheticPricing,
    };

    const offerFingerprint = fingerprintOffer({
      draftId,
      planVersion,
      estimateSnapshotId,
      liveFingerprintParts,
      payment,
      bookingKind,
    });
    return {
      draftId, planVersion, estimateSnapshotId, itinerary, estimateSummary, payment, offerFingerprint,
      priceLines, sampleServices, quoteExpiresAt, requiresAcceptance, previousTotalMinor, tripStart,
      syntheticPricing, bookingKind, expansionDemo, baliStayMock, staffIssuedStayQuote,
    };
  }

  private async storeOffer(userId: string, row: OwnedDraft, quote: DraftQuote): Promise<PhuketCheckoutOffer> {
    const db = this.requireDb();
    const {
      draftId, planVersion, estimateSnapshotId, itinerary, estimateSummary, payment, offerFingerprint,
      priceLines, sampleServices, quoteExpiresAt, requiresAcceptance, previousTotalMinor, tripStart,
      syntheticPricing, bookingKind, expansionDemo, baliStayMock, staffIssuedStayQuote,
    } = quote;
    const offerToken = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
    const now = Date.now();
    const expiryMs = Math.min(
      now + this.env.PLANNER_PREVIEW_TTL_SECONDS * 1000,
      quoteExpiresAt == null ? Infinity : Date.parse(quoteExpiresAt),
    );
    if (!Number.isFinite(expiryMs) || expiryMs <= now) {
      throw AppException.conflict('Live prices expired. Prepare a new checkout offer');
    }
    const expiresAt = new Date(expiryMs).toISOString();
    const frozenPreview = {
      kind: PHUKET_PLANNER_REQUEST_KIND,
      version: 1,
      planVersion,
      draftId,
      estimateSnapshotId,
      itinerary,
      inclusions: itinerary.answers.budgetInclusions ?? ['stays', 'activities'],
      missingCosts: itinerary.estimateSummary.missingCodes ?? [],
      supplierConfirmationRequired:
        itinerary.estimateSummary.supplierConfirmationRequired,
      limitations: itinerary.limitations,
      ...(expansionDemo ? { sampleServices, expansionDemo: true, sampleRequest: row.constraints.request } : {}),
      ...(baliStayMock ? { sampleServices, baliStayMock: true, sampleRequest: row.constraints.request } : {}),
      ...(staffIssuedStayQuote ? {
        sampleServices, staffIssuedStayQuote: true, sampleRequest: row.constraints.request,
      } : {}),
      priceLines,
      payment,
      syntheticPricing,
      mockPayment: this.env.PAYMENT_PROVIDER === 'mock',
      bookingKind,
    };

    await db.execute(sql`
      insert into bookings.checkout_offers (
        token_hash, user_id, draft_id, plan_version, estimate_snapshot_id,
        offer_fingerprint, payload_json, status, expires_at
      ) values (
        ${hashToken(offerToken)},
        ${userId}::uuid,
        ${draftId}::uuid,
        ${planVersion},
        ${estimateSnapshotId}::uuid,
        ${offerFingerprint},
        ${JSON.stringify({
          itinerary,
          estimateSummary,
          payment,
          frozenPreview,
          requiresAcceptance,
        })}::jsonb,
        'open',
        ${expiresAt}::timestamptz
      )
    `);

    return {
      offerToken,
      expiresAt,
      draftId,
      planVersion,
      estimateSnapshotId,
      offerFingerprint,
      requiresAcceptance,
      previousTotalMinor,
      tripStartDate: tripStart,
      itinerary,
      estimateSummary,
      payment,
      limitations: itinerary.limitations,
      frozenPreview,
    };
  }

  /** Reprices the offer's draft so a supplier change after prepare cannot be charged at the old total. */
  private async rejectStaleOffer(
    principal: AuthPrincipal,
    input: { offerToken: string; offerFingerprint: string },
  ) {
    const offers = await this.requireDb().execute<{
      draftId: string;
      planVersion: number;
      offerFingerprint: string;
      totalMinor: number;
    }>(sql`
      select draft_id::text as "draftId", plan_version as "planVersion",
        offer_fingerprint as "offerFingerprint",
        (payload_json #>> '{payment,totalMinor}')::bigint as "totalMinor"
      from bookings.checkout_offers
      where token_hash = ${hashToken(input.offerToken)}
        and user_id = ${principal.userId}::uuid
        and status = 'open' and expires_at > now()
    `);
    const offer = offers[0];
    if (!offer || offer.offerFingerprint !== input.offerFingerprint) return;
    const row = await this.loadOwnedDraft(principal.userId, offer.draftId);
    if (!row || Number(row.planVersion) !== Number(offer.planVersion)) return;
    const current = await this.quoteDraft(principal, row);
    if (current.payment.totalMinor !== Number(offer.totalMinor)) {
      throw AppException.conflict('Supplier prices changed; review and accept the updated total before payment');
    }
    if (current.offerFingerprint !== offer.offerFingerprint) {
      throw AppException.conflict('Offer terms changed; prepare a fresh checkout offer before payment');
    }
  }

  async payOffer(
    principal: AuthPrincipal,
    input: {
      offerToken: string;
      offerFingerprint: string;
      clientRequestKey: string;
      simulateFailure?: boolean;
      acknowledgeLivePayment?: boolean;
    },
  ) {
    this.requireEnabled();
    if (this.env.PAYMENT_PROVIDER === 'paymob_live' &&
        (input.acknowledgeLivePayment !== true || input.simulateFailure === true)) {
      throw AppException.conflict('Review the live payment terms before opening Paymob checkout');
    }
    const db = this.requireDb();
    await this.rejectStaleOffer(principal, input);

    const result = await db.transaction(async (tx) => {
      const offers = await tx.execute<{
        id: string;
        draftId: string;
        planVersion: number;
        estimateSnapshotId: string | null;
        offerFingerprint: string;
        payload: Record<string, unknown>;
        status: string;
        expiresAt: string;
        acceptedBookingId: string | null;
      }>(sql`
        select
          id::text as id,
          draft_id::text as "draftId",
          plan_version as "planVersion",
          estimate_snapshot_id::text as "estimateSnapshotId",
          offer_fingerprint as "offerFingerprint",
          payload_json as payload,
          status,
          to_char(expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "expiresAt",
          accepted_booking_id::text as "acceptedBookingId"
        from bookings.checkout_offers
        where token_hash = ${hashToken(input.offerToken)}
          and user_id = ${principal.userId}::uuid
        for update
      `);
      const offer = offers[0];
      if (!offer) throw AppException.notFound('Checkout offer not found');
      const frozenPreview = offer.payload.frozenPreview as Record<string, unknown>;
      if (frozenPreview.expansionDemo === true) this.requireExpansionMockCheckout();
      const baliStayMock = frozenPreview.baliStayMock === true;
      const staffIssuedStayQuote = frozenPreview.staffIssuedStayQuote === true;
      if (baliStayMock) this.requireBaliStayMock();
      const staffQuotes = staffIssuedStayQuote ? this.requireStaffIssuedQuote() : null;
      const scopedQuote = staffQuotes?.isTheannaScoped()
        ? await staffQuotes.requireAcceptedQuoteForCheckout(principal.userId, offer.draftId, tx)
        : null;
      if (!scopedQuote) staffQuotes?.requireEnabled();
      if (this.hostedPaymob() && !staffIssuedStayQuote) {
        throw AppException.notFound('Paymob checkout is limited to approved stay quotes');
      }
      if (offer.offerFingerprint !== input.offerFingerprint) {
        throw AppException.conflict('Offer changed; review and accept the updated totals before payment');
      }
      const payment = (offer.payload.payment as OfferPayment);
      if (scopedQuote && (payment.mode !== 'full' || payment.currency !== scopedQuote.currency ||
          payment.dueNowMinor !== scopedQuote.travelerTotalMinor || payment.totalMinor !== scopedQuote.travelerTotalMinor ||
          payment.balanceMinor !== 0 || (this.env.PAYMENT_PROVIDER === 'paymob_live' && payment.syntheticPricing !== false))) {
        throw AppException.conflict('The accepted Theanna total changed; prepare a fresh checkout offer');
      }
      if (offer.status === 'accepted' && offer.acceptedBookingId) {
        if (this.env.PAYMENT_PROVIDER === 'paymob_live') {
          const [settled] = await tx.execute(sql`
            select 1 from bookings.payment_intents where booking_id = ${offer.acceptedBookingId}::uuid
              and provider = 'paymob_live' and status = 'succeeded' and not mock
          `);
          if (!settled) throw AppException.conflict('This checkout was settled in a different payment mode');
        }
        return {
          bookingId: offer.acceptedBookingId,
          paymentAttempt: {
            status: 'succeeded' as const,
            reused: true,
            amountMinor: (offer.payload.payment as OfferPayment).dueNowMinor,
          },
        };
      }
      if (offer.status !== 'open') {
        throw AppException.conflict('Checkout offer is no longer available');
      }
      if (Date.parse(offer.expiresAt) <= Date.now()) {
        throw AppException.conflict('Checkout offer expired; prepare a new offer');
      }
      const currentDraft = await tx.execute<{ constraints: Record<string, unknown> }>(sql`
        select constraints_json as constraints from trips.trip_drafts
        where id = ${offer.draftId}::uuid and user_id = ${principal.userId}::uuid
          and plan_version = ${offer.planVersion} and deleted_at is null
        for update
      `);
      const sampleKind = frozenPreview.expansionDemo === true ? THAILAND_EXPANSION_DEMO_KIND
        : baliStayMock ? BALI_STAY_MOCK_KIND
        : staffIssuedStayQuote ? STAFF_ISSUED_STAY_QUOTE_KIND : null;
      if (!currentDraft[0] || (sampleKind != null &&
          (currentDraft[0].constraints.kind !== sampleKind ||
           !isDeepStrictEqual(currentDraft[0].constraints.request, frozenPreview.sampleRequest)))) {
        throw AppException.conflict('Draft changed; prepare a fresh offer');
      }
      if (staffQuotes && !scopedQuote) {
        await staffQuotes.requireAcceptedQuoteForCheckout(principal.userId, offer.draftId);
      }

      const payload = offer.payload;
      const tripStart = (frozenPreview.itinerary as PhuketPlannerDraftContent).selectedCheckIn;
      const checkoutDate = this.checkoutToday(baliStayMock || staffIssuedStayQuote ? BALI_TIME_ZONE : PHUKET_TIME_ZONE);
      if (tripStart < checkoutDate ||
          (payment.balanceDueDate != null && checkoutDate >= payment.balanceDueDate)) {
        throw AppException.conflict('The payment schedule changed. Prepare a fresh checkout offer');
      }

      // Idempotent booking for this draft + snapshot (quote_id).
      const quoteId = sampleKind != null ? offer.draftId : offer.estimateSnapshotId ?? offer.id;
      const existing = await tx.execute<{ id: string; fingerprint: string }>(sql`
        select id::text as id, offer_fingerprint as fingerprint from bookings.demo_trip_bookings
        where user_id = ${principal.userId}::uuid
          and draft_id = ${offer.draftId}::uuid
          and quote_id = ${quoteId}::uuid
      `);
      let bookingId = existing[0]?.id;
      if (existing[0] && existing[0].fingerprint !== offer.offerFingerprint) {
        throw AppException.conflict('Booking terms changed; refresh the draft before checkout');
      }
      if (!bookingId) {
        const titleRows = await tx.execute<{ title: string | null }>(sql`
          select title from trips.trip_drafts where id = ${offer.draftId}::uuid
        `);
        const inserted = await tx.execute<{ id: string }>(sql`
          insert into bookings.demo_trip_bookings (
            user_id, draft_id, quote_id, title, quote_json, constraints_json,
            booking_kind, payment_status, currency, total_minor, deposit_minor,
            balance_minor, amount_paid_minor, balance_due_date, plan_version,
            estimate_snapshot_id, offer_fingerprint, synthetic_pricing, mock_payment
          ) values (
            ${principal.userId}::uuid,
            ${offer.draftId}::uuid,
            ${quoteId}::uuid,
            ${titleRows[0]?.title ?? 'Phuket trip'},
            ${JSON.stringify({
              source: (frozenPreview.bookingKind as string | undefined) ?? 'phuket_planner',
              rateVersion: 'phuket-checkout-v1',
              currency: payment.currency,
              totalMinor: payment.totalMinor,
              depositMinor: payment.dueNowMinor,
              balanceMinor: payment.balanceMinor,
              mockPayment: this.env.PAYMENT_PROVIDER === 'mock',
              syntheticPricing: payment.syntheticPricing,
              lineItems: frozenPreview.priceLines ?? [],
            })}::jsonb,
            ${JSON.stringify({
              ...frozenPreview,
              frozenAt: new Date().toISOString(),
            })}::jsonb,
            ${(frozenPreview.bookingKind as string | undefined) ?? 'phuket_planner'},
            'awaiting_payment',
            ${payment.currency},
            ${payment.totalMinor},
            ${payment.dueNowMinor},
            ${payment.balanceMinor},
            0,
            ${payment.balanceDueDate},
            ${offer.planVersion},
            ${offer.estimateSnapshotId}::uuid,
            ${offer.offerFingerprint},
            ${payment.syntheticPricing},
            ${this.env.PAYMENT_PROVIDER === 'mock'}
          )
          on conflict (quote_id) do nothing
          returning id::text as id
        `);
        bookingId = inserted[0]?.id;
        if (!bookingId) {
          const raced = await tx.execute<{ id: string }>(sql`
            select id::text as id from bookings.demo_trip_bookings
            where quote_id = ${quoteId}::uuid
          `);
          bookingId = raced[0]?.id;
        }
        if (!bookingId) throw AppException.conflict('Could not create booking');

        await this.seedPhuketServices(tx, bookingId, frozenPreview);
      }

      if (this.hostedPaymob()) {
        if (payment.mode !== 'full' || payment.currency !== 'EGP') {
          throw AppException.conflict('Paymob collects the full accepted total only');
        }
        const hosted = await this.reservePaymobCheckout(tx, bookingId, principal.userId,
          payment.dueNowMinor, input.clientRequestKey, offer.expiresAt);
        if (hosted.kind === 'existing' && hosted.attempt.status === 'succeeded') {
          await tx.execute(sql`update bookings.checkout_offers
            set status = 'accepted', accepted_booking_id = ${bookingId}::uuid, accepted_at = clock_timestamp()
            where id = ${offer.id}::uuid`);
        }
        return { bookingId, hosted };
      }

      const payResult = await this.recordPayment(tx, {
        bookingId,
        userId: principal.userId,
        purpose: payment.mode === 'full' ? 'full' : 'deposit',
        amountMinor: payment.dueNowMinor,
        currency: payment.currency,
        clientRequestKey: input.clientRequestKey,
        simulateFailure: input.simulateFailure === true,
      });

      if (payResult.status === 'succeeded') {
        await tx.execute(sql`
          update bookings.checkout_offers
          set status = 'accepted',
              accepted_booking_id = ${bookingId}::uuid,
              accepted_at = clock_timestamp()
          where id = ${offer.id}::uuid
        `);
        if (staffIssuedStayQuote) {
          await this.requireStaffIssuedQuote().markPaid(tx, offer.draftId);
        }
      }

      return { bookingId, paymentAttempt: payResult };
    });
    const paymentAttempt = result.hosted
      ? (result.hosted.kind === 'new' ? await this.openPaymobCheckout(db, result.hosted.session) : result.hosted.attempt)
      : result.paymentAttempt;
    const retryingHostedCheckout = result.hosted?.kind === 'existing' && paymentAttempt.status === 'pending';
    if (retryingHostedCheckout) await this.refreshPendingPaymobPayment(principal.userId, result.bookingId);
    const view = await this.getBookingPaymentView(principal.userId, result.bookingId);
    if (retryingHostedCheckout) {
      if (view.paymentStatus === 'paid_in_full') {
        return { ...view, paymentAttempt: { status: 'succeeded' as const, reused: true, amountMinor: paymentAttempt.amountMinor } };
      }
      if (!('checkoutUrl' in paymentAttempt) || !paymentAttempt.checkoutUrl) {
        throw AppException.conflict('Paymob checkout is awaiting reconciliation');
      }
    }
    return { ...view, paymentAttempt };
  }

  async payBalance(
    principal: AuthPrincipal,
    bookingId: string,
    input: { clientRequestKey: string; simulateFailure?: boolean },
  ) {
    this.requireEnabled();
    const db = this.requireDb();
    const result = await db.transaction(async (tx) => {
      const owned = await tx.execute<{ expansion: boolean; bookingKind: string; staffIssued: boolean }>(sql`
        select coalesce(constraints_json->>'expansionDemo' = 'true', false) as expansion,
          booking_kind as "bookingKind",
          coalesce(constraints_json->>'staffIssuedStayQuote' = 'true', false) as "staffIssued"
        from bookings.demo_trip_bookings
        where id = ${bookingId}::uuid and user_id = ${principal.userId}::uuid
        for update
      `);
      if (!owned[0]) throw AppException.notFound('Booking not found');
      if (this.hostedPaymob()) {
        throw AppException.notFound('Paymob checkout does not collect a balance');
      }
      if (owned[0].expansion) this.requireExpansionMockCheckout();
      if (owned[0].staffIssued) this.requireStaffIssuedQuote().requireEnabled();
      else if (owned[0].bookingKind === 'bali_stay_mock') this.requireBaliStayMock();
      const [paid] = await tx.execute<{ amount: number }>(sql`
        select amount_minor::int as amount from bookings.payment_intents
        where booking_id = ${bookingId}::uuid and purpose = 'balance'
          and status = 'succeeded' and client_request_key = ${input.clientRequestKey}
      `);
      if (paid) return {
        bookingId, paymentAttempt: { status: 'succeeded' as const, reused: true, amountMinor: paid.amount },
      };
      const view = await this.loadPaymentLedger(principal.userId, bookingId, tx);
      if (view.amountRefundedMinor > 0 || view.refundPendingMinor > 0) {
        throw AppException.conflict('This booking has a refund, so its earlier balance is no longer due. HELM will contact you.');
      }
      if (!view.canPayBalance) {
        throw AppException.conflict(
          'Balance payment is available only after Operations confirms the booking and a deposit remains due',
        );
      }
      const payResult = await this.recordPayment(tx, {
        bookingId,
        userId: principal.userId,
        purpose: 'balance',
        amountMinor: view.remainingMinor,
        currency: view.currency,
        clientRequestKey: input.clientRequestKey,
        simulateFailure: input.simulateFailure === true,
      });
      return { bookingId, paymentAttempt: payResult };
    });
    const view = await this.getBookingPaymentView(principal.userId, result.bookingId);
    return { ...view, paymentAttempt: result.paymentAttempt };
  }

  async getBookingPaymentView(userId: string, bookingId: string) {
    await this.refreshPendingPaymobPayment(userId, bookingId);
    const ledger = await this.loadPaymentLedger(userId, bookingId);
    const booking = await this.demoBookings.getForOwner(userId, bookingId);
    return { ...ledger, booking };
  }

  private async loadPaymentLedger(
    userId: string,
    bookingId: string,
    tx?: Pick<DrizzleClient, 'execute'>,
  ): Promise<PhuketBookingPaymentView & { bookingId: string }> {
    const db = tx ?? this.requireDb();
    const rows = await db.execute<{
      paymentStatus: PhuketBookingPaymentView['paymentStatus'];
      currency: string;
      totalMinor: number;
      depositMinor: number;
      balanceMinor: number;
      amountPaidMinor: number;
      amountRefundedMinor: number;
      refundPendingMinor: number;
      balanceDueDate: string | null;
      syntheticPricing: boolean;
      mockPayment: boolean;
      bookingKind: string;
      ownerId: string;
    }>(sql`
      select
        payment_status as "paymentStatus",
        currency,
        total_minor::int as "totalMinor",
        deposit_minor::int as "depositMinor",
        balance_minor::int as "balanceMinor",
        amount_paid_minor::int as "amountPaidMinor",
        amount_refunded_minor::int as "amountRefundedMinor",
        (select coalesce(sum(r.amount_minor), 0) from bookings.payment_refunds r
          where r.booking_id = demo_trip_bookings.id and r.status = 'requested')::int as "refundPendingMinor",
        balance_due_date::text as "balanceDueDate",
        synthetic_pricing as "syntheticPricing",
        mock_payment as "mockPayment",
        booking_kind as "bookingKind",
        user_id::text as "ownerId"
      from bookings.demo_trip_bookings
      where id = ${bookingId}::uuid
    `);
    const row = rows[0];
    if (!row || row.ownerId !== userId) throw AppException.notFound('Booking not found');

    const services = await db.execute<{ status: string }>(sql`
      select status from bookings.demo_booking_services
      where booking_id = ${bookingId}::uuid and not ${supersededThailandStay}
    `);
    const fulfillmentStatus =
      services.length > 0 && services.every((s) => s.status === 'confirmed')
        ? 'confirmed'
        : 'awaiting_operations';
    const remainingMinor = Math.max(0, row.totalMinor - row.amountPaidMinor);
    const canPayBalance = canCollectPlannerBalance({
      ...row,
      allServicesConfirmed: fulfillmentStatus === 'confirmed',
    });
    return {
      bookingId,
      paymentStatus: row.paymentStatus,
      fulfillmentStatus,
      currency: row.currency,
      totalMinor: row.totalMinor,
      depositMinor: row.depositMinor,
      balanceMinor: row.balanceMinor,
      amountPaidMinor: row.amountPaidMinor,
      amountRefundedMinor: row.amountRefundedMinor,
      refundPendingMinor: row.refundPendingMinor,
      remainingMinor,
      balanceDueDate: row.balanceDueDate,
      canPayBalance,
      mockPayment: row.mockPayment,
      syntheticPricing: row.syntheticPricing,
    };
  }

  private hostedPaymob(): boolean {
    return isPaymobProvider(this.env.PAYMENT_PROVIDER);
  }

  private async loadPaymobBilling(tx: Pick<DrizzleClient, 'execute'>, userId: string) {
    const [row] = await tx.execute<{
      email: string | null; phone: string | null; firstName: string | null; lastName: string | null;
    }>(sql`
      select a.primary_email as email,
             coalesce(p.phone_e164, a.primary_phone) as phone,
             p.first_name as "firstName",
             p.last_name as "lastName"
      from identity.user_accounts a
      left join identity.customer_profiles p on p.user_id = a.id
      where a.id = ${userId}::uuid
    `);
    if (!row?.email || !row.phone || !row.firstName || !row.lastName) {
      throw AppException.conflict('Paymob checkout needs the traveler name, email, and phone number');
    }
    return { email: row.email, phoneNumber: row.phone, firstName: row.firstName, lastName: row.lastName };
  }

  async refreshPendingPaymobPayment(userId: string, bookingId: string) {
    if (!this.hostedPaymob() || !this.payments.lookupPayment) return;
    const db = this.requireDb();
    const [owned] = await db.execute<{ id: string }>(sql`
      select id::text as id from bookings.demo_trip_bookings
      where id = ${bookingId}::uuid and user_id = ${userId}::uuid
    `);
    if (!owned) throw AppException.notFound('Booking not found');
    const intents = await db.execute<{
      merchantReference: string | null; providerOrderId: string | null; status: string;
    }>(sql`
      select merchant_reference as "merchantReference", nullif(provider_session_id, merchant_reference) as "providerOrderId", status
      from bookings.payment_intents
      where booking_id = ${bookingId}::uuid and provider = ${this.env.PAYMENT_PROVIDER}
        and status in ('created', 'failed')
      order by created_at desc
    `);
    for (const intent of intents) {
      if (!intent.merchantReference) continue;
      const snapshot = await this.payments.lookupPayment({
        merchantReference: intent.merchantReference,
        providerOrderId: intent.providerOrderId,
      });
      if (snapshot) await this.applyVerifiedPayment(snapshot);
    }
  }

  async applyProcessedCallback(body: unknown, hmac: string) {
    if (!this.hostedPaymob() || !this.payments.verifyProcessedCallback) {
      throw AppException.notFound('Paymob checkout is disabled');
    }
    const snapshot = this.payments.verifyProcessedCallback(body, hmac);
    if (!snapshot) throw AppException.unauthorized('Paymob callback HMAC did not match');
    if (this.env.PAYMENT_PROVIDER === 'paymob_live') {
      if (snapshot.isLive !== true || !snapshot.merchantReference || !snapshot.providerOrderId || !snapshot.transactionId ||
          !this.payments.lookupPayment) return { settled: false };
      // Inquiry authenticates the merchant reference as well as the signed order and transaction.
      const confirmed = await this.payments.lookupPayment({
        merchantReference: snapshot.merchantReference, providerOrderId: snapshot.providerOrderId,
      });
      if (!confirmed || confirmed.transactionId !== snapshot.transactionId ||
          confirmed.providerOrderId !== snapshot.providerOrderId || confirmed.merchantReference !== snapshot.merchantReference ||
          confirmed.amountMinor !== snapshot.amountMinor || confirmed.currency !== snapshot.currency ||
          confirmed.success !== snapshot.success || confirmed.pending !== snapshot.pending || snapshot.isRefund) {
        return { settled: false };
      }
      return this.applyVerifiedPayment(confirmed);
    }
    return this.applyVerifiedPayment(snapshot);
  }

  private paymentMatches(
    snapshot: ProviderPaymentSnapshot,
    intent: { merchantReference: string | null; amountMinor: number; currency: string },
  ): boolean {
    return snapshot.merchantReference === intent.merchantReference
      && snapshot.amountMinor === intent.amountMinor
      && snapshot.currency === intent.currency
      && snapshot.success
      && !snapshot.pending
      && snapshot.isLive === (this.env.PAYMENT_PROVIDER === 'paymob_live')
      && !snapshot.isRefund;
  }

  private async applyVerifiedPayment(snapshot: ProviderPaymentSnapshot) {
    const reference = snapshot.merchantReference;
    const live = this.env.PAYMENT_PROVIDER === 'paymob_live';
    if (!reference || snapshot.isLive !== live || (live && !snapshot.providerOrderId)) return { settled: false };
    const db = this.requireDb();
    return db.transaction(async (tx) => {
      if (this.staffQuotes?.isTheannaScoped() && !await this.staffQuotes.lockTheannaSettlement(tx, reference)) {
        return { settled: false };
      }
      const [intent] = await tx.execute<{
        id: string; bookingId: string; status: string; amountMinor: number; currency: string;
        merchantReference: string | null; draftId: string | null; fingerprint: string | null;
        orderId: string | null; transactionId: string | null;
      }>(sql`
        select i.id::text as id, i.booking_id::text as "bookingId", i.status,
               i.amount_minor::int as "amountMinor", i.currency, i.merchant_reference as "merchantReference",
               b.draft_id::text as "draftId", b.offer_fingerprint as fingerprint,
               nullif(i.provider_session_id, i.merchant_reference) as "orderId", i.provider_transaction_id as "transactionId"
        from bookings.payment_intents i
        join bookings.demo_trip_bookings b on b.id = i.booking_id
        where i.merchant_reference = ${reference} and i.provider = ${this.env.PAYMENT_PROVIDER} and not i.mock
        for update of i, b
      `);
      if (!intent) return { settled: false };
      if (snapshot.merchantReference !== intent.merchantReference
          || snapshot.amountMinor !== intent.amountMinor
          || snapshot.currency !== intent.currency
          || (live && intent.orderId && snapshot.providerOrderId !== intent.orderId)) {
        return { settled: false };
      }
      if (intent.status === 'succeeded') {
        return live && intent.transactionId !== snapshot.transactionId
          ? { settled: false }
          : { settled: true, reused: true };
      }
      if (!snapshot.success && !snapshot.pending && !snapshot.isRefund) {
        await tx.execute(sql`
          update bookings.payment_intents
          set status = 'failed', updated_at = clock_timestamp()
          where id = ${intent.id}::uuid and status <> 'succeeded'
        `);
        return { settled: false };
      }
      if (!this.paymentMatches(snapshot, intent) || !snapshot.transactionId) return { settled: false };
      const [booking] = await tx.execute<{ amountPaidMinor: number; totalMinor: number }>(sql`
        select amount_paid_minor::int as "amountPaidMinor", total_minor::int as "totalMinor"
        from bookings.demo_trip_bookings where id = ${intent.bookingId}::uuid
      `);
      if (!booking || booking.amountPaidMinor > 0) return { settled: booking?.amountPaidMinor === intent.amountMinor };
      const nextPaid = booking.amountPaidMinor + intent.amountMinor;
      if (nextPaid > booking.totalMinor) throw AppException.conflict('Payment would exceed the accepted total');
      await tx.execute(sql`
        update bookings.payment_intents
        set status = 'succeeded',
            provider_session_id = coalesce(${snapshot.providerOrderId}, provider_session_id),
            provider_transaction_id = ${snapshot.transactionId},
            updated_at = clock_timestamp()
        where id = ${intent.id}::uuid
      `);
      await tx.execute(sql`
        update bookings.demo_trip_bookings
        set amount_paid_minor = ${nextPaid},
            payment_status = ${nextPaid >= booking.totalMinor ? 'paid_in_full' : 'deposit_paid'}
        where id = ${intent.bookingId}::uuid
      `);
      if (intent.draftId && intent.fingerprint) {
        // An in-flight pay request may hold an offer while waiting for this booking. It marks the offer accepted on replay.
        await tx.execute(sql`
          update bookings.checkout_offers
          set status = 'accepted', accepted_booking_id = ${intent.bookingId}::uuid, accepted_at = clock_timestamp()
          where id in (
            select id from bookings.checkout_offers
            where draft_id = ${intent.draftId}::uuid and offer_fingerprint = ${intent.fingerprint} and status = 'open'
            for update skip locked
          )
        `);
        await this.staffQuotes?.markPaid(tx, intent.draftId);
      }
      return { settled: true, reused: false };
    });
  }

  private async reservePaymobCheckout(
    tx: Pick<DrizzleClient, 'execute'>, bookingId: string, userId: string, amountMinor: number, clientRequestKey: string,
    expiresAt: string,
  ) {
    await tx.execute(sql`
      select id from bookings.demo_trip_bookings where id = ${bookingId}::uuid for update
    `);
    const [existing] = await tx.execute<{
      status: string; amountMinor: number; merchantReference: string; checkoutUrl: string | null; provider: string;
    }>(sql`
      select status, amount_minor::int as "amountMinor", merchant_reference as "merchantReference",
             checkout_url as "checkoutUrl", provider
      from bookings.payment_intents where booking_id = ${bookingId}::uuid and provider in ('paymob_sandbox', 'paymob_live')
    `);
    if (existing) {
      if (existing.provider !== this.env.PAYMENT_PROVIDER) throw AppException.conflict('Checkout belongs to a different payment mode');
      if (existing.amountMinor !== amountMinor) throw AppException.conflict('Checkout has a different total');
      if (existing.status === 'succeeded') return { kind: 'existing' as const, attempt: { status: 'succeeded' as const, reused: true, amountMinor } };
      return { kind: 'existing' as const, attempt: { status: 'pending' as const, reused: true, amountMinor,
        checkoutUrl: existing.checkoutUrl ?? undefined, merchantReference: existing.merchantReference } };
    }

    const billing = await this.loadPaymobBilling(tx, userId);
    const merchantReference = `helm${randomUUID().replace(/-/g, '')}`;
    // Commit the reference before the provider call. An unknown create result must not open another checkout.
    await tx.execute(sql`
      insert into bookings.payment_intents (
        booking_id, user_id, purpose, amount_minor, currency, client_request_key,
        provider, provider_session_id, status, mock, merchant_reference
      ) values (
        ${bookingId}::uuid, ${userId}::uuid, 'full', ${amountMinor}, 'EGP', ${clientRequestKey},
        ${this.env.PAYMENT_PROVIDER}, ${merchantReference}, 'created', false, ${merchantReference}
      )
    `);
    const session = { bookingId, amountEgp: majorFromMinor(amountMinor), amountMinor, currency: 'EGP',
      purpose: 'full', idempotencyKey: clientRequestKey, merchantReference, billing,
      expiresAt: this.env.PAYMENT_PROVIDER === 'paymob_live' ? expiresAt : undefined,
      notificationUrl: this.env.PAYMOB_NOTIFICATION_URL, redirectionUrl: this.env.PAYMOB_REDIRECTION_URL } satisfies PaymentIntent;
    return { kind: 'new' as const, session };
  }

  private async openPaymobCheckout(db: DrizzleClient, intent: PaymentIntent & { amountMinor: number; merchantReference: string }) {
    const { amountMinor, merchantReference } = intent;
    const session = await this.payments.createSession(intent).catch(() => null);
    const checkoutUrl = session?.clientPayload.checkoutUrl;
    if (!session || session.provider !== this.env.PAYMENT_PROVIDER || session.status === 'failed' || typeof checkoutUrl !== 'string') {
      throw AppException.conflict('Paymob checkout is awaiting reconciliation');
    }
    await db.execute(sql`
      update bookings.payment_intents
      set provider_session_id = ${session.sessionId}, checkout_url = ${checkoutUrl}, updated_at = clock_timestamp()
      where merchant_reference = ${merchantReference} and provider = ${this.env.PAYMENT_PROVIDER} and status <> 'succeeded'
    `);
    return { status: 'pending' as const, reused: false, amountMinor, checkoutUrl, merchantReference };
  }

  private async recordPayment(
    tx: Pick<DrizzleClient, 'execute'>,
    args: {
      bookingId: string;
      userId: string;
      purpose: 'deposit' | 'balance' | 'full';
      amountMinor: number;
      currency: string;
      clientRequestKey: string;
      simulateFailure: boolean;
    },
  ) {
    const existing = await tx.execute<{
      id: string;
      status: string;
      purpose: string;
      amountMinor: number;
      merchantReference: string | null;
      checkoutUrl: string | null;
      providerOrderId: string | null;
    }>(sql`
      select id::text as id, status, purpose, amount_minor::int as "amountMinor",
             merchant_reference as "merchantReference", checkout_url as "checkoutUrl",
             provider_session_id as "providerOrderId"
      from bookings.payment_intents
      where booking_id = ${args.bookingId}::uuid
        and client_request_key = ${args.clientRequestKey}
      for update
    `);
    if (existing[0] && (existing[0].purpose !== args.purpose || existing[0].amountMinor !== args.amountMinor)) {
      throw AppException.conflict('Payment key already used for a different payment');
    }
    if (existing[0]?.status === 'succeeded') {
      return { status: 'succeeded' as const, reused: true, amountMinor: existing[0].amountMinor };
    }

    const locked = await tx.execute<{
      paymentStatus: string;
      amountPaidMinor: number;
      totalMinor: number;
    }>(sql`
      select payment_status as "paymentStatus",
             amount_paid_minor::int as "amountPaidMinor",
             total_minor::int as "totalMinor"
      from bookings.demo_trip_bookings
      where id = ${args.bookingId}::uuid
      for update
    `);
    const booking = locked[0];
    if (!booking) throw AppException.notFound('Booking not found');
    if (args.purpose !== 'balance' && booking.amountPaidMinor > 0) {
      throw AppException.conflict('This booking already received its initial payment');
    }

    const session = await this.payments.createSession({
      bookingId: args.bookingId,
      amountEgp: majorFromMinor(args.amountMinor),
      amountMinor: args.amountMinor,
      currency: 'EGP',
      purpose: args.purpose,
      idempotencyKey: args.clientRequestKey,
      simulateFailure: args.simulateFailure,
    });

    let intentId = existing[0]?.id;
    if (!intentId) {
      const inserted = await tx.execute<{ id: string }>(sql`
        insert into bookings.payment_intents (
          booking_id, user_id, purpose, amount_minor, currency,
          client_request_key, provider, provider_session_id, status, mock
        ) values (
          ${args.bookingId}::uuid,
          ${args.userId}::uuid,
          ${args.purpose},
          ${args.amountMinor},
          ${args.currency},
          ${args.clientRequestKey},
          ${session.provider},
          ${session.sessionId},
          ${session.status === 'failed' ? 'failed' : 'created'},
          true
        )
        on conflict (booking_id, client_request_key) do update
          set updated_at = clock_timestamp()
        returning id::text as id
      `);
      intentId = inserted[0]!.id;
    }

    if (session.status === 'failed') {
      await tx.execute(sql`
        update bookings.payment_intents
        set status = 'failed', updated_at = clock_timestamp()
        where id = ${intentId}::uuid
      `);
      return { status: 'failed' as const, reused: false, amountMinor: args.amountMinor };
    }

    const confirmed = this.payments.confirmSession
      ? await this.payments.confirmSession(session.sessionId)
      : { ...session, status: 'succeeded' as const };
    if (confirmed.status !== 'succeeded') {
      await tx.execute(sql`
        update bookings.payment_intents
        set status = 'failed', updated_at = clock_timestamp()
        where id = ${intentId}::uuid
      `);
      return { status: 'failed' as const, reused: false, amountMinor: args.amountMinor };
    }

    const nextPaid = booking.amountPaidMinor + args.amountMinor;
    if (nextPaid > booking.totalMinor) {
      throw AppException.conflict('Payment would exceed the accepted total');
    }
    const nextStatus = nextPaid >= booking.totalMinor ? 'paid_in_full' : 'deposit_paid';

    await tx.execute(sql`
      update bookings.payment_intents
      set status = 'succeeded',
          provider_session_id = ${session.sessionId},
          updated_at = clock_timestamp()
      where id = ${intentId}::uuid
    `);
    await tx.execute(sql`
      update bookings.demo_trip_bookings
      set amount_paid_minor = ${nextPaid},
          payment_status = ${nextStatus}
      where id = ${args.bookingId}::uuid
    `);

    return { status: 'succeeded' as const, reused: false, amountMinor: args.amountMinor };
  }

  private async revalidateDraft(
    plannerDraft: PhuketPlannerDraftContent,
    estimateSnapshotId: string | null,
  ) {
    const destinationId = await this.plannerRepo.resolvePhuketDestinationId();
    if (!destinationId) {
      throw AppException.conflict('No published Phuket destination is available');
    }
    const asOfDate = this.checkoutToday(PHUKET_TIME_ZONE);
    // Older drafts can be repriced from the original traveler-visible answers.
    // Current drafts additionally retain mandatory restrictions in the saved request.
    const requestLike: PlannerGenerateRequest = {
      ...(plannerDraft.request as PlannerGenerateRequest | undefined),
      destination: 'phuket' as const,
      dateMode: 'exact' as const,
      checkIn: plannerDraft.selectedCheckIn,
      checkOut: plannerDraft.selectedCheckOut,
      nights: plannerDraft.nights,
      adults: plannerDraft.answers.adults,
      childrenAges: plannerDraft.answers.childrenAges,
      interests: plannerDraft.answers.interests as
        | Array<'culture' | 'adventure' | 'food' | 'nature' | 'nightlife'>
        | undefined,
      pace: plannerDraft.answers.pace as 'relaxed' | 'balanced' | 'packed' | undefined,
      budgetCurrency: plannerDraft.answers.budgetCurrency,
      budgetAmountMinor: plannerDraft.answers.budgetAmountMinor ?? undefined,
      budgetKind: plannerDraft.answers.budgetKind as 'hard_cap' | 'target' | undefined,
      budgetInclusions: plannerDraft.answers.budgetInclusions as
        | Array<'flights' | 'stays' | 'activities' | 'transfers' | 'meals' | 'other'>
        | undefined,
      departureAirportCode: (plannerDraft.answers as { departureAirportCode?: string })
        .departureAirportCode,
      asOfDate,
    };
    const normalized = normalizePlannerRequest(requestLike, {
      allInMockBudget: this.env.PLANNER_ALL_IN_MOCK_BUDGET_ENABLED === true,
      liveItineraryPilot:
        this.env.PLANNER_LIVE_ITINERARY_ENABLED === 'true' &&
        this.env.HOTEL_LIVE_QUOTES_ENABLED === 'true',
    });
    const stayRows = await this.plannerRepo.listEligibleStayCandidates(
      destinationId,
      plannerDraft.selected.accommodationUnitId,
    );
    const stay = filterStayCandidates(stayRows, normalized).accepted.find((c) =>
      c.unitId === plannerDraft.selected.accommodationUnitId &&
      (c.offerId ?? null) === (plannerDraft.selected.stayOfferId ?? null),
    );
    if (!stay) {
      throw AppException.conflict(
        'Inventory or pricing changed; accept the refreshed offer before payment',
      );
    }
    const expIds = plannerDraft.selected.experiences.map((e) => e.experienceId);
    const expRows = await this.plannerRepo.listEligibleExperienceCandidates(destinationId, expIds);
    const eligibleExperiences = filterExperienceCandidates(expRows, normalized).accepted;
    const experiences = [];
    for (const sel of plannerDraft.selected.experiences) {
      const match = eligibleExperiences.find(
        (e) => e.experienceId === sel.experienceId && e.offerId === sel.offerId,
      );
      if (!match) {
        throw AppException.conflict(
          'Inventory or pricing changed; accept the refreshed offer before payment',
        );
      }
      experiences.push(match);
    }
    let reuseEvidence: LivePilotProviderEvidence | null = null;
    if (estimateSnapshotId) {
      const [snap] = await this.requireDb().execute<{
        selectedInventory: Record<string, unknown> | null;
      }>(sql`
        select selected_inventory as "selectedInventory"
        from pricing.estimate_snapshots
        where id = ${estimateSnapshotId}::uuid
      `);
      const evidence = snap?.selectedInventory?.providerEvidence;
      if (evidence && typeof evidence === 'object') {
        reuseEvidence = evidence as LivePilotProviderEvidence;
      }
    }
    if (reuseEvidence && !normalized.liveItineraryPilot) {
      throw AppException.conflict('Live pricing is currently unavailable for this draft');
    }
    const assembled = await this.assembly.assembleWithSchedule({
      destinationId,
      normalized,
      checkIn: plannerDraft.selectedCheckIn,
      stay,
      schedule: plannerDraft.schedule,
      experiences,
      reuseEvidence,
    });
    if (assembled.response.outcome === 'no_match' || !assembled.estimate) {
      throw AppException.conflict(
        'Inventory or pricing changed; accept the refreshed offer before payment',
      );
    }
    if (!assembled.estimate.completeness.isComplete) {
      const timingGap = assembled.estimate.completeness.missing.find((m) =>
        m.code === 'missing_transfer_drive_duration' || m.code === 'transfer_timing_unverified',
      );
      throw AppException.conflict(
        timingGap?.message ??
          'Quote is incomplete; accept a refreshed complete offer before payment',
      );
    }
    const estimateSummary = publicEstimateSummary(
      assembled.estimate,
      assembled.response.hardBudgetFit,
      assembled.response.supplierConfirmationRequired,
      {
        syntheticPricing: assembled.response.syntheticPricing,
        liveBudgetVerified: assembled.response.liveBudgetVerified ?? false,
        allInQuoteVersion: assembled.response.allInQuoteVersion,
      },
    )!;
    const {
      calculationVersion, commercialSettingsId, fxReferenceId, displayCurrency,
      rateVersions, lineItems, totals, completeness, availability,
    } = assembled.estimate;
    const currentQuote = JSON.parse(JSON.stringify({
      calculationVersion, commercialSettingsId, fxReferenceId, displayCurrency,
      rateVersions, lineItems, totals, completeness, availability,
    }));

    let drift = false;
    if (estimateSnapshotId) {
      const [savedQuote] = await this.requireDb().execute<{ quote: Record<string, unknown> }>(sql`
        select jsonb_build_object(
          'calculationVersion', calculation_version,
          'commercialSettingsId', commercial_settings_id,
          'fxReferenceId', fx_reference_id,
          'displayCurrency', display_currency,
          'rateVersions', rate_versions,
          'lineItems', line_items,
          'totals', totals,
          'completeness', completeness,
          'availability', availability
        ) as quote
        from pricing.estimate_snapshots
        where id = ${estimateSnapshotId}::uuid
      `);
      if (!savedQuote || !isDeepStrictEqual(savedQuote.quote, currentQuote)) {
        drift = true;
      }
    } else {
      drift = true;
    }

    return {
      estimateSummary,
      fingerprintParts: currentQuote,
      drift,
      assembled,
    };
  }

  private async seedPhuketServices(
    tx: Pick<DrizzleClient, 'execute'>,
    bookingId: string,
    frozenPreview: Record<string, unknown>,
  ) {
    if (frozenPreview.expansionDemo === true || frozenPreview.baliStayMock === true
        || frozenPreview.staffIssuedStayQuote === true) {
      for (const service of frozenPreview.sampleServices as SampleService[]) {
        await tx.execute(sql`
          insert into bookings.demo_booking_services (
            booking_id, kind, service_key, activity_slug, lodging_slug, status, details
          ) values (
            ${bookingId}::uuid, ${service.kind}, ${service.key},
            ${service.kind === 'activity' ? service.key : null},
            ${service.kind === 'stay' ? service.key : null}, 'pending',
            ${JSON.stringify({ label: service.label })}::jsonb
          ) on conflict do nothing
        `);
      }
      return;
    }
    const itinerary = frozenPreview.itinerary as PhuketPlannerDraftContent | undefined;
    const schedule = itinerary?.schedule ?? [];
    const stays = schedule.filter((s) => s.role === 'accommodation');
    for (const stay of stays) {
      await tx.execute(sql`
        insert into bookings.demo_booking_services (
          booking_id, kind, lodging_slug, status, details
        ) values (
          ${bookingId}::uuid, 'stay', ${stay.areaSlug ?? 'phuket'}, 'pending',
          ${JSON.stringify({ label: stay.label, placeId: stay.placeId })}::jsonb
        )
        on conflict do nothing
      `);
    }
    for (const stop of schedule.filter((s) => s.role === 'experience')) {
      await tx.execute(sql`
        insert into bookings.demo_booking_services (
          booking_id, kind, activity_slug, status, details
        ) values (
          ${bookingId}::uuid, 'activity', ${stop.label.slice(0, 80)}, 'pending',
          ${JSON.stringify({ label: stop.label, experienceId: stop.experienceId })}::jsonb
        )
        on conflict do nothing
      `);
    }
    const inclusions = (frozenPreview.inclusions as string[] | undefined) ?? [];
    const isCombo = frozenPreview.bookingKind === 'thailand_combo';
    if (isCombo) {
      for (const leg of thailandComboFlightLegs(itinerary, inclusions)) {
        await tx.execute(sql`
          insert into bookings.demo_booking_services (
            booking_id, kind, service_key, status, details
          ) values (
            ${bookingId}::uuid, ${leg.kind}, ${leg.key}, 'pending',
            ${JSON.stringify({
              label: leg.label,
              departureAirport: leg.departureAirport,
              arrivalAirport: leg.arrivalAirport,
            })}::jsonb
          )
          on conflict do nothing
        `);
      }
    } else if (inclusions.includes('flights')) {
      await tx.execute(sql`
        insert into bookings.demo_booking_services (
          booking_id, kind, status, details
        ) values (
          ${bookingId}::uuid, 'flights', 'pending',
          ${JSON.stringify({ label: 'Flights (mock)' })}::jsonb
        )
        on conflict do nothing
      `);
    }
    if (inclusions.includes('transfers')) {
      await tx.execute(sql`
        insert into bookings.demo_booking_services (
          booking_id, kind, status, details
        ) values (
          ${bookingId}::uuid, 'transfers', 'pending',
          ${JSON.stringify({
            label: isCombo
              ? 'Bangkok + Phuket airport transfers (planning rates)'
              : 'Airport transfers (mock)',
          })}::jsonb
        )
        on conflict do nothing
      `);
    }
  }
}

function isThailandComboConstraints(constraints: Record<string, unknown>): boolean {
  const combo = constraints.thailandCombo;
  if (combo && typeof combo === 'object' && !Array.isArray(combo)) {
    const kind = (combo as { kind?: unknown }).kind;
    if (kind === 'thailand_combo_v1') return true;
  }
  const phuket = constraints.phuket;
  if (phuket && typeof phuket === 'object' && !Array.isArray(phuket)) {
    const request = (phuket as { request?: { segments?: unknown } }).request;
    if (Array.isArray(request?.segments) && request.segments.length > 0) return true;
  }
  return false;
}
