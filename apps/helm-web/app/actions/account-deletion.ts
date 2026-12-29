"use server";

import { submitAccountDeletion } from "@/lib/api/account-deletion";
import { getTravelerSession } from "@/lib/auth/require-traveler";

export type AccountDeletionState = {
  status?: Awaited<ReturnType<typeof submitAccountDeletion>>["status"];
  error?: string;
};

export async function requestAccountDeletionAction(
  expectedUserId: string,
  _previous: AccountDeletionState,
  form: FormData,
): Promise<AccountDeletionState> {
  if (form.get("confirm") !== "yes") {
    return { error: "Confirm that you want to request account deletion." };
  }
  try {
    const session = await getTravelerSession();
    if (!session || session.userId !== expectedUserId) {
      return { error: "Your sign-in changed. Reopen this page before submitting." };
    }
    const request = await submitAccountDeletion(session.accessToken);
    return { status: request.status };
  } catch {
    return { error: "HELM couldn’t confirm receipt. Reopen this page to check your request or try again." };
  }
}
