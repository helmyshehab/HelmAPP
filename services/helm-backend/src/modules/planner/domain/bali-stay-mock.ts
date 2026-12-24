import { z } from 'zod';
import { minorUnitsForCurrency, toMinorUnits } from '../../pricing/domain/estimate-money';
import type { StayOptionResult } from '../../pricing/domain/stay-comparison';

export const BALI_STAY_MOCK_KIND = 'bali_stay_mock_v1';
/** Only offers with this code are priced, so the walkthrough never quotes real inventory. */
export const BALI_MOCK_OFFER_PREFIX = 'MOCK-';
export const BALI_ARRIVAL_AIRPORT = 'DPS';
export const baliStayDestinations = ['ubud', 'seminyak', 'canggu', 'uluwatu'] as const;

export const baliStayMockRequest = z
  .object({
    destination: z.enum(baliStayDestinations),
    checkIn: z.string().date(),
    checkOut: z.string().date(),
    adults: z.literal(2),
    selectedUnitId: z.string().uuid().optional(),
    acceptUpgrade: z.boolean().optional(),
    reviewedTotalMinor: z.number().int().positive().optional(),
  })
  .strict()
  .refine((request) => request.checkOut > request.checkIn, {
    message: 'checkOut must be after checkIn',
    path: ['checkOut'],
  });
export type BaliStayMockRequest = z.infer<typeof baliStayMockRequest>;

export type BaliTransferRate = {
  areaRateId: string;
  direction: string;
  totalMinor: number;
  currency: string;
  vehicle: string;
};

export type BaliStayCandidate = {
  unitId: string;
  placeId: string;
  placeName: string;
  unitSlug: string;
  areaSlug: string | null;
  stay: StayOptionResult;
  transfers: BaliTransferRate[];
};

export type BaliCostLine = {
  key: string;
  kind: 'accommodation_night' | 'transport';
  label: string;
  totalMinor: number;
  currency: 'EGP';
  reference: string;
};

type PricedCandidate = {
  candidate: BaliStayCandidate;
  lines: BaliCostLine[];
  totalMinor: number | null;
  missing: string[];
};

const transferLegs = [
  { direction: 'airport_to_hotel', label: 'Airport transfer · arrival' },
  { direction: 'hotel_to_airport', label: 'Airport transfer · departure' },
] as const;

function priceCandidate(candidate: BaliStayCandidate): PricedCandidate {
  const { stay } = candidate;
  const missing: string[] = [];
  if (!stay.offerCode.startsWith(BALI_MOCK_OFFER_PREFIX)) missing.push('not_mock_supplier_quote');
  if (!stay.reservable || stay.totalAmount == null) {
    missing.push('stay_not_supplier_confirmed', ...stay.blockers.map((blocker) => 'stay:' + blocker));
  } else if (stay.currency !== 'EGP') {
    missing.push('stay_currency_not_egp');
  }
  const lines: BaliCostLine[] = [];
  if (missing.length === 0) {
    lines.push({
      key: 'stay:' + candidate.unitId,
      kind: 'accommodation_night',
      label: `${candidate.placeName} · ${stay.nights} nights`,
      totalMinor: Number(toMinorUnits(stay.totalAmount!, minorUnitsForCurrency('EGP'))),
      currency: 'EGP',
      reference: stay.lines.map((line) => line.rateVersionId).join(','),
    });
  }
  for (const leg of transferLegs) {
    const rate = candidate.transfers.find((row) => row.direction === leg.direction && row.currency === 'EGP');
    if (!rate) {
      missing.push('missing_airport_transfer:' + leg.direction);
      continue;
    }
    lines.push({
      key: `transfer:${BALI_ARRIVAL_AIRPORT}:${leg.direction}`,
      kind: 'transport',
      label: `${leg.label} · ${candidate.areaSlug ?? 'area'}`,
      totalMinor: rate.totalMinor,
      currency: 'EGP',
      reference: rate.areaRateId,
    });
  }
  const totalMinor = missing.length === 0 ? lines.reduce((sum, line) => sum + line.totalMinor, 0) : null;
  return { candidate, lines: totalMinor == null ? [] : lines, totalMinor, missing };
}

/**
 * Package price for one Bali stay from mock supplier-confirmed exact-unit rates and the
 * airport transfers for each hotel's area. The recommended hotel has the lowest complete
 * package; any other selection is an upgrade or a saving against it.
 */
