import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizePlannerRequest,
  checkOutFrom,
  plannerLocalToday,
} from '../src/modules/planner/domain/normalize.ts';
import { tagsForInterests } from '../src/modules/planner/domain/interest-tags.ts';

test('normalize exact dates derives nights and rejects conflicts', () => {
  const n = normalizePlannerRequest({
    destination: 'phuket',
    dateMode: 'exact',
    checkIn: '2026-08-01',
    checkOut: '2026-08-04',
    adults: 2,
    interests: ['culture', 'food'],
  });
  assert.equal(n.nights, 3);
  assert.deepEqual(n.candidateCheckIns, ['2026-08-01']);
  assert.equal(n.destinationScope, 'phuket');
  assert.ok(n.interestTags.includes('heritage'));

  assert.throws(
    () =>
      normalizePlannerRequest({
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2026-08-01',
        checkOut: '2026-08-04',
        nights: 2,
        adults: 2,
      }),
    (err: unknown) => {
      const detail = (err as { getResponse?: () => { detail?: string }; message?: string })
        .getResponse?.() as { detail?: string } | undefined;
      const text = `${detail?.detail ?? ''} ${(err as Error).message ?? ''}`;
      return /conflicts/i.test(text);
    },
  );
});

test('normalize help_me_choose stays in Phuket pilot scope', () => {
  const n = normalizePlannerRequest({
    destination: 'help_me_choose',
    dateMode: 'flexible_month',
    preferredMonth: 8,
    preferredYear: 2026,
    nights: 3,
    adults: 1,
    asOfDate: '2026-07-01',
  });
  assert.equal(n.destinationScope, 'phuket');
  assert.equal(n.candidateCheckIns[0], '2026-08-01');
  assert.ok(n.candidateCheckIns.includes('2026-08-15'));
  assert.ok(n.candidateCheckIns.length <= 14);
});

const flexibleMonth = (preferredYear: number, preferredMonth: number, asOfDate?: string) =>
  normalizePlannerRequest({
    destination: 'phuket',
    dateMode: 'flexible_month',
    preferredMonth,
    preferredYear,
    nights: 3,
    adults: 2,
    ...(asOfDate ? { asOfDate } : {}),
  });

test('flexible_month in the current month starts on the planner local date', (t) => {
  const n = flexibleMonth(2026, 12, '2026-12-23');
  assert.equal(n.candidateCheckIns[0], '2026-12-23');
  assert.ok(n.candidateCheckIns.every((d) => d >= '2026-12-23'), n.candidateCheckIns.join(','));
  assert.equal(n.candidateCheckIns.at(-1), '2026-12-28');

  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-22T18:00:00Z') });
  const live = normalizePlannerRequest({
    destination: 'phuket',
    dateMode: 'flexible_month',
    preferredMonth: 12,
    preferredYear: 2026,
    nights: 3,
    adults: 2,
    asOfDate: '2026-12-23',
  }, { liveItineraryPilot: true });
  assert.deepEqual(live.candidateCheckIns, ['2026-12-23', '2026-12-25', '2026-12-28']);
});

test('flexible_month in a future month keeps the full deterministic order', () => {
  const n = flexibleMonth(2027, 1, '2026-12-23');
  assert.deepEqual(n.candidateCheckIns.slice(0, 3), ['2027-01-01', '2027-01-15', '2027-01-02']);
  assert.equal(n.candidateCheckIns.length, 14);
});

test('flexible_month rejects a past month and a month with no start left', () => {
  const detailMatches = (pattern: RegExp) => (err: unknown) =>
    pattern.test((err as { detail?: string }).detail ?? '');
  assert.throws(() => flexibleMonth(2026, 11, '2026-12-23'), detailMatches(/already passed/));
  assert.throws(() => flexibleMonth(2025, 12, '2026-12-23'), detailMatches(/already passed/));
  assert.throws(() => flexibleMonth(2026, 12, '2026-12-30'), detailMatches(/no remaining start dates/));
});

test('planner local date follows Asia/Bangkok, not UTC', () => {
  // 2026-12-23T18:30Z is already 2026-12-24 01:30 in Bangkok.
  assert.equal(plannerLocalToday(new Date('2026-12-23T18:30:00Z')), '2026-12-24');
  assert.equal(plannerLocalToday(new Date('2026-12-23T16:59:00Z')), '2026-12-23');
});

test('normalize flexible_range is bounded and deterministic', () => {
  const a = normalizePlannerRequest({
    destination: 'phuket',
    dateMode: 'flexible_range',
    flexibleFrom: '2026-09-01',
    flexibleTo: '2026-09-10',
    nights: 3,
    adults: 2,
  });
  const b = normalizePlannerRequest({
    destination: 'phuket',
    dateMode: 'flexible_range',
    flexibleFrom: '2026-09-01',
    flexibleTo: '2026-09-10',
    nights: 3,
    adults: 2,
  });
  assert.deepEqual(a.candidateCheckIns, b.candidateCheckIns);
  assert.equal(a.candidateCheckIns[0], '2026-09-01');
  assert.equal(checkOutFrom('2026-09-01', 3), '2026-09-04');
});

test('unsupported flights inclusion surfaces limitation; hard all-in blocks', () => {
  const n = normalizePlannerRequest({
    destination: 'phuket',
    dateMode: 'exact',
    checkIn: '2026-08-01',
    checkOut: '2026-08-03',
    adults: 2,
    budgetKind: 'hard_cap',
    budgetAmountMinor: 100000,
    budgetInclusions: ['stays', 'activities', 'flights'],
  });
  assert.ok(n.limitations.some((l) => l.code === 'unsupported_budget_inclusion'));
  assert.ok(n.limitations.some((l) => l.code === 'hard_budget_unsupported_inclusions'));
});

test('interest tag map is stable', () => {
  assert.deepEqual(tagsForInterests(['nature', 'culture']), [
    'beach',
    'heritage',
    'historic',
    'islands',
    'old_town',
    'spa',
    'viewpoint',
  ]);
});

test('normalize rejects impossible calendar dates and derives occupancy', () => {
  assert.throws(
    () =>
      normalizePlannerRequest({
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2027-02-30',
        checkOut: '2027-03-03',
        adults: 2,
      }),
    (err: unknown) => {
      const detail = (err as { getResponse?: () => { detail?: string } }).getResponse?.() as
        | { detail?: string }
        | undefined;
      return /calendar date/i.test(detail?.detail ?? '');
    },
  );

  const n = normalizePlannerRequest({
    destination: 'phuket',
    dateMode: 'exact',
    checkIn: '2026-08-01',
    checkOut: '2026-08-03',
    adults: 2,
    childrenAges: [8],
    occupancyCode: '2a',
    budgetAmountMinor: 1000,
    budgetCurrency: 'EGP',
    displayCurrency: 'THB',
    budgetInclusions: ['stays', 'meals'],
  });
  assert.equal(n.occupancyCode, '2a1c');
  assert.equal(n.displayCurrency, 'EGP');
  assert.ok(n.limitations.some((l) => l.code === 'occupancy_code_derived'));
  assert.ok(n.unsupportedInclusions.includes('meals'));
});
