import Link from "next/link";
import type { HotelBookingDetail } from "@helm/api-client-ts";
import {
  HotelBookingWorkflow,
  type HotelBookingState,
} from "../../../../../components/bookings/HotelBookingWorkflow";
import styles from "../../../../../components/destinations/destinations.module.css";
import { createAuthedHelmClient } from "../../../../../lib/api/helm-client";
import { requireStaff } from "../../../../../lib/auth/require-staff";
import { parseReservationForm } from "../../../../../lib/bookings/hotel-reservation-form";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export const metadata = { title: "Hotel booking — Helm Admin" };

function failedStatus(error: unknown): number | null {
  const match = error instanceof Error ? /failed:\s*(\d{3})\b/.exec(error.message) : null;
  return match ? Number(match[1]) : null;
}

export default async function HotelBookingPage({ params }: { params: Promise<{ serviceId: string }> }) {
  const { accessToken } = await requireStaff();
  const { serviceId } = await params;
  let detail: HotelBookingDetail | null = null;
  let error: string | null = null;
  if (!uuid.test(serviceId)) {
    error = "This hotel booking link is incomplete.";
  } else {
    try {
      detail = await createAuthedHelmClient(accessToken).getHotelBooking(serviceId);
    } catch (caught) {
      error = failedStatus(caught) === 404
        ? "This stay is not a paid hotel booking handled by Operations."
        : "Could not load this hotel booking. Try again.";
    }
  }

  async function workflowAction(state: HotelBookingState, form: FormData): Promise<HotelBookingState> {
    "use server";
    const staff = await requireStaff();
    if (!uuid.test(serviceId)) return { ...state, error: "This hotel booking link is incomplete.", notice: null };
    const client = createAuthedHelmClient(staff.accessToken);
    const operation = String(form.get("operation") ?? "");
    try {
      if (operation === "record") {
        const parsed = parseReservationForm(form);
        if (!parsed.ok) return { ...state, error: parsed.error, notice: null };
        const detail = await client.recordHotelReservation(serviceId, parsed.body);
        return { detail, error: null, notice: "Reservation saved." };
      }
      if (operation === "voucher") {
        const file = form.get("file");
        if (!(file instanceof File) || file.size <= 0) {
          return { ...state, error: "Choose the PDF voucher to upload.", notice: null };
        }
        const detail = await client.uploadHotelBookingVoucher(serviceId, file, file.name);
        return { detail, error: null, notice: "Voucher attached." };
      }
      if (operation === "confirm") {
        const result = await client.confirmHotelBooking(serviceId);
        const { replayed, ...detail } = result;
        return { detail, error: null, notice: replayed ? "This stay was already confirmed." : "Stay confirmed." };
      }
      if (operation === "cancel") {
        const reason = String(form.get("reason") ?? "").trim();
        if (!reason) return { ...state, error: "Enter the cancellation reason.", notice: null };
        const detail = await client.cancelHotelBooking(serviceId, { reason });
        return { detail, error: null, notice: "Stay cancelled. Record the replacement reservation." };
      }
      return { ...state, error: "Choose an action.", notice: null };
    } catch (caught) {
      const status = failedStatus(caught);
      const messages: Record<string, Record<number, string>> = {
        record: {
          400: "Check the reservation fields and try again.",
          409: "This reservation is confirmed and can no longer be changed.",
        },
        voucher: {
          400: "Upload a complete PDF voucher up to 10 MB.",
          409: "Save the hotel reservation before attaching its voucher.",
        },
        confirm: {
          409: "This stay cannot be confirmed yet. Check the reasons listed under Confirm stay.",
        },
        cancel: {
          400: "Enter the cancellation reason.",
          409: "Only a confirmed hotel stay can be cancelled.",
        },
      };
      const message = (status != null && messages[operation]?.[status])
        || (status === 403 ? "Staff authorization required." : "Could not save this change. Try again.");
      return { ...state, error: message, notice: null };
    }
  }

  return (
    <>
      <header className={styles.pageHeader}>
        <div>
          <p className={styles.kicker}>
            <Link href="/demo-bookings/hotel-queue">Awaiting hotel booking</Link>
          </p>
          <h1 className={styles.title}>{detail?.acceptedTerms.propertyName ?? "Hotel booking"}</h1>
          {detail ? (
            <p className={styles.subtitle}>
              {detail.title || "Bali stay"} · Booking{" "}
              <Link href={`/demo-bookings?id=${detail.bookingId}`}><code>{detail.bookingId}</code></Link>
            </p>
          ) : null}
        </div>
      </header>
      {error || !detail ? (
        <p role="alert" className={styles.errorBox}>{error ?? "Could not load this hotel booking."}</p>
      ) : (
        <HotelBookingWorkflow key={detail.serviceId} detail={detail} action={workflowAction} />
      )}
    </>
  );
}
