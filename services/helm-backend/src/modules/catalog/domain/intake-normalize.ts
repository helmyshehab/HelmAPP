import {
  INTAKE_INVENTORY_HEADERS,
  INTAKE_MAX_CELL_CHARS,
  INTAKE_MAX_URLS_PER_ROW,
  INTAKE_SOURCE_HEADERS,
  type IntakeInventoryHeader,
  type IntakeSourceHeader,
} from './intake-bounds';

export type IntakeReviewIssue = {
  code: string;
  message: string;
  field?: string;
};

export type RawInventoryRow = {
  rowNumber: number;
  values: Record<string, string>;
};

export type RawSourceRow = {
  rowNumber: number;
  values: Record<string, string>;
};

export function stripBom(text: string): string {
  if (text.charCodeAt(0) === 0xfeff) return text.slice(1);
  return text;
}

export function normalizeHeaderCell(raw: string): string {
  return stripBom(raw)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^\w]/g, '_');
}

export function truncateCell(value: string): string {
  if (value.length <= INTAKE_MAX_CELL_CHARS) return value;
  return value.slice(0, INTAKE_MAX_CELL_CHARS);
}

export function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** Matching key only — never use as a replacement display name. */
export function normalizeMatchText(value: string): string {
  return normalizeWhitespace(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\u0600-\u06ff]+/gi, ' ')
    .trim();
}

export function parsePipeUrls(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split('|')
    .map((part) => truncateCell(part.trim()))
    .filter(Boolean)
    .slice(0, INTAKE_MAX_URLS_PER_ROW);
}

export function parseDecimalAmount(raw: string | undefined): {
  amount: number | null;
  issue?: IntakeReviewIssue;
} {
  if (raw == null || !String(raw).trim()) return { amount: null };
  const cleaned = String(raw).trim().replace(/\s+/g, '').replace(/,/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    return {
      amount: null,
      issue: {
        code: 'invalid_reference_price',
        field: 'reference_price',
        message: `reference_price is not a supported decimal literal: ${raw}`,
      },
    };
  }
  const amount = Number(cleaned);
  if (!Number.isFinite(amount) || amount < 0) {
    return {
      amount: null,
      issue: {
        code: 'invalid_reference_price',
        field: 'reference_price',
        message: `reference_price must be a finite non-negative number: ${raw}`,
      },
    };
  }
  return { amount };
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function slugifyInventoryName(name: string): string {
  const base = normalizeMatchText(name)
    .replace(/[^\w\u0600-\u06ff]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return base || 'inventory-item';
}

export function assertInventoryHeaders(headers: string[]): IntakeReviewIssue[] {
  const issues: IntakeReviewIssue[] = [];
  const set = new Set(headers.map(normalizeHeaderCell));
  for (const required of ['inventory_name', 'country', 'city_or_destination']) {
    if (!set.has(required)) {
      issues.push({
        code: 'missing_header',
        field: required,
        message: `Missing required Inventory header: ${required}`,
      });
    }
  }
  const unknown = headers
    .map(normalizeHeaderCell)
    .filter((h) => h && !(INTAKE_INVENTORY_HEADERS as readonly string[]).includes(h));
  // Optional name_ar accepted for fixtures; other unknowns are warnings in review issues.
  for (const h of unknown) {
    if (h === 'name_ar') continue;
    issues.push({
      code: 'unknown_header',
      field: h,
      message: `Unknown Inventory header ignored: ${h}`,
    });
  }
  return issues;
}

export function assertSourceHeaders(headers: string[]): IntakeReviewIssue[] {
  const issues: IntakeReviewIssue[] = [];
  const set = new Set(headers.map(normalizeHeaderCell));
  if (!set.has('external_key') || !set.has('source_url')) {
    issues.push({
      code: 'missing_source_header',
      message: 'Sources sheet/CSV requires external_key and source_url headers',
    });
  }
  for (const h of headers.map(normalizeHeaderCell)) {
    if (h && !(INTAKE_SOURCE_HEADERS as readonly string[]).includes(h)) {
      issues.push({
        code: 'unknown_source_header',
        field: h,
        message: `Unknown Sources header ignored: ${h}`,
      });
    }
  }
  return issues;
}

export function rowToInventoryRecord(
  headers: string[],
  cells: string[],
  rowNumber: number,
): RawInventoryRow {
  const values: Record<string, string> = {};
  for (let i = 0; i < headers.length; i += 1) {
    const key = normalizeHeaderCell(headers[i] ?? '');
    if (!key) continue;
    values[key] = truncateCell(cells[i] ?? '');
  }
  return { rowNumber, values };
}

export function rowToSourceRecord(
  headers: string[],
  cells: string[],
  rowNumber: number,
): RawSourceRow {
  const values: Record<string, string> = {};
  for (let i = 0; i < headers.length; i += 1) {
    const key = normalizeHeaderCell(headers[i] ?? '');
    if (!key) continue;
    values[key] = truncateCell(cells[i] ?? '');
  }
  return { rowNumber, values };
}

export function pickInventoryField(
  values: Record<string, string>,
  field: IntakeInventoryHeader | 'name_ar',
): string {
  return normalizeWhitespace(values[field] ?? '');
}

export function pickSourceField(
  values: Record<string, string>,
  field: IntakeSourceHeader,
): string {
  return normalizeWhitespace(values[field] ?? '');
}
