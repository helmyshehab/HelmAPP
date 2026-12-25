import Link from "next/link";
import { redirect } from "next/navigation";
import { createBootstrappedTravelerClient, getTravelerSession } from "@/lib/auth/require-traveler";

export const metadata = { title: "Stay quotes — Helm حلم" };

export default async function StayQuotesPage() {
  const session = await getTravelerSession();
  if (!session) redirect("/login?next=%2Fquotes");
  const client = await createBootstrappedTravelerClient(session.accessToken);
  let items: Awaited<ReturnType<typeof client.listTravelerStayQuotes>>["items"] = [];
  let error: string | null = null;
  try {
    ({ items } = await client.listTravelerStayQuotes());
  } catch {
    error = "Could not load stay quotes.";
  }

  return (
    <main className="shell">
      <p className="eyebrow">Traveler · Quotes</p>
      <h1 className="brand-mark">Stay quotes</h1>
      <p className="lede">Review a quote issued for you. Internal costs stay with staff.</p>
      {error ? <p className="build-error" role="alert">{error}</p> : null}
      {items.length === 0 && !error ? <p className="places-status">No stay quotes are waiting.</p> : null}
      <ul className="build-section">
        {items.map((quote) => (
          <li key={quote.id}>
            <Link href={`/quotes/${quote.id}`}>
              {quote.propertyName} · {quote.checkIn} → {quote.checkOut}
            </Link>
            <p className="places-status">
              {quote.travelerTotal.totalMinor} {quote.travelerTotal.currency} minor units · {quote.status}
              {quote.expired ? " · expired" : ""}
            </p>
          </li>
        ))}
      </ul>
      <p className="build-inline-action">
        <Link href="/trips" className="back-link">Trips</Link>
      </p>
    </main>
  );
}
