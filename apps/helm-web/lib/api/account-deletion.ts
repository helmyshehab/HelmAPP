import type { components } from "@helm/api-client-ts";
import { getPublicWebEnv } from "../env";
import { requireAccessToken } from "./access-token";
import { HelmApiError } from "./errors";

type DeletionRequest = components["schemas"]["AccountDeletionRequest"];
const deletionPath = "/v1/customer/profile/deletion";

export async function loadAccountDeletion(accessToken: string): Promise<DeletionRequest | null> {
  const body = await callDeletionApi(accessToken, "GET");
  return body.request === null ? null : readRequest(body.request);
}

export async function submitAccountDeletion(accessToken: string): Promise<DeletionRequest> {
  return readRequest(await callDeletionApi(accessToken, "POST"));
}

async function callDeletionApi(accessToken: string, method: "GET" | "POST") {
  const { apiBaseUrl } = getPublicWebEnv({
    NEXT_PUBLIC_API_BASE_URL: process.env.NEXT_PUBLIC_API_BASE_URL,
  });
  const response = await fetch(apiBaseUrl + deletionPath, {
    method,
    headers: { Authorization: "Bearer " + requireAccessToken(accessToken) },
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) throw new HelmApiError(response.status, deletionPath);
  return await response.json() as Record<string, unknown>;
}

function readRequest(value: unknown): DeletionRequest {
  if (value && typeof value === "object" && "status" in value && "requestedAt" in value) {
    const { status, requestedAt } = value;
    if (
      (status === "pending" || status === "processing" || status === "completed") &&
      typeof requestedAt === "string"
    ) return { status, requestedAt };
  }
  throw new Error("Invalid account deletion response");
}
