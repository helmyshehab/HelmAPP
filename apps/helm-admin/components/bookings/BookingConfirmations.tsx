"use client";

import { useActionState, useState } from "react";
import type { DemoBookingService, StaffDemoTripBooking } from "@helm/api-client-ts";
import {
  buildBookingSelectionOverview,
  formatOverviewStatus,
  type BookingSelectionOverview,
} from "../../lib/bookings/selection-overview";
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
  const pendingLabel = service.details.label;
  if (typeof pendingLabel === "string" && pendingLabel.startsWith("Sample ")) return pendingLabel;
  if (service.kind === "flights" || service.kind === "domestic_flights") {
    const from = typeof service.details.departureAirport === "string"
      ? service.details.departureAirport
      : null;
    const to = typeof service.details.arrivalAirport === "string"
      ? service.details.arrivalAirport
      : null;
    if (from && to) {
      const prefix = service.kind === "domestic_flights" ? "Domestic flight" : "Flight";
      return `${prefix} · ${from} → ${to}`;
    }
    if (typeof pendingLabel === "string" && pendingLabel.trim()) return pendingLabel;
  }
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
        departureAirport: read("departureAirport"),
        arrivalAirport: read("arrivalAirport"),
        departureAt: read("departureAt"),
        arrivalAt: read("arrivalAt"),
        bookingReference: read("bookingReference"),
      };
    case "stay":
      return {
        property: read("property") || read("propertyName"),
        address: read("address"),
        localAddress: read("localAddress"),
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
        meetingAddress: read("meetingAddress"),
        meetingLocalAddress: read("meetingLocalAddress"),
        provider: read("provider"),
      };
    case "transfers":
      return {
        pickup: read("pickup"),
        pickupAddress: read("pickupAddress"),
        pickupLocalAddress: read("pickupLocalAddress"),
        dropoff: read("dropoff"),
        pickupAt: read("pickupAt"),
        providerContact: read("providerContact"),
        driverName: read("driverName"),
        driverPhone: read("driverPhone"),
        vehicleDetails: read("vehicleDetails"),
        licensePlate: read("licensePlate"),
        confirmationReference: read("confirmationReference"),
      };
  }
}

