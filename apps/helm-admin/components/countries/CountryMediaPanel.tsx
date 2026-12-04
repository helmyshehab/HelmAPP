"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { CountryMediaPlatform, CountryMediaRole } from "@helm/api-client-ts";
import {
  deleteCountryMediaAction,
  updateCountryMediaMetadataAction,
  uploadCountryMediaAction,
} from "../../app/actions/countries";
import {
  COVER_ACCEPT,
  type CountryMediaSlotView,
  platformLabel,
  roleLabel,
  validateAltTextAr,
  validateAltTextEn,
  validateAttribution,
  validateCoverFile,
  validateSourceUrl,
} from "../../lib/countries/media";
import { canStartMutation } from "../../lib/destinations/edit-save";
import styles from "../destinations/destinations.module.css";

type CountryMediaPanelProps = {
  countryCode: string;
  role: CountryMediaRole;
  platform: CountryMediaPlatform;
  isAdmin: boolean;
  initialSlot: CountryMediaSlotView | null;
};

export function CountryMediaPanel({
  countryCode,
  role,
  platform,
  isAdmin,
  initialSlot,
}: CountryMediaPanelProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [altTextEn, setAltTextEn] = useState(initialSlot?.altTextEn ?? "");
  const [altTextAr, setAltTextAr] = useState(initialSlot?.altTextAr ?? "");
  const [attribution, setAttribution] = useState(initialSlot?.attribution ?? "");
  const [sourceUrl, setSourceUrl] = useState(initialSlot?.sourceUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [imageBroken, setImageBroken] = useState(false);
  const previewUrlRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setAltTextEn(initialSlot?.altTextEn ?? "");
    setAltTextAr(initialSlot?.altTextAr ?? "");
    setAttribution(initialSlot?.attribution ?? "");
    setSourceUrl(initialSlot?.sourceUrl ?? "");
    setImageBroken(false);
  }, [
    initialSlot?.mediaId,
    initialSlot?.altTextEn,
    initialSlot?.altTextAr,
    initialSlot?.attribution,
    initialSlot?.sourceUrl,
    initialSlot?.url,
  ]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  function clearPreview() {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewUrl(null);
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function onSelectFile(next: File | null) {
    setError(null);
    setSuccess(null);
    const validation = validateCoverFile(next);
    if (validation) {
      clearPreview();
      setError(validation);
      return;
    }
    if (!next) {
      clearPreview();
      return;
    }
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    const url = URL.createObjectURL(next);
    previewUrlRef.current = url;
    setPreviewUrl(url);
    setFile(next);
    setImageBroken(false);
  }

  function displayedUrl(): string | null {
    if (previewUrl) return previewUrl;
    if (imageBroken) return null;
    return initialSlot?.url ?? null;
  }

  function runUpload() {
    if (!canStartMutation(pending) || !isAdmin) return;
    const fileError = validateCoverFile(file);
    if (fileError || !file) {
      setError(fileError ?? "Choose a cover image to upload.");
      return;
    }
    const altEnError = validateAltTextEn(altTextEn);
    if (altEnError) {
      setError(altEnError);
      return;
    }
    const altArError = validateAltTextAr(altTextAr);
    if (altArError) {
      setError(altArError);
      return;
    }
    const attributionError = validateAttribution(attribution);
    if (attributionError) {
      setError(attributionError);
      return;
    }
    const sourceUrlError = validateSourceUrl(sourceUrl);
    if (sourceUrlError) {
      setError(sourceUrlError);
      return;
    }

    setError(null);
    setSuccess(null);
    const formData = new FormData();
    formData.set("file", file);
    formData.set("altTextEn", altTextEn.trim());
    if (altTextAr.trim()) formData.set("altTextAr", altTextAr.trim());
    if (attribution.trim()) formData.set("attribution", attribution.trim());
    if (sourceUrl.trim()) formData.set("sourceUrl", sourceUrl.trim());

    startTransition(async () => {
      const result = await uploadCountryMediaAction(
        countryCode,
        role,
        platform,
        formData,
      );
      if (!result.ok) {
        clearPreview();
        setError(result.message);
        return;
      }
      clearPreview();
      setSuccess(initialSlot ? "Media replaced." : "Media uploaded.");
      router.refresh();
    });
  }

  function runSaveMetadata() {
    if (!canStartMutation(pending) || !isAdmin) return;
    if (!initialSlot) {
      setError("Upload an image before saving metadata alone.");
      return;
    }
    const altEnError = validateAltTextEn(altTextEn);
    if (altEnError) {
      setError(altEnError);
      return;
    }
    const altArError = validateAltTextAr(altTextAr);
    if (altArError) {
      setError(altArError);
      return;
    }
    const attributionError = validateAttribution(attribution);
    if (attributionError) {
      setError(attributionError);
      return;
    }
    const sourceUrlError = validateSourceUrl(sourceUrl);
    if (sourceUrlError) {
      setError(sourceUrlError);
      return;
    }

    setError(null);
    setSuccess(null);
    startTransition(async () => {
      const result = await updateCountryMediaMetadataAction(
        countryCode,
        role,
        platform,
        {
          altTextEn: altTextEn.trim(),
          altTextAr: altTextAr.trim() ? altTextAr.trim() : null,
          attribution: attribution.trim() ? attribution.trim() : null,
          sourceUrl: sourceUrl.trim() ? sourceUrl.trim() : null,
        },
      );
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setSuccess("Media metadata saved.");
      router.refresh();
    });
  }

  function runRemove() {
    if (!canStartMutation(pending) || !isAdmin || !initialSlot) return;
    const ok = window.confirm(
      `Remove the ${roleLabel(role)} (${platformLabel(platform)}) image for ${countryCode}?`,
    );
    if (!ok) return;

    setError(null);
    setSuccess(null);
    startTransition(async () => {
      const result = await deleteCountryMediaAction(countryCode, role, platform);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      clearPreview();
      setAltTextEn("");
      setAltTextAr("");
      setAttribution("");
      setSourceUrl("");
      setSuccess("Media removed.");
      router.refresh();
    });
  }

  const busy = pending;
  const url = displayedUrl();
  const hasSaved = Boolean(initialSlot);

  return (
    <section className={styles.formSection}>
      <h3 className={styles.formSectionTitle}>
        {roleLabel(role)} · {platformLabel(platform)}
      </h3>
      <p className={styles.muted}>
        JPEG, PNG, or WebP up to 5 MiB. English alt text is required. Empty
        slots stay empty — no placeholders.
      </p>

      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className={styles.coverPreview}
          src={url}
          alt={altTextEn.trim() || `${roleLabel(role)} preview`}
          onError={() => {
            if (!previewUrl) setImageBroken(true);
          }}
        />
      ) : (
        <p className={styles.muted}>
          {hasSaved
            ? "Media is linked but the preview URL could not be loaded."
            : "No media in this slot yet."}
        </p>
      )}

      {error ? (
        <div className={styles.errorBox} role="alert">
          {error}
        </div>
      ) : null}
      {success ? (
        <div className={styles.successBox} role="status">
          {success}
        </div>
      ) : null}

      {!isAdmin ? (
        <div className={styles.formGrid}>
          <p className={styles.muted}>
            Operators can view country media. Upload, replace, metadata edits,
            and removal require an administrator.
          </p>
          {hasSaved ? (
            <dl className={styles.metaList}>
              <div>
                <dt>
                  <strong>Alt (EN)</strong>
                </dt>
                <dd>{initialSlot?.altTextEn || "—"}</dd>
              </div>
              <div>
                <dt>
                  <strong>Alt (AR)</strong>
                </dt>
                <dd>{initialSlot?.altTextAr || "—"}</dd>
              </div>
              <div>
                <dt>
                  <strong>Attribution</strong>
                </dt>
                <dd>{initialSlot?.attribution || "—"}</dd>
              </div>
              <div>
                <dt>
                  <strong>Source URL</strong>
                </dt>
                <dd>{initialSlot?.sourceUrl || "—"}</dd>
              </div>
            </dl>
          ) : null}
        </div>
      ) : (
        <div className={styles.formGrid}>
          <label className={styles.field}>
            <span>{hasSaved ? "Replace image" : "Upload image"}</span>
            <input
              ref={fileInputRef}
              className={styles.input}
              type="file"
              accept={COVER_ACCEPT}
              disabled={busy}
              onChange={(event) =>
                onSelectFile(event.target.files?.[0] ?? null)
              }
            />
          </label>
          <label className={styles.field}>
            <span>Alt text (EN)</span>
            <input
              className={styles.input}
              value={altTextEn}
              disabled={busy}
              onChange={(event) => setAltTextEn(event.target.value)}
              maxLength={500}
            />
          </label>
          <label className={styles.field}>
            <span>Alt text (AR)</span>
            <input
              className={styles.input}
              value={altTextAr}
              disabled={busy}
              onChange={(event) => setAltTextAr(event.target.value)}
              maxLength={500}
              dir="rtl"
              lang="ar"
            />
          </label>
          <label className={styles.field}>
            <span>Attribution / licensing</span>
            <input
              className={styles.input}
              value={attribution}
              disabled={busy}
              onChange={(event) => setAttribution(event.target.value)}
              maxLength={1000}
            />
          </label>
          <label className={styles.field}>
            <span>Source URL</span>
            <input
              className={styles.input}
              value={sourceUrl}
              disabled={busy}
              onChange={(event) => setSourceUrl(event.target.value)}
              maxLength={2000}
            />
          </label>
          <div className={styles.actionsRow}>
            <button
              type="button"
              className={styles.button}
              disabled={busy || !file}
              onClick={runUpload}
            >
              {hasSaved ? "Replace" : "Upload"}
            </button>
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={busy || !hasSaved}
              onClick={runSaveMetadata}
            >
              Save metadata
            </button>
            <button
              type="button"
              className={styles.dangerButton}
              disabled={busy || !hasSaved}
              onClick={runRemove}
            >
              Delete
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
