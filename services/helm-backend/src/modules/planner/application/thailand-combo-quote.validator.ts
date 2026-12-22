import { Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import {
  thailandComboQuoteEvidence,
  type ExactUnitStayEvidence,
  type ThailandComboQuoteEvidence,
} from '../domain/thailand-combo-quote-evidence';
import {
  exactUnitQuoteDigest, exactUnitQuoteKey, exactUnitQuotePayload, materialQuoteTerms, MOCK_UNIT_SUPPLIER,
} from '../domain/quotes/exact-unit-quote';
import { PlannerLiveQuoteEvidenceRepository } from '../infrastructure/planner-live-quote-evidence.repository';
import { PlannerRepository } from '../infrastructure/planner.repository';
import { legResult } from './serpapi-thailand-flights.service';

const MISSING = 'This trip quote has no supplier evidence to check before payment. Refresh and review the trip';
const EXPIRED = 'Supplier prices in this trip have expired. Refresh and review the updated total';
const SUPERSEDED = 'A supplier revised a price in this trip. Refresh and review the updated total';
const UNIT_CHANGED = 'The room or rate plan selected in this trip changed. Refresh and review the trip';
const UNIT_UNAVAILABLE = 'The selected room can no longer be booked as quoted. Refresh and review the trip';

type FlightEvidence = ThailandComboQuoteEvidence['flights'][number];

function sameFlight(evidence: FlightEvidence, quote: Omit<FlightEvidence, 'evidenceKey' | 'expiresAt'>) {
  return quote.seller === evidence.seller && quote.currency === evidence.currency &&
    quote.baggageEvidence === evidence.baggageEvidence && quote.durationMinutes === evidence.durationMinutes &&
    quote.flights.length === evidence.flights.length && quote.flights.every((segment, index) => {
      const stored = evidence.flights[index]!;
      return segment.from === stored.from && segment.to === stored.to && segment.flightNumber === stored.flightNumber &&
        segment.departureLocal === stored.departureLocal && segment.arrivalLocal === stored.arrivalLocal;
    });
}

/**
 * Rejects a live Bangkok–Phuket total whose supplier quotes or catalog rates no longer match.
 * Reads only stored provider evidence and catalog rows; it never calls a supplier.
 */
@Injectable()
export class ThailandComboQuoteValidator {
  constructor(
    @Inject(PlannerLiveQuoteEvidenceRepository) private readonly evidence: PlannerLiveQuoteEvidenceRepository,
    @Inject(PlannerRepository) private readonly planner: PlannerRepository,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  async assertCurrent(
    stored: unknown, now = Date.now(), payable?: { currency: string; totalMinor: number },
  ): Promise<void> {
    const parsed = thailandComboQuoteEvidence.safeParse(stored);
    if (!parsed.success) throw AppException.conflict(MISSING);
    const quote = parsed.data;
    if (!quote.payable && quote.hotels.some((hotel) => 'basis' in hotel)) throw AppException.conflict(MISSING);
    if ([quote, ...quote.flights, ...quote.hotels].some(({ expiresAt }) => Date.parse(expiresAt) <= now)) {
      throw AppException.conflict(EXPIRED);
    }
    if (quote.payable && payable && (quote.payable.currency !== payable.currency ||
        quote.payable.totalMinor !== payable.totalMinor)) {
      throw AppException.conflict(SUPERSEDED);
    }

    for (const flight of quote.flights) {
      const payload = await this.evidence.getFreshEvidence(flight.evidenceKey);
      if (!payload) throw AppException.conflict(EXPIRED);
      const current = legResult.safeParse(payload);
      const match = current.success ? current.data.checked.find((option) => sameFlight(flight, option)) : undefined;
      if (match?.totalMinor !== flight.totalMinor) throw AppException.conflict(SUPERSEDED);
    }

    for (const hotel of quote.hotels) {
      if ('basis' in hotel) {
        await this.assertExactUnit(hotel);
        continue;
      }
      let payload: Record<string, unknown> | null = null;
      for (const key of hotel.evidenceKeys) {
        payload ??= await this.evidence.getFreshEvidence(key);
      }
      if (!payload) throw AppException.conflict(EXPIRED);
      // The legacy key has no property token, so the payload must name the selected property itself.
      const unchanged = payload.status === 'priced' && payload.totalMinor === hotel.totalMinor &&
        payload.propertyToken === hotel.propertyToken && payload.placeId === hotel.placeId &&
        payload.checkIn === hotel.checkIn && payload.checkOut === hotel.checkOut;
      if (!unchanged) throw AppException.conflict(SUPERSEDED);
    }

    const transfers = await this.planner.getAirportAreaTransferRatesByIds(
      quote.transfers.map(({ areaRateId }) => areaRateId));
    for (const transfer of quote.transfers) {
      const current = transfers.get(transfer.areaRateId);
      if (current?.totalMinor !== transfer.totalMinor || current.currency !== transfer.currency) {
        throw AppException.conflict(SUPERSEDED);
      }
    }

    if (quote.activities.length === 0) return;
    const rates = await this.planner.listCurrentOfferRateVersions(quote.activities);
    for (const activity of quote.activities) {
      const current = rates.find((rate) =>
        rate.rateVersionId === activity.rateVersionId && rate.serviceDate === activity.serviceDate);
      if (!current || Number(current.amount) !== Number(activity.amount) || current.currency !== activity.currency) {
        throw AppException.conflict(SUPERSEDED);
      }
    }
  }

  /**
   * The cached supplier quote must still offer what the snapshot recorded, and the catalog must still reach the
   * same room or villa and rate plan through the same verified supplier mappings.
   */
  private async assertExactUnit(hotel: ExactUnitStayEvidence): Promise<void> {
    if (this.env.PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED !== 'true') throw AppException.conflict(UNIT_UNAVAILABLE);
    const saved = hotel.quote;
    if (saved.mandatoryFeeCompleteness !== 'complete' || exactUnitQuoteDigest(saved) !== hotel.quoteSha256 ||
        exactUnitQuoteKey(saved) !== hotel.evidenceKey) {
      throw AppException.conflict(MISSING);
    }
    if (saved.supplier === MOCK_UNIT_SUPPLIER && this.env.PAYMENT_PROVIDER !== 'mock') {
      throw AppException.conflict(MISSING);
    }
    const payload = await this.evidence.getFreshEvidence(hotel.evidenceKey);
    if (!payload) throw AppException.conflict(EXPIRED);
    const current = exactUnitQuotePayload.safeParse(payload);
    if (!current.success || materialQuoteTerms(current.data) !== materialQuoteTerms(saved)) {
      throw AppException.conflict(UNIT_CHANGED);
    }
    if (current.data.totalMinor !== saved.totalMinor) throw AppException.conflict(SUPERSEDED);
    if (Date.parse(current.data.expiresAt) <= Date.now()) throw AppException.conflict(EXPIRED);
    const binding = (await this.planner.listExactUnitBindings([hotel.unitId])).find(({ mappingIds }) =>
      mappingIds.property === hotel.mappingIds.property && mappingIds.unit === hotel.mappingIds.unit &&
      mappingIds.ratePlan === hotel.mappingIds.ratePlan);
    if (binding?.placeId !== hotel.placeId || binding.offerId !== hotel.offerId || binding.supplier !== saved.supplier ||
        binding.supplierPropertyRef !== saved.supplierPropertyRef || binding.supplierUnitRef !== saved.supplierUnitRef ||
        binding.supplierRatePlanRef !== saved.supplierRatePlanRef) {
      throw AppException.conflict(UNIT_CHANGED);
    }
  }
}
