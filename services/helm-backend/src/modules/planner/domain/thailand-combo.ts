import { AppException } from '../../../common/errors/app.exception';
import type { PlannerDestinationScope, PlannerGenerateRequest, PlannerLimitation } from './types';
import { ALL_IN_DOMESTIC_BKK_HKT } from './quotes/mock-all-in-quotes.v1';
import { THAILAND_COMBO_DOMESTIC_LEG } from './destination-airports';

export const THAILAND_COMBO_MOCK_MOVE_LABEL =
  `Fly ${THAILAND_COMBO_DOMESTIC_LEG.from} → ${THAILAND_COMBO_DOMESTIC_LEG.to} (domestic move)`;
export const THAILAND_COMBO_MOCK_RETURN_LABEL = 'Fly HKT → CAI (open-jaw return)';
export const THAILAND_COMBO_UNCONFIRMED_RETURN_LABEL =
  'Return flight still being confirmed';

export type PlannerTripSegmentInput = {
  destination: PlannerDestinationScope;
  nights: number;
  stayAreaSlug?: string;
};

export type ValidatedThailandCombo = {
  segments: Array<Required<Pick<PlannerTripSegmentInput, 'destination' | 'nights'>> & {
    stayAreaSlug?: string;
  }>;
  totalNights: number;
  limitations: PlannerLimitation[];
};

/**
 * Bangkok+Phuket combo must always overnight Bangkok first, then Phuket.
 * Single-city segments are rejected here — use the normal personalize path.
 */
export function validateThailandComboSegments(
  segments: readonly PlannerTripSegmentInput[] | undefined,
): ValidatedThailandCombo {
  if (!segments || segments.length < 2) {
    throw AppException.validation('thailand combo requires at least two segments');
  }
  if (segments.length > 2) {
    throw AppException.validation('thailand combo v1 supports exactly two segments (bangkok then phuket)');
  }

  const normalized = segments.map((segment, index) => {
    if (segment.destination !== 'bangkok' && segment.destination !== 'phuket') {
      throw AppException.validation(`segments[${index}].destination must be bangkok or phuket`);
    }
    if (!Number.isInteger(segment.nights) || segment.nights < 1 || segment.nights > 14) {
      throw AppException.validation(`segments[${index}].nights must be an integer between 1 and 14`);
    }
    return {
      destination: segment.destination,
      nights: segment.nights,
      stayAreaSlug: segment.stayAreaSlug?.trim() || undefined,
    };
  });

  const scopes = normalized.map((s) => s.destination);
  if (!(scopes[0] === 'bangkok' && scopes[1] === 'phuket')) {
    throw AppException.validation(
      'thailand combo overnight order must be bangkok then phuket (Cairo → Bangkok → Phuket → home)',
    );
  }

  const totalNights = normalized.reduce((sum, s) => sum + s.nights, 0);
  if (totalNights > 14) {
    throw AppException.validation('combined segment nights must not exceed 14');
  }

  return {
    segments: normalized,
    totalNights,
    limitations: [
      {
        code: 'thailand_combo_bkk_then_hkt',
        message:
          'Combo overnight order is Bangkok then Phuket. International open-jaw is origin→BKK and HKT→origin; domestic BKK→HKT is priced as a synthetic observation until live domestic quotes land.',
      },
    ],
  };
}

/** Build a single-city personalize/generate body for one combo segment. */
export function segmentToPlannerRequest(
  raw: PlannerGenerateRequest,
  segment: ValidatedThailandCombo['segments'][number],
  checkIn: string,
): PlannerGenerateRequest {
  const checkOut = addDays(checkIn, segment.nights);
  // Single-city packer does not price open-jaw flights/transfers; combo compose does.
  const segmentInclusions = (raw.budgetInclusions ?? ['stays', 'activities']).filter(
    (item) => item !== 'flights' && item !== 'transfers',
  );
  return {
    ...raw,
    destination: segment.destination,
    dateMode: 'exact',
    checkIn,
    checkOut,
    nights: segment.nights,
    budgetInclusions: segmentInclusions.length > 0 ? segmentInclusions : ['stays'],
    // Segment path is single-city; clear multi-segment recursion.
    segments: undefined,
  };
}

export function domesticMoveLimitation(): PlannerLimitation {
  return {
    code: 'thailand_combo_domestic_leg',
    message: `Domestic ${THAILAND_COMBO_DOMESTIC_LEG.from}→${THAILAND_COMBO_DOMESTIC_LEG.to} priced as ${ALL_IN_DOMESTIC_BKK_HKT.label} (${ALL_IN_DOMESTIC_BKK_HKT.amount} ${ALL_IN_DOMESTIC_BKK_HKT.sourceCurrency} ${ALL_IN_DOMESTIC_BKK_HKT.partyBasis}). Synthetic — not a live airfare.`,
    field: 'segments',
  };
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
