import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  roleLabel,
  slotFromCountry,
  validateAttribution,
  validateSourceUrl,
} from "../lib/countries/media";
import type { CountryAdmin } from "@helm/api-client-ts";

describe("country media helpers", () => {
  it("labels roles for admin UI", () => {
    assert.equal(roleLabel("portrait"), "Atlas portrait");
    assert.equal(roleLabel("hero"), "Country hero");
    assert.equal(roleLabel("cover"), "Shared cover");
  });

  it("validates attribution and source URL bounds", () => {
    assert.equal(validateAttribution(""), null);
    assert.equal(validateAttribution("a".repeat(1001))?.includes("1000"), true);
    assert.equal(validateSourceUrl(""), null);
    assert.equal(validateSourceUrl("not-a-url")?.includes("URL"), true);
    assert.equal(validateSourceUrl("https://example.test/license"), null);
  });

  it("reads a staff media slot from CountryAdmin", () => {
    const country = {
      code: "ID",
      nameEn: "Indonesia",
      isActive: true,
      media: [
        {
          role: "cover",
          platform: "shared",
          mediaId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
          storageBucket: "catalog-country-media",
          storagePath: "countries/ID/cover/shared/a.jpg",
          altTextEn: "Indonesia",
          altTextAr: null,
          attribution: "© HELM",
          sourceUrl: "https://example.test",
          previewUrl: "https://signed.example/cover",
          expiresAt: "2026-12-04T20:00:00.000Z",
        },
      ],
    } as CountryAdmin;

    const slot = slotFromCountry(country, "cover", "shared");
    assert.equal(slot?.url, "https://signed.example/cover");
    assert.equal(slot?.attribution, "© HELM");
    assert.equal(slotFromCountry(country, "portrait", "shared"), null);
  });
});