function fieldDefs(
  kind: DemoBookingService["kind"],
): Array<{ key: string; label: string; optional?: boolean }> {
  switch (kind) {
    case "flights":
    case "domestic_flights":
      return [
        { key: "airline", label: "Airline" },
        { key: "flightNumber", label: "Flight number" },
        { key: "departureAirport", label: "Departure airport (optional)", optional: true },
        { key: "arrivalAirport", label: "Arrival airport (optional)", optional: true },
        { key: "departureAt", label: "Departure (ISO)" },
        { key: "arrivalAt", label: "Arrival (ISO)" },
        { key: "bookingReference", label: "Booking reference" },
      ];
    case "stay":
      return [
        { key: "property", label: "Property" },
        { key: "address", label: "Hotel address (optional)", optional: true },
        { key: "localAddress", label: "Hotel address in local language (optional)", optional: true },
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
        { key: "meetingAddress", label: "Meeting address (optional)", optional: true },
        { key: "meetingLocalAddress", label: "Meeting address in local language (optional)", optional: true },
        { key: "provider", label: "Provider" },
      ];
    case "transfers":
      return [
        { key: "pickup", label: "Pickup" },
        { key: "pickupAddress", label: "Pickup address (optional)", optional: true },
        { key: "pickupLocalAddress", label: "Pickup address in local language (optional)", optional: true },
        { key: "dropoff", label: "Drop-off" },
        { key: "pickupAt", label: "Pickup time (ISO)" },
        { key: "providerContact", label: "Provider contact" },
        { key: "driverName", label: "Driver name (optional)", optional: true },
        { key: "driverPhone", label: "Driver phone (optional)", optional: true },
        { key: "vehicleDetails", label: "Vehicle details (optional)", optional: true },
        { key: "licensePlate", label: "License plate (optional)", optional: true },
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
                  required={!field.optional}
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

function TravelerSelectionOverview({
  overview,
}: {
  overview: BookingSelectionOverview;
}) {
  return (
    <section className={styles.panel} aria-labelledby="traveler-selection-heading">
      <h3 id="traveler-selection-heading" className={styles.title}>
        Traveler selection
      </h3>
      <p className={styles.subtitle}>
        Saved at checkout from the accepted quote and trip snapshot. Confirmation
        status comes from each booked service below — this section is read-only.
      </p>

      <div className={styles.stack}>
        <section>
          <h4 className={styles.title}>Flight</h4>
          {overview.flight ? (
            <ul>
              <li>
                <strong>{overview.flight.label}</strong>
                {overview.flight.flightId ? (
                  <>
                    {" "}
                    · <code>{overview.flight.flightId}</code>
                  </>
                ) : null}
              </li>
              <li>
                {overview.flight.illustrative && !overview.flight.confirmed
                  ? "Illustrative demo flight option — not a confirmed ticket"
                  : overview.flight.confirmed
                    ? "Flight service confirmed"
                    : "Flight selection on file"}
              </li>
              <li>Service status: {formatOverviewStatus(overview.flight.serviceStatus)}</li>
              {overview.flight.route ? <li>Route: {overview.flight.route}</li> : null}
              {overview.flight.schedule ? (
                <li>Schedule: {overview.flight.schedule}</li>
              ) : (
                <li>Route and schedule were not saved in this checkout snapshot.</li>
              )}
            </ul>
          ) : (
            <p>No flight selection was saved with this booking.</p>
          )}
        </section>

        <section>
          <h4 className={styles.title}>Stays</h4>
          {overview.stays.length > 0 ? (
            <ul>
              {overview.stays.map((stay, index) => (
                <li key={stay.serviceId ?? stay.lodgingSlug ?? `stay-${index}`}>
                  <strong>
                    {stay.propertyName}
                    {stay.areaLabel ? ` (${stay.areaLabel})` : ""}
                  </strong>
                  {stay.lodgingSlug ? (
                    <>
                      {" "}
                      · <code>{stay.lodgingSlug}</code>
                    </>
                  ) : null}
                  <ul>
                    {stay.nightRangeLabel ? <li>{stay.nightRangeLabel}</li> : null}
                    {stay.nights != null ? <li>{stay.nights} nights</li> : null}
                    {stay.amountEgp != null ? (
                      <li>Quoted {stay.amountEgp} EGP</li>
                    ) : null}
                    <li>Service status: {formatOverviewStatus(stay.serviceStatus)}</li>
                  </ul>
                </li>
              ))}
            </ul>
          ) : (
            <p>No stay selection was saved with this booking.</p>
          )}
        </section>

        <section>
          <h4 className={styles.title}>Selected activities</h4>
          {overview.activities.length > 0 ? (
            <ul>
              {overview.activities.map((activity) => (
                <li key={activity.serviceId ?? activity.slug}>
                  <strong>{activity.name}</strong>
                  {activity.name !== activity.slug ? (
                    <>
                      {" "}
                      · <code>{activity.slug}</code>
                    </>
                  ) : null}
                  {" · "}
                  {formatOverviewStatus(activity.serviceStatus)}
                </li>
              ))}
            </ul>
          ) : (
            <p>No paid activities were selected at checkout.</p>
          )}
        </section>

        <section>
          <h4 className={styles.title}>Day-by-day itinerary</h4>
          <p className={styles.subtitle}>
            Itinerary stops are the traveler’s plan snapshot. They are separate
            from services that need staff confirmation.
          </p>
          {overview.itinerary.length > 0 ? (
            <ol>
              {overview.itinerary.map((day) => (
                <li key={day.dayNumber}>
                  <strong>{day.title}</strong>
                  {day.moveNote ? <div>{day.moveNote}</div> : null}
                  {day.stops.length > 0 ? (
                    <ul>
                      {day.stops.map((stop) => (
                        <li key={`${day.dayNumber}-${stop.slug}`}>
                          Day visit: {stop.name}
                          {stop.name !== stop.slug ? (
                            <>
                              {" "}
                              · <code>{stop.slug}</code>
                            </>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div>Open time / no day visits listed</div>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p>No day-by-day itinerary was saved with this booking.</p>
          )}
        </section>

        {overview.transfer ? (
          <section>
            <h4 className={styles.title}>Airport transfers</h4>
            <ul>
              <li>Booked with this checkout</li>
              {overview.transfer.amountEgp != null ? (
                <li>Quoted {overview.transfer.amountEgp} EGP</li>
              ) : null}
              <li>
                Service status:{" "}
                {formatOverviewStatus(overview.transfer.serviceStatus)}
              </li>
            </ul>
          </section>
        ) : null}
      </div>
    </section>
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
  const overview = buildBookingSelectionOverview(display);

  return (
    <div className={styles.stack}>
      {display.bookingKind === "phuket_planner" || display.paymentStatus ? (
        <div className={styles.panel}>
          <p>
            Payment: {String(display.paymentStatus ?? "—")} · Paid{" "}
            {display.amountPaidMinor == null
              ? "—"
              : `${((display.amountPaidMinor as number) / 100).toFixed(2)} ${String(display.currency ?? "EGP")}`}
            {" · "}Remaining{" "}
            {display.totalMinor == null || display.amountPaidMinor == null
              ? "—"
              : `${(
                  ((display.totalMinor as number) -
                    (display.amountPaidMinor as number)) /
                  100
                ).toFixed(2)} ${String(display.currency ?? "EGP")}`}
            {display.balanceDueDate
              ? ` due ${String(display.balanceDueDate)}`
              : ""}
          </p>
          <p>
            Fulfillment:{" "}
            {display.status === "confirmed"
              ? "Confirmed"
              : "Awaiting Operations"}
            {display.syntheticPricing
              ? " · Synthetic / mock pricing"
              : ""}
            {display.mockPayment !== false ? " · Mock payment" : ""}
          </p>
        </div>
      ) : null}
      <TravelerSelectionOverview overview={overview} />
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
        {(display.bookingKind === "phuket_planner" || display.bookingKind === "thailand_combo") ? <p>
          Quote total {((display.totalMinor ?? 0) / 100).toFixed(2)} {display.currency}
        </p> : <p>
          Quote total {display.quote.totalEgp} {display.quote.currency} ·{" "}
          {display.quote.travelerCount} travelers · {display.quote.nights} nights
        </p>}
        {error && <p role="alert" className={styles.errorBox}>{error}</p>}
        <BookingPriceBreakdown quote={display.quote} />
        <h3 className={styles.title}>Confirm services</h3>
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
    </div>
  );
}


function BookingPriceBreakdown({ quote }: { quote: object }) {
  if (!("lineItems" in quote) || !Array.isArray(quote.lineItems)) return null;
  const lines = quote.lineItems.filter((item): item is {
    key: string; label: string; totalMinor: number | null; currency: string;
  } => item !== null && typeof item === "object" && typeof item.key === "string" &&
    typeof item.label === "string" && typeof item.currency === "string" &&
    (item.totalMinor === null || Number.isSafeInteger(item.totalMinor)));
  if (lines.length === 0) return null;

  return (
    <details>
      <summary>Itemized booking prices</summary>
      <dl>
        {lines.map((line) => (
          <div key={line.key}>
            <dt>{line.label}</dt>
            <dd>{line.totalMinor == null ? "Pending" :
              new Intl.NumberFormat("en", { style: "currency", currency: line.currency })
                .format(line.totalMinor / 100)}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
