"use server";

import { createAuthedHelmClient } from "../../../lib/api/helm-client";
import { requireStaff } from "../../../lib/auth/require-staff";
import type { SupportThreadDetail } from "@helm/api-client-ts";

export async function postStaffSupportReplyAction(input: {
  threadId: string;
  body: string;
  clientRequestKey: string;
}): Promise<{ ok: true; thread: SupportThreadDetail } | { ok: false; error: string }> {
  try {
    const { accessToken } = await requireStaff();
    const client = createAuthedHelmClient(accessToken);
    const thread = await client.postStaffSupportMessage(input.threadId, {
      body: input.body,
      clientRequestKey: input.clientRequestKey,
    });
    return { ok: true, thread };
  } catch {
    return { ok: false, error: "Could not send that reply. Try again." };
  }
}
