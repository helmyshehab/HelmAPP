import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createBootstrappedTravelerClient, getTravelerSession } from "@/lib/auth/require-traveler";

export const metadata = { title: "Trip — Helm حلم" };

export default async function TripPage({ params }: { params: Promise<{ bookingId: string }> }) {
  const { bookingId } = await params;
  const session = await getTravelerSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(`/trips/${bookingId}`)}`);
  const client = await createBootstrappedTravelerClient(session.accessToken);
  let booking: Awaited<ReturnType<typeof client.getDemoTripBooking>> | null = null;
  try {
    booking = await client.getDemoTripBooking(bookingId);
  } catch {
    notFound();
  }
  const stay = booking.services.find((service) => service.kind === "stay");
  const details = (stay?.details ?? {}) as Record<string, unknown>;
  const reference = typeof details.reservationReference === "string" ? details.reservationReference : null;
  let voucherUrl: string | null = null;
  if (stay?.document.available) {
    try {
      voucherUrl = (await client.getDemoBookingServiceDocument(booking.id, stay.id)).url;
    } catch {
      voucherUrl = null;
    }
  }

  return (
    <main className="shell">
      <p className="eyebrow">Traveler · Trip</p>
      <h1 className="brand-mark">{booking.title || "Stay"}</h1>
      <p className="lede">Booking {booking.id}</p>
      <section className="build-section">
        <p>Payment: {booking.paymentStatus}</p>
        <p>Stay: {stay?.status ?? "pending"}</p>
        {reference ? <p>Confirmation reference: {reference}</p> : <p className="places-status">Waiting for hotel confirmation.</p>}
        {voucherUrl ? (
          <p>
            <a className="back-link" href={voucherUrl}>Open voucher</a>
          </p>
        ) : null}
      </section>
      <p className="build-inline-action">
        <Link href="/trips" className="back-link">All trips</Link>
      </p>
    </main>
  );
}
