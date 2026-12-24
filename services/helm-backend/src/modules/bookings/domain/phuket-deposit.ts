/**
 * Phuket planner deposit / balance split (integer minor units).
 *
 * Rounding: deposit = floor(total / 2); balance = total - deposit.
 * The two parts always sum exactly to the accepted total.
 */

export type DepositSplit = {
  totalMinor: number;
  depositMinor: number;
  balanceMinor: number;
  /** When true, collect 100% at checkout (no later balance). */
  collectFullUpfront: boolean;
  balanceDueDate: string | null;
};

/** Calendar days in month (1–12). Leap years use UTC Feb 29. */
export function daysInMonthUtc(year: number, month1to12: number): number {
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}

/**
 * One calendar month before a local trip start date (YYYY-MM-DD).
 * End-of-month: if the start day does not exist in the prior month,
 * clamp to that month's last day (e.g. 2027-03-31 → 2027-02-28).
 */
export function balanceDueDateOneMonthBefore(tripStartYmd: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tripStartYmd)) {
    throw new Error(`Invalid trip start date: ${tripStartYmd}`);
  }
  const [ys, ms, ds] = tripStartYmd.split('-').map(Number) as [number, number, number];
  let year = ys;
  let month = ms - 1;
  if (month < 1) {
    month = 12;
    year -= 1;
  }
  const day = Math.min(ds, daysInMonthUtc(year, month));
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Whether the traveler may pay the remaining balance now. Any refund, pending or
 * succeeded, closes balance collection: the earlier balance is no longer due.
 */
export function canCollectPlannerBalance(args: {
  bookingKind: string | null | undefined;
  paymentStatus: string | null | undefined;
  totalMinor: number;
  amountPaidMinor: number;
  amountRefundedMinor: number;
  refundPendingMinor: number;
  allServicesConfirmed: boolean;
}): boolean {
  return (
    (args.bookingKind === 'phuket_planner' || args.bookingKind === 'thailand_combo' ||
      args.bookingKind === 'bali_stay_mock') &&
    args.paymentStatus === 'deposit_paid' &&
    args.totalMinor - args.amountPaidMinor > 0 &&
    args.amountRefundedMinor === 0 &&
    args.refundPendingMinor === 0 &&
    args.allServicesConfirmed
  );
}

export function splitDepositBalance(args: {
  totalMinor: number;
  tripStartYmd: string;
  /** Checkout calendar date in the trip's local zone (YYYY-MM-DD). */
  checkoutYmd: string;
}): DepositSplit {
  const totalMinor = args.totalMinor;
  if (!Number.isInteger(totalMinor) || totalMinor < 1) {
    throw new Error('totalMinor must be a positive integer');
  }
  const balanceDueDate = balanceDueDateOneMonthBefore(args.tripStartYmd);
  const collectFullUpfront = args.checkoutYmd >= balanceDueDate;
  if (collectFullUpfront) {
    return {
      totalMinor,
      depositMinor: totalMinor,
      balanceMinor: 0,
      collectFullUpfront: true,
      balanceDueDate: null,
    };
  }
  const depositMinor = Math.floor(totalMinor / 2);
  const balanceMinor = totalMinor - depositMinor;
  return {
    totalMinor,
    depositMinor,
    balanceMinor,
    collectFullUpfront: false,
    balanceDueDate,
  };
}
