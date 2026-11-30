import "server-only";

import { getPublicAdminEnv } from "../env";
import { requireAccessToken } from "./access-token";

export type DemoRate = { amountEgp: number | null; updatedAt: string | null };
export type DemoFlightRate = DemoRate & {
  code: string;
  countryCode: string;
  label: string;
};

export async function catalogRateRequest<T>(
  accessToken: string,
  path: string,
  amountEgp?: number,
): Promise<T> {
  const { apiBaseUrl } = getPublicAdminEnv();
  const response = await fetch(
    `${apiBaseUrl.replace(/\/$/, "")}/v1/admin/catalog/${path}`,
    {
      method: amountEgp === undefined ? "GET" : "PUT",
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${requireAccessToken(accessToken)}`,
        ...(amountEgp !== undefined && { "Content-Type": "application/json" }),
      },
      body: amountEgp === undefined ? undefined : JSON.stringify({ amountEgp }),
    },
  );
  if (!response.ok) throw new Error(`Pricing request failed (${response.status}).`);
  return response.json() as Promise<T>;
}
