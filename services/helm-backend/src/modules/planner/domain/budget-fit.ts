import type { EstimateResult } from '../../pricing/domain/estimate-types';
import type {
  NormalizedPlannerRequest,
  PlannerBudgetInclusion,
  PlannerLimitation,
} from './types';

/** Inclusions the Prompt 2 estimate can price today (flag-off path). */
export const PRICED_INCLUSIONS: readonly PlannerBudgetInclusion[] = ['stays', 'activities'];

/** Inclusions priced by the mock all-in or live itinerary composers. */
export const ALL_IN_PRICED_INCLUSIONS: readonly PlannerBudgetInclusion[] = [
  'stays',
  'activities',
  'flights',
  'transfers',
];

export function pricedInclusionsFor(
  pricesFlightsAndTransfers: boolean,
): readonly PlannerBudgetInclusion[] {
  return pricesFlightsAndTransfers ? ALL_IN_PRICED_INCLUSIONS : PRICED_INCLUSIONS;
}

/** Inclusions that require priced coverage but are not yet on the estimate. */
export function unpricedRequiredInclusions(
  inclusions: readonly PlannerBudgetInclusion[],
  pricesFlightsAndTransfers = false,
): PlannerBudgetInclusion[] {
  const priced = pricedInclusionsFor(pricesFlightsAndTransfers);
  return inclusions.filter((i) => !priced.includes(i));
}

export type BudgetFitResult = {
  hardBudgetFit: boolean | null;
  limitations: PlannerLimitation[];
  /** When true, caller should treat this as a hard-budget no-match / incomplete path. */
  blocksHardBudget: boolean;
  blocking?: PlannerLimitation;
};

/**
 * Compare estimate totals to the traveler budget in budgetCurrency.
 * displayCurrency on the estimate must already equal budgetCurrency (caller responsibility),
 * or totals are treated as incomplete for hard-budget purposes.
 */
export function evaluateBudgetFit(args: {
  normalized: NormalizedPlannerRequest;
  estimate: EstimateResult;
}): BudgetFitResult {
  const { normalized, estimate } = args;
  const limitations: PlannerLimitation[] = [];
  const pricesFlightsAndTransfers =
    normalized.allInMockBudget || normalized.liveItineraryPilot;
  const unpriced = unpricedRequiredInclusions(
    normalized.budgetInclusions,
    pricesFlightsAndTransfers,
  );

  for (const inc of unpriced) {
    limitations.push({
      code: 'unpriced_budget_inclusion',
      message: `Budget inclusion "${inc}" has no priced line items in the estimate and cannot satisfy a hard budget`,
      field: 'budgetInclusions',
    });
  }

  if (normalized.budgetInclusions.includes('stays')) {
    const hasStay = estimate.lineItems.some(
      (l) =>
        l.kind === 'accommodation_night' ||
        l.kind === 'cleaning_fee' ||
        l.key.startsWith('allin-stay'),
    );
    if (!hasStay) {
      limitations.push({
        code: 'missing_priced_inclusion',
        message: 'Budget includes stays but the estimate has no accommodation lines',
        field: 'budgetInclusions',
      });
    }
  }

  if (normalized.budgetInclusions.includes('activities')) {
    const hasExp = estimate.lineItems.some(
      (l) =>
        l.kind === 'experience' ||
        l.key.startsWith('allin-activity') ||
        (l.kind === 'transport' &&
          !l.key.startsWith('allin-transfer') &&
          !l.key.startsWith('allin-flight')),
    );
    if (
      normalized.budgetKind === 'hard_cap' &&
      !hasExp &&
      (estimate.normalizedInputs.experiences?.length ?? 0) > 0
    ) {
      limitations.push({
        code: 'missing_priced_inclusion',
        message: 'Budget includes activities but experience prices are missing',
        field: 'budgetInclusions',
      });
    }
  }

  if (pricesFlightsAndTransfers && normalized.budgetInclusions.includes('flights')) {
    const hasFlight = estimate.lineItems.some(
      (l) => l.key.startsWith('allin-flight') || l.key.startsWith('live-flight'),
    );
    if (!hasFlight) {
      limitations.push({
        code: 'missing_priced_inclusion',
        message: 'Budget includes flights but no flight quote was priced',
        field: 'budgetInclusions',
      });
    }
  }

  if (pricesFlightsAndTransfers && normalized.budgetInclusions.includes('transfers')) {
    const hasTransfer = estimate.lineItems.some(
      (l) => l.key.startsWith('allin-transfer') || l.key.startsWith('live-transfer'),
    );
    if (!hasTransfer) {
      limitations.push({
        code: 'missing_priced_inclusion',
        message: 'Budget includes airport transfers but no transfer quote was priced',
        field: 'budgetInclusions',
      });
    }
  }

  if (normalized.budgetAmountMinor == null) {
    return { hardBudgetFit: null, limitations, blocksHardBudget: false };
  }

  const currencyMismatch = estimate.totals.currency !== normalized.budgetCurrency;
  if (currencyMismatch) {
    limitations.push({
      code: 'budget_currency_mismatch',
      message: `Estimate total currency ${estimate.totals.currency} does not match budget currency ${normalized.budgetCurrency}`,
      field: 'budgetCurrency',
    });
  }

  const incomplete =
    !estimate.completeness.hardBudgetEligible ||
    currencyMismatch ||
    unpriced.length > 0 ||
    limitations.some((l) => l.code === 'missing_priced_inclusion');

  if (normalized.budgetKind === 'hard_cap') {
    if (incomplete) {
      const blocking: PlannerLimitation = {
        code: 'hard_budget_incomplete_estimate',
        message:
          'Hard budget cannot be evaluated because required costs are unknown, unpriced, or not in the budget currency',
        field: 'budgetKind',
      };
      return {
        hardBudgetFit: false,
        limitations: [...limitations, blocking],
        blocksHardBudget: true,
        blocking,
      };
    }
    const total = estimate.totals.groupTotalMinor ?? estimate.totals.groupSubtotalMinor;
    if (total == null) {
      const blocking: PlannerLimitation = {
        code: 'hard_budget_incomplete_estimate',
        message: 'Hard budget cannot be evaluated because the estimate total is missing',
        field: 'budgetAmountMinor',
      };
      return {
        hardBudgetFit: false,
        limitations: [...limitations, blocking],
        blocksHardBudget: true,
        blocking,
      };
    }
    const fit = total <= normalized.budgetAmountMinor;
    if (!fit) {
      const blocking: PlannerLimitation = {
        code: 'hard_budget_exceeded',
        message: `Estimated total ${total} ${normalized.budgetCurrency} exceeds hard budget ${normalized.budgetAmountMinor}`,
        field: 'budgetAmountMinor',
      };
      return {
        hardBudgetFit: false,
        limitations: [...limitations, blocking],
        blocksHardBudget: true,
        blocking,
      };
    }
    return { hardBudgetFit: true, limitations, blocksHardBudget: false };
  }

  // Target budget: never claim fit when incomplete / currency mismatch / unpriced inclusions.
  if (incomplete) {
    return { hardBudgetFit: null, limitations, blocksHardBudget: false };
  }
  const total = estimate.totals.groupTotalMinor ?? estimate.totals.groupSubtotalMinor;
  return {
    hardBudgetFit: total != null ? total <= normalized.budgetAmountMinor : null,
    limitations,
    blocksHardBudget: false,
  };
}
