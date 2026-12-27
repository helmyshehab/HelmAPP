import { createHmac, timingSafeEqual } from 'node:crypto';

const PROCESSED_KEYS = [
  'amount_cents',
  'created_at',
  'currency',
  'error_occured',
  'has_parent_transaction',
  'id',
  'integration_id',
  'is_3d_secure',
  'is_auth',
  'is_capture',
  'is_refunded',
  'is_standalone_payment',
  'is_voided',
  'order.id',
  'owner',
  'pending',
  'source_data.pan',
  'source_data.sub_type',
  'source_data.type',
  'success',
] as const;

function hmacValue(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

function readPath(source: Record<string, unknown>, path: string): unknown {
  if (path === 'order.id') {
    const order = source.order;
    if (order && typeof order === 'object') return (order as Record<string, unknown>).id;
    return source.order_id;
  }
  if (path.startsWith('source_data.')) {
    const data = source.source_data;
    if (!data || typeof data !== 'object') return undefined;
    return (data as Record<string, unknown>)[path.slice('source_data.'.length)];
  }
  return source[path];
}

/** Concatenates Paymob processed-callback fields in the documented HMAC order. */
export function paymobProcessedHmacPayload(obj: Record<string, unknown>): string {
  return PROCESSED_KEYS.map((key) => hmacValue(readPath(obj, key))).join('');
}

export function paymobProcessedHmac(obj: Record<string, unknown>, secret: string): string {
  return createHmac('sha512', secret).update(paymobProcessedHmacPayload(obj)).digest('hex');
}

export function paymobHmacMatches(obj: Record<string, unknown>, secret: string, received: string): boolean {
  if (!received) return false;
  const expected = Buffer.from(paymobProcessedHmac(obj, secret), 'utf8');
  const actual = Buffer.from(received, 'utf8');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
