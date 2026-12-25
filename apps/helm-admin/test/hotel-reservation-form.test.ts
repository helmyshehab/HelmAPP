import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseReservationForm, toMinor } from "../lib/bookings/hotel-reservation-form.ts";

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const valid = {
  bookingChannel: "hotel_extranet",
  supplierCost: "11500.50",
  supplierCurrency: "egp",
  propertyMatches: "on",
  checkInAt: "2027-03-12T15:00:00+08:00",
  checkOutAt: "2027-03-15T11:00:00+08:00",
  adults: "2",
  children: "",
  confirmationReference: "  MOCK-HTL-1  ",
  internalNotes: "",
};

describe("hotel reservation form", () => {
  it("converts major-unit amounts to minor units", () => {
    assert.equal(toMinor("11500"), 1_150_000);
    assert.equal(toMinor("11500.5"), 1_150_050);
    assert.equal(toMinor("0.05"), 5);
    assert.equal(toMinor("1.234"), null);
    assert.equal(toMinor("-1"), null);
    assert.equal(toMinor(""), null);
  });

  it("builds the request with trimmed optional fields", () => {
    const parsed = parseReservationForm(form(valid));
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.body, {
      bookingChannel: "hotel_extranet",
      supplierCostMinor: 1_150_050,
      supplierCurrency: "EGP",
      confirmationReference: "MOCK-HTL-1",
      internalNotes: null,
      propertyMatches: true,
      bookedPropertyName: null,
      checkInAt: "2027-03-12T15:00:00+08:00",
      checkOutAt: "2027-03-15T11:00:00+08:00",
      adults: 2,
      children: 0,
      room: null,
      meals: null,
      cancellationTerms: null,
      travelerPriceIncreaseMinor: 0,
      otherMaterialChange: null,
    });
  });

  it("treats an unchecked property box as a different property", () => {
    const { propertyMatches: _omit, ...rest } = valid;
    assert.equal(parseReservationForm(form(rest)).ok, false);
    const parsed = parseReservationForm(form({ ...rest, bookedPropertyName: "MOCK Replacement Villa" }));
    assert.ok(parsed.ok);
    assert.equal(parsed.body.propertyMatches, false);
    assert.equal(parsed.body.bookedPropertyName, "MOCK Replacement Villa");
  });

  it("rejects missing cost, dates without an offset, and reversed dates", () => {
    assert.deepEqual(parseReservationForm(form({ ...valid, supplierCost: "" })).ok, false);
    assert.deepEqual(parseReservationForm(form({ ...valid, bookingChannel: "fax" })).ok, false);
    assert.deepEqual(parseReservationForm(form({ ...valid, checkInAt: "2027-03-12T15:00" })).ok, false);
    assert.deepEqual(parseReservationForm(form({ ...valid, checkOutAt: "2027-03-12T20:00:00+08:00" })).ok, false);
    assert.deepEqual(parseReservationForm(form({ ...valid, travelerPriceIncrease: "abc" })).ok, false);
    assert.deepEqual(parseReservationForm(form({ ...valid, adults: "0" })).ok, false);
  });
});
