import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { map } from 'rxjs';

export function isTravelerActivityPrice(line: unknown): boolean {
  if (!line || typeof line !== 'object') return false;
  const { kind, key } = line as { kind?: string; key?: string };
  return kind === 'experience' || (kind == null && typeof key === 'string' &&
    /^(?:(?:bangkok|phuket)-)?(?:allin-)?(?:experience|activity)[.:-]/.test(key));
}

export function travelerPrices(value: unknown, parent?: string): unknown {
  if (Array.isArray(value)) {
    // Legacy demo bookings retain their existing response contract.
    const items = parent === 'lineItems' || parent === 'priceLines'
      ? value.filter(isTravelerActivityPrice) : value;
    return items.map((item) => travelerPrices(item, parent));
  }
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value;
  const row = value as Record<string, unknown>;
  if (row.bookingKind === 'ubud_demo') return row;
  const component = parent === 'hotelObservation' || parent === 'flightObservation' ||
    parent === 'transferReferences' || ('hotelName' in row && ('totalMinor' in row || 'amountMinor' in row)) ||
    'baggageEvidence' in row || 'outboundDurationMinutes' in row || 'priceBasis' in row;
  return Object.fromEntries(Object.entries(row).flatMap(([key, child]) => {
    if (key === 'sourceAmount' || key === 'rateVersions' || key === 'selectedInventory') return [];
    if (key === 'unitAmountMinor' || (component && (key === 'totalMinor' || key === 'amountMinor'))) return [];
    return [[key, travelerPrices(child, key === 'quote' && component ? parent : key)]];
  }));
}

@Injectable()
export class TravelerTripPricingInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler) {
    return next.handle().pipe(map((response) => travelerPrices(response)));
  }
}
