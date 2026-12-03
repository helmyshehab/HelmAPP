"use server";

import { revalidatePath } from "next/cache";
import { getPublicAdminEnv } from "../../lib/env";
import { requireStaff } from "../../lib/auth/require-staff";
import { parseApiError } from "../../lib/destinations/errors";
import { requireAccessToken } from "../../lib/api/access-token";
import { isAdminPrincipal } from "../../lib/auth/staff";

export type EnrichmentActionFailure = {
  ok: false;
  message: string;
  status: number | null;
  kind: string;
};

export type EnrichmentActionSuccess = {
  ok: true;
  result: Record<string, unknown>;
};

export type EnrichmentActionResult =
  | EnrichmentActionSuccess
  | EnrichmentActionFailure;

function fail(error: unknown): EnrichmentActionFailure {
  const parsed = parseApiError(error);
  return {
    ok: false,
    message: parsed.message,
    status: parsed.status,
    kind: parsed.kind,
  };
}

async function staffFetch(path: string, init: RequestInit): Promise<Response> {
  const ctx = await requireStaff();
  const token = requireAccessToken(ctx.accessToken);
  const { apiBaseUrl } = getPublicAdminEnv();
  return fetch(`${apiBaseUrl}${path}`, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      Authorization: `Bearer ${token}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
    cache: "no-store",
  });
}

async function readJson(
  response: Response,
): Promise<EnrichmentActionResult> {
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
            : `Enrichment request failed (${response.status})`,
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
}

export async function listEnrichmentPermissionsAction(): Promise<EnrichmentActionResult> {
  try {
    const response = await staffFetch(
      "/v1/admin/catalog/enrichment/permissions",
      { method: "GET" },
    );
    return readJson(response);
  } catch (error) {
    return fail(error);
  }
}

export async function listEnrichmentExcerptsAction(
  permissionId: string,
): Promise<EnrichmentActionResult> {
  try {
    const response = await staffFetch(
      `/v1/admin/catalog/enrichment/permissions/${encodeURIComponent(permissionId)}/excerpts`,
      { method: "GET" },
    );
    return readJson(response);
  } catch (error) {
    return fail(error);
  }
}

export async function createEnrichmentPermissionAction(input: {
  approvalReference: string;
  retentionUntil: string;
  sourceName?: string;
  attribution?: string;
  allowRetain: boolean;
  allowModelProcessing: boolean;
  allowTravelerDisplay?: boolean;
}): Promise<EnrichmentActionResult> {
  try {
    const response = await staffFetch(
      "/v1/admin/catalog/enrichment/permissions",
      {
        method: "POST",
        body: JSON.stringify({
          sourceType: "manual_research",
          sourceName: input.sourceName ?? "Staff-authorized Phuket excerpt",
          approvalReference: input.approvalReference,
          retentionUntil: input.retentionUntil,
          attribution: input.attribution ?? "HELM staff-authorized fixture",
          allowRetrieve: false,
          allowRetain: input.allowRetain,
          allowModelProcessing: input.allowModelProcessing,
          allowTravelerDisplay: input.allowTravelerDisplay ?? true,
        }),
      },
    );
    return readJson(response);
  } catch (error) {
    return fail(error);
  }
}

export async function createEnrichmentExcerptAction(input: {
  sourceId: string;
  permissionId: string;
  localEvidenceId: string;
  excerptText: string;
  fieldHints?: string[];
  entityId?: string;
}): Promise<EnrichmentActionResult> {
  try {
    const response = await staffFetch("/v1/admin/catalog/enrichment/excerpts", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return readJson(response);
  } catch (error) {
    return fail(error);
  }
}

export async function startEnrichmentJobAction(input: {
  intakeRowId: string;
  excerptIds: string[];
}): Promise<EnrichmentActionResult> {
  try {
    const response = await staffFetch("/v1/admin/catalog/enrichment/jobs", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return readJson(response);
  } catch (error) {
    return fail(error);
  }
}

export async function getEnrichmentJobAction(
  jobId: string,
): Promise<EnrichmentActionResult> {
  try {
    const response = await staffFetch(
      `/v1/admin/catalog/enrichment/jobs/${encodeURIComponent(jobId)}`,
      { method: "GET" },
    );
    return readJson(response);
  } catch (error) {
    return fail(error);
  }
}

export async function retryEnrichmentJobAction(
  jobId: string,
): Promise<EnrichmentActionResult> {
  try {
    const response = await staffFetch(
      `/v1/admin/catalog/enrichment/jobs/${encodeURIComponent(jobId)}/retry`,
      { method: "POST", body: "{}" },
    );
    return readJson(response);
  } catch (error) {
    return fail(error);
  }
}

export async function submitEnrichmentRevisionAction(
  revisionId: string,
): Promise<EnrichmentActionResult> {
  try {
    const response = await staffFetch(
      `/v1/admin/catalog/revisions/${encodeURIComponent(revisionId)}/submit`,
      { method: "POST", body: "{}" },
    );
    return readJson(response);
  } catch (error) {
    return fail(error);
  }
}

export async function approveEnrichmentRevisionAction(
  revisionId: string,
): Promise<EnrichmentActionResult> {
  const { me } = await requireStaff();
  if (!isAdminPrincipal(me)) {
    return {
      ok: false,
      message: "Only administrators may approve enrichment revisions.",
      status: 403,
      kind: "forbidden",
    };
  }
  try {
    const response = await staffFetch(
      `/v1/admin/catalog/revisions/${encodeURIComponent(revisionId)}/approve`,
      { method: "POST", body: JSON.stringify({ failOnProtected: true }) },
    );
    return readJson(response);
  } catch (error) {
    return fail(error);
  }
}
