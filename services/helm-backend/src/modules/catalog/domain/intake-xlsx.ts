import { inflateRawSync } from 'node:zlib';
import ExcelJS from 'exceljs';
import {
  INTAKE_MAX_CELLS_PER_SHEET,
  INTAKE_MAX_EXPANDED_XLSX_BYTES,
  INTAKE_MAX_INVENTORY_ROWS,
  INTAKE_MAX_SHEETS,
  INTAKE_MAX_SOURCE_ROWS,
  INTAKE_MAX_UPLOAD_BYTES,
} from './intake-bounds';
import {
  assertInventoryHeaders,
  assertSourceHeaders,
  normalizeHeaderCell,
  rowToInventoryRecord,
  rowToSourceRecord,
  truncateCell,
  type IntakeReviewIssue,
  type RawInventoryRow,
  type RawSourceRow,
} from './intake-normalize';

export type ParsedWorkbookIntake = {
  sheetNames: string[];
  headerIssues: IntakeReviewIssue[];
  inventory: RawInventoryRow[];
  sources: RawSourceRow[];
  expandedBytesEstimate: number;
};

type SheetDataRow = { rowNumber: number; cells: string[] };

type ZipEntryMeta = {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
};

function findEndOfCentralDirectory(buffer: Buffer): number {
  // EOCD is at least 22 bytes; comment may extend it. Scan backward from end.
  const minEocd = 22;
  const maxComment = 0xffff;
  const start = Math.max(0, buffer.length - (minEocd + maxComment));
  for (let i = buffer.length - minEocd; i >= start; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

function listZipEntriesFromCentralDirectory(buffer: Buffer): ZipEntryMeta[] {
  const eocd = findEndOfCentralDirectory(buffer);
  if (eocd < 0) {
    throw new Error('Malformed workbook ZIP (missing end of central directory)');
  }
  const totalEntries = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (centralOffset + centralSize > buffer.length) {
    throw new Error('Malformed workbook ZIP (central directory out of range)');
  }

  const entries: ZipEntryMeta[] = [];
  let offset = centralOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error('Malformed workbook ZIP (central directory entry)');
    }
    const compressionMethod = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLen).toString('utf8');
    entries.push({
      name,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function readLocalFilePayload(
  buffer: Buffer,
  entry: ZipEntryMeta,
): { method: number; data: Buffer } {
  const offset = entry.localHeaderOffset;
  if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== 0x04034b50) {
    throw new Error(`Malformed workbook ZIP local header for ${entry.name}`);
  }
  const method = buffer.readUInt16LE(offset + 8);
  const nameLen = buffer.readUInt16LE(offset + 26);
  const extraLen = buffer.readUInt16LE(offset + 28);
  const dataStart = offset + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buffer.length) {
    throw new Error(`Malformed workbook ZIP payload for ${entry.name}`);
  }
  return { method, data: buffer.subarray(dataStart, dataEnd) };
}

function inflateBounded(data: Buffer, maxOutput: number): Buffer {
  try {
    return inflateRawSync(data, { maxOutputLength: maxOutput });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ERR_BUFFER_TOO_LARGE') {
      throw new Error(
        `Workbook expanded size exceeds bound (> ${INTAKE_MAX_EXPANDED_XLSX_BYTES})`,
      );
    }
    throw new Error(
      `Malformed compressed workbook entry: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/**
 * Decompress every ZIP entry with a remaining-budget cap and enforce sheet/row/cell
 * limits from worksheet XML before ExcelJS materializes the workbook.
 */
function inspectWorkbookArchive(buffer: Buffer): {
  expandedBytes: number;
  sheetCount: number;
  sheetNames: string[];
} {
  const entries = listZipEntriesFromCentralDirectory(buffer);
  let expandedBytes = 0;
  const inflated = new Map<string, Buffer>();

  for (const entry of entries) {
    if (entry.uncompressedSize > INTAKE_MAX_EXPANDED_XLSX_BYTES) {
      throw new Error(
        `Workbook expanded size exceeds bound (${entry.uncompressedSize} > ${INTAKE_MAX_EXPANDED_XLSX_BYTES})`,
      );
    }
    const remaining = INTAKE_MAX_EXPANDED_XLSX_BYTES - expandedBytes;
    if (remaining <= 0) {
      throw new Error(
        `Workbook expanded size exceeds bound (${expandedBytes} > ${INTAKE_MAX_EXPANDED_XLSX_BYTES})`,
      );
    }

    const { method, data } = readLocalFilePayload(buffer, entry);
    let content: Buffer;
    if (method === 0) {
      if (data.length > remaining) {
        throw new Error(
          `Workbook expanded size exceeds bound (${expandedBytes + data.length} > ${INTAKE_MAX_EXPANDED_XLSX_BYTES})`,
        );
      }
      content = Buffer.from(data);
    } else if (method === 8) {
      content = inflateBounded(data, remaining);
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for ${entry.name}`);
    }

    // Prefer actual inflated length over potentially lying local/central sizes.
    expandedBytes += content.length;
    if (expandedBytes > INTAKE_MAX_EXPANDED_XLSX_BYTES) {
      throw new Error(
        `Workbook expanded size exceeds bound (${expandedBytes} > ${INTAKE_MAX_EXPANDED_XLSX_BYTES})`,
      );
    }
    inflated.set(entry.name, content);
  }

  const workbookXml = inflated.get('xl/workbook.xml');
  if (!workbookXml) {
    throw new Error('Workbook is missing xl/workbook.xml');
  }
  const workbookText = workbookXml.toString('utf8');
  const sheetTags = [...workbookText.matchAll(/<sheet\b[^>]*>/gi)];
  if (sheetTags.length > INTAKE_MAX_SHEETS) {
    throw new Error(
      `Workbook exceeds sheet bound (${sheetTags.length} > ${INTAKE_MAX_SHEETS})`,
    );
  }

  const sheetNames: string[] = [];
  const sheetRidToName = new Map<string, string>();
  for (const tag of sheetTags) {
    const nameMatch = tag[0].match(/\bname="([^"]+)"/i);
    const ridMatch = tag[0].match(/\br:id="([^"]+)"/i);
    if (nameMatch?.[1]) {
      sheetNames.push(nameMatch[1]);
      if (ridMatch?.[1]) sheetRidToName.set(ridMatch[1], nameMatch[1]);
    }
  }

  const relsXml = inflated.get('xl/_rels/workbook.xml.rels')?.toString('utf8') ?? '';
  const ridToTarget = new Map<string, string>();
  for (const m of relsXml.matchAll(
    /<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bTarget="([^"]+)"[^>]*>/gi,
  )) {
    ridToTarget.set(m[1]!, m[2]!);
  }
  // Also accept reversed attribute order.
  for (const m of relsXml.matchAll(
    /<Relationship\b[^>]*\bTarget="([^"]+)"[^>]*\bId="([^"]+)"[^>]*>/gi,
  )) {
    ridToTarget.set(m[2]!, m[1]!);
  }

  const targetToSheetName = new Map<string, string>();
  for (const [rid, sheetName] of sheetRidToName) {
    const target = ridToTarget.get(rid);
    if (!target) continue;
    const normalized = target.replace(/^\.\//, '').replace(/^\/+/, '');
    const asWorksheets = normalized.startsWith('worksheets/')
      ? `xl/${normalized}`
      : normalized.startsWith('xl/')
        ? normalized
        : `xl/${normalized}`;
    targetToSheetName.set(asWorksheets.replace(/\\/g, '/'), sheetName);
  }

  // Enforce worksheet row/cell bounds from sheet XML before ExcelJS load.
  for (const [path, content] of inflated) {
    if (!/^xl\/worksheets\/sheet\d+\.xml$/i.test(path)) continue;
    const text = content.toString('utf8');
    const rowCount = (text.match(/<row\b/gi) ?? []).length;
    const cellCount = (text.match(/<c\b/gi) ?? []).length;
    const sheetName = targetToSheetName.get(path) ?? '';
    const normalizedSheet = normalizeHeaderCell(sheetName);
    const rowLimit =
      normalizedSheet === 'sources'
        ? INTAKE_MAX_SOURCE_ROWS + 5
        : INTAKE_MAX_INVENTORY_ROWS + 5;
    if (rowCount > rowLimit) {
      throw new Error(
        `Worksheet '${sheetName || path}' exceeds row bound (${rowCount} > ${rowLimit})`,
      );
    }
    if (cellCount > INTAKE_MAX_CELLS_PER_SHEET) {
      throw new Error(
        `Worksheet '${sheetName || path}' exceeds cell bound (${cellCount} > ${INTAKE_MAX_CELLS_PER_SHEET})`,
      );
    }
  }

  return { expandedBytes, sheetCount: sheetTags.length, sheetNames };
}

