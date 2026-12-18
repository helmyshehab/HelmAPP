import { eachLocalNight, fromMinorUnits, minorUnitsForCurrency, toMinorUnits } from './estimate-money';
import type {
  AccommodationUnitView,
  AvailabilityStatus,
  EstimateParty,
  OfferRateView,
} from './estimate-types';

/**
 * Whole-stay cost for one party. A whole unit is priced once for the party and
 * every night; rooms are multiplied by the number the party needs. Amounts stay in
 * the rate's source currency. Nothing here converts currency or confirms a booking.
 */
export type StayOptionInput = {
  unit: AccommodationUnitView;
  offerCode: string;
  availabilityStatus: AvailabilityStatus;
  baseByNight: Map<string, OfferRateView | null>;
  /** Nights left unpriced because applicable rates disagree. */
  ambiguousNights?: string[];
  cleaning: OfferRateView | null;
  mandatoryFees: OfferRateView[];
};

/** Codes for a whole-unit nightly price that does not depend on the party, most specific first. */
export const WHOLE_UNIT_GENERIC_CODES = ['whole', 'any'] as const;

export type WholeUnitNightRate = { rate: OfferRateView | null; ambiguous: boolean };

function sameTerms(a: OfferRateView, b: OfferRateView): boolean {
  return (
    a.amount === b.amount &&
    a.amountKind === b.amountKind &&
    a.currency === b.currency &&
    a.taxInclusion === b.taxInclusion &&
    a.priceUnit === b.priceUnit &&
    (a.rateOrigin ?? 'legacy') === (b.rateOrigin ?? 'legacy')
  );
}

function agreeing(rates: OfferRateView[]): WholeUnitNightRate {
  return rates.every((rate) => sameTerms(rate, rates[0]!))
    ? { rate: rates[0]!, ambiguous: false }
    : { rate: null, ambiguous: true };
}

/**
 * One night's base rate for a whole unit the party fits. `generic` holds the current
 * `whole` and `any` rows in that order; only unit-basis per-night base rows count.
 * 1. Approved manual overrides on any of these codes win. If they disagree, the night is ambiguous.
 * 2. Otherwise the party-specific rate wins.
 * 3. Otherwise `whole`, then `any`. If both exist and disagree, the night is ambiguous.
 */
export function chooseWholeUnitNightRate(
  partyRate: OfferRateView | null,
  generic: (OfferRateView | null)[],
): WholeUnitNightRate {
  const genericRates = generic.filter(
    (rate): rate is OfferRateView =>
      rate != null &&
      rate.priceComponent === 'base' &&
      rate.partyBasis === 'unit' &&
      rate.priceUnit === 'per_night',
  );
  const candidates = [...(partyRate ? [partyRate] : []), ...genericRates];
  const manual = candidates.filter((rate) => rate.rateOrigin === 'manual_override');
  if (manual.length > 0) return agreeing(manual);
  if (partyRate) return { rate: partyRate, ambiguous: false };
  if (genericRates.length === 0) return { rate: null, ambiguous: false };
  return agreeing(genericRates);
}

export type StayComparisonRequest = {
  party: EstimateParty;
  checkIn: string;
  checkOut: string;
  requireVerifiedPrivatePoolVilla: boolean;
};

export type StayCostLine = {
  component: string;
  label: string;
  rateVersionId: string;
  rateOrigin: string;
  occupancyCode: string;
  quantity: number;
  unitAmount: string;
  amount: string;
};

export type StayPriceKind = 'supplier_confirmed' | 'estimate' | 'unknown';

export type StayOptionResult = {
  unitId: string;
  placeId: string;
  unitKind: 'room' | 'whole_unit';
  offerCode: string;
  basis: 'whole_unit_for_party_and_stay' | 'rooms_for_party_and_stay';
  unitsNeeded: number | null;
  nights: number;
  currency: string | null;
  totalAmount: string | null;
  lines: StayCostLine[];
  priceKind: StayPriceKind;
  manualOverrideLines: number;
  taxStatus: 'included' | 'not_included' | 'unknown';
  verifiedPrivatePoolVilla: boolean;
  eligible: boolean;
  comparable: boolean;
  reservable: boolean;
  blockers: string[];
};

