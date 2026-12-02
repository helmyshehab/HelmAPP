import {
  INTAKE_MAX_CELLS_PER_SHEET,
  INTAKE_MAX_INVENTORY_ROWS,
  INTAKE_MAX_SOURCE_ROWS,
} from './intake-bounds';
import {
  assertInventoryHeaders,
  assertSourceHeaders,
  normalizeHeaderCell,
  rowToInventoryRecord,
  rowToSourceRecord,
  stripBom,
  type IntakeReviewIssue,
  type RawInventoryRow,
  type RawSourceRow,
} from './intake-normalize';

export type ParsedCsvTable = {
  headers: string[];
  rows: string[][];
};

/**
 * RFC4180-ish CSV parser supporting quoted commas, quotes, and newlines.
 * Does not execute formulas (CSV has none).
 */
export function parseCsvText(text: string): ParsedCsvTable {
  const input = stripBom(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;

  const pushField = () => {
    row.push(field);
    field = '';
  };
  const pushRow = () => {
    // Skip trailing empty line
    if (row.length === 1 && row[0] === '' && rows.length > 0) {
      row = [];
      return;
    }
    rows.push(row);
    row = [];
  };

  while (i < input.length) {
    const ch = input[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === ',') {
      pushField();
      i += 1;
      continue;
    }
    if (ch === '\n') {
      pushField();
      pushRow();
      i += 1;
      continue;
    }
    if (ch === '\r') {
      pushField();
      pushRow();
      i += 1;
      if (input[i] === '\n') i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }

  if (inQuotes) {
    throw new Error('Malformed CSV: unclosed quoted field');
  }
  if (field.length > 0 || row.length > 0) {
    pushField();
    pushRow();
  }

  if (rows.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = (rows[0] ?? []).map((h) => normalizeHeaderCell(h));
  const dataRows = rows.slice(1);
  const cellCount = headers.length * (dataRows.length + 1);
  if (cellCount > INTAKE_MAX_CELLS_PER_SHEET) {
    throw new Error(
      `CSV exceeds cell bound (${cellCount} > ${INTAKE_MAX_CELLS_PER_SHEET})`,
    );
  }
  return { headers, rows: dataRows };
}

export type ParsedInventoryCsv = {
  headerIssues: IntakeReviewIssue[];
  inventory: RawInventoryRow[];
};

export function parseInventoryCsv(text: string): ParsedInventoryCsv {
  const table = parseCsvText(text);
  const headerIssues = assertInventoryHeaders(table.headers);
  if (table.rows.length > INTAKE_MAX_INVENTORY_ROWS) {
    throw new Error(
      `Inventory CSV exceeds row bound (${table.rows.length} > ${INTAKE_MAX_INVENTORY_ROWS})`,
    );
  }
  const inventory = table.rows.map((cells, idx) =>
    rowToInventoryRecord(table.headers, cells, idx + 2),
  );
  return { headerIssues, inventory };
}

export type ParsedSourcesCsv = {
  headerIssues: IntakeReviewIssue[];
  sources: RawSourceRow[];
};

export function parseSourcesCsv(text: string): ParsedSourcesCsv {
  const table = parseCsvText(text);
  const headerIssues = assertSourceHeaders(table.headers);
  if (table.rows.length > INTAKE_MAX_SOURCE_ROWS) {
    throw new Error(
      `Sources CSV exceeds row bound (${table.rows.length} > ${INTAKE_MAX_SOURCE_ROWS})`,
    );
  }
  const sources = table.rows.map((cells, idx) =>
    rowToSourceRecord(table.headers, cells, idx + 2),
  );
  return { headerIssues, sources };
}
