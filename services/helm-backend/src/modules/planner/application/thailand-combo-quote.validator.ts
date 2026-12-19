import { Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import {
  thailandComboQuoteEvidence,
  type ThailandComboQuoteEvidence,
} from '../domain/thailand-combo-quote-evidence';
import { PlannerLiveQuoteEvidenceRepository } from '../infrastructure/planner-live-quote-evidence.repository';
import { PlannerRepository } from '../infrastructure/planner.repository';
import { legResult } from './serpapi-thailand-flights.service';

const MISSING = 'This trip quote has no supplier evidence to check before payment. Refresh and review the trip';
const EXPIRED = 'Supplier prices in this trip have expired. Refresh and review the updated total';
const SUPERSEDED = 'A supplier revised a price in this trip. Refresh and review the updated total';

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
  ) {}

  async assertCurrent(stored: unknown, now = Date.now()): Promise<void> {
    const parsed = thailandComboQuoteEvidence.safeParse(stored);
    if (!parsed.success) throw AppException.conflict(MISSING);
    const quote = parsed.data;
    if ([quote, ...quote.flights, ...quote.hotels].some(({ expiresAt }) => Date.parse(expiresAt) <= now)) {
      throw AppException.conflict(EXPIRED);
    }

    for (const flight of quote.flights) {
      const payload = await this.evidence.getFreshEvidence(flight.evidenceKey);
      if (!payload) throw AppException.conflict(EXPIRED);
      const current = legResult.safeParse(payload);
      const match = current.success ? current.data.checked.find((option) => sameFlight(flight, option)) : undefined;
      if (match?.totalMinor !== flight.totalMinor) throw AppException.conflict(SUPERSEDED);
    }

    for (const hotel of quote.hotels) {
      let payload: Record<string, unknown> | null = null;
      let fromLegacyKey = false;
      for (const [index, key] of hotel.evidenceKeys.entries()) {
        if (payload) break;
        payload = await this.evidence.getFreshEvidence(key);
        fromLegacyKey = index > 0;
      }
      if (!payload) throw AppException.conflict(EXPIRED);
      const sameProperty = payload.propertyToken === hotel.propertyToken ||
        (fromLegacyKey && payload.propertyToken == null);
      const unchanged = payload.status === 'priced' && payload.totalMinor === hotel.totalMinor && sameProperty &&
        payload.placeId === hotel.placeId && payload.checkIn === hotel.checkIn && payload.checkOut === hotel.checkOut;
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
}
