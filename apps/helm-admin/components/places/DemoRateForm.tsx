"use client";

import { useActionState } from "react";
import { saveDemoRate } from "../../app/actions/demo-rates";
import styles from "../destinations/destinations.module.css";

export function DemoRateForm({
  kind,
  id,
  amountEgp,
  unit,
}: {
  kind: "place" | "flight";
  id: string;
  amountEgp: number | null;
  unit: string;
}) {
  const [message, submit, pending] = useActionState(saveDemoRate.bind(null, kind, id), null);
  return (
    <form action={submit} className={styles.stack}>
      <p>{amountEgp === null ? "No demo rate set." : `Current demo rate is EGP ${amountEgp.toLocaleString("en")}.`}</p>
      <label>
        EGP {unit}
        <input name="amountEgp" type="number" min={0} max={1000000} step={1}
          required defaultValue={amountEgp ?? undefined} disabled={pending} />
      </label>
      <button type="submit" disabled={pending}>{pending ? "Saving…" : "Save demo rate"}</button>
      {message ? <p role="status">{message}</p> : null}
    </form>
  );
}
