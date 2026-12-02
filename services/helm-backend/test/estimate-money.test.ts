import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyGrossMargin,
  convertCurrency,
  divideMinor,
  eachLocalNight,
  fromMinorUnits,
  multiplyDecimals,
  toMinorUnits,
  yearMonthOf,
} from '../src/modules/pricing/domain/estimate-money.ts';

test('toMinorUnits half_up and half_even', () => {
  assert.equal(toMinorUnits('10.005', 2, 'half_up'), 1001n);
  assert.equal(toMinorUnits('10.005', 2, 'half_even'), 1000n);
  assert.equal(toMinorUnits('10.015', 2, 'half_even'), 1002n);
  assert.equal(fromMinorUnits(1001n, 2), '10.01');
});

test('signed floor and ceil preserve direction', () => {
  assert.equal(toMinorUnits('-10.001', 2, 'floor'), -1001n);
  assert.equal(toMinorUnits('-10.001', 2, 'ceil'), -1000n);
  assert.equal(toMinorUnits('10.001', 2, 'floor'), 1000n);
  assert.equal(toMinorUnits('10.001', 2, 'ceil'), 1001n);
});

test('zero-decimal currency and fractional FX tails', () => {
  assert.equal(toMinorUnits('123.4', 0, 'half_up'), 123n);
  assert.equal(toMinorUnits('123.5', 0, 'half_up'), 124n);
  // 100 JPY * 0.481 = 48.1 EGP → 48 minor with half_up at 0 decimals? display EGP has 2.
  const egp = convertCurrency(100n, 0, 2, '0.481', 'half_up');
  assert.equal(egp, 4810n); // 48.10
  const frac = multiplyDecimals('10.004', '1.005', 2, 'half_up');
  assert.equal(frac, 1005n); // 10.05402 → 10.05
});

test('per-person division uses rounding policy', () => {
  assert.equal(divideMinor(10001n, 3, 'half_up'), 3334n);
  assert.equal(divideMinor(10001n, 3, 'floor'), 3333n);
  assert.equal(divideMinor(-10001n, 3, 'ceil'), -3333n);
  assert.equal(divideMinor(-10001n, 3, 'floor'), -3334n);
});

test('eachLocalNight excludes checkout and crosses months', () => {
  const nights = eachLocalNight('2026-01-30', '2026-02-02');
  assert.deepEqual(nights, ['2026-01-30', '2026-01-31', '2026-02-01']);
  assert.equal(yearMonthOf('2026-01-31'), '2026-01-01');
  assert.equal(yearMonthOf('2026-02-01'), '2026-02-01');
});

test('FX convert and gross margin 20%', () => {
  const egp = convertCurrency(10000n, 2, 2, '1.4', 'half_up');
  assert.equal(egp, 14000n);
  const { pricedMinor, marginMinor } = applyGrossMargin(60000n, '0.2', 'half_up', 0);
  assert.equal(pricedMinor, 75000n);
  assert.equal(marginMinor, 15000n);
});
