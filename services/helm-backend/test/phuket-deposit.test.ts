import assert from 'node:assert/strict';
import test from 'node:test';
import {
  balanceDueDateOneMonthBefore,
  canCollectPlannerBalance,
  daysInMonthUtc,
  splitDepositBalance,
} from '../src/modules/bookings/domain/phuket-deposit.ts';

test('deposit split floors half and remainder sums to total', () => {
  assert.deepEqual(splitDepositBalance({
    totalMinor: 100, tripStartYmd: '2027-06-15', checkoutYmd: '2026-12-01',
  }), {
    totalMinor: 100,
    depositMinor: 50,
    balanceMinor: 50,
    collectFullUpfront: false,
    balanceDueDate: '2027-05-15',
  });
  assert.deepEqual(splitDepositBalance({
    totalMinor: 101, tripStartYmd: '2027-06-15', checkoutYmd: '2026-12-01',
  }), {
    totalMinor: 101,
    depositMinor: 50,
    balanceMinor: 51,
    collectFullUpfront: false,
    balanceDueDate: '2027-05-15',
  });
  const odd = splitDepositBalance({
    totalMinor: 5_260_001, tripStartYmd: '2027-03-16', checkoutYmd: '2026-12-05',
  });
  assert.equal(odd.depositMinor + odd.balanceMinor, odd.totalMinor);
});

test('balance due date clamps end-of-month', () => {
  assert.equal(daysInMonthUtc(2027, 2), 28);
  assert.equal(balanceDueDateOneMonthBefore('2027-03-31'), '2027-02-28');
  assert.equal(balanceDueDateOneMonthBefore('2028-03-31'), '2028-02-29');
  assert.equal(balanceDueDateOneMonthBefore('2027-01-31'), '2026-12-31');
  assert.equal(balanceDueDateOneMonthBefore('2027-05-01'), '2027-04-01');
});

test('checkout on or after deadline collects 100% upfront', () => {
  const full = splitDepositBalance({
    totalMinor: 10_000,
    tripStartYmd: '2027-03-16',
    checkoutYmd: '2027-02-16',
  });
  assert.equal(full.collectFullUpfront, true);
  assert.equal(full.depositMinor, 10_000);
  assert.equal(full.balanceMinor, 0);
  assert.equal(full.balanceDueDate, null);

  const stillDeposit = splitDepositBalance({
    totalMinor: 10_000,
    tripStartYmd: '2027-03-16',
    checkoutYmd: '2027-02-15',
  });
  assert.equal(stillDeposit.collectFullUpfront, false);
  assert.equal(stillDeposit.balanceDueDate, '2027-02-16');
});

test('planner balance is collectable only while unrefunded, confirmed and outstanding', () => {
  const eligible = {
    bookingKind: 'thailand_combo', paymentStatus: 'deposit_paid', totalMinor: 2_000_000, amountPaidMinor: 600_000,
    amountRefundedMinor: 0, refundPendingMinor: 0, allServicesConfirmed: true,
  };
  assert.equal(canCollectPlannerBalance(eligible), true);
  assert.equal(canCollectPlannerBalance({ ...eligible, bookingKind: 'phuket_planner' }), true);
  assert.equal(canCollectPlannerBalance({ ...eligible, bookingKind: 'bali_stay_mock' }), true);
  for (const blocked of [
    { bookingKind: 'ubud_demo' },
    { amountRefundedMinor: 100_000 },
    { refundPendingMinor: 50_000 },
    { allServicesConfirmed: false },
    { paymentStatus: 'paid_in_full' },
    { amountPaidMinor: 2_000_000 },
    { bookingKind: 'demo' },
    { bookingKind: null },
  ]) {
    assert.equal(canCollectPlannerBalance({ ...eligible, ...blocked }), false, JSON.stringify(blocked));
  }
});
