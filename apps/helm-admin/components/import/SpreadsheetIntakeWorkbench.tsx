"use client";

import { useState, useTransition } from "react";
import {
  applyIntakeBatchAction,
  dryRunIntakeAction,
} from "../../app/actions/intake";
import { EnrichmentReviewPanel } from "./EnrichmentReviewPanel";
import styles from "./import.module.css";

type SpreadsheetIntakeWorkbenchProps = {
  canApply: boolean;
};

type IntakeRow = {
  id?: string;
  rowNumber: number;
  inventoryName: string;
  externalKey: string;
  decision: string;
  reviewIssues?: Array<{ code?: string; message?: string }>;
  resolved?: Record<string, unknown>;
  outcome?: string | null;
  outcomeEntityId?: string | null;
  outcomeRevisionId?: string | null;
};

export function SpreadsheetIntakeWorkbench({
  canApply,
}: SpreadsheetIntakeWorkbenchProps) {
  const [pending, startTransition] = useTransition();
  const [actionError, setActionError] = useState<string | null>(null);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [rows, setRows] = useState<IntakeRow[]>([]);
  const [summary, setSummary] = useState<string | null>(null);
  const [resolutionsJson, setResolutionsJson] = useState("[]");

  function onDryRun(form: FormData) {
    setActionError(null);
    startTransition(async () => {
      const response = await dryRunIntakeAction(form);
      if (!response.ok) {
        setActionError(response.message);
        setBatchId(null);
        setRows([]);
        setSummary(null);
        return;
      }
      const result = response.result;
      setBatchId(typeof result.batchId === "string" ? result.batchId : null);
      const nextRows = Array.isArray(result.rows)
        ? (result.rows as IntakeRow[])
        : [];
      setRows(nextRows);
      const counts = result.decisionCounts as Record<string, number> | undefined;
      setSummary(
        counts
          ? `ready ${counts.readyToCreate ?? 0} · matched ${counts.matched ?? 0} · review ${counts.requiresReview ?? 0} · conflict ${counts.conflicting ?? 0}`
          : `rows ${nextRows.length}`,
      );
      const defaults = nextRows
        .filter((r) => r.decision === "requires_review" || r.decision === "ready_to_create")
        .map((r) => ({
          rowNumber: r.rowNumber,
          action: "create",
          nameAr: "",
          category: typeof r.resolved?.category === "string" ? r.resolved.category : "",
          destinationSlug:
            typeof r.resolved?.destinationSlug === "string"
              ? r.resolved.destinationSlug
              : "",
        }));
      setResolutionsJson(JSON.stringify(defaults, null, 2));
    });
  }

  function onApply() {
    if (!canApply || !batchId) return;
    const confirmed = window.confirm(
      "Apply this spreadsheet intake batch?\n\nCreates drafts only. Matched rows stay unchanged unless propose_revision is set. Partial apply is possible.",
    );
    if (!confirmed) return;
    setActionError(null);
    startTransition(async () => {
      const response = await applyIntakeBatchAction(batchId, resolutionsJson);
      if (!response.ok) {
        setActionError(response.message);
        return;
      }
      const result = response.result;
      const nextRows = Array.isArray(result.rows)
        ? (result.rows as IntakeRow[])
        : [];
      setRows(nextRows);
      setSummary(
        `apply created ${String(result.created ?? 0)} · matched ${String(result.matchedUnchanged ?? 0)} · blocked ${String(result.blocked ?? 0)} · failed ${String(result.failed ?? 0)}`,
      );
    });
  }

  return (
    <section className={styles.panel}>
      <h2 className={styles.panelTitle}>Spreadsheet / CSV intake</h2>
      <p className={styles.muted}>
        Upload the approved Inventory CSV or .xlsx template. Dry-run validates
        geography and identity without catalog writes.{" "}
        {canApply
          ? "Apply requires administrator authorization and explicit row resolutions for Arabic names and other canonical fields."
          : "Your role can dry-run only."}
      </p>
      <p className={styles.hint}>
        Templates: backend{" "}
        <code>/v1/admin/catalog/intake/templates/csv</code> and{" "}
        <code>/v1/admin/catalog/intake/templates/xlsx</code>, or{" "}
        <code>docs/examples/catalog-intake-*.csv</code>.
      </p>

      <form
        className={styles.stack}
        onSubmit={(event) => {
          event.preventDefault();
          onDryRun(new FormData(event.currentTarget));
        }}
      >
        <div className={styles.fileRow}>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Inventory file (.csv / .xlsx)</span>
            <input
              type="file"
              name="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={pending}
              required
            />
          </label>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Optional Sources CSV</span>
            <input
              type="file"
              name="sourcesFile"
              accept=".csv,text/csv"
              disabled={pending}
            />
          </label>
        </div>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>Source label</span>
          <input
            type="text"
            name="sourceLabel"
            className={styles.textarea}
            style={{ minHeight: 44, height: 44 }}
            disabled={pending}
            placeholder="phuket-intake-pilot"
            maxLength={200}
          />
        </label>
        <div className={styles.actions}>
          <button type="submit" className={styles.button} disabled={pending}>
            {pending ? "Working…" : "Dry-run spreadsheet"}
          </button>
          <button
            type="button"
            className={styles.dangerButton}
            disabled={!canApply || pending || !batchId}
            onClick={onApply}
          >
            Apply intake batch
          </button>
        </div>
      </form>

      {actionError ? (
        <div className={styles.errorBox} role="alert">
          {actionError}
        </div>
      ) : null}

      {summary ? (
        <p className={styles.muted}>
          Batch <code>{batchId ?? "—"}</code> · {summary}
        </p>
      ) : null}

      {rows.length > 0 ? (
        <div className={styles.detailBlock}>
          <h3 className={styles.panelTitle}>Row decisions</h3>
          <ul className={styles.list}>
            {rows.map((row) => (
              <li key={`${row.rowNumber}-${row.externalKey}`}>
                <strong>
                  #{row.rowNumber} {row.inventoryName}
                </strong>{" "}
                <span className={styles.muted}>
                  · {row.decision}
                  {row.outcome ? ` → ${row.outcome}` : ""} · {row.externalKey}
                </span>
                {row.reviewIssues && row.reviewIssues.length > 0 ? (
                  <div className={styles.hint}>
                    {row.reviewIssues
                      .map((i) => i.message ?? i.code)
                      .filter(Boolean)
                      .join("; ")}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {canApply && batchId ? (
        <label className={styles.field}>
          <span className={styles.fieldLabel}>
            Apply rowResolutions JSON (nameAr / category / destinationSlug)
          </span>
          <textarea
            className={styles.textarea}
            value={resolutionsJson}
            disabled={pending}
            spellCheck={false}
            onChange={(event) => setResolutionsJson(event.target.value)}
          />
        </label>
      ) : null}

      <EnrichmentReviewPanel rows={rows} canApprove={canApply} />
    </section>
  );
}