function rejectMacrosOrOle(buffer: Buffer): void {
  const lower = buffer.toString('latin1').toLowerCase();
  if (
    lower.includes('vbaproject.bin') ||
    lower.includes('macrosheets/') ||
    lower.includes('_vba_project')
  ) {
    throw new Error('Macro-enabled workbooks are not accepted');
  }
}

function cellHasFormula(cell: ExcelJS.Cell): boolean {
  const anyCell = cell as ExcelJS.Cell & {
    formula?: string;
    sharedFormula?: string;
  };
  if (anyCell.formula || anyCell.sharedFormula) return true;
  const value = cell.value;
  if (value && typeof value === 'object' && 'formula' in value) return true;
  return false;
}

function cellToLiteral(cell: ExcelJS.Cell, sheetName: string, address: string): string {
  if (cellHasFormula(cell)) {
    throw new Error(
      `Formula cells are not accepted (${sheetName}!${address}). Provide literal values only.`,
    );
  }
  const value = cell.value;
  if (value == null || value === '') return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return truncateCell(String(value));
  }
  if (value instanceof Date) {
    return truncateCell(value.toISOString());
  }
  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray((value as { richText: { text: string }[] }).richText)) {
      return truncateCell(
        (value as { richText: { text: string }[] }).richText.map((p) => p.text).join(''),
      );
    }
    if ('text' in value && typeof (value as { text: unknown }).text === 'string') {
      return truncateCell((value as { text: string }).text);
    }
    if ('error' in value) {
      throw new Error(`Error cell is not accepted (${sheetName}!${address})`);
    }
  }
  throw new Error(
    `Unsupported cell type at ${sheetName}!${address}. Only literal text/number/boolean/date cells are accepted.`,
  );
}

