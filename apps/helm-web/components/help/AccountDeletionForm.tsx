"use client";

import { useActionState } from "react";
import {
  requestAccountDeletionAction,
  type AccountDeletionState,
} from "@/app/actions/account-deletion";

const statusText = {
  pending: "Request received. HELM will review your account deletion request.",
  processing: "HELM is processing your account deletion request.",
  completed: "Your account deletion request is complete.",
};

export function AccountDeletionForm({
  userId,
  status,
}: {
  userId: string;
  status?: AccountDeletionState["status"];
}) {
  const [state, submit, pending] = useActionState(requestAccountDeletionAction.bind(null, userId), { status });
  if (state.status) return <p role="status">{statusText[state.status]}</p>;

  return (
    <form action={submit} className="help-form">
      <label>
        <input type="checkbox" name="confirm" value="yes" required disabled={pending} />
        I want to request deletion of the HELM account I’m signed in to.
      </label>
      <button className="help-submit" type="submit" disabled={pending}>
        {pending ? "Sending request…" : "Request account deletion"}
      </button>
      {state.error && <p role="alert">{state.error}</p>}
    </form>
  );
}
