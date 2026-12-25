"use client";

import { useActionState } from "react";
import type { HotelBookingDetail, HotelReservation } from "@helm/api-client-ts";
import {
  bookingChannelLabels,
  changeTermLabels,
  formatMinor,
  queueStatusLabels,
} from "../../lib/bookings/hotel-reservation-form";
import styles from "../destinations/destinations.module.css";

export type HotelBookingState = {
  detail: HotelBookingDetail;
  error: string | null;
  notice: string | null;
};

function guests(adults: number, children: number): string {
  return `${adults} adult${adults === 1 ? "" : "s"}${children ? `, ${children} child${children === 1 ? "" : "ren"}` : ""}`;
}

function NotConfirmed({ note }: { note: string }) {
  return (
    <>
      <span className={`${styles.badge} ${styles.badgePending}`}>Not confirmed at checkout</span>{" "}
      <span className={styles.muted}>{note}</span>
    </>
  );
}

function StayTerm({ term }: { term: { status: string; note: string } }) {
  if (term.status === "recorded") return <span>{term.note}</span>;
  if (term.status === "unknown") {
    return (
      <>
        <span className={`${styles.badge} ${styles.badgePending}`}>Unknown</span>{" "}
        <span className={styles.muted}>{term.note}</span>
      </>
    );
  }
  return <NotConfirmed note={term.note} />;
}

function AcceptedTerms({ detail }: { detail: HotelBookingDetail }) {
  const terms = detail.acceptedTerms;
  return (
    <section className={styles.panel} aria-labelledby="accepted-terms-heading">
      <header className={styles.panelHeader}>
        <h2 id="accepted-terms-heading" className={styles.panelTitle}>What the traveler accepted</h2>
      </header>
      <p className={styles.subtitle}>
        Frozen at checkout{terms.frozenAt ? ` on ${terms.frozenAt.slice(0, 10)}` : ""}. Later catalog changes do not
        alter these terms.
      </p>
      <ul className={styles.metaList}>
        <li>
          <strong>Property</strong>
          <span>{terms.propertyName}{terms.area ? ` · ${terms.area}` : ""}</span>
        </li>
        <li>
          <strong>Dates</strong>
          <span>{terms.checkIn} → {terms.checkOut} · {terms.nights} nights</span>
        </li>
        <li>
          <strong>Guests</strong>
          <span>{guests(terms.guests.adults, terms.guests.children)}</span>
        </li>
        <li>
          <strong>Room or villa</strong>
          <span>{terms.room.note}</span>
        </li>
        <li>
          <strong>Meals</strong>
          <span><StayTerm term={terms.meals} /></span>
        </li>
        <li>
          <strong>Cancellation terms</strong>
          <span><StayTerm term={terms.cancellation} /></span>
        </li>
        <li>
          <strong>Accepted total</strong>
          <span>{formatMinor(terms.acceptedTotal.totalMinor, terms.acceptedTotal.currency)}</span>
        </li>
        {detail.acceptedStayCost ? (
          <li>
            <strong>Accepted stay cost (staff only)</strong>
            <span>{formatMinor(detail.acceptedStayCost.totalMinor, detail.acceptedStayCost.currency)}</span>
          </li>
        ) : null}
      </ul>
    </section>
  );
}