/**
 * Preserve Excel physical row numbers (1-based). Leading blank rows are skipped for
 * locating the header, but data rowNumber values remain the worksheet indices.
 */
function sheetToMatrix(sheet: ExcelJS.Worksheet): {
  headers: string[];
  headerRowNumber: number;
  rows: SheetDataRow[];
} {
  const collected: SheetDataRow[] = [];
  let maxCol = 0;
  let cellCount = 0;

  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    const values: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      maxCol = Math.max(maxCol, colNumber);
      while (values.length < colNumber - 1) values.push('');
      values[colNumber - 1] = cellToLiteral(
        cell,
        sheet.name,
        cell.address || `${rowNumber}:${colNumber}`,
      );
    });
    while (values.length < maxCol) values.push('');
    cellCount += Math.max(values.length, 1);
    if (cellCount > INTAKE_MAX_CELLS_PER_SHEET) {
      throw new Error(
        `Sheet '${sheet.name}' exceeds cell bound (${cellCount} > ${INTAKE_MAX_CELLS_PER_SHEET})`,
      );
    }
    if (values.some((c) => c.trim() !== '')) {
      collected.push({ rowNumber, cells: values.slice(0, Math.max(maxCol, values.length)) });
    }
  });

  if (collected.length === 0) {
    return { headers: [], headerRowNumber: 1, rows: [] };
  }

  const header = collected[0]!;
  const headers = header.cells.map((h) => normalizeHeaderCell(h));
  const rows = collected.slice(1).map((r) => {
    const cells = [...r.cells];
    while (cells.length < headers.length) cells.push('');
    return { rowNumber: r.rowNumber, cells: cells.slice(0, headers.length) };
  });
  return { headers, headerRowNumber: header.rowNumber, rows };
}

