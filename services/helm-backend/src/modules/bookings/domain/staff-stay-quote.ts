import { z } from 'zod';

export const STAFF_ISSUED_STAY_QUOTE_KIND = 'staff_issued_stay_quote_v1';
/** Research checkout observation for Theanna. It must never become a traveler offer. */
export const STAFF_STAY_QUOTE_RESEARCH_OBSERVATION_IDR = 5_436_936;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** Mock checkout and the payment port charge EGP only. */
const travelerCurrency = z.literal('EGP');
const currency = z.string().regex(/^[A-Z]{3}$/);
const optionalText = (max: number) =>
  z.string().trim().max(max).transform((value) => value || null).nullable().optional();

const stayQuoteFields = {
  checkIn: isoDate,
  checkOut: isoDate,
  adults: z.number().int().min(1).max(20),
  children: z.number().int().min(0).max(20).default(0),
  travelerTotalMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  currency: travelerCurrency,
  includedTerms: optionalText(1000),
  includedTermsUnknown: z.boolean(),
  cancellationTerms: optionalText(1000),
  cancellationTermsUnknown: z.boolean(),
  expiresAt: z.string().datetime({ offset: true }),
  internalCostMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable().optional(),
  internalCostCurrency: currency.nullable().optional(),
  internalNotes: optionalText(4000),
};

function refineStayQuote<T extends z.ZodTypeAny>(schema: T) {
  return schema
    .refine((body: z.infer<T>) => body.checkOut > body.checkIn, {
      message: 'checkOut must be after checkIn',
      path: ['checkOut'],
    })
    .refine((body: z.infer<T>) => body.includedTermsUnknown || Boolean(body.includedTerms), {
      message: 'Record the included terms or mark them unknown',
      path: ['includedTerms'],
    })
    .refine((body: z.infer<T>) => body.cancellationTermsUnknown || Boolean(body.cancellationTerms), {
      message: 'Record the cancellation terms or mark them unknown',
      path: ['cancellationTerms'],
    })
    .refine((body: z.infer<T>) => (body.internalCostMinor == null) === (body.internalCostCurrency == null), {
      message: 'Internal cost needs both an amount and a currency',
      path: ['internalCostMinor'],
    })
    .refine(
      (body: z.infer<T>) =>
        !(body.currency === 'IDR' && body.travelerTotalMinor === STAFF_STAY_QUOTE_RESEARCH_OBSERVATION_IDR),
      {
        message: 'The research checkout observation cannot be used as a quote total',
        path: ['travelerTotalMinor'],
      },
    );
}

export const issueStaffStayQuoteBody = refineStayQuote(z.object({
  travelerUserId: z.string().uuid().optional(),
  travelerEmail: z.string().trim().email().max(320).optional(),
  placeId: z.string().uuid(),
  ...stayQuoteFields,
}).strict().refine((body) => Boolean(body.travelerUserId) !== Boolean(body.travelerEmail), {
  message: 'Name the traveler by user id or email',
  path: ['travelerUserId'],
}));

export const reviseStaffStayQuoteBody = refineStayQuote(z.object({
  expectedRevision: z.number().int().min(1),
  ...stayQuoteFields,
}).strict());

export const acceptStaffStayQuoteBody = z.object({
  revision: z.number().int().min(1),
}).strict();

export type IssueStaffStayQuote = z.infer<typeof issueStaffStayQuoteBody>;
export type ReviseStaffStayQuote = z.infer<typeof reviseStaffStayQuoteBody>;

export type StaffStayQuoteRow = {
  id: string;
  travelerUserId: string;
  placeId: string;
  destinationId: string;
  draftId: string;
  propertyName: string;
  destinationSlug: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  travelerTotalMinor: number;
  currency: string;
  includedTerms: string | null;
  includedTermsUnknown: boolean;
  cancellationTerms: string | null;
  cancellationTermsUnknown: boolean;
  expiresAt: string;
  revision: number;
  acceptedRevision: number | null;
  acceptedAt: string | null;
  internalCostMinor: number | null;
  internalCostCurrency: string | null;
  internalNotes: string | null;
  status: string;
  issuedBy: string;
};

export function isQuoteExpired(expiresAt: string, now: Date): boolean {
  return Date.parse(expiresAt) <= now.getTime();
}

export function travelerQuoteView(row: StaffStayQuoteRow, now: Date) {
  return {
    id: row.id,
    draftId: row.draftId,
    revision: row.revision,
    status: row.status,
    acceptedRevision: row.acceptedRevision,
    expired: isQuoteExpired(row.expiresAt, now),
    propertyName: row.propertyName,
    placeId: row.placeId,
    destinationSlug: row.destinationSlug,
    checkIn: row.checkIn,
    checkOut: row.checkOut,
    guests: { adults: row.adults, children: row.children },
    travelerTotal: { currency: row.currency, totalMinor: row.travelerTotalMinor },
    includedTerms: row.includedTermsUnknown
      ? { status: 'unknown' as const, note: 'Included meals and extras were not confirmed on this quote.' }
      : { status: 'recorded' as const, note: row.includedTerms },
    cancellationTerms: row.cancellationTermsUnknown
      ? { status: 'unknown' as const, note: 'Cancellation terms were not confirmed on this quote.' }
      : { status: 'recorded' as const, note: row.cancellationTerms },
    room: { status: 'not_promised' as const, note: 'Property-level stay: no specific room or villa was promised.' },
    expiresAt: row.expiresAt,
  };
}

export function staffQuoteView(row: StaffStayQuoteRow, now: Date) {
  return {
    ...travelerQuoteView(row, now),
    travelerUserId: row.travelerUserId,
    internalCost: row.internalCostMinor == null ? null : {
      currency: row.internalCostCurrency,
      totalMinor: row.internalCostMinor,
    },
    internalNotes: row.internalNotes,
    issuedBy: row.issuedBy,
  };
}

export function staffQuoteDraftConstraints(row: Pick<StaffStayQuoteRow,
  'id' | 'revision' | 'placeId' | 'checkIn' | 'checkOut' | 'adults' | 'children'>) {
  return {
    kind: STAFF_ISSUED_STAY_QUOTE_KIND,
    quoteId: row.id,
    revision: row.revision,
    request: {
      quoteId: row.id,
      revision: row.revision,
      placeId: row.placeId,
      checkIn: row.checkIn,
      checkOut: row.checkOut,
      adults: row.adults,
      children: row.children,
    },
  };
}