function ReservationSummary({ reservation }: { reservation: HotelReservation }) {
  return (
    <ul className={styles.metaList}>
      <li><strong>Channel</strong><span>{bookingChannelLabels[reservation.bookingChannel]}</span></li>
      {reservation.propertyName ? (
        <li><strong>Booked property</strong><span>{reservation.propertyName}</span></li>
      ) : null}
      <li>
        <strong>Actual supplier cost (staff only)</strong>
        <span>
          {formatMinor(reservation.supplierCostMinor, reservation.supplierCurrency)}
          {reservation.internalCostDifferenceMinor != null
            ? ` · ${reservation.internalCostDifferenceMinor >= 0 ? "+" : "−"}${formatMinor(Math.abs(reservation.internalCostDifferenceMinor), reservation.supplierCurrency)} against the accepted stay cost`
            : ""}
        </span>
      </li>
      <li><strong>Confirmation reference</strong><span>{reservation.confirmationReference ?? "Not entered"}</span></li>
      <li><strong>Booked dates</strong><span>{reservation.checkInAt} → {reservation.checkOutAt}</span></li>
      <li><strong>Booked guests</strong><span>{guests(reservation.adults, reservation.children)}</span></li>
      <li><strong>Room or villa</strong><span>{reservation.room ?? "Assigned by the hotel"}</span></li>
      <li><strong>Meals</strong><span>{reservation.meals ?? "Not stated"}</span></li>
      <li><strong>Cancellation terms</strong><span>{reservation.cancellationTerms ?? "Not stated"}</span></li>
      {reservation.internalNotes ? (
        <li><strong>Internal notes (staff only)</strong><span>{reservation.internalNotes}</span></li>
      ) : null}
      {reservation.confirmedAt ? (
        <li>
          <strong>Confirmed</strong>
          <span>
            <time dateTime={reservation.confirmedAt}>{reservation.confirmedAt}</time> by{" "}
            <code>{reservation.confirmedBy}</code>
          </span>
        </li>
      ) : null}
      {reservation.cancelledAt ? (
        <li>
          <strong>Cancelled</strong>
          <span>
            <time dateTime={reservation.cancelledAt}>{reservation.cancelledAt}</time>
            {reservation.cancellationReason ? ` · ${reservation.cancellationReason}` : ""}
          </span>
        </li>
      ) : null}
      {reservation.cancelledVoucherFileName ? (
        <li><strong>Cancelled voucher (staff only)</strong><span>{reservation.cancelledVoucherFileName}</span></li>
      ) : null}
    </ul>
  );
}

