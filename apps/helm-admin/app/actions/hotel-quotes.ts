"use server";

import { revalidatePath } from "next/cache";
import type { IssueStaffStayQuoteRequest, StaffStayQuote } from "@helm/api-client-ts";
import { createAuthedHelmClient } from "../../lib/api/helm-client";
import { requireStaff } from "../../lib/auth/require-staff";

export type StaffStayQuoteActionState = {
  quote: StaffStayQuote | null;
  error: string | null;
  notice: string | null;
};

function failedStatus(error: unknown): number | null {
  const match = error instanceof Error ? /failed:\s*(\d{3})\b/.exec(error.message) : null;
  return match ? Number(match[1]) : null;
}

function moneyMinor(form: FormData, name: string): number | null {
  const raw = String(form.get(name) ?? "").trim();
  if (!raw) return null;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : null;
}

export async function issueStaffStayQuoteAction(
  placeId: string,
  slug: string,
  _state: StaffStayQuoteActionState,
  form: FormData,
): Promise<StaffStayQuoteActionState> {
  const { accessToken } = await requireStaff();
  const travelerEmail = String(form.get("travelerEmail") ?? "").trim();
  const checkIn = String(form.get("checkIn") ?? "");
  const checkOut = String(form.get("checkOut") ?? "");
  const adults = Number(form.get("adults"));
  const children = Number(form.get("children") || 0);
  const travelerTotalMinor = moneyMinor(form, "travelerTotalMinor");
  const currency = String(form.get("currency") ?? "").trim().toUpperCase();
  const includedTermsUnknown = form.get("includedTermsUnknown") === "on";
  const cancellationTermsUnknown = form.get("cancellationTermsUnknown") === "on";
  const includedTerms = String(form.get("includedTerms") ?? "").trim();
  const cancellationTerms = String(form.get("cancellationTerms") ?? "").trim();
  const expiresAtLocal = String(form.get("expiresAt") ?? "");
  const internalCostMinor = moneyMinor(form, "internalCostMinor");
  const internalCostCurrency = String(form.get("internalCostCurrency") ?? "").trim().toUpperCase();
  const internalNotes = String(form.get("internalNotes") ?? "").trim();
  if (!travelerEmail || !checkIn || !checkOut || !travelerTotalMinor || currency !== "EGP" || !expiresAtLocal) {
    return { quote: null, error: "Enter the traveler, stay, MOCK total, EGP currency, and expiry.", notice: null };
  }
  const body: IssueStaffStayQuoteRequest = {
    travelerEmail,
    placeId,
    checkIn,
    checkOut,
    adults,
    children,
    travelerTotalMinor,
    currency: "EGP",
    includedTermsUnknown,
    cancellationTermsUnknown,
    includedTerms: includedTermsUnknown ? null : includedTerms,
    cancellationTerms: cancellationTermsUnknown ? null : cancellationTerms,
    expiresAt: new Date(expiresAtLocal).toISOString(),
    internalCostMinor,
    internalCostCurrency: internalCostMinor ? internalCostCurrency : null,
    internalNotes: internalNotes || null,
  };
  try {
    const quote = await createAuthedHelmClient(accessToken).issueStaffStayQuote(body);
    revalidatePath(`/places/${slug}`);
    return { quote, error: null, notice: "Quote issued. The place stays unpublished." };
  } catch (caught) {
    const status = failedStatus(caught);
    return {
      quote: null,
      error: status === 404
        ? "Staff-issued quotes are not enabled on this environment."
        : "Could not issue the quote. Check the traveler, dates, and terms.",
      notice: null,
    };
  }
}
