"use client";

import { useActionState } from "react";
import type { StaffStayQuote } from "@helm/api-client-ts";
import {
  issueStaffStayQuoteAction,
  type StaffStayQuoteActionState,
} from "../../app/actions/hotel-quotes";
import styles from "../destinations/destinations.module.css";

function formatMinor(totalMinor: number, currency: string): string {
  return `${(totalMinor / 100).toFixed(2)} ${currency}`;
}

export function StaffStayQuotePanel({
  placeId,
  slug,
  placeName,
  quotes,
}: {
  placeId: string;
  slug: string;
  placeName: string;
  quotes: StaffStayQuote[];
}) {
  const [state, action, pending] = useActionState(
    issueStaffStayQuoteAction.bind(null, placeId, slug),
    { quote: null, error: null, notice: null } satisfies StaffStayQuoteActionState,
  );
  const items = state.quote ? [state.quote, ...quotes.filter((quote) => quote.id !== state.quote?.id)] : quotes;

  return (
    <section className={styles.panel}>
      <h2 className={styles.formSectionTitle}>Staff-issued stay quote</h2>
      <p className={styles.muted}>
        Quote {placeName} for one traveler. This does not publish the place or make it searchable.
        Use an explicitly labeled MOCK amount. Internal cost and notes stay staff-only.
      </p>
      <form action={action} className={styles.formGrid}>
        <label className={styles.field}>
          <span>Traveler email</span>
          <input className={styles.input} name="travelerEmail" type="email" required autoComplete="off" />
        </label>
        <label className={styles.field}>
          <span>Check-in</span>
          <input className={styles.input} name="checkIn" type="date" required />
        </label>
        <label className={styles.field}>
          <span>Check-out</span>
          <input className={styles.input} name="checkOut" type="date" required />
        </label>
        <label className={styles.field}>
          <span>Adults</span>
          <input className={styles.input} name="adults" type="number" min={1} max={20} defaultValue={2} required />
        </label>
        <label className={styles.field}>
          <span>Children</span>
          <input className={styles.input} name="children" type="number" min={0} max={20} defaultValue={0} />
        </label>
        <label className={styles.field}>
          <span>Traveler total (minor units, MOCK)</span>
          <input className={styles.input} name="travelerTotalMinor" type="number" min={1} required />
        </label>
        <label className={styles.field}>
          <span>Currency</span>
          <input className={styles.input} name="currency" defaultValue="EGP" maxLength={3} required />
        </label>
        <label className={styles.field}>
          <span>Quote expires</span>
          <input className={styles.input} name="expiresAt" type="datetime-local" required />
        </label>
        <label className={styles.field}>
          <span>
            <input name="includedTermsUnknown" type="checkbox" defaultChecked /> Included terms unknown
          </span>
        </label>
        <label className={styles.field}>
          <span>Included terms</span>
          <textarea className={styles.textarea} name="includedTerms" maxLength={1000} />
        </label>
        <label className={styles.field}>
          <span>
            <input name="cancellationTermsUnknown" type="checkbox" defaultChecked /> Cancellation terms unknown
          </span>
        </label>
        <label className={styles.field}>
          <span>Cancellation terms</span>
          <textarea className={styles.textarea} name="cancellationTerms" maxLength={1000} />
        </label>
        <label className={styles.field}>
          <span>Internal cost (minor units, staff only)</span>
          <input className={styles.input} name="internalCostMinor" type="number" min={1} />
        </label>
        <label className={styles.field}>
          <span>Internal cost currency</span>
          <input className={styles.input} name="internalCostCurrency" maxLength={3} />
        </label>
        <label className={styles.field}>
          <span>Internal notes (staff only)</span>
          <textarea className={styles.textarea} name="internalNotes" maxLength={4000} />
        </label>
        <button className={styles.button} type="submit" disabled={pending}>
          {pending ? "Issuing…" : "Issue quote"}
        </button>
      </form>
      {state.error ? <p className={styles.errorBox} role="alert">{state.error}</p> : null}
      {state.notice ? <p className={styles.muted}>{state.notice}</p> : null}
      {items.length === 0 ? (
        <p className={styles.empty}>No staff quotes for this place yet.</p>
      ) : (
        <ul className={styles.metaList}>
          {items.map((quote) => (
            <li key={quote.id}>
              <strong>{quote.checkIn} → {quote.checkOut}</strong>
              <span>
                Revision {quote.revision} · {quote.status}
                {quote.expired ? " · expired" : ""} · {formatMinor(quote.travelerTotal.totalMinor, quote.travelerTotal.currency)}
                {quote.internalCost
                  ? ` · staff cost ${formatMinor(quote.internalCost.totalMinor, quote.internalCost.currency)}`
                  : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
