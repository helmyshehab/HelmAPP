import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptedStayTerms } from '../src/modules/bookings/domain/manual-stay-reservation.ts';
import {
  STAFF_STAY_QUOTE_RESEARCH_OBSERVATION_IDR,
  issueStaffStayQuoteBody,
  travelerQuoteView,
} from '../src/modules/bookings/domain/staff-stay-quote.ts';

const validIssue = {
  travelerUserId: '55555555-5555-5555-5555-555555555555',
  placeId: 'adf14c9a-cbdf-4fad-8401-806a8bf98ad6',
  checkIn: '2027-03-12',
  checkOut: '2027-03-15',
  adults: 2,
  children: 0,
  travelerTotalMinor: 1_250_000,
  currency: 'EGP',
  includedTermsUnknown: true,
  cancellationTermsUnknown: true,
  expiresAt: '2027-03-01T00:00:00.000Z',
};

test('staff stay quote domain: research amount is rejected and unknown terms stay marked', () => {
  assert.equal(issueStaffStayQuoteBody.safeParse(validIssue).success, true);
  assert.equal(issueStaffStayQuoteBody.safeParse({ ...validIssue, currency: 'USD' }).success, false);
  const research = issueStaffStayQuoteBody.safeParse({
    ...validIssue, currency: 'IDR', travelerTotalMinor: STAFF_STAY_QUOTE_RESEARCH_OBSERVATION_IDR,
  });
  assert.equal(research.success, false);
  const missingUnknown = issueStaffStayQuoteBody.safeParse({
    ...validIssue, includedTermsUnknown: false, includedTerms: null,
  });
  assert.equal(missingUnknown.success, false);

  const view = travelerQuoteView({
    id: '11111111-1111-1111-1111-111111111111',
    travelerUserId: validIssue.travelerUserId,
    placeId: validIssue.placeId,
    destinationId: '314581a8-4cf1-4c86-ba4b-c7186112d634',
    draftId: '22222222-2222-2222-2222-222222222222',
    propertyName: 'Theanna Villa and Spa Canggu',
    destinationSlug: 'canggu',
    checkIn: validIssue.checkIn,
    checkOut: validIssue.checkOut,
    adults: 2,
    children: 0,
    travelerTotalMinor: validIssue.travelerTotalMinor,
    currency: 'EGP',
    includedTerms: null,
    includedTermsUnknown: true,
    cancellationTerms: null,
    cancellationTermsUnknown: true,
    expiresAt: validIssue.expiresAt,
    revision: 1,
    acceptedRevision: null,
    acceptedAt: null,
    internalCostMinor: 900_000,
    internalCostCurrency: 'EGP',
    internalNotes: 'staff only',
    status: 'issued',
    issuedBy: '66666666-6666-6666-6666-666666666666',
  }, new Date('2026-12-20T02:00:00.000Z'));
  assert.equal(view.includedTerms.status, 'unknown');
  assert.equal(view.cancellationTerms.status, 'unknown');
  assert.equal('internalCost' in view, false);
  assert.equal('internalNotes' in view, false);

  const terms = acceptedStayTerms({
    constraints: {
      frozenAt: '2026-12-20T02:00:00.000Z',
      itinerary: {
        selectedCheckIn: '2027-03-12',
        selectedCheckOut: '2027-03-15',
        nights: 3,
        answers: { adults: 2, children: 0 },
        includedTerms: null,
        includedTermsUnknown: true,
        cancellationTerms: 'Free cancellation until 7 days before arrival',
        cancellationTermsUnknown: false,
        schedule: [{ role: 'accommodation', label: 'Theanna Villa and Spa Canggu', placeId: validIssue.placeId, areaSlug: 'canggu' }],
      },
    },
    serviceKey: 'staff-stay-' + validIssue.placeId,
    serviceLabel: 'Theanna Villa and Spa Canggu · canggu',
    currency: 'EGP',
    totalMinor: 1_250_000,
  });
  assert.equal(terms.meals.status, 'unknown');
  assert.equal(terms.cancellation.status, 'recorded');
  assert.equal(terms.cancellation.note, 'Free cancellation until 7 days before arrival');
});
