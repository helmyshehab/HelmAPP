import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { StayQuoteActions } from "@/components/quotes/StayQuoteActions";
import { createBootstrappedTravelerClient, getTravelerSession } from "@/lib/auth/require-traveler";

export const metadata = { title: "Stay quote — Helm حلم" };

export default async function StayQuotePage({ params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  const session = await getTravelerSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(`/quotes/${quoteId}`)}`);
  const client = await createBootstrappedTravelerClient(session.accessToken);
  let quote: Awaited<ReturnType<typeof client.getTravelerStayQuote>> | null = null;
  try {
    quote = await client.getTravelerStayQuote(quoteId);
  } catch {
    notFound();
  }

  return (
    <main className="shell">
      <p className="eyebrow">Traveler · Quote</p>
      <h1 className="brand-mark">{quote.propertyName}</h1>
      <p className="lede">
        {quote.checkIn} → {quote.checkOut} · {quote.guests.adults} adults
        {quote.guests.children ? `, ${quote.guests.children} children` : ""}
      </p>
      <section className="build-section">
        <p>Traveler total: {quote.travelerTotal.totalMinor} {quote.travelerTotal.currency} minor units</p>
        <p>Room: {quote.room.note}</p>
        <p>
          Included terms: {quote.includedTerms.status === "unknown" ? "Unknown. " : ""}
          {quote.includedTerms.note}
        </p>
        <p>
          Cancellation: {quote.cancellationTerms.status === "unknown" ? "Unknown. " : ""}
          {quote.cancellationTerms.note}
        </p>
        <p>Expires {quote.expiresAt}</p>
        <p className="places-status">Revision {quote.revision} · {quote.status}</p>
      </section>
      <StayQuoteActions
        quoteId={quote.id}
        draftId={quote.draftId}
        revision={quote.revision}
        accepted={quote.acceptedRevision === quote.revision && quote.status === "accepted"}
        expired={quote.expired}
        paid={quote.status === "paid"}
      />
      <p className="build-inline-action">
        <Link href="/quotes" className="back-link">All quotes</Link>
      </p>
    </main>
  );
}
