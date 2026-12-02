import type { RoundingMode } from './estimate-types';

/** Decimal/minor-unit helpers with an explicit rounding policy. Avoid binary floats. */

export function scaleFactor(minorUnits: number): bigint {
  // Allow higher internal scales for FX/margin intermediates; public money uses 0–4.
  if (!Number.isInteger(minorUnits) || minorUnits < 0 || minorUnits > 16) {
    throw new Error(`unsupported minor units: ${minorUnits}`);
  }
  return 10n ** BigInt(minorUnits);
}

export function normalizeDecimal(amount: number | string): string {
  if (typeof amount === 'number') {
    if (!Number.isFinite(amount)) throw new Error(`invalid decimal amount: ${amount}`);
    // Preserve integer and short decimals without scientific notation.
    const asString = Object.is(amount, -0) ? '0' : String(amount);
    if (/e/i.test(asString)) {
      return amount.toFixed(12).replace(/\.?0+$/, '') || '0';
    }
    return asString;
  }
  const trimmed = amount.trim();
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
    throw new Error(`invalid decimal amount: ${amount}`);
  }
  return trimmed;
}

/** Convert a decimal amount to minor units using the rounding mode (signed floor/ceil). */
export function toMinorUnits(
  amount: number | string,
  minorUnits: number,
  mode: RoundingMode = 'half_up',
): bigint {
  const factor = scaleFactor(minorUnits);
  const asString = normalizeDecimal(amount);
  const negative = asString.startsWith('-');
  const unsigned = negative ? asString.slice(1) : asString;
  const [wholeRaw, fracRaw = ''] = unsigned.split('.');
  const whole = BigInt(wholeRaw || '0');
  const padded = (fracRaw + '0'.repeat(minorUnits + 1)).slice(0, minorUnits + 1);
  const kept = padded.slice(0, minorUnits);
  const nextDigit = Number(padded.slice(minorUnits, minorUnits + 1) || '0');
  let absMinor = whole * factor + BigInt(kept || '0');
  if (shouldIncreaseMagnitude(mode, nextDigit, absMinor, negative)) {
    absMinor += 1n;
  }
  return negative ? -absMinor : absMinor;
}

function shouldIncreaseMagnitude(
  mode: RoundingMode,
  nextDigit: number,
  currentAbsMinor: bigint,
  negative: boolean,
): boolean {
  if (nextDigit === 0) return false;
  switch (mode) {
    case 'floor':
      // Toward -∞: increase magnitude only when negative.
      return negative;
    case 'ceil':
      // Toward +∞: increase magnitude only when positive.
      return !negative;
    case 'half_up':
      return nextDigit >= 5;
    case 'half_even': {
      if (nextDigit > 5) return true;
      if (nextDigit < 5) return false;
      return currentAbsMinor % 2n === 1n;
    }
    default:
      return nextDigit >= 5;
  }
}

export function fromMinorUnits(minor: bigint, minorUnits: number): string {
  const factor = scaleFactor(minorUnits);
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const whole = abs / factor;
  const frac = abs % factor;
  const fracStr = frac.toString().padStart(minorUnits, '0');
  const body = minorUnits === 0 ? whole.toString() : `${whole.toString()}.${fracStr}`;
  return negative ? `-${body}` : body;
}

/** Multiply two decimal strings with exact integer arithmetic, then round to target minor units. */
export function multiplyDecimals(
  a: number | string,
  b: number | string,
  resultMinorUnits: number,
  mode: RoundingMode,
): bigint {
  const left = normalizeDecimal(a);
  const right = normalizeDecimal(b);
  const leftNeg = left.startsWith('-');
  const rightNeg = right.startsWith('-');
  const leftAbs = leftNeg ? left.slice(1) : left;
  const rightAbs = rightNeg ? right.slice(1) : right;
  const [lw, lf = ''] = leftAbs.split('.');
  const [rw, rf = ''] = rightAbs.split('.');
  const product = BigInt(lw + lf) * BigInt(rw + rf);
  const productScale = lf.length + rf.length;
  const negative = leftNeg !== rightNeg;
  const targetScale = resultMinorUnits;

  if (productScale === targetScale) {
    return negative ? -product : product;
  }
  if (productScale < targetScale) {
    const scaled = product * 10n ** BigInt(targetScale - productScale);
    return negative ? -scaled : scaled;
  }

  const div = 10n ** BigInt(productScale - targetScale);
  const q = product / div;
  const r = product % div;
  let out = q;
  if (r > 0n) {
    if (mode === 'ceil' && !negative) out = q + 1n;
    else if (mode === 'floor' && negative) out = q + 1n;
    else if (mode === 'half_up' && r * 2n >= div) out = q + 1n;
    else if (mode === 'half_even' && (r * 2n > div || (r * 2n === div && q % 2n === 1n))) {
      out = q + 1n;
    }
  }
  return negative ? -out : out;
}

export function convertCurrency(
  amountMinor: bigint,
  fromMinorUnitsCount: number,
  toMinorUnitsCount: number,
  fxRate: number | string,
  mode: RoundingMode,
): bigint {
  const source = fromMinorUnits(amountMinor, fromMinorUnitsCount);
  return multiplyDecimals(source, fxRate, toMinorUnitsCount, mode);
}

