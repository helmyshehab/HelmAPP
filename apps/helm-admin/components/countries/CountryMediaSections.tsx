"use client";

import { useMemo, useState } from "react";
import type { CountryAdmin, CountryMediaPlatform } from "@helm/api-client-ts";
import {
  COUNTRY_MEDIA_PLATFORMS,
  COUNTRY_MEDIA_ROLES,
  platformLabel,
  slotFromCountry,
} from "../../lib/countries/media";
import styles from "../destinations/destinations.module.css";
import { CountryMediaPanel } from "./CountryMediaPanel";

type CountryMediaSectionsProps = {
  country: CountryAdmin;
  isAdmin: boolean;
};

export function CountryMediaSections({
  country,
  isAdmin,
}: CountryMediaSectionsProps) {
  const [platform, setPlatform] = useState<CountryMediaPlatform>("shared");

  const slots = useMemo(
    () =>
      COUNTRY_MEDIA_ROLES.map((role) => ({
        role,
        slot: slotFromCountry(country, role, platform),
      })),
    [country, platform],
  );

  return (
    <div className={styles.stack}>
      <div className={styles.actionsRow} role="tablist" aria-label="Media platform">
        {COUNTRY_MEDIA_PLATFORMS.map((item) => (
          <button
            key={item}
            type="button"
            role="tab"
            aria-selected={platform === item}
            className={
              platform === item ? styles.button : styles.secondaryButton
            }
            onClick={() => setPlatform(item)}
          >
            {platformLabel(item)}
          </button>
        ))}
      </div>
      {slots.map(({ role, slot }) => (
        <CountryMediaPanel
          key={`${role}-${platform}`}
          countryCode={country.code}
          role={role}
          platform={platform}
          isAdmin={isAdmin}
          initialSlot={slot}
        />
      ))}
    </div>
  );
}
