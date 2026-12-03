"use client";

import { useEffect, useState, useTransition } from "react";
import {
  approveEnrichmentRevisionAction,
  createEnrichmentExcerptAction,
  createEnrichmentPermissionAction,
  getEnrichmentJobAction,
  listEnrichmentPermissionsAction,
  listEnrichmentExcerptsAction,
  retryEnrichmentJobAction,
  startEnrichmentJobAction,
  submitEnrichmentRevisionAction,
} from "../../app/actions/enrichment";
import styles from "./import.module.css";

type EnrichableRow = {
  id?: string;
  rowNumber: number;
  inventoryName: string;
  outcome?: string | null;
  outcomeEntityId?: string | null;
  outcomeRevisionId?: string | null;
};

type PermissionItem = {
  id: string;
  sourceId: string | null;
  approvalReference: string;
  allowModelProcessing: boolean;
  allowTravelerDisplay: boolean;
  revokedAt: string | null;
};

type ExcerptItem = {
  id: string;
  localEvidenceId: string;
  sourceId: string;
  permissionId: string;
  purgedAt: string | null;
};

type EnrichmentReviewPanelProps = {
  rows: EnrichableRow[];
  canApprove: boolean;
};

export function EnrichmentReviewPanel({
  rows,
  canApprove,
}: EnrichmentReviewPanelProps) {
  const enrichable = rows.filter(
    (r) =>
      r.id &&
      r.outcomeEntityId &&
      (r.outcome === "created" ||
        r.outcome === "revision_created" ||
        r.outcome === "matched_unchanged"),
  );
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [selectedRowId, setSelectedRowId] = useState<string>("");
  const [permissions, setPermissions] = useState<PermissionItem[]>([]);
  const [selectedPermissionId, setSelectedPermissionId] = useState("");
  const [excerpts, setExcerpts] = useState<ExcerptItem[]>([]);
  const [selectedExcerptIds, setSelectedExcerptIds] = useState<string[]>([]);
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [excerptText, setExcerptText] = useState("");
  const [approvalReference, setApprovalReference] = useState("");
  const [review, setReview] = useState<Record<string, unknown> | null>(null);

  const enrichableKey = enrichable.map((r) => r.id).join("|");
  useEffect(() => {
    if (enrichable.length === 0) {
      setSelectedRowId("");
      return;
    }
    setSelectedRowId((current) => {
      if (current && enrichable.some((r) => r.id === current)) return current;
      return enrichable[0]?.id ?? "";
    });
    // enrichableKey tracks identity of resolved rows without depending on a new array each render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enrichableKey]);

  useEffect(() => {
    startTransition(async () => {
      const response = await listEnrichmentPermissionsAction();
      if (!response.ok) return;
      const items = Array.isArray(response.result.items)
        ? (response.result.items as PermissionItem[])
        : [];
      const usable = items.filter(
        (p) => p.allowModelProcessing && !p.revokedAt && p.sourceId,
      );
      setPermissions(usable);
      if (usable.length > 0) {
        setMode("existing");
        setSelectedPermissionId(usable[0]!.id);
      } else {
        setMode("new");
      }
    });
  }, []);

  useEffect(() => {
    if (!selectedPermissionId || mode !== "existing") {
      setExcerpts([]);
      setSelectedExcerptIds([]);
      return;
    }
    startTransition(async () => {
      const response = await listEnrichmentExcerptsAction(selectedPermissionId);
      if (!response.ok) return;
      const items = Array.isArray(response.result.items)
        ? (response.result.items as ExcerptItem[])
        : [];
      const usable = items.filter((e) => !e.purgedAt);
      setExcerpts(usable);
      setSelectedExcerptIds(usable[0] ? [usable[0].id] : []);
    });
  }, [selectedPermissionId, mode]);

  if (enrichable.length === 0) {
    return null;
  }

  const selectedRow = enrichable.find((r) => r.id === selectedRowId);

  function onEnrich() {
    if (!selectedRowId) return;
    setError(null);
    startTransition(async () => {
      let excerptIds: string[] = [];

      if (mode === "existing") {
        if (selectedExcerptIds.length === 0) {
          setError("Select an approved source excerpt before starting enrichment.");
          return;
        }
        excerptIds = selectedExcerptIds;
      } else {
        if (!approvalReference.trim() || !excerptText.trim()) {
          setError("Approval reference and excerpt text are required for a new source.");
          return;
        }
        const retentionUntil = new Date(
          Date.now() + 30 * 24 * 60 * 60 * 1000,
        ).toISOString();
        const permission = await createEnrichmentPermissionAction({
          approvalReference: approvalReference.trim(),
          retentionUntil,
          allowRetain: true,
          allowModelProcessing: true,
          allowTravelerDisplay: true,
          attribution: "HELM staff-authorized source",
        });
        if (!permission.ok) {
          setError(permission.message);
          return;
        }
        const sourceId = String(permission.result.sourceId ?? "");
        const permissionId = String(permission.result.id ?? "");
        const excerpt = await createEnrichmentExcerptAction({
          sourceId,
          permissionId,
          localEvidenceId: "ev1",
          excerptText: excerptText.trim(),
          entityId: selectedRow?.outcomeEntityId ?? undefined,
          fieldHints: [
            "place.address_text",
            "observation.hours",
            "observation.accessibility",
            "observation.rating",
            "observation.reference_price",
            "observation.availability",
            "place.short_description_en",
            "place.short_description_ar",
          ],
        });
        if (!excerpt.ok) {
          setError(excerpt.message);
          return;
        }
        excerptIds = [String(excerpt.result.id)];
      }

      const job = await startEnrichmentJobAction({
        intakeRowId: selectedRowId,
        excerptIds,
      });
      if (!job.ok) {
        setError(job.message);
        return;
      }
      setReview(job.result);
    });
  }

  function onRetry() {
    const jobId = String(review?.id ?? "");
    if (!jobId) return;
    setError(null);
    startTransition(async () => {
      const response = await retryEnrichmentJobAction(jobId);
      if (!response.ok) {
        setError(response.message);
        return;
      }
      setReview(response.result);
    });
  }

  function onReload() {
    const jobId = String(review?.id ?? "");
    if (!jobId) return;
    setError(null);
    startTransition(async () => {
      const response = await getEnrichmentJobAction(jobId);
      if (!response.ok) {
        setError(response.message);
        return;
      }
      setReview(response.result);
    });
  }

  function onSubmit() {
    const revisionId = String(review?.outcomeRevisionId ?? "");
    if (!revisionId) return;
    setError(null);
    startTransition(async () => {
      const response = await submitEnrichmentRevisionAction(revisionId);
      if (!response.ok) {
        setError(response.message);
        return;
      }
      setReview((prev) =>
        prev
          ? {
              ...prev,
              outcomeRevision: response.result,
            }
          : prev,
      );
    });
  }

  function onApprove() {
    const revisionId = String(review?.outcomeRevisionId ?? "");
    if (!revisionId || !canApprove) return;
    setError(null);
    startTransition(async () => {
      const response = await approveEnrichmentRevisionAction(revisionId);
      if (!response.ok) {
        setError(response.message);
        return;
      }
      setReview((prev) =>
        prev
          ? {
              ...prev,
              outcomeRevision: {
                ...(typeof prev.outcomeRevision === "object" &&
                prev.outcomeRevision
                  ? (prev.outcomeRevision as Record<string, unknown>)
                  : {}),
                status: "approved",
              },
            }
          : prev,
      );
    });
  }

  const summary =
    review && typeof review.resultSummary === "object" && review.resultSummary
      ? (review.resultSummary as Record<string, unknown>)
      : null;
  const proposed =
    summary && typeof summary.proposedFields === "object" && summary.proposedFields
      ? (summary.proposedFields as Record<string, unknown>)
      : {};
  const editorial =
    summary &&
    typeof summary.editorialSuggestions === "object" &&
    summary.editorialSuggestions
      ? (summary.editorialSuggestions as Record<string, unknown>)
      : {};
  const currentValues =
    (review?.currentValues as Record<string, unknown> | undefined) ??
    (summary?.currentValues as Record<string, unknown> | undefined) ??
    {};
  const conflicts = Array.isArray(summary?.conflicts) ? summary!.conflicts : [];
  const unresolved = Array.isArray(summary?.unresolvedFields)
    ? summary!.unresolvedFields
    : [];
  const protectedFields = Array.isArray(review?.protectedFields)
    ? (review!.protectedFields as string[])
    : [];
  const canRetry =
    review?.status === "failed" ||
    (typeof review?.nextActions === "object" &&
      review.nextActions &&
      Boolean((review.nextActions as { canRetry?: boolean }).canRetry));

  return (
    <section className={styles.panel}>
      <h2 className={styles.panelTitle}>Authorized enrichment (mock)</h2>
      <p className={styles.muted}>
        Starts only from a successfully applied intake row. Prefer an existing
        approved source. Generating a proposal never publishes it. Mock latency
        is synthetic; provider spend is zero.
      </p>

      <label className={styles.field}>
        <span className={styles.fieldLabel}>Resolved intake row</span>
        <select
          className={styles.select}
          value={selectedRowId}
          disabled={pending}
          onChange={(event) => setSelectedRowId(event.target.value)}
        >
          {enrichable.map((row) => (
            <option key={row.id} value={row.id}>
              #{row.rowNumber} {row.inventoryName} → {row.outcome}
            </option>
          ))}
        </select>
      </label>

      <fieldset className={styles.field}>
        <legend className={styles.fieldLabel}>Source material</legend>
        <div className={styles.actions}>
          <label>
            <input
              type="radio"
              name="enrich-mode"
              checked={mode === "existing"}
              disabled={pending || permissions.length === 0}
              onChange={() => setMode("existing")}
            />{" "}
            Use existing approved source
          </label>
          <label>
            <input
              type="radio"
              name="enrich-mode"
              checked={mode === "new"}
              disabled={pending}
              onChange={() => setMode("new")}
            />{" "}
            Register new permission + excerpt
          </label>
        </div>
      </fieldset>

      {mode === "existing" ? (
        <>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Approved permission</span>
            <select
              className={styles.select}
              value={selectedPermissionId}
              disabled={pending || permissions.length === 0}
              onChange={(event) => setSelectedPermissionId(event.target.value)}
            >
              {permissions.length === 0 ? (
                <option value="">No approved permissions yet</option>
              ) : (
                permissions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.approvalReference}
                    {p.allowTravelerDisplay ? "" : " (no traveler display)"}
                  </option>
                ))
              )}
            </select>
          </label>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Excerpt</span>
            <select
              className={styles.select}
              value={selectedExcerptIds[0] ?? ""}
              disabled={pending || excerpts.length === 0}
              onChange={(event) =>
                setSelectedExcerptIds(
                  event.target.value ? [event.target.value] : [],
                )
              }
            >
              {excerpts.length === 0 ? (
                <option value="">No excerpts for this permission</option>
              ) : (
                excerpts.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.localEvidenceId}
                  </option>
                ))
              )}
            </select>
          </label>
        </>
      ) : (
        <>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Approval reference</span>
            <input
              className={styles.input}
              value={approvalReference}
              disabled={pending}
              placeholder="Contract / ticket ID"
              onChange={(event) => setApprovalReference(event.target.value)}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Authorized excerpt (bounded)</span>
            <textarea
              className={styles.textarea}
              value={excerptText}
              disabled={pending}
              placeholder="Paste staff-approved source text…"
              onChange={(event) => setExcerptText(event.target.value)}
            />
          </label>
        </>
      )}

      <div className={styles.actions}>
        <button
          type="button"
          className={styles.button}
          disabled={pending || !selectedRowId}
          onClick={onEnrich}
        >
          {pending ? "Working…" : "Start mock enrichment"}
        </button>
        <button
          type="button"
          className={styles.button}
          disabled={pending || !review?.id}
          onClick={onReload}
        >
          Reopen job
        </button>
        <button
          type="button"
          className={styles.button}
          disabled={pending || !canRetry}
          onClick={onRetry}
        >
          Retry job
        </button>
        <button
          type="button"
          className={styles.button}
          disabled={pending || !review?.outcomeRevisionId}
          onClick={onSubmit}
        >
          Submit draft for review
        </button>
        <button
          type="button"
          className={styles.dangerButton}
          disabled={pending || !canApprove || !review?.outcomeRevisionId}
          onClick={onApprove}
        >
          Approve revision
        </button>
      </div>

      {error ? (
        <div className={styles.errorBox} role="alert">
          {error}
        </div>
      ) : null}

      {review ? (
        <div className={styles.detailBlock}>
          <p className={styles.muted}>
            Job <code>{String(review.id ?? "—")}</code> · status{" "}
            <strong>{String(review.status ?? "—")}</strong>
            {review.priorRevisionId
              ? ` · prior staff revision ${String(review.priorRevisionId)} preserved`
              : ""}
            {typeof summary?.mockLatencyMs === "number"
              ? ` · mock latency ${String(summary.mockLatencyMs)}ms`
              : ""}
            {summary?.providerSpendUsd === 0 ? " · provider spend $0" : ""}
          </p>

          {protectedFields.length > 0 ? (
            <p className={styles.hint}>
              Protected fields (skipped): {protectedFields.join(", ")}
            </p>
          ) : null}

          <h3 className={styles.panelTitle}>Current vs proposed</h3>
          <ul className={styles.list}>
            {Object.keys(proposed).length === 0 && Object.keys(editorial).length === 0 ? (
              <li className={styles.muted}>No catalog field proposals.</li>
            ) : (
              [...Object.keys(proposed), ...Object.keys(editorial)].map((key) => {
                const entry = (proposed[key] ?? editorial[key]) as {
                  value?: unknown;
                  evidenceIds?: string[];
                  localEvidenceIds?: string[];
                };
                const currentKey = key
                  .replace(/^place\./, "")
                  .replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
                const camel =
                  currentKey === "name_en"
                    ? "nameEn"
                    : currentKey === "name_ar"
                      ? "nameAr"
                      : currentKey === "short_description_en"
                        ? "shortDescriptionEn"
                        : currentKey === "short_description_ar"
                          ? "shortDescriptionAr"
                          : currentKey === "description_en"
                            ? "descriptionEn"
                            : currentKey === "description_ar"
                              ? "descriptionAr"
                              : currentKey === "website_url"
                                ? "websiteUrl"
                                : currentKey === "address_text"
                                  ? "addressText"
                                  : currentKey;
                const citations = [
                  ...(Array.isArray(entry?.evidenceIds) ? entry.evidenceIds : []),
                  ...(Array.isArray(entry?.localEvidenceIds)
                    ? entry.localEvidenceIds
                    : []),
                ];
                return (
                  <li key={key}>
                    <strong>{key}</strong>
                    <div className={styles.hint}>
                      current: {JSON.stringify(currentValues[camel] ?? null)}
                    </div>
                    <div className={styles.muted}>
                      proposed: {JSON.stringify(entry?.value ?? null)}
                    </div>
                    {citations.length > 0 ? (
                      <div className={styles.hint}>
                        citations: {citations.join(", ")}
                      </div>
                    ) : null}
                  </li>
                );
              })
            )}
          </ul>

          {conflicts.length > 0 ? (
            <>
              <h3 className={styles.panelTitle}>Conflicts</h3>
              <ul className={styles.list}>
                {conflicts.map((item, index) => {
                  const c = item as {
                    fieldKey?: string;
                    note?: string;
                    evidenceIds?: string[];
                  };
                  return (
                    <li key={`${c.fieldKey ?? "c"}-${index}`}>
                      {c.fieldKey}: {c.note}
                      {c.evidenceIds?.length
                        ? ` (${c.evidenceIds.join(", ")})`
                        : ""}
                    </li>
                  );
                })}
              </ul>
            </>
          ) : null}

          {unresolved.length > 0 ? (
            <p className={styles.hint}>
              Unresolved: {unresolved.map(String).join(", ")}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