export type StayComparison = {
  results: StayOptionResult[];
  ranked: string[];
  cheapestUnitId: string | null;
  blockers: string[];
};

export function unitsNeeded(
  unit: Pick<AccommodationUnitView, 'unitKind' | 'maxOccupancy' | 'maxAdults' | 'maxChildren'>,
  party: EstimateParty,
): { count: number | null; blockers: string[] } {
  const guests = party.adults + party.children;
  if (unit.unitKind === 'whole_unit') {
    const fits =
      party.adults <= unit.maxAdults &&
      party.children <= unit.maxChildren &&
      guests <= unit.maxOccupancy;
    return fits ? { count: 1, blockers: [] } : { count: null, blockers: ['party_exceeds_unit_occupancy'] };
  }
  if (party.children > 0 && unit.maxChildren === 0) {
    return { count: null, blockers: ['room_does_not_accept_children'] };
  }
  const count = Math.max(
    Math.ceil(party.adults / unit.maxAdults),
    Math.ceil(guests / unit.maxOccupancy),
    party.children > 0 ? Math.ceil(party.children / unit.maxChildren) : 0,
    1,
  );
  if (count > party.adults) {
    return { count: null, blockers: ['not_enough_adults_for_rooms'] };
  }
  return { count, blockers: [] };
}

function feeQuantity(rate: OfferRateView, units: number, nights: number, party: EstimateParty): number {
  const guests = party.adults + party.children;
  let perStay: number;
  if (rate.priceUnit === 'per_person') {
    perStay = guests;
  } else {
    switch (rate.partyBasis) {
      case 'unit':
        perStay = units;
        break;
      case 'adult':
        perStay = party.adults;
        break;
      case 'child':
        perStay = party.children;
        break;
      default:
        perStay = 1;
    }
  }
  return rate.priceUnit === 'per_night' ? perStay * nights : perStay;
}

