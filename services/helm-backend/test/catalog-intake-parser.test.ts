import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';
import ExcelJS from 'exceljs';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseInventoryCsv, parseSourcesCsv } from '../src/modules/catalog/domain/intake-csv.ts';
import { generateIntakeExternalKey, sha256Hex } from '../src/modules/catalog/domain/intake-keys.ts';
import { parseDecimalAmount, parsePipeUrls, stripBom } from '../src/modules/catalog/domain/intake-normalize.ts';
import { resolvePlaceCategory } from '../src/modules/catalog/domain/intake-taxonomy.ts';
import { buildIntakeXlsxTemplate, parseWorkbookBuffer } from '../src/modules/catalog/domain/intake-xlsx.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

test('CSV: BOM, Arabic, quoted commas/newlines, decimals, pipe URLs', () => {
  const bomCsv =
    '\uFEFF' +
    'inventory_name,country,city_or_destination,inventory_type,category,official_url,booking_url,airbnb_url,klook_url,getyourguide_url,google_maps_url,additional_source_urls,admin_notes,recommendation_priority,reference_price,currency,external_key\n' +
    '"Line1\nstill name",TH,Phuket,attraction,attraction,,,,,,,"https://a.example|https://b.example",note,1,1250.50,THB,k1\n' +
    'شاطئ تجريبي,Thailand,Phuket,attraction,attraction,,,,,,,,,,,k2\n';

  assert.equal(stripBom(bomCsv).startsWith('inventory_name'), true);
  const parsed = parseInventoryCsv(bomCsv);
  assert.equal(parsed.inventory.length, 2);
  assert.match(parsed.inventory[0]!.values.inventory_name, /Line1/);
  assert.match(parsed.inventory[0]!.values.inventory_name, /still name/);
  assert.equal(parsed.inventory[1]!.values.inventory_name, 'شاطئ تجريبي');
  assert.equal(parsed.inventory[0]!.rowNumber, 2);

  const urls = parsePipeUrls(parsed.inventory[0]!.values.additional_source_urls);
  assert.deepEqual(urls, ['https://a.example', 'https://b.example']);

  // Comma-as-thousands is stripped by decimal parser after quotes removed in cell
  const amount = parseDecimalAmount('1250.50');
  assert.equal(amount.amount, 1250.5);
  const bad = parseDecimalAmount('12.34.56');
  assert.equal(bad.amount, null);
  assert.ok(bad.issue);

  const key1 = generateIntakeExternalKey({
    inventoryName: 'A',
    countryRaw: 'TH',
    cityOrDestination: 'Phuket',
    rowNumber: 2,
    contentSha256: sha256Hex('x'),
  });
  const key2 = generateIntakeExternalKey({
    inventoryName: 'A',
    countryRaw: 'TH',
    cityOrDestination: 'Phuket',
    rowNumber: 2,
    contentSha256: sha256Hex('x'),
  });
  assert.equal(key1, key2);
});

test('taxonomy does not invent categories', () => {
  const ok = resolvePlaceCategory({ category: 'accommodation' });
  assert.equal(ok.category, 'accommodation');
  const unknown = resolvePlaceCategory({ category: 'spaceship' });
  assert.equal(unknown.category, null);
  assert.ok(unknown.issues.some((i) => i.code === 'unknown_category'));
});

test('example CSV template parses via real parser', () => {
  const csvPath = join(root, 'docs', 'examples', 'catalog-intake-inventory.example.csv');
  const text = readFileSync(csvPath, 'utf8');
  const parsed = parseInventoryCsv(text);
  assert.ok(parsed.inventory.length >= 2);
  assert.equal(parsed.inventory[0]!.values.external_key, 'intake:phuket:sample-patong-hotel');

  const sourcesPath = join(root, 'docs', 'examples', 'catalog-intake-sources.example.csv');
  const sources = parseSourcesCsv(readFileSync(sourcesPath, 'utf8'));
  assert.equal(sources.sources[0]!.values.external_key, 'intake:phuket:sample-patong-hotel');
});

