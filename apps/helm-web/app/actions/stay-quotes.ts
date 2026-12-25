"use server";

import { redirect } from "next/navigation";
import { createBootstrappedTravelerClient, getTravelerSession } from "@/lib/auth/require-traveler";

export async function acceptStayQuoteAction(quoteId: string, revision: number): Promise<{ error: string | null }> {
  const session = await getTravelerSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(`/quotes/${quoteId}`)}`);
  try {
    const client = await createBootstrappedTravelerClient(session.accessToken);
    await client.acceptTravelerStayQuote(quoteId, { revision });
    return { error: null };
  } catch {
    return { error: "Could not accept this quote. Review the current terms and try again." };
  }
}

export async function payStayQuoteAction(quoteId: string, draftId: string): Promise<{ error: string | null; bookingId?: string }> {
  const session = await getTravelerSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(`/quotes/${quoteId}`)}`);
  try {
    const client = await createBootstrappedTravelerClient(session.accessToken);
    const offer = await client.prepareCheckoutOffer({
      draftId,
      clientRequestKey: `staff-quote-${quoteId}-${Date.now()}`,
    });
    const paid = await client.payCheckoutOffer({
      offerToken: offer.offerToken,
      offerFingerprint: offer.offerFingerprint,
      clientRequestKey: `staff-quote-pay-${quoteId}`,
    });
    return { error: null, bookingId: paid.bookingId };
  } catch {
    return { error: "Mock payment could not be completed. Accept the current unexpired quote first." };
  }
}
