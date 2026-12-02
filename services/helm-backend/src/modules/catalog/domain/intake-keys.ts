import { createHash } from 'node:crypto';
import { normalizeMatchText, slugifyInventoryName } from './intake-normalize';

/**
 * Stable import-generated external key when staff did not supply one.
 * Deterministic across retries for the same name + geography + row number + content hash.
 */
export function generateIntakeExternalKey(input: {
  inventoryName: string;
  countryRaw: string;
  cityOrDestination: string;
  rowNumber: number;
  contentSha256: string;
}): string {
  const material = [
    normalizeMatchText(input.inventoryName),
    normalizeMatchText(input.countryRaw),
    normalizeMatchText(input.cityOrDestination),
    String(input.rowNumber),
    input.contentSha256.slice(0, 16),
  ].join('|');
  const digest = createHash('sha256').update(material).digest('hex').slice(0, 20);
  const slug = slugifyInventoryName(input.inventoryName).slice(0, 48);
  return `intake:gen:${slug}:${digest}`;
}

export function sha256Hex(buffer: Buffer | string): string {
  return createHash('sha256').update(buffer).digest('hex');
}
