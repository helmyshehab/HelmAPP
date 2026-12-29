import Link from "next/link";
import { HelpPage } from "@/components/help/HelpPage";
import { supportEmailHref } from "@/lib/help/contact";

export const metadata = { title: "Support | HELM" };

export default function SupportPage() {
  const contact = supportEmailHref(process.env.HELM_TRAVELER_SUPPORT_EMAIL, "HELM support");
  return (
    <HelpPage title="HELM support">
      <section>
        <h2>Help with a trip</h2>
        <p>Open your booking in <Link className="help-link" href="/trips">Trips</Link> to check the reservation and any available vouchers. In the HELM app, use booking support on the trip to message the team about it.</p>
      </section>

      <section>
        <h2>Account and privacy</h2>
        <p>You can <Link className="help-link" href="/account-deletion">request account deletion</Link> from this website or read the <Link className="help-link" href="/privacy">privacy policy</Link>.</p>
        {contact ? (
          <p><a className="help-link" href={contact}>Email HELM support</a>. Include your booking reference if it helps explain the issue. Keep passwords and card details private.</p>
        ) : (
          <p>For a booking question, use booking support in the HELM app.</p>
        )}
      </section>
    </HelpPage>
  );
}