export function applyGrossMargin(
  costMinor: bigint,
  marginRate: number | string,
  mode: RoundingMode,
  minorUnits: number,
): { pricedMinor: bigint; marginMinor: bigint } {
  const rate = Number(normalizeDecimal(marginRate));
  if (!(rate >= 0 && rate < 1)) {
    throw new Error(`invalid margin rate: ${marginRate}`);
  }
  const divisor = normalizeDecimal(1 - rate);
  // priced = cost / (1 - margin) = cost * (1/divisor)
  // Compute with high-scale reciprocal then multiply.
  const cost = fromMinorUnits(costMinor, minorUnits);
  const reciprocal = divideDecimals('1', divisor, 12, 'half_even');
  const priced = multiplyDecimals(cost, fromMinorUnits(reciprocal, 12), minorUnits, mode);
  return { pricedMinor: priced, marginMinor: priced - costMinor };
}

export function applyTax(
  baseMinor: bigint,
  taxRate: number | string,
  mode: RoundingMode,
  minorUnits: number,
): bigint {
  const rate = normalizeDecimal(taxRate);
  const n = Number(rate);
  if (!(n >= 0 && n < 1)) {
    throw new Error(`invalid tax rate: ${taxRate}`);
  }
  return multiplyDecimals(fromMinorUnits(baseMinor, minorUnits), rate, minorUnits, mode);
}

/** Divide minor units by a positive integer count with rounding. */
export function divideMinor(
  totalMinor: bigint,
  count: number,
  mode: RoundingMode,
): bigint {
  if (!Number.isInteger(count) || count <= 0) {
    throw new Error(`invalid divisor count: ${count}`);
  }
  const denom = BigInt(count);
  const negative = totalMinor < 0n;
  const abs = negative ? -totalMinor : totalMinor;
  const q = abs / denom;
  const r = abs % denom;
  let out = q;
  if (r !== 0n) {
    const twice = r * 2n;
    if (mode === 'ceil' && !negative) out = q + 1n;
    else if (mode === 'floor' && negative) out = q + 1n;
    else if (mode === 'half_up' && twice >= denom) out = q + 1n;
    else if (mode === 'half_even') {
      if (twice > denom || (twice === denom && q % 2n === 1n)) out = q + 1n;
    } else if (mode === 'ceil' || mode === 'floor') {
      // no-op for the other sign
    }
  }
  return negative ? -out : out;
}

function divideDecimals(
  numerator: string,
  denominator: string,
  resultMinorUnits: number,
  mode: RoundingMode,
): bigint {
  const num = normalizeDecimal(numerator);
  const den = normalizeDecimal(denominator);
  const numNeg = num.startsWith('-');
  const denNeg = den.startsWith('-');
  const numAbs = numNeg ? num.slice(1) : num;
  const denAbs = denNeg ? den.slice(1) : den;
  const [nw, nf = ''] = numAbs.split('.');
  const [dw, df = ''] = denAbs.split('.');
  const numInt = BigInt(nw + nf);
  const denInt = BigInt(dw + df);
  if (denInt === 0n) throw new Error('division by zero');
  // scale numerator to resultMinorUnits + guard digits
  const guard = 4;
  const numScale = nf.length;
  const denScale = df.length;
  const target = resultMinorUnits + guard;
  const scaledNum = numInt * 10n ** BigInt(target + denScale - numScale);
  const q = scaledNum / denInt;
  const negative = numNeg !== denNeg;
  // q is at (resultMinorUnits + guard) scale; round down to resultMinorUnits
  const trim = 10n ** BigInt(guard);
  const whole = q / trim;
  const rem = q % trim;
  const next = Number((rem * 10n) / trim);
  let out = whole;
  if (shouldIncreaseMagnitude(mode, next, whole, negative) || (mode === 'ceil' && !negative && rem > 0n) || (mode === 'floor' && negative && rem > 0n)) {
    if (mode === 'half_up' && rem * 2n >= trim) out = whole + 1n;
    else if (mode === 'half_even' && (rem * 2n > trim || (rem * 2n === trim && whole % 2n === 1n))) out = whole + 1n;
    else if (mode === 'ceil' && !negative && rem > 0n) out = whole + 1n;
    else if (mode === 'floor' && negative && rem > 0n) out = whole + 1n;
    else if (mode === 'half_up' && next >= 5) out = whole + 1n;
  }
  return negative ? -out : out;
}

export function eachLocalNight(checkIn: string, checkOut: string): string[] {
  assertIsoDate(checkIn);
  assertIsoDate(checkOut);
  if (checkOut <= checkIn) {
    throw new Error('checkOut must be after checkIn (half-open stay)');
  }
  const nights: string[] = [];
  let cursor = checkIn;
  while (cursor < checkOut) {
    nights.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return nights;
}

export function yearMonthOf(isoDate: string): string {
  assertIsoDate(isoDate);
  return `${isoDate.slice(0, 7)}-01`;
}

export function addDays(isoDate: string, days: number): string {
  assertIsoDate(isoDate);
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days));
  return dt.toISOString().slice(0, 10);
}

export function assertIsoDate(value: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`expected YYYY-MM-DD, got ${value}`);
  }
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m! - 1 ||
    dt.getUTCDate() !== d
  ) {
    throw new Error(`invalid calendar date: ${value}`);
  }
}

export function minorUnitsForCurrency(code: string): number {
  switch (code) {
    case 'JPY':
    case 'KRW':
      return 0;
    case 'KWD':
    case 'BHD':
    case 'OMR':
      return 3;
    default:
      return 2;
  }
}
