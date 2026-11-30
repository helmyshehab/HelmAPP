"use client";

import { useActionState, useState } from "react";
import type { DemoBookingService, StaffDemoTripBooking } from "@helm/api-client-ts";
import styles from "../destinations/destinations.module.css";

export type ConfirmationState = {
  booking: StaffDemoTripBooking;
  error: string | null;
};

const labels: Record<DemoBookingService["kind"], string> = {
  flights: "Flights",
  domestic_flights: "Domestic flights",
  stay: "Accommodation",
  activity: "Activity",
  transfers: "Airport transfers",
};

const statusLabels = {
  pending: "Pending",
  confirmed: "Confirmed",
  needs_attention: "Needs attention",
} as const;

function serviceTitle(service: DemoBookingService): string {
  if (service.kind === "activity") {
    const name = typeof service.details.activityName === "string"
      ? service.details.activityName
      : service.activitySlug;
    return name ? `Activity · ${name}` : labels.activity;
  }
  if (service.kind === "stay") {
    const property =
      (typeof service.details.property === "string" && service.details.property) ||
      (typeof service.details.propertyName === "string" &&
        service.details.propertyName) ||
      service.lodgingSlug;
    const area =
      typeof service.details.areaLabel === "string"
        ? service.details.areaLabel
        : null;
    if (property && area) return `Accommodation · ${property} (${area})`;
    if (property) return `Accommodation · ${property}`;
  }
  return labels[service.kind];
}

function defaultDetails(service: DemoBookingService): Record<string, string> {
  const details = service.details ?? {};
  const read = (key: string) =>
    typeof details[key] === "string" ? String(details[key]) : "";
  switch (service.kind) {
    case "flights":
    case "domestic_flights":
      return {
        airline: read("airline"),
        flightNumber: read("flightNumber"),
        departureAt: read("departureAt"),
        arrivalAt: read("arrivalAt"),
        bookingReference: read("bookingReference"),
      };
    case "stay":
      return {
        property: read("property") || read("propertyName"),
        room: read("room"),
        checkInAt: read("checkInAt"),
        checkOutAt: read("checkOutAt"),
        reservationReference: read("reservationReference"),
      };
    case "activity":
      return {
        activityName: read("activityName") || service.activitySlug || "",
        time: read("time"),
        meetingPoint: read("meetingPoint"),
        provider: read("provider"),
      };
    case "transfers":
      return {
        pickup: read("pickup"),
        dropoff: read("dropoff"),
        pickupAt: read("pickupAt"),
        providerContact: read("providerContact"),
        confirmationReference: read("confirmationReference"),
      };
  }
}

function fieldDefs(
  kind: DemoBookingService["kind"],
): Array<{ key: string; label: string }> {
  switch (kind) {
    case "flights":
    case "domestic_flights":
      return [
        { key: "airline", label: "Airline" },
        { key: "flightNumber", label: "Flight number" },
        { key: "departureAt", label: "Departure (ISO)" },
        { key: "arrivalAt", label: "Arrival (ISO)" },
        { key: "bookingReference", label: "Booking reference" },
      ];
    case "stay":
      return [
        { key: "property", label: "Property" },
        { key: "room", label: "Room" },
        { key: "checkInAt", label: "Check-in (ISO)" },
        { key: "checkOutAt", label: "Checkout (ISO)" },
        { key: "reservationReference", label: "Reservation reference" },
      ];
    case "activity":
      return [
        { key: "activityName", label: "Activity name" },
        { key: "time", label: "Time" },
        { key: "meetingPoint", label: "Meeting point" },
        { key: "provider", label: "Provider" },
      ];
    case "transfers":
      return [
        { key: "pickup", label: "Pickup" },
        { key: "dropoff", label: "Drop-off" },
        { key: "pickupAt", label: "Pickup time (ISO)" },
        { key: "providerContact", label: "Provider contact" },
        { key: "confirmationReference", label: "Confirmation reference" },
      ];
  }
}