test('xlsx template builds and parser rejects formulas', async () => {
  const template = await buildIntakeXlsxTemplate();
  const parsed = await parseWorkbookBuffer(template);
  assert.ok(parsed.sheetNames.includes('Inventory'));
  assert.ok(parsed.sheetNames.includes('Sources'));
  assert.ok(parsed.inventory.length >= 1);
  assert.ok(parsed.sources.length >= 1);

  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Inventory');
  sheet.addRow([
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
  const data = sheet.addRow([
    'Formula Hotel',
    'TH',
    'Phuket',
    'accommodation',
    'accommodation',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    1,
    'THB',
    'k-formula',
  ]);
  data.getCell(15).value = { formula: '1+2', result: 3 } as ExcelJS.CellValue;
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  await assert.rejects(() => parseWorkbookBuffer(buf), /Formula cells are not accepted/);
});

test('duplicate rows keep distinct original row numbers', () => {
  const csv = [
    'inventory_name,country,city_or_destination,inventory_type,category,official_url,booking_url,airbnb_url,klook_url,getyourguide_url,google_maps_url,additional_source_urls,admin_notes,recommendation_priority,reference_price,currency,external_key',
    'Same,TH,Phuket,attraction,attraction,,,,,,,,,,,dup',
    'Same,TH,Phuket,attraction,attraction,,,,,,,,,,,dup',
  ].join('\n');
  const parsed = parseInventoryCsv(csv);
  assert.equal(parsed.inventory[0]!.rowNumber, 2);
  assert.equal(parsed.inventory[1]!.rowNumber, 3);
});

test('xlsx preserves physical worksheet row numbers across leading blanks', async () => {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Inventory');
  // Physical rows 1-2 blank; header on row 3; data on row 5 (row 4 blank).
  sheet.getRow(3).values = [
    ,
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
  ];
  sheet.getRow(5).values = [
    ,
    'Leading Blank Hotel',
    'TH',
    'Phuket',
    'accommodation',
    'accommodation',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    'staff only',
    '',
    '',
    '',
    'xlsx-physical-row',
  ];
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const parsed = await parseWorkbookBuffer(buf);
  assert.equal(parsed.inventory.length, 1);
  assert.equal(parsed.inventory[0]!.rowNumber, 5);
});

function buildSingleEntryZip(input: {
  name: string;
  method: 0 | 8;
  payload: Buffer;
  /** Optional lied uncompressed size written into headers. */
  claimedUncompressedSize?: number;
}): Buffer {
  const nameBuf = Buffer.from(input.name, 'utf8');
  const data =
    input.method === 8 ? deflateRawSync(input.payload) : Buffer.from(input.payload);
  const uncomp =
    input.claimedUncompressedSize != null
      ? input.claimedUncompressedSize
      : input.payload.length;

  const local = Buffer.alloc(30 + nameBuf.length);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(input.method, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(uncomp >>> 0, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(local, 30);

  const central = Buffer.alloc(46 + nameBuf.length);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(input.method, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(uncomp >>> 0, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt32LE(0, 42); // local header offset

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length, 12);
  eocd.writeUInt32LE(local.length + data.length, 16);

  return Buffer.concat([local, data, central, eocd]);
}

test('xlsx enforces expanded-size bound on actual decompressed bytes before ExcelJS', async () => {
  const { INTAKE_MAX_EXPANDED_XLSX_BYTES } = await import(
    '../src/modules/catalog/domain/intake-bounds.ts'
  );

  // Central directory claims an oversized uncompressed length.
  const claimedHuge = buildSingleEntryZip({
    name: 'xl/workbook.xml',
    method: 0,
    payload: Buffer.from('<workbook/>'),
    claimedUncompressedSize: INTAKE_MAX_EXPANDED_XLSX_BYTES + 1,
  });
  await assert.rejects(
    () => parseWorkbookBuffer(claimedHuge),
    /expanded size exceeds bound/i,
  );

  // Compression bomb: small compressed payload expands past the bound (bounded inflate).
  const bombPayload = Buffer.alloc(INTAKE_MAX_EXPANDED_XLSX_BYTES + 2048, 0x41);
  const bombZip = buildSingleEntryZip({
    name: 'xl/workbook.xml',
    method: 8,
    payload: bombPayload,
    claimedUncompressedSize: 16, // lie small in headers
  });
  await assert.rejects(
    () => parseWorkbookBuffer(bombZip),
    /expanded size exceeds bound/i,
  );
});

test('xlsx rejects worksheet row overflow from sheet XML before ExcelJS materializes', async () => {
  const { INTAKE_MAX_INVENTORY_ROWS } = await import(
    '../src/modules/catalog/domain/intake-bounds.ts'
  );
  const rows = Array.from(
    { length: INTAKE_MAX_INVENTORY_ROWS + 10 },
    (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>1</v></c></row>`,
  ).join('');
  const sheetXml = `<?xml version="1.0"?><worksheet><sheetData>${rows}</sheetData></worksheet>`;
  const workbookXml =
    '<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Inventory" sheetId="1" r:id="rId1"/></sheets></workbook>';
  const relsXml =
    '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>';

  function entry(name: string, content: string) {
    const nameBuf = Buffer.from(name);
    const raw = Buffer.from(content);
    const data = deflateRawSync(raw);
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    return { name, nameBuf, local, data, rawLen: raw.length, compLen: data.length };
  }
  const parts = [
    entry('xl/workbook.xml', workbookXml),
    entry('xl/_rels/workbook.xml.rels', relsXml),
    entry('xl/worksheets/sheet1.xml', sheetXml),
  ];
  const localChunks: Buffer[] = [];
  const offsets: number[] = [];
  let cursor = 0;
  for (const part of parts) {
    offsets.push(cursor);
    localChunks.push(part.local, part.data);
    cursor += part.local.length + part.data.length;
  }
  const locals = Buffer.concat(localChunks);
  function central(e: (typeof parts)[number], offset: number) {
    const c = Buffer.alloc(46 + e.nameBuf.length);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(8, 10);
    c.writeUInt32LE(e.compLen, 20);
    c.writeUInt32LE(e.rawLen, 24);
    c.writeUInt16LE(e.nameBuf.length, 28);
    c.writeUInt32LE(offset, 42);
    e.nameBuf.copy(c, 46);
    return c;
  }
  const cdir = Buffer.concat(parts.map((p, i) => central(p, offsets[i]!)));
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(parts.length, 8);
  eocd.writeUInt16LE(parts.length, 10);
  eocd.writeUInt32LE(cdir.length, 12);
  eocd.writeUInt32LE(locals.length, 16);
  const zip = Buffer.concat([locals, cdir, eocd]);
  await assert.rejects(() => parseWorkbookBuffer(zip), /exceeds row bound/i);
});
