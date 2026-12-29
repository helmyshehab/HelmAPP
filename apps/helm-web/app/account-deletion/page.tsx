import Link from "next/link";
import { HelpPage } from "@/components/help/HelpPage";
import { supportEmailHref } from "@/lib/help/contact";

export const metadata = { title: "Delete your account | HELM" };

export default function AccountDeletionPage() {
  const contact = supportEmailHref(process.env.HELM_TRAVELER_SUPPORT_EMAIL, "HELM account deletion help");
  return (
    <HelpPage title="Delete your HELM account">
      <p>Sign in with the HELM account you want to delete, then submit a deletion request here.</p>
      <p><Link className="help-link" href="/account-deletion/request">Continue to deletion request</Link></p>

      <section>
        <h2>What happens after you request deletion</h2>
        <p>HELM reviews the request before deleting your account and associated data, including saved trips. Booking, payment, and quote records may need additional review. Submitting a request does not cancel a booking or issue a refund.</p>
        <p>Remove vouchers and photos separately if you saved them to your device.</p>
      </section>

      <section>
        <h2>Need help signing in?</h2>
        {contact ? (
          <p><a className="help-link" href={contact}>Email HELM support for help with deletion</a>. Keep your password private.</p>
        ) : (
          <p>See <Link className="help-link" href="/support">HELM support</Link> for available support options.</p>
        )}
        <p>Read the <Link className="help-link" href="/privacy">privacy policy</Link> for more about your data.</p>
      </section>
    </HelpPage>
  );
}
