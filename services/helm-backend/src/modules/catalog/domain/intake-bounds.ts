/** Hard bounds for staff spreadsheet/CSV catalog intake (Prompt 3). */

export const INTAKE_MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MiB
export const INTAKE_MAX_EXPANDED_XLSX_BYTES = 8 * 1024 * 1024; // uncompressed workbook budget
export const INTAKE_MAX_SHEETS = 4;
export const INTAKE_MAX_INVENTORY_ROWS = 2000;
export const INTAKE_MAX_SOURCE_ROWS = 5000;
export const INTAKE_MAX_CELLS_PER_SHEET = 80_000;
export const INTAKE_MAX_URLS_PER_ROW = 20;
export const INTAKE_MAX_CELL_CHARS = 4000;
export const INTAKE_MAX_FILENAME_CHARS = 200;

export const INTAKE_INVENTORY_HEADERS = [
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
] as const;

export const INTAKE_SOURCE_HEADERS = [
  'external_key',
  'source_url',
  'source_type',
  'permission_reference',
  'notes',
] as const;

export type IntakeInventoryHeader = (typeof INTAKE_INVENTORY_HEADERS)[number];
export type IntakeSourceHeader = (typeof INTAKE_SOURCE_HEADERS)[number];

export const INTAKE_REQUIRED_INVENTORY_HEADERS = [
  'inventory_name',
  'country',
  'city_or_destination',
] as const satisfies readonly IntakeInventoryHeader[];
