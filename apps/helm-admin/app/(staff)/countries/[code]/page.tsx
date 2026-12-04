import Link from "next/link";
import { notFound } from "next/navigation";
import { CountryMediaSections } from "../../../../components/countries/CountryMediaSections";
import styles from "../../../../components/destinations/destinations.module.css";
import { createAuthedHelmClient } from "../../../../lib/api/helm-client";
import { requireStaff } from "../../../../lib/auth/require-staff";
import { isAdminPrincipal } from "../../../../lib/auth/staff";
import { parseApiError } from "../../../../lib/destinations/errors";

export const metadata = {
  title: "Country media — Helm حلم Admin",
};

type PageProps = {
  params: Promise<{ code: string }>;
};

export default async function CountryDetailPage({ params }: PageProps) {
  const { code: rawCode } = await params;
  const code = rawCode.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) notFound();

  const { accessToken, me } = await requireStaff();
  const client = createAuthedHelmClient(accessToken);
  const isAdmin = isAdminPrincipal(me);

  let country: Awaited<ReturnType<typeof client.adminGetCatalogCountry>> | null =
    null;
  let loadError: string | null = null;

  try {
    country = await client.adminGetCatalogCountry(code);
  } catch (error) {
    const parsed = parseApiError(error);
    if (parsed.status === 404) notFound();
    loadError = parsed.message;
  }

  return (
    <div className={styles.stack}>
      <header className={styles.pageHeader}>
        <div>
          <p className={styles.kicker}>
            <Link href="/countries">Countries</Link>
          </p>
          <h1 className={styles.title}>
            {country?.nameEn ?? code}{" "}
            <span className={styles.muted}>({code})</span>
          </h1>
          <p className={styles.subtitle}>
            Portrait, hero, and cover media with optional web/mobile overrides.
            Shared is the fallback when a platform-specific asset is absent.
          </p>
        </div>
      </header>

      {loadError ? (
        <div className={styles.errorBox} role="alert">
          {loadError}
        </div>
      ) : null}

      {country ? (
        <CountryMediaSections country={country} isAdmin={isAdmin} />
      ) : null}
    </div>
  );
}