function ReservationForm({
  detail,
  busy,
  submit,
}: {
  detail: HotelBookingDetail;
  busy: boolean;
  submit: (form: FormData) => void;
}) {
  const saved = detail.reservation;
  const terms = detail.acceptedTerms;
  const major = (minor: number | undefined) => (minor == null ? "" : (minor / 100).toFixed(2));
  return (
    <form action={submit} className={styles.formStack}>
      <input type="hidden" name="operation" value="record" />
      <div className={styles.formGrid}>
        <label className={styles.field}>
          <span>Booking channel</span>
          <select key={saved?.bookingChannel ?? ""} className={styles.select} name="bookingChannel"
            defaultValue={saved?.bookingChannel ?? ""} required>
            <option value="" disabled>Choose a channel</option>
            {Object.entries(bookingChannelLabels).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>Confirmation reference</span>
          <input className={styles.input} name="confirmationReference" maxLength={120}
            defaultValue={saved?.confirmationReference ?? ""} />
        </label>
        <label className={styles.field}>
          <span>Actual supplier cost (staff only)</span>
          <input className={styles.input} name="supplierCost" inputMode="decimal" placeholder="11500.00"
            defaultValue={major(saved?.supplierCostMinor)} required />
        </label>
        <label className={styles.field}>
          <span>Supplier currency</span>
          <input className={styles.input} name="supplierCurrency" maxLength={3} placeholder="EGP"
            defaultValue={saved?.supplierCurrency ?? terms.acceptedTotal.currency} required />
        </label>
        <label className={styles.field}>
          <span>Booked check-in</span>
          <input className={styles.input} name="checkInAt" placeholder={`${terms.checkIn}T15:00:00+08:00`}
            defaultValue={saved?.checkInAt ?? ""} required />
        </label>
        <label className={styles.field}>
          <span>Booked checkout</span>
          <input className={styles.input} name="checkOutAt" placeholder={`${terms.checkOut}T11:00:00+08:00`}
            defaultValue={saved?.checkOutAt ?? ""} required />
        </label>
        <label className={styles.field}>
          <span>Booked adults</span>
          <input className={styles.input} name="adults" type="number" min={1} max={20}
            defaultValue={saved?.adults ?? terms.guests.adults} required />
        </label>
        <label className={styles.field}>
          <span>Booked children</span>
          <input className={styles.input} name="children" type="number" min={0} max={20}
            defaultValue={saved?.children ?? terms.guests.children} />
        </label>
        <label className={styles.field}>
          <span>Room or villa (optional)</span>
          <input className={styles.input} name="room" maxLength={200} defaultValue={saved?.room ?? ""} />
        </label>
        <label className={styles.field}>
          <span>Meals (optional)</span>
          <input className={styles.input} name="meals" maxLength={200} defaultValue={saved?.meals ?? ""} />
        </label>
      </div>
      <label className={styles.field}>
        <span>Cancellation terms (optional)</span>
        <textarea className={styles.textarea} name="cancellationTerms" maxLength={1000}
          defaultValue={saved?.cancellationTerms ?? ""} />
      </label>
      <label className={styles.checkRow}>
        <input type="checkbox" name="propertyMatches" defaultChecked={saved?.propertyMatches ?? true} />
        <span>Booked the accepted property: {terms.propertyName}</span>
      </label>
      <label className={styles.field}>
        <span>Booked property name (when it is not the accepted property)</span>
        <input className={styles.input} name="bookedPropertyName" maxLength={200}
          defaultValue={saved?.propertyName ?? ""} />
      </label>
      <label className={styles.field}>
        <span>Traveler price increase (optional, {terms.acceptedTotal.currency})</span>
        <input className={styles.input} name="travelerPriceIncrease" inputMode="decimal" placeholder="0.00"
          defaultValue={saved?.travelerPriceIncreaseMinor ? major(saved.travelerPriceIncreaseMinor) : ""} />
      </label>
      <label className={styles.field}>
        <span>Other material change for the traveler (optional)</span>
        <textarea className={styles.textarea} name="otherMaterialChange" maxLength={1000}
          defaultValue={saved?.otherMaterialChange ?? ""} />
      </label>
      <label className={styles.field}>
        <span>Internal notes (staff only)</span>
        <textarea className={styles.textarea} name="internalNotes" maxLength={4000}
          defaultValue={saved?.internalNotes ?? ""} />
      </label>
      <p className={styles.muted}>
        A different property, dates, guests, or another material change keeps the stay pending until the traveler
        accepts it. A traveler price increase blocks confirmation until HELM can collect and reconcile the difference.
        A supplier cost difference alone never changes the traveler&apos;s total.
      </p>
      <div className={styles.actionsRow}>
        <button className={styles.button} type="submit" disabled={busy}>Save reservation</button>
      </div>
    </form>
  );
}

export function HotelBookingWorkflow({
  detail,
  action,
}: {
  detail: HotelBookingDetail;
  action: (state: HotelBookingState, form: FormData) => Promise<HotelBookingState>;
}) {
  const [state, submit, busy] = useActionState(action, { detail, error: null, notice: null });
  const current = state.detail;
  const reservation = current.reservation;
  const confirmed = reservation?.status === "confirmed";
  const cancelled = current.cancelledReservations;

  return (
    <div className={styles.stack}>
      <p role="status">
        {busy
          ? "Saving…"
          : confirmed
            ? "Stay confirmed"
            : current.queueStatus
              ? queueStatusLabels[current.queueStatus]
              : "Awaiting Operations"}
      </p>
      {state.error ? <p role="alert" className={styles.errorBox}>{state.error}</p> : null}
      {state.notice ? <p className={styles.successBox}>{state.notice}</p> : null}

      <AcceptedTerms detail={current} />

      {cancelled.length > 0 ? (
        <section className={styles.panel} aria-labelledby="cancelled-heading">
          <header className={styles.panelHeader}>
            <h2 id="cancelled-heading" className={styles.panelTitle}>Cancelled reservations</h2>
          </header>
          <p className={styles.muted}>
            Kept as history. The traveler cannot open a cancelled voucher. Record a replacement stay below.
          </p>
          {cancelled.map((item) => (
            <ReservationSummary key={item.id} reservation={item} />
          ))}
        </section>
      ) : null}

      <section className={styles.panel} aria-labelledby="reservation-heading">
        <header className={styles.panelHeader}>
          <h2 id="reservation-heading" className={styles.panelTitle}>Hotel reservation</h2>
        </header>
        {reservation ? <ReservationSummary reservation={reservation} /> : (
          <p className={styles.muted}>
            {cancelled.length > 0
              ? "Book the replacement stay with the hotel outside HELM, then record it here."
              : "Book the stay with the hotel outside HELM, then record it here."}
          </p>
        )}
        {confirmed ? null : <ReservationForm detail={current} busy={busy} submit={submit} />}
      </section>

      {current.canCancel ? (
        <section className={styles.panel} aria-labelledby="cancel-heading">
          <header className={styles.panelHeader}>
            <h2 id="cancel-heading" className={styles.panelTitle}>Cancel stay</h2>
          </header>
          <p className={styles.muted}>
            The confirmed reservation stays as history. The traveler sees that the stay was cancelled and cannot open
            its voucher. No charge or refund is made.
          </p>
          <form action={submit} className={styles.formStack}>
            <input type="hidden" name="operation" value="cancel" />
            <label className={styles.field}>
              <span>Cancellation reason (staff only)</span>
              <textarea className={styles.textarea} name="reason" maxLength={1000} required />
            </label>
            <div className={styles.actionsRow}>
              <button className={styles.secondaryButton} type="submit" disabled={busy}>Cancel stay</button>
            </div>
          </form>
        </section>
      ) : null}

      {reservation && reservation.materialChanges.length > 0 ? (
        <section className={styles.panel} aria-labelledby="changes-heading">
          <header className={styles.panelHeader}>
            <h2 id="changes-heading" className={styles.panelTitle}>Differences from the accepted stay</h2>
          </header>
          <ul className={styles.metaList}>
            {reservation.materialChanges.map((change) => (
              <li key={change.term}>
                <strong>{changeTermLabels[change.term]}</strong>
                <span>{change.accepted ? `${change.accepted} → ` : ""}{change.booked}</span>
              </li>
            ))}
          </ul>
          <p className={styles.infoBox}>
            {reservation.travelerAcceptedVersion === reservation.termsVersion
              ? `The traveler accepted these changes${reservation.travelerAcceptedAt ? ` on ${reservation.travelerAcceptedAt.slice(0, 10)}` : ""}.`
              : "Waiting for the traveler to accept these changes."}
          </p>
        </section>
      ) : null}

      {current.scheduleConflicts.length > 0 ? (
        <section className={styles.panel} aria-labelledby="schedule-heading">
          <header className={styles.panelHeader}>
            <h2 id="schedule-heading" className={styles.panelTitle}>Schedule to review</h2>
          </header>
          <ul>
            {current.scheduleConflicts.map((conflict) => <li key={conflict}>{conflict}</li>)}
          </ul>
          <p className={styles.infoBox}>
            These services keep their booked times. Update them in booking confirmations if the traveler&apos;s plans change.
          </p>
        </section>
      ) : null}

      <section className={styles.panel} aria-labelledby="voucher-heading">
        <header className={styles.panelHeader}>
          <h2 id="voucher-heading" className={styles.panelTitle}>Voucher</h2>
        </header>
        <p>
          {current.voucher.available
            ? `Attached: ${current.voucher.fileName ?? "voucher.pdf"}. The traveler can open it once the stay is confirmed.`
            : "No voucher attached."}
        </p>
        <form action={submit} className={styles.formStack}>
          <input type="hidden" name="operation" value="voucher" />
          <label className={styles.field}>
            <span>PDF voucher (up to 10 MB)</span>
            <input className={styles.input} type="file" name="file" accept="application/pdf,.pdf" required />
          </label>
          <div className={styles.actionsRow}>
            <button className={styles.secondaryButton} type="submit" disabled={busy || !reservation}>
              {current.voucher.available ? "Replace voucher" : "Attach voucher"}
            </button>
          </div>
        </form>
      </section>

      {confirmed ? null : (
        <section className={styles.panel} aria-labelledby="confirm-heading">
          <header className={styles.panelHeader}>
            <h2 id="confirm-heading" className={styles.panelTitle}>Confirm stay</h2>
          </header>
          {current.blockers.length > 0 ? (
            <ul>
              {current.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
            </ul>
          ) : (
            <p>The traveler will see the confirmation reference and voucher in Trips.</p>
          )}
          <form action={submit}>
            <input type="hidden" name="operation" value="confirm" />
            <button className={styles.button} type="submit" disabled={busy || !current.canConfirm}>
              Confirm stay
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
