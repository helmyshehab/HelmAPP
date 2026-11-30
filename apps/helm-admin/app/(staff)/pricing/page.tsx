import { DemoRateForm } from "../../../components/places/DemoRateForm";
import styles from "../../../components/destinations/destinations.module.css";
import { catalogRateRequest, type DemoFlightRate } from "../../../lib/api/demo-rates";
import { requireStaff } from "../../../lib/auth/require-staff";
import { isAdminPrincipal } from "../../../lib/auth/staff";

export default async function PricingPage() {
  const { me, accessToken } = await requireStaff();
  if (!isAdminPrincipal(me)) return <p>Administrator access is required.</p>;
  const flights = await catalogRateRequest<DemoFlightRate[]>(accessToken, "demo-flight-rates")
    .catch(() => null);
  return (
    <div className={styles.stack}>
      <h1>Flight pricing</h1>
      <p>Demo rates in EGP for new quotes. Existing quotes keep their saved price until expiry.</p>
      {flights === null ? <p role="alert">Flight pricing could not be loaded.</p> : null}
      {flights?.map((flight) => (
        <section key={flight.code} className={styles.panel}>
          <h2>{flight.label}</h2>
          <DemoRateForm kind="flight" id={flight.code} amountEgp={flight.amountEgp} unit="per traveler" />
        </section>
      ))}
    </div>
  );
}