function ServiceEditor({
  service,
  busy,
  submit,
}: {
  service: DemoBookingService;
  busy: boolean;
  submit: (payload: FormData) => void;
}) {
  const defaults = defaultDetails(service);
  const [status, setStatus] = useState<DemoBookingService["status"]>(
    service.status === "pending" ? "confirmed" : service.status,
  );
  const confirmFields = status === "confirmed";
  const needsAttention = status === "needs_attention";

  return (
    <div style={{ marginTop: 8 }}>
      <form action={submit}>
        <input type="hidden" name="serviceId" value={service.id} />
        {confirmFields
          ? fieldDefs(service.kind).map((field) => (
              <label key={field.key} className={styles.field}>
                <span>{field.label}</span>
                <input
                  className={styles.input}
                  name={`detail_${field.key}`}
                  defaultValue={defaults[field.key] ?? ""}
                  placeholder={
                    field.key.endsWith("At")
                      ? "2026-12-01T15:00:00+08:00"
                      : undefined
                  }
                  required
                />
              </label>
            ))
          : null}
        <label className={styles.field}>
          <span>Status</span>
          <select
            className={styles.input}
            name="status"
            value={status}
            onChange={(event) =>
              setStatus(event.target.value as DemoBookingService["status"])
            }
          >
            <option value="pending">Pending</option>
            <option value="confirmed">Confirmed</option>
            <option value="needs_attention">Needs attention</option>
          </select>
        </label>
        <label className={styles.field}>
          <span>Traveler-facing update</span>
          <input
            className={styles.input}
            name="attentionNote"
            defaultValue={service.attentionNote ?? ""}
            placeholder="Shown to the traveler in Trips"
            required={needsAttention}
          />
        </label>
        <p style={{ marginTop: 0 }}>
          This update is visible to the booking owner in Trips. Do not put
          internal staff notes here. Confirmation details are only required when
          marking Confirmed.
        </p>
        <button className={styles.button} type="submit" disabled={busy}>
          Save service
        </button>
      </form>
      <form action={submit} style={{ marginTop: 8 }}>
        <input type="hidden" name="operation" value="upload" />
        <input type="hidden" name="serviceId" value={service.id} />
        <label className={styles.field}>
          <span>Ticket / voucher</span>
          <input
            className={styles.input}
            type="file"
            name="file"
            accept=".pdf,image/jpeg,image/png,image/webp"
            required
          />
        </label>
        <button className={styles.secondaryButton} type="submit" disabled={busy}>
          Upload document
        </button>
      </form>
    </div>
  );
}

export function BookingConfirmations({
  booking,
  updateAction,
  uploadAction,
}: {
  booking: StaffDemoTripBooking;
  updateAction: (state: ConfirmationState, form: FormData) => Promise<ConfirmationState>;
  uploadAction: (state: ConfirmationState, form: FormData) => Promise<ConfirmationState>;
}) {
  const [state, submit, busy] = useActionState(
    (previous: ConfirmationState, form: FormData) =>
      form.get("operation") === "upload"
        ? uploadAction(previous, form)
        : updateAction(previous, form),
    { booking, error: null },
  );
  const { booking: display, error } = state;
  const [openId, setOpenId] = useState<string | null>(display.services[0]?.id ?? null);

  return (
    <section className={styles.panel}>
      <h2>{display.title || "Demo booking"}</h2>
      <p><code>{display.id}</code></p>
      <p>Created <time dateTime={display.createdAt}>{display.createdAt}</time></p>
      <p role="status">
        {busy
          ? "Saving checklist…"
          : display.status === "confirmed"
            ? "Trip ready"
            : "Booking in progress"}
      </p>
      <p>
        Quote total {display.quote.totalEgp} {display.quote.currency} ·{" "}
        {display.quote.travelerCount} travelers · {display.quote.nights} nights
      </p>
      {error && <p role="alert" className={styles.errorBox}>{error}</p>}
      <ul>
        {display.services.map((service) => {
          const open = openId === service.id;
          return (
            <li key={service.id} style={{ marginBottom: 16 }}>
              <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                <strong>{serviceTitle(service)}</strong>
                <span>{statusLabels[service.status]}</span>
                {service.attentionNote ? (
                  <span role="status">Traveler update: {service.attentionNote}</span>
                ) : null}
                {service.document.available ? (
                  <span>Document: {service.document.fileName}</span>
                ) : null}
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => setOpenId(open ? null : service.id)}
                >
                  {open ? "Hide" : "Edit"}
                </button>
              </div>
              {open ? (
                <ServiceEditor
                  key={`${service.id}-${service.status}-${service.attentionNote ?? ""}`}
                  service={service}
                  busy={busy}
                  submit={submit}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
