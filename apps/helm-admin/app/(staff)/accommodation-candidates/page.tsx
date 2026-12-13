import Link from "next/link";
import { redirect } from "next/navigation";
import { requireStaff } from "../../../lib/auth/require-staff";
import { isAdminPrincipal } from "../../../lib/auth/staff";
import { getPublicAdminEnv } from "../../../lib/env";
import styles from "../../../components/destinations/destinations.module.css";

export const metadata = { title: "Accommodation sourcing — HELM Admin" };

type Candidate = {
  helmId: string;
  name: string;
  destination: string;
  tier: string;
  identityState: string;
  reason: string | null;
  address: string | null;
  priceCount: number;
  latestPrice: {
    market: string; currency: string; totalMinor: number; checkIn: string; checkOut: string;
  } | null;
};

const endpoint = "/v1/admin/catalog/accommodation-candidates";
const states: Record<string, string> = {
  pending_verification: "Awaiting identity check",
  provider_matched: "Provider matched",
  manual_review_required: "Identity review required",
};

async function linkSupplier(form: FormData) {
  "use server";
  const { me, accessToken } = await requireStaff();
  if (!isAdminPrincipal(me)) redirect("/accommodation-candidates?link=forbidden");
  const helmId = String(form.get("helmId") ?? "");
  if (!/^HLM-(?:BKK|HKT)-(?:HTL|APT)-\d{3}$/.test(helmId)) {
    redirect("/accommodation-candidates?link=invalid");
  }
  let status = "unavailable";
  try {
    const response = await fetch(getPublicAdminEnv().apiBaseUrl + endpoint + "/" + helmId + "/provider-link", {
      method: "POST", cache: "no-store",
      headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
      body: JSON.stringify({
        placeId: String(form.get("placeId") ?? "").trim(),
        market: String(form.get("market") ?? ""),
        note: String(form.get("note") ?? "").trim(),
      }),
    });
    status = response.ok ? "linked" : response.status === 409 ? "review" :
      response.status === 403 ? "forbidden" : response.status >= 500 ? "unavailable" : "invalid";
  } catch {
    // The page shows a recoverable network error without displaying authorization headers.
  }
  redirect("/accommodation-candidates?link=" + status);
}

const outcomes: Record<string, string> = {
  linked: "SerpApi mapping approved.",
  review: "Check the property identity, published status, room inventory, and market-specific rate before linking.",
  invalid: "Check the HELM ID, published place UUID, market, and approval note.",
  forbidden: "An administrator must approve the mapping.",
  unavailable: "The catalog service could not be reached.",
};

export default async function AccommodationCandidatesPage({
  searchParams,
}: { searchParams?: Promise<{ link?: string }> }) {
  const { me, accessToken } = await requireStaff();
  const { link } = (await searchParams) ?? {};
  let items: Candidate[] = [];
  let loadFailed = false;
  try {
    const response = await fetch(getPublicAdminEnv().apiBaseUrl + endpoint, {
      cache: "no-store", headers: { Authorization: "Bearer " + accessToken },
    });
    if (!response.ok) throw new Error("Candidate lookup failed");
    const data = (await response.json()) as { items: Candidate[] };
    items = data.items;
  } catch {
    loadFailed = true;
  }
  const readyToReview = items.filter(({ identityState, priceCount }) =>
    identityState === "provider_matched" && priceCount > 0);
  return (
    <div className={styles.stack}>
      <header className={styles.pageHeader}>
        <div>
          <h1 className={styles.title}>Accommodation sourcing</h1>
          <p className={styles.subtitle}>Review supplier identity and dated hotel prices before linking a published place.</p>
        </div>
      </header>
      {link && outcomes[link] && <p role="status">{outcomes[link]}</p>}
      {loadFailed ? <div className={styles.errorBox} role="alert">Accommodation candidates could not be loaded.</div> : (
        <section className={styles.panel} aria-label="Accommodation candidates">
          <p>{items.length} candidates · {readyToReview.length} with a matched property and a sampled rate</p>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr><th scope="col">Property</th><th scope="col">Destination</th><th scope="col">Identity</th><th scope="col">Latest stay sample</th></tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.helmId}>
                    <td><strong>{item.name}</strong><br />{item.helmId}{item.address && <><br />{item.address}</>}</td>
                    <td>{item.destination} · {item.tier}</td>
                    <td>{states[item.identityState] ?? item.identityState}{item.reason && <><br />{item.reason.replaceAll("_", " ")}</>}</td>
                    <td>{item.latestPrice ? (
                      <>
                        {new Intl.NumberFormat("en", { style: "currency", currency: item.latestPrice.currency.trim() })
                          .format(item.latestPrice.totalMinor / 100)}
                        <br />{item.latestPrice.checkIn} to {item.latestPrice.checkOut}
                        <br />{item.latestPrice.market.toUpperCase()} market · {item.priceCount} samples
                      </>
                    ) : "Awaiting a verified rate"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {isAdminPrincipal(me) && readyToReview.length > 0 && (
        <section className={styles.panel} aria-label="Link a published property">
          <h2>Link a published property</h2>
          <p>Confirm the hotel identity in <Link href="/places">Places</Link> before approving its SerpApi mapping.</p>
          <form action={linkSupplier} className={styles.stack}>
            <label>Candidate <select name="helmId" required>
              {readyToReview.map((item) => <option key={item.helmId} value={item.helmId}>{item.name} · {item.helmId}</option>)}
            </select></label>
            <label>Published place UUID <input name="placeId" required /></label>
            <label>Verified market <select name="market"><option value="us">United States</option><option value="eg">Egypt</option></select></label>
            <label>Approval note <textarea name="note" required minLength={12} maxLength={1000} /></label>
            <div><button type="submit">Approve mapping</button></div>
          </form>
        </section>
      )}
    </div>
  );
}