export function priceStayOption(request: StayComparisonRequest, option: StayOptionInput): StayOptionResult {
  const nights = eachLocalNight(request.checkIn, request.checkOut);
  const { unit } = option;
  const blockers: string[] = [];
  const needed = unitsNeeded(unit, request.party);
  blockers.push(...needed.blockers);

  const verifiedPrivatePoolVilla = unit.verifiedPrivatePoolVilla === true;
  if (request.requireVerifiedPrivatePoolVilla && !verifiedPrivatePoolVilla) {
    blockers.push(unit.unitKind === 'room' ? 'room_is_not_a_private_pool_villa' : 'not_verified_private_pool_villa');
  }

  const charges: { rate: OfferRateView; quantity: number; label: string }[] = [];
  for (const night of nights) {
    const rate = option.baseByNight.get(night) ?? null;
    if (!rate) {
      blockers.push(option.ambiguousNights?.includes(night) ? `ambiguous_rate:${night}` : `missing_rate:${night}`);
      continue;
    }
    if (rate.priceUnit !== 'per_night' || rate.partyBasis !== 'unit') {
      blockers.push(`unsupported_base_rate:${night}`);
      continue;
    }
    charges.push({ rate, quantity: needed.count ?? 0, label: `Night ${night}` });
  }
  if (option.cleaning) {
    charges.push({
      rate: option.cleaning,
      quantity: feeQuantity(option.cleaning, needed.count ?? 0, nights.length, request.party),
      label: 'Cleaning fee',
    });
  }
  for (const fee of option.mandatoryFees) {
    const quantity = feeQuantity(fee, needed.count ?? 0, nights.length, request.party);
    if (quantity === 0) continue;
    charges.push({ rate: fee, quantity, label: `Mandatory fee (${fee.partyBasis})` });
  }

  const currencies = new Set(charges.map((charge) => charge.rate.currency));
  const currency = currencies.size === 1 ? [...currencies][0]! : null;
  if (currencies.size > 1) blockers.push('mixed_source_currency');

  const lines: StayCostLine[] = [];
  let total: bigint | null = needed.count == null ? null : 0n;
  for (const charge of charges) {
    const { rate } = charge;
    const amount =
      rate.amountKind === 'explicit_free' ? 0 : rate.amountKind === 'unknown' ? null : rate.amount;
    if (amount == null) {
      blockers.push(`unknown_amount:${rate.priceComponent}`);
      total = null;
      continue;
    }
    const minorUnits = minorUnitsForCurrency(rate.currency);
    const unitMinor = toMinorUnits(amount, minorUnits);
    const lineMinor = unitMinor * BigInt(charge.quantity);
    if (total != null) total += lineMinor;
    lines.push({
      component: rate.priceComponent,
      label: charge.label,
      rateVersionId: rate.id,
      rateOrigin: rate.rateOrigin ?? 'legacy',
      occupancyCode: rate.occupancyCode,
      quantity: charge.quantity,
      unitAmount: fromMinorUnits(unitMinor, minorUnits),
      amount: fromMinorUnits(lineMinor, minorUnits),
    });
  }
  if (currency == null) total = null;

  const taxes = new Set(charges.map((charge) => charge.rate.taxInclusion));
  const taxStatus: StayOptionResult['taxStatus'] =
    charges.length > 0 && taxes.size === 1 && taxes.has('inclusive')
      ? 'included'
      : taxes.has('exclusive') && !taxes.has('unknown')
        ? 'not_included'
        : 'unknown';
  if (taxStatus !== 'included') blockers.push(`tax_${taxStatus}`);

  const priced =
    total != null &&
    blockers.every(
      (blocker) =>
        !blocker.startsWith('missing_rate') &&
        !blocker.startsWith('ambiguous_rate') &&
        !blocker.startsWith('unsupported_base_rate'),
    );
  const allConfirmed = charges.length > 0 && charges.every((charge) => charge.rate.rateOrigin === 'supplier_confirmed');
  const priceKind: StayPriceKind = !priced ? 'unknown' : allConfirmed ? 'supplier_confirmed' : 'estimate';
  const eligible =
    needed.count != null && !(request.requireVerifiedPrivatePoolVilla && !verifiedPrivatePoolVilla);
  const comparable = eligible && priced && taxStatus === 'included';
  if (priceKind !== 'supplier_confirmed') blockers.push('supplier_confirmation_required');
  if (option.availabilityStatus !== 'available') blockers.push(`availability_${option.availabilityStatus}`);

  return {
    unitId: unit.id,
    placeId: unit.placeId,
    unitKind: unit.unitKind,
    offerCode: option.offerCode,
    basis: unit.unitKind === 'whole_unit' ? 'whole_unit_for_party_and_stay' : 'rooms_for_party_and_stay',
    unitsNeeded: needed.count,
    nights: nights.length,
    currency,
    totalAmount: priced && currency ? fromMinorUnits(total!, minorUnitsForCurrency(currency)) : null,
    lines,
    priceKind,
    manualOverrideLines: lines.filter((line) => line.rateOrigin === 'manual_override').length,
    taxStatus,
    verifiedPrivatePoolVilla,
    eligible,
    comparable,
    reservable:
      comparable && priceKind === 'supplier_confirmed' && option.availabilityStatus === 'available',
    blockers: [...new Set(blockers)],
  };
}

export function compareStayOptions(request: StayComparisonRequest, options: StayOptionInput[]): StayComparison {
  const results = options.map((option) => priceStayOption(request, option));
  const comparable = results.filter((result) => result.comparable);
  const currencies = new Set(comparable.map((result) => result.currency));
  if (currencies.size > 1) {
    return { results, ranked: [], cheapestUnitId: null, blockers: ['mixed_currency_comparison'] };
  }
  const minor = (result: StayOptionResult) =>
    toMinorUnits(result.totalAmount!, minorUnitsForCurrency(result.currency!));
  const ranked = [...comparable]
    .sort((a, b) => {
      const diff = minor(a) - minor(b);
      return diff < 0n ? -1 : diff > 0n ? 1 : a.unitId.localeCompare(b.unitId);
    })
    .map((result) => result.unitId);
  return { results, ranked, cheapestUnitId: ranked[0] ?? null, blockers: [] };
}
