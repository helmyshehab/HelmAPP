"use server";

import { revalidatePath } from "next/cache";
import { createAuthedHelmClient } from "../../lib/api/helm-client";
import { getPublicAdminEnv } from "../../lib/env";
import { isAdminPrincipal } from "../../lib/auth/staff";
import { requireStaff } from "../../lib/auth/require-staff";
import { parseApiError } from "../../lib/destinations/errors";
import { requireAccessToken } from "../../lib/api/access-token";

export type IntakeActionFailure = {
  ok: false;
  message: string;
  status: number | null;
  kind: string;
};

export type IntakeActionSuccess = {
  ok: true;
  result: Record<string, unknown>;
};

export type IntakeActionResult = IntakeActionSuccess | IntakeActionFailure;

const INTAKE_MAX_BYTES = 2 * 1024 * 1024;

function fail(error: unknown): IntakeActionFailure {
  const parsed = parseApiError(error);
  let message = parsed.message;
  if (parsed.kind === "forbidden") {
    message =
      "You do not have permission for this intake action. Operators may dry-run; administrators may apply.";
  }
  return {
    ok: false,
    message,
    status: parsed.status,
    kind: parsed.kind,
  };
}

async function staffFetch(
  path: string,
  init: RequestInit,
): Promise<Response> {
  const ctx = await requireStaff();
  const token = requireAccessToken(ctx.accessToken);
  const { apiBaseUrl } = getPublicAdminEnv();
  return fetch(`${apiBaseUrl}${path}`, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      Authorization: `Bearer ${token}`,
    },
    cache: "no-store",
  });
}

export async function dryRunIntakeAction(
  formData: FormData,
): Promise<IntakeActionResult> {
  const fileValue = formData.get("file");
  const file = fileValue instanceof File ? fileValue : null;
  if (!file) {
    return {
      ok: false,
      message: "Spreadsheet or CSV file is required.",
      status: 400,
      kind: "bad_request",
    };
  }
  if (file.size > INTAKE_MAX_BYTES) {
    return {
      ok: false,
      message: `File must be at most ${INTAKE_MAX_BYTES} bytes.`,
      status: 400,
      kind: "bad_request",
    };
  }

  const body = new FormData();
  body.set("file", file, file.name);
  const sourcesValue = formData.get("sourcesFile");
  if (sourcesValue instanceof File && sourcesValue.size > 0) {
    if (sourcesValue.size > INTAKE_MAX_BYTES) {
      return {
        ok: false,
        message: "Sources companion file exceeds size bound.",
        status: 400,
        kind: "bad_request",
      };
    }
    body.set("sourcesFile", sourcesValue, sourcesValue.name);
  }
  const sourceLabel = formData.get("sourceLabel");
  if (typeof sourceLabel === "string" && sourceLabel.trim()) {
    body.set("sourceLabel", sourceLabel.trim());
  }

  try {
    const response = await staffFetch("/v1/admin/catalog/intake/dry-run", {
      method: "POST",
      body,
    });
    const json = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!response.ok) {
      return {
        ok: false,
        message:
          typeof json.detail === "string"
            ? json.detail
            : typeof json.title === "string"
              ? json.title
              : `Intake dry-run failed (${response.status})`,
        status: response.status,
        kind: response.status === 403 ? "forbidden" : "bad_request",
      };
    }
    revalidatePath("/import");
    return { ok: true, result: json };
  } catch (error) {
    return fail(error);
  }
}

export async function applyIntakeBatchAction(
  batchId: string,
  rowResolutionsJson: string,
): Promise<IntakeActionResult> {
  const { me } = await requireStaff();
  if (!isAdminPrincipal(me)) {
    return {
      ok: false,
      message:
        "You do not have permission to apply intake. Administrators may apply; operators may dry-run only.",
      status: 403,
      kind: "forbidden",
    };
  }

  let rowResolutions: unknown = [];
  try {
    rowResolutions = rowResolutionsJson.trim()
      ? JSON.parse(rowResolutionsJson)
      : [];
  } catch {
    return {
      ok: false,
      message: "rowResolutions must be valid JSON.",
      status: 400,
      kind: "bad_request",
    };
  }

  try {
    const client = createAuthedHelmClient(
      (
        await requireStaff()
      ).accessToken,
    );
    // Prefer generated client when present; fall back to fetch.
    if (typeof (client as { adminApplyCatalogIntakeBatch?: unknown }).adminApplyCatalogIntakeBatch === "function") {
      const result = await (
        client as {
          adminApplyCatalogIntakeBatch: (
            id: string,
            body: { rowResolutions: unknown },
          ) => Promise<Record<string, unknown>>;
        }
      ).adminApplyCatalogIntakeBatch(batchId, { rowResolutions });
      revalidatePath("/import");
      return { ok: true, result };
    }

    const response = await staffFetch(
      `/v1/admin/catalog/intake/batches/${encodeURIComponent(batchId)}/apply`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rowResolutions }),
      },
    );
    const json = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!response.ok) {
      return {
        ok: false,
        message:
          typeof json.detail === "string"
            ? json.detail
            : `Intake apply failed (${response.status})`,
        status: response.status,
        kind:
          response.status === 403
            ? "forbidden"
            : response.status === 409
              ? "conflict"
              : "bad_request",
      };
    }
    revalidatePath("/import");
    return { ok: true, result: json };
  } catch (error) {
    return fail(error);
  }
}
