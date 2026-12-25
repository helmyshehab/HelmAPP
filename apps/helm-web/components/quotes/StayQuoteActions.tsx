"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { acceptStayQuoteAction, payStayQuoteAction } from "@/app/actions/stay-quotes";

export function StayQuoteActions({
  quoteId,
  draftId,
  revision,
  accepted,
  expired,
  paid,
}: {
  quoteId: string;
  draftId: string;
  revision: number;
  accepted: boolean;
  expired: boolean;
  paid: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function accept() {
    setPending(true);
    const result = await acceptStayQuoteAction(quoteId, revision);
    setPending(false);
    if (result.error) setError(result.error);
    else router.refresh();
  }

  async function pay() {
    setPending(true);
    const result = await payStayQuoteAction(quoteId, draftId);
    setPending(false);
    if (result.error || !result.bookingId) {
      setError(result.error ?? "Mock payment did not return a booking.");
      return;
    }
    router.push(`/trips/${result.bookingId}`);
  }

  if (paid) return <p className="places-status">This quote is already paid.</p>;
  if (expired) return <p className="build-error">This quote has expired.</p>;

  return (
    <div className="build-form">
      {error ? <p className="build-error" role="alert">{error}</p> : null}
      {accepted ? (
        <button className="build-button" type="button" onClick={pay} disabled={pending}>
          {pending ? "Paying…" : "Pay mock total"}
        </button>
      ) : (
        <button className="build-button" type="button" onClick={accept} disabled={pending}>
          {pending ? "Accepting…" : "Accept current quote"}
        </button>
      )}
    </div>
  );
}
