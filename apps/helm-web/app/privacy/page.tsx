import Link from "next/link";
import { HelpPage } from "@/components/help/HelpPage";

export const metadata = { title: "Privacy policy | HELM" };

export default function PrivacyPage() {
  return (
    <HelpPage title="Privacy policy">
      <p>This policy explains how HELM handles data when you use the app or website.</p>

      <section>
        <h2>Information we use</h2>
        <ul>
          <li>Account and profile information, such as your email and sign-in session, lets you sign in and reopen your trips.</li>
          <li>Travel dates, party details, preferences, saved trips, and booking records let us plan and manage your trips.</li>
          <li>Support messages and the trip details you provide help us respond to your request.</li>
          <li>Trip Mode can save vouchers and optional Arrival Moments photos on your device. You can skip taking a photo and manage camera and notification permissions in your device settings.</li>
        </ul>
      </section>

      <section>
        <h2>Service providers and bookings</h2>
        <p>HELM uses service providers for sign-in, hosting, and storage. When arranging a booking you request, HELM may share the details needed to fulfill it with the relevant travel provider. A payment provider may process payments when that service is available.</p>
      </section>

      <section>
        <h2>Retention and deletion</h2>
        <p>HELM reviews requests to delete your account and associated data. Booking, payment, quote, and other protected records may require separate review before they can be removed. Vouchers and photos already saved to your device can be removed from the device.</p>
        <p><Link className="help-link" href="/account-deletion">Request account deletion</Link></p>
      </section>

      <section>
        <h2>Privacy questions</h2>
        <p><Link className="help-link" href="/support">Contact HELM support</Link> about your information or privacy choices.</p>
      </section>
    </HelpPage>
  );
}
