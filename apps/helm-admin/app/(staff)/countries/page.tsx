import Link from "next/link";
import { createAuthedHelmClient } from "../../../lib/api/helm-client";
import { requireStaff } from "../../../lib/auth/require-staff";
import { parseApiError } from "../../../lib/destinations/errors";
import styles from "../../../components/destinations/destinations.module.css";

export const metadata = {
  title: "Countries — Helm حلم Admin",
};

export default async function CountriesPage() {
  const { accessToken } = await requireStaff();
  const client = createAuthedHelmClient(accessToken);

  let listError: string | null = null;
  let list: Awaited<ReturnType<typeof client.adminListCatalogCountries>> | null =
    null;

  try {
    list = await client.adminListCatalogCountries({
      limit: 100,
      offset: 0,
    });
  } catch (error) {
    listError = parseApiError(error).message;
  }

  return (
    <div className={styles.stack}>
      <header className={styles.pageHeader}>
        <div>
          <p className={styles.kicker}>Catalog</p>
          <h1 className={styles.title}>Countries</h1>
          <p className={styles.subtitle}>
            Manage Atlas portraits, country heroes, and shared covers. Platform
            overrides fall back to shared media.
          </p>
        </div>
      </header>

      <section className={styles.panel}>
        {listError ? (
          <div className={styles.errorBox} role="alert">
            {listError}
          </div>
        ) : null}
        {list ? (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Active</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.items.map((country) => (
                <tr key={country.code}>
                  <td>{country.code}</td>
                  <td>{country.nameEn}</td>
                  <td>{country.isActive ? "Yes" : "No"}</td>
                  <td>
                    <Link
                      className={styles.secondaryButton}
                      href={`/countries/${country.code}`}
                    >
                      Manage media
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </section>
    </div>
  );
}
