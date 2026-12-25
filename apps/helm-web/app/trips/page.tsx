import Link from "next/link";
import { redirect } from "next/navigation";
import { createBootstrappedTravelerClient, getTravelerSession } from "@/lib/auth/require-traveler";

export const metadata = { title: "Trips — Helm حلم" };

export default async function TripsPage() {
  const session = await getTravelerSession();
  if (!session) redirect("/login?next=%2Ftrips");
  const client = await createBootstrappedTravelerClient(session.accessToken);
  let items: Awaited<ReturnType<typeof client.listDemoTripBookings>>["items"] = [];
  let error: string | null = null;
  try {
    ({ items } = await client.listDemoTripBookings());
  } catch {
    error = "Could not load trips.";
  }

  return (
    <main className="shell">
      <p className="eyebrow">Traveler · Trips</p>
      <h1 className="brand-mark">Trips</h1>
      {error ? <p className="build-error" role="alert">{error}</p> : null}
      {items.length === 0 && !error ? <p className="places-status">No paid stays yet.</p> : null}
      <ul className="build-section">
        {items.map((booking) => (
          <li key={booking.id}>
            <Link href={`/trips/${booking.id}`}>{booking.title || "Stay"}</Link>
            <p className="places-status">{booking.id}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}
