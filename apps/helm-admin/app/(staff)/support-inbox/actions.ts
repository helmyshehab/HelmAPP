"use server";

import { createAuthedHelmClient } from "../../../lib/api/helm-client";
import { requireStaff } from "../../../lib/auth/require-staff";

export async function postStaffSupportReplyAction(input: {
  threadId: string;
  body: string;
  clientRequestKey: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { accessToken } = await requireStaff();
    const client = createAuthedHelmClient(accessToken);
    await client.postStaffSupportMessage(input.threadId, {
      body: input.body,
      clientRequestKey: input.clientRequestKey,
    });
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not send that reply. Try again." };
  }
}