export async function parseWorkbookBuffer(buffer: Buffer): Promise<ParsedWorkbookIntake> {
  if (buffer.length > INTAKE_MAX_UPLOAD_BYTES) {
    throw new Error(
      `Upload exceeds maximum size of ${INTAKE_MAX_UPLOAD_BYTES} bytes`,
    );
  }
  if (buffer.length < 4 || buffer.readUInt32LE(0) !== 0x04034b50) {
    throw new Error('Unsupported or malformed workbook (expected .xlsx ZIP package)');
  }
  rejectMacrosOrOle(buffer);
  const archive = inspectWorkbookArchive(buffer);

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as never);
  } catch (err) {
    throw new Error(
      `Malformed workbook: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (workbook.worksheets.length === 0) {
    throw new Error('Workbook has no sheets');
  }
  if (workbook.worksheets.length > INTAKE_MAX_SHEETS) {
    throw new Error(
      `Workbook exceeds sheet bound (${workbook.worksheets.length} > ${INTAKE_MAX_SHEETS})`,
    );
  }

  const sheetNames = workbook.worksheets.map((s) => s.name);
  const inventorySheet =
    workbook.getWorksheet('Inventory') ??
    workbook.worksheets.find((s) => normalizeHeaderCell(s.name) === 'inventory') ??
    workbook.worksheets[0];
  if (!inventorySheet) {
    throw new Error('Workbook is missing an Inventory sheet');
  }

  const inventoryMatrix = sheetToMatrix(inventorySheet);
  const headerIssues = assertInventoryHeaders(inventoryMatrix.headers);
  if (inventoryMatrix.rows.length > INTAKE_MAX_INVENTORY_ROWS) {
    throw new Error(
      `Inventory sheet exceeds row bound (${inventoryMatrix.rows.length} > ${INTAKE_MAX_INVENTORY_ROWS})`,
    );
  }
  const inventory = inventoryMatrix.rows.map((r) =>
    rowToInventoryRecord(inventoryMatrix.headers, r.cells, r.rowNumber),
  );

  const sourcesSheet =
    workbook.getWorksheet('Sources') ??
    workbook.worksheets.find((s) => normalizeHeaderCell(s.name) === 'sources');
  let sources: RawSourceRow[] = [];
  if (sourcesSheet) {
    const sourcesMatrix = sheetToMatrix(sourcesSheet);
    headerIssues.push(...assertSourceHeaders(sourcesMatrix.headers));
    if (sourcesMatrix.rows.length > INTAKE_MAX_SOURCE_ROWS) {
      throw new Error(
        `Sources sheet exceeds row bound (${sourcesMatrix.rows.length} > ${INTAKE_MAX_SOURCE_ROWS})`,
      );
    }
    sources = sourcesMatrix.rows.map((r) =>
      rowToSourceRecord(sourcesMatrix.headers, r.cells, r.rowNumber),
    );
  }

  return {
    sheetNames,
    headerIssues,
    inventory,
    sources,
    expandedBytesEstimate: archive.expandedBytes,
  };
}

export async function buildIntakeXlsxTemplate(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'HELM';
  workbook.created = new Date();

  const inventory = workbook.addWorksheet('Inventory');
  inventory.addRow([
    'inventory_name',
    'country',
    'city_or_destination',
    'inventory_type',
    'category',
    'official_url',
    'booking_url',
    'airbnb_url',
    'klook_url',
    'getyourguide_url',
    'google_maps_url',
    'additional_source_urls',
    'admin_notes',
    'recommendation_priority',
    'reference_price',
    'currency',
    'external_key',
  ]);
  inventory.addRow([
    'Sample Patong Beach Hotel',
    'TH',
    'Phuket',
    'accommodation',
    'accommodation',
    'https://example.com/hotel',
    '',
    '',
    '',
    '',
    '',
    'https://example.com/alt|https://example.com/press',
    'Synthetic template row — replace before apply',
    '3',
    '2500.00',
    'THB',
    'intake:phuket:sample-patong-hotel',
  ]);

  const sources = workbook.addWorksheet('Sources');
  sources.addRow([
    'external_key',
    'source_url',
    'source_type',
    'permission_reference',
    'notes',
  ]);
  sources.addRow([
    'intake:phuket:sample-patong-hotel',
    'https://example.com/hotel',
    'official_website',
    'staff-authorized-template',
    'Identity reference only — do not fetch in Prompt 3',
  ]);

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
