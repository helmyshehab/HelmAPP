"use client";

import { useState, useTransition } from "react";
import { deleteTripDraftAction } from "@/app/actions/build";
import { canStartMutation } from "@/lib/build/draft-form";

type DeleteDraftButtonProps = {
  draftId: string;
  draftLabel: string;
};

export function DeleteDraftButton({
  draftId,
  draftLabel,
}: DeleteDraftButtonProps) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <button
        type="button"
        className="build-text-button"
        aria-label={`Delete ${draftLabel}`}
        disabled={!canStartMutation(pending)}
        onClick={() => {
          setError(null);
          setConfirming(true);
        }}
      >
        Delete
      </button>
    );
  }

  return (
    <div className="build-delete-confirm" role="group" aria-label="Confirm delete">
      <p className="destination-meta">
        Delete “{draftLabel}”? Submitted requests stay in Trips and Admin. Paid
        bookings cannot be removed from Build — open Trips instead.
      </p>
      {error ? <p className="form-error">{error}</p> : null}
      <div className="build-toolbar">
        <button
          type="button"
          className="build-text-button"
          disabled={pending}
          onClick={() => {
            setConfirming(false);
            setError(null);
          }}
        >
          Cancel
        </button>
        <button
          type="button"
          className="build-button build-button-secondary"
          disabled={!canStartMutation(pending)}
          onClick={() => {
            if (!canStartMutation(pending)) return;
            startTransition(async () => {
              const result = await deleteTripDraftAction({ draftId });
              if ("ok" in result && result.ok) {
                setConfirming(false);
                return;
              }
              setError(
                "message" in result && result.message
                  ? result.message
                  : "Could not delete draft.",
              );
            });
          }}
        >
          {pending ? "Deleting…" : "Confirm delete"}
        </button>
      </div>
    </div>
  );
}
