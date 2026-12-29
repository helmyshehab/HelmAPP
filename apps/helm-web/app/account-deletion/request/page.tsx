import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountDeletionForm } from "@/components/help/AccountDeletionForm";
import { HelpPage } from "@/components/help/HelpPage";
import { loadAccountDeletion } from "@/lib/api/account-deletion";
import { loginRedirectUrl } from "@/lib/auth/paths";
import { getTravelerSession } from "@/lib/auth/require-traveler";

export const metadata = {
  title: "Request account deletion | HELM",
  robots: { index: false, follow: false },
};

export default async function AccountDeletionRequestPage() {
  const session = await getTravelerSession().catch(() => undefined);
  if (session === null) redirect(loginRedirectUrl("/account-deletion/request"));
  const previous = session ? await loadAccountDeletion(session.accessToken).catch(() => undefined) : undefined;

  return (
    <HelpPage title="Request account deletion">
      <p>HELM reviews deletion requests before removing account data. Your request does not cancel bookings.</p>
      {session && previous !== undefined ? (
        <AccountDeletionForm userId={session.userId} status={previous?.status} />
      ) : (
        <p role="alert">HELM couldn’t load your request right now. Try again in a moment.</p>
      )}
      <p><Link className="help-link" href="/account-deletion">About account deletion</Link></p>
    </HelpPage>
  );
}
