"use server";

import { revalidatePath } from "next/cache";
import type {
  CountryMediaPlatform,
  CountryMediaRole,
  UpdateCountryMediaMetadataRequest,
} from "@helm/api-client-ts";
import { createAuthedHelmClient } from "../../lib/api/helm-client";
import { requireStaff } from "../../lib/auth/require-staff";
import { isAdminPrincipal } from "../../lib/auth/staff";
import { parseApiError } from "../../lib/destinations/errors";
import {
  COVER_MAX_BYTES,
  validateAltTextAr,
  validateAltTextEn,
  validateAttribution,
  validateCoverFile,
  validateSourceUrl,
} from "../../lib/countries/media";

export type CountryActionFailure = {
  ok: false;
  message: string;
  status: number | null;
  kind: string;
};

export type CountryActionResult =
  | { ok: true; code: string }
  | CountryActionFailure;

async function requireAdminClient() {
  const { accessToken, me } = await requireStaff();
  if (!isAdminPrincipal(me)) {
    return {
      ok: false as const,
      failure: {
        ok: false as const,
        message: "Administrator authorization is required to manage country media.",
        status: 403,
        kind: "forbidden",
      } satisfies CountryActionFailure,
    };
  }
  return {
    ok: true as const,
    client: createAuthedHelmClient(accessToken),
  };
}

function fail(error: unknown): CountryActionFailure {
  const parsed = parseApiError(error);
  return {
    ok: false,
    message: parsed.message,
    status: parsed.status,
    kind: parsed.kind,
  };
}

function revalidateCountry(code: string) {
  revalidatePath("/countries");
  revalidatePath(`/countries/${code}`);
}

export async function uploadCountryMediaAction(
  code: string,
  role: CountryMediaRole,
  platform: CountryMediaPlatform,
  formData: FormData,
): Promise<CountryActionResult> {
  const gated = await requireAdminClient();
  if (!gated.ok) return gated.failure;

  const fileValue = formData.get("file");
  const file = fileValue instanceof File ? fileValue : null;
  const fileError = validateCoverFile(file);
  if (fileError || !file) {
    return {
      ok: false,
      message: fileError ?? "Cover image file is required.",
      status: 400,
      kind: "bad_request",
    };
  }
  if (file.size > COVER_MAX_BYTES) {
    return {
      ok: false,
      message: "Cover image must be at most 5 MiB.",
      status: 400,
      kind: "bad_request",
    };
  }

  const altTextEn = String(formData.get("altTextEn") ?? "");
  const altEnError = validateAltTextEn(altTextEn);
  if (altEnError) {
    return { ok: false, message: altEnError, status: 400, kind: "bad_request" };
  }
  const altTextAr = String(formData.get("altTextAr") ?? "");
  const altArError = validateAltTextAr(altTextAr);
  if (altArError) {
    return { ok: false, message: altArError, status: 400, kind: "bad_request" };
  }
  const attribution = String(formData.get("attribution") ?? "");
  const attributionError = validateAttribution(attribution);
  if (attributionError) {
    return {
      ok: false,
      message: attributionError,
      status: 400,
      kind: "bad_request",
    };
  }
  const sourceUrl = String(formData.get("sourceUrl") ?? "");
  const sourceUrlError = validateSourceUrl(sourceUrl);
  if (sourceUrlError) {
    return {
      ok: false,
      message: sourceUrlError,
      status: 400,
      kind: "bad_request",
    };
  }

  try {
    const updated = await gated.client.adminUploadCountryMedia(code, role, {
      file,
      altTextEn: altTextEn.trim(),
      ...(altTextAr.trim() ? { altTextAr: altTextAr.trim() } : {}),
      ...(attribution.trim() ? { attribution: attribution.trim() } : {}),
      ...(sourceUrl.trim() ? { sourceUrl: sourceUrl.trim() } : {}),
      fileName: file.name || "cover",
      platform,
    });
    revalidateCountry(updated.code);
    return { ok: true, code: updated.code };
  } catch (error) {
    return fail(error);
  }
}

export async function updateCountryMediaMetadataAction(
  code: string,
  role: CountryMediaRole,
  platform: CountryMediaPlatform,
  body: UpdateCountryMediaMetadataRequest,
): Promise<CountryActionResult> {
  const gated = await requireAdminClient();
  if (!gated.ok) return gated.failure;

  const altEnError = validateAltTextEn(body.altTextEn ?? "");
  if (altEnError) {
    return { ok: false, message: altEnError, status: 400, kind: "bad_request" };
  }
  const altAr =
    body.altTextAr === null || body.altTextAr === undefined
      ? ""
      : String(body.altTextAr);
  const altArError = validateAltTextAr(altAr);
  if (altArError) {
    return { ok: false, message: altArError, status: 400, kind: "bad_request" };
  }
  const attribution =
    body.attribution === null || body.attribution === undefined
      ? ""
      : String(body.attribution);
  const attributionError = validateAttribution(attribution);
  if (attributionError) {
    return {
      ok: false,
      message: attributionError,
      status: 400,
      kind: "bad_request",
    };
  }
  const sourceUrl =
    body.sourceUrl === null || body.sourceUrl === undefined
      ? ""
      : String(body.sourceUrl);
  const sourceUrlError = validateSourceUrl(sourceUrl);
  if (sourceUrlError) {
    return {
      ok: false,
      message: sourceUrlError,
      status: 400,
      kind: "bad_request",
    };
  }

  try {
    const updated = await gated.client.adminUpdateCountryMediaMetadata(
      code,
      role,
      {
        altTextEn: body.altTextEn.trim(),
        altTextAr: altAr.trim() ? altAr.trim() : null,
        attribution: attribution.trim() ? attribution.trim() : null,
        sourceUrl: sourceUrl.trim() ? sourceUrl.trim() : null,
      },
      { platform },
    );
    revalidateCountry(updated.code);
    return { ok: true, code: updated.code };
  } catch (error) {
    return fail(error);
  }
}

export async function deleteCountryMediaAction(
  code: string,
  role: CountryMediaRole,
  platform: CountryMediaPlatform,
): Promise<CountryActionResult> {
  const gated = await requireAdminClient();
  if (!gated.ok) return gated.failure;

  try {
    const updated = await gated.client.adminDeleteCountryMedia(code, role, {
      platform,
    });
    revalidateCountry(updated.code);
    return { ok: true, code: updated.code };
  } catch (error) {
    return fail(error);
  }
}