export function composeBaliStayQuote(candidates: BaliStayCandidate[], request: BaliStayMockRequest) {
  const priced = candidates.map(priceCandidate);
  const bookable = priced
    .filter((option) => option.totalMinor != null)
    .sort((a, b) => a.totalMinor! - b.totalMinor! || a.candidate.unitId.localeCompare(b.candidate.unitId));
  const recommended = bookable[0] ?? null;
  const selected = request.selectedUnitId
    ? priced.find((option) => option.candidate.unitId === request.selectedUnitId) ?? null
    : recommended;
  const missing: string[] = [];
  if (!recommended) missing.push('no_bookable_mock_quote');
  if (request.selectedUnitId && !selected) missing.push('selected_stay_not_offered');
  else if (selected && selected.totalMinor == null) missing.push(...selected.missing);
  const complete = missing.length === 0 && selected != null && recommended != null;
  const upgradeDeltaMinor = complete ? selected.totalMinor! - recommended.totalMinor! : null;
  const upgradeAcceptanceRequired = upgradeDeltaMinor != null && upgradeDeltaMinor > 0 && request.acceptUpgrade !== true;
  return {
    priceSource: 'mock_supplier_quote' as const,
    mockSupplierQuote: true as const,
    publicObservationsIncluded: false as const,
    recommendedUnitId: recommended?.candidate.unitId ?? null,
    selectedUnitId: selected?.candidate.unitId ?? null,
    complete,
    missing,
    packageTotal: complete
      ? {
          currency: 'EGP' as const,
          totalMinor: selected.totalMinor!,
          upgradeDeltaMinor: upgradeDeltaMinor!,
          upgradeAccepted: upgradeDeltaMinor! > 0 && request.acceptUpgrade === true,
          upgradeAcceptanceRequired,
          checkoutAllowed: !upgradeAcceptanceRequired,
        }
      : null,
    hotelOptions: priced.map((option) => ({
      unitId: option.candidate.unitId,
      placeId: option.candidate.placeId,
      name: option.candidate.placeName,
      areaSlug: option.candidate.areaSlug,
      recommended: option === recommended,
      selected: option === selected,
      selectable: option.totalMinor != null,
      upgradeDeltaMinor: option.totalMinor != null && recommended ? option.totalMinor - recommended.totalMinor! : null,
    })),
    lines: selected?.totalMinor != null ? selected.lines : [],
    optionCosts: priced.map((option) => ({
      unitId: option.candidate.unitId,
      offerCode: option.candidate.stay.offerCode,
      priceKind: option.candidate.stay.priceKind,
      totalMinor: option.totalMinor,
      lines: option.lines,
      missing: option.missing,
    })),
  };
}

export type BaliStayQuote = ReturnType<typeof composeBaliStayQuote>;

/**
 * Trip Mode days for a Bali stay, in Bali time (Asia/Makassar). Fixed pickup times come
 * from the confirmed transfer services, so these stops only frame each day.
 */
export function baliStayTripModeDays(request: Pick<BaliStayMockRequest, 'checkIn' | 'checkOut'>, zone: string) {
  const stop = (role: 'transfer' | 'rest', label: string, startLocal: string, endLocal: string, durationMinutes: number) =>
    ({ label, role, startLocal, endLocal, durationMinutes });
  const dates: string[] = [];
  for (let day = Date.parse(request.checkIn + 'T00:00:00Z'); day <= Date.parse(request.checkOut + 'T00:00:00Z');
    day += 86_400_000) {
    dates.push(new Date(day).toISOString().slice(0, 10));
  }
  return dates.map((date, index) => ({
    dayNumber: index + 1, date, city: 'bali', zone,
    stops: [index === 0 ? stop('transfer', 'Arrival and hotel check-in', '15:00', '17:00', 120)
      : index === dates.length - 1 ? stop('transfer', 'Hotel checkout and departure', '09:00', '11:00', 120)
        : stop('rest', 'Free time near the hotel', '10:00', '11:00', 60)],
  }));
}

/** Travelers see the package total and each hotel's difference, never the cost lines. */
export function travelerBaliStayQuote<T extends BaliStayQuote>(quote: T) {
  const { lines: _lines, optionCosts: _costs, ...traveler } = quote;
  return traveler;
}
