import Link from "next/link";
import type { StaffDemoTripBooking } from "@helm/api-client-ts";
import {
  BookingConfirmations,
  type ConfirmationState,
} from "../../../components/bookings/BookingConfirmations";
import styles from "../../../components/destinations/destinations.module.css";
import { createAuthedHelmClient } from "../../../lib/api/helm-client";
import { requireStaff } from "../../../lib/auth/require-staff";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export const metadata = { title: "Bookings — Helm Admin" };

function detailsFromForm(form: FormData): Record<string, string> {
  const details: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    if (!key.startsWith("detail_") || typeof value !== "string") continue;
    const supplied = value.trim();
    if (supplied) details[key.slice("detail_".length)] = supplied;
  }
  return details;
}

export default async function DemoBookingsPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string | string[] }>;
}) {
  const { accessToken } = await requireStaff();
  const params = await searchParams;
  const id = typeof params.id === "string" ? params.id.trim() : "";
  let items: StaffDemoTripBooking[] = [];
  let error: string | null = null;
  if (Array.isArray(params.id) || (id && !uuid.test(id))) {
    error = "Enter a complete booking ID.";
  } else {
    try {
      const client = createAuthedHelmClient(accessToken);
      ({ items } = await client.listStaffDemoTripBookings(id || undefined));
    } catch {
      error = "Could not load demo bookings. Try again.";
    }
  }

  async function updateAction(
    state: ConfirmationState,
    form: FormData,
  ): Promise<ConfirmationState> {
    "use server";
    const staff = await requireStaff();
    const serviceId = String(form.get("serviceId") ?? "");
    const status = String(form.get("status") ?? "");
    const attentionNoteRaw = form.get("attentionNote");
    const attentionNote =
      typeof attentionNoteRaw === "string" ? attentionNoteRaw.trim() : "";
    if (
      !uuid.test(id) ||
      !uuid.test(serviceId) ||
      (status !== "pending" && status !== "confirmed" && status !== "needs_attention")
    ) {
      return { ...state, error: "Select a valid booking service and status." };
    }
    try {
      const client = createAuthedHelmClient(staff.accessToken);
      const details = detailsFromForm(form);
      const booking = await client.updateDemoBookingService(id, serviceId, {
        status,
        // Confirmation details are required only when confirming a service.
        ...(status === "confirmed" ? { details } : {}),
        attentionNote: attentionNote || null,
      });
      return {
        booking: {
          id: booking.id,
          title: booking.title,
          status: booking.status,
          services: booking.services,
          quote: booking.quote,
          constraints: booking.constraints,
          createdAt: booking.createdAt,
          bookingKind: booking.bookingKind,
          paymentStatus: booking.paymentStatus,
          fulfillmentStatus: booking.fulfillmentStatus,
          tripModeAvailable: booking.tripModeAvailable,
          currency: booking.currency,
          totalMinor: booking.totalMinor,
          amountPaidMinor: booking.amountPaidMinor,
          balanceDueDate: booking.balanceDueDate,
          syntheticPricing: booking.syntheticPricing,
          mockPayment: booking.mockPayment,
        },
        error: null,
      };
    } catch (error) {
      if (error instanceof Error && /failed:\s*(400|422)\b/.test(error.message)) {
        return {
          ...state,
          error: status === "needs_attention"
            ? "Enter a short traveler-facing update for Needs attention."
            : "Complete all service fields. Dates need a time and offset, for example 2026-12-01T15:00:00+08:00.",
        };
      }
      return { ...state, error: "Could not update this service. Try again." };
    }
  }

  async function uploadAction(
    state: ConfirmationState,
    form: FormData,
  ): Promise<ConfirmationState> {
    "use server";
    const staff = await requireStaff();
    const serviceId = String(form.get("serviceId") ?? "");
    const file = form.get("file");
    if (!uuid.test(id) || !uuid.test(serviceId) || !(file instanceof File) || file.size <= 0) {
      return { ...state, error: "Choose a document file to upload." };
    }
    try {
      const client = createAuthedHelmClient(staff.accessToken);
      const booking = await client.uploadDemoBookingServiceDocument(
        id,
        serviceId,
        file,
        file.name,
      );
      return {
        booking: {
          id: booking.id,
          title: booking.title,
          status: booking.status,
          services: booking.services,
          quote: booking.quote,
          constraints: booking.constraints,
          createdAt: booking.createdAt,
          bookingKind: booking.bookingKind,
          paymentStatus: booking.paymentStatus,
          fulfillmentStatus: booking.fulfillmentStatus,
          tripModeAvailable: booking.tripModeAvailable,
          currency: booking.currency,
          totalMinor: booking.totalMinor,
          amountPaidMinor: booking.amountPaidMinor,
          balanceDueDate: booking.balanceDueDate,
          syntheticPricing: booking.syntheticPricing,
          mockPayment: booking.mockPayment,
        },
        error: null,
      };
    } catch {
      return { ...state, error: "Could not upload this document. Try again." };
    }
  }

  return (
    <>
      <h1 className={styles.title}>Bookings</h1>
      <p className={styles.subtitle}>
        Operations fulfillment for traveler bookings. Demo Ubud bookings remain labeled as demo.
      </p>
      <form className={styles.filters}>
        <label className={styles.field}>
          <span>Booking ID</span>
          <input className={styles.input} name="id" defaultValue={id} />
        </label>
        <button className={styles.button} type="submit">Find booking</button>
        {id && <Link href="/demo-bookings">Recent bookings</Link>}
        <Link href="/demo-bookings/hotel-queue">Awaiting hotel booking</Link>
      </form>
      {error ? (
        <p role="alert" className={styles.errorBox}>{error}</p>
      ) : items.length === 0 ? (
        <p className={styles.empty}>{id ? "No booking matches that ID." : "No bookings yet."}</p>
      ) : id ? (
        <>
          <BookingConfirmations
            key={items[0]!.id}
            booking={items[0]!}
            updateAction={updateAction}
            uploadAction={uploadAction}
          />
        </>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption>Recent bookings</caption>
            <thead>
              <tr>
                <th scope="col">Booking</th>
                <th scope="col">Status</th>
                <th scope="col">Created</th>
              </tr>
            </thead>
            <tbody>
              {items.map((booking) => (
                <tr key={booking.id}>
                  <td>
                    <Link className={styles.rowLink} href={`/demo-bookings?id=${booking.id}`}>
                      {booking.title ||
                        (booking.bookingKind === "phuket_planner"
                          ? "Phuket booking"
                          : "Demo booking")}{" "}
                      <code>{booking.id}</code>
                    </Link>
                  </td>
                  <td>
                    {booking.status === "confirmed"
                      ? "Trip ready"
                      : booking.bookingKind === "phuket_planner"
                        ? "Awaiting Operations"
                        : "Booking in progress"}
                    {booking.paymentStatus
                      ? ` · ${booking.paymentStatus}`
                      : ""}
                  </td>
                  <td>
                    <time dateTime={booking.createdAt}>{booking.createdAt}</time>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
