/**
 * Seed + publish a thin Bangkok Sukhumvit stay for planner personalize.
 * Rates are HELM planning seed amounts (not a live hotel OTA quote).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const ACTOR_NOTE = 'bangkok-planner-stay-seed';
const EXTERNAL_KEY = 'manual:bangkok:sukhumvit-planner-stay';
const SUPPLIER_CODE = 'bangkok-planner-stay';

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');

  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const areaMigration = path.join(
    repoRoot,
    'supabase/migrations/20261211120000_bangkok_traveler_areas.sql',
  );

  const sql = postgres(databaseUrl, { max: 1, onnotice() {} });
  try {
    await sql.unsafe(readFileSync(areaMigration, 'utf8'));
    console.log('migration: ensured bangkok traveler areas');

    await sql.begin(async (tx) => {
      await tx`select set_config('catalog.content_write_helper', '1', true)`;

      const dest = await tx`
        select d.id as destination_id, c.id as city_id, a.id as area_id
        from catalog.destinations d
        join geo.cities c on c.country_code = d.country_code and c.slug = 'bangkok'
        join geo.areas a on a.city_id = c.id and a.slug = 'sukhumvit'
        where d.slug = 'bangkok'
        limit 1
      `;
      if (!dest[0]?.destination_id || !dest[0]?.city_id || !dest[0]?.area_id) {
        throw new Error('bangkok destination/city/sukhumvit area missing');
      }

      const existing = await tx`
        select id from catalog.places where external_key = ${EXTERNAL_KEY} limit 1
      `;
      let placeId = existing[0]?.id as string | undefined;
      if (!placeId) {
        const inserted = await tx`
          insert into catalog.places (
            destination_id, city_id, area_id, category, slug, name_en, name_ar,
            short_description_en, short_description_ar,
            external_key, latitude, longitude, lifecycle_status, is_featured
          ) values (
            ${dest[0].destination_id}::uuid,
            ${dest[0].city_id}::uuid,
            ${dest[0].area_id}::uuid,
            'accommodation',
            'sukhumvit-planner-stay',
            'Sukhumvit Planner Stay',
            'إقامة سوخومفيت للتخطيط',
            'HELM planning stay near Asok / Terminal 21. Seed rates only — not a live OTA quote.',
            'إقامة تخطيط HELM قرب أسوك. أسعار البذرة فقط.',
            ${EXTERNAL_KEY},
            13.73726,
            100.56035,
            'draft',
            true
          )
          returning id
        `;
        placeId = inserted[0]!.id as string;
      }

      await tx`
        insert into catalog.place_accommodation_details (
          place_id, accommodation_type, amenities, check_in_time, check_out_time
        ) values (
          ${placeId}::uuid,
          'hotel',
          ${tx.json(['accessibility:wheelchair', 'safety:verified', 'min_age:0', 'wifi'])},
          '15:00',
          '11:00'
        )
        on conflict (place_id) do update set
          accommodation_type = excluded.accommodation_type,
          amenities = excluded.amenities,
          check_in_time = excluded.check_in_time,
          check_out_time = excluded.check_out_time
      `;

      const life = await tx`
        select lifecycle_status::text as status from catalog.places where id = ${placeId}::uuid limit 1
      `;
      if (String(life[0]?.status) !== 'published') {
        for (const status of ['pending_verification', 'verified', 'approved', 'published'] as const) {
          await tx`
            update catalog.places
            set lifecycle_status = ${status}::catalog.lifecycle_status,
                published_at = case when ${status} = 'published' then coalesce(published_at, now()) else published_at end
            where id = ${placeId}::uuid
              and lifecycle_status is distinct from ${status}::catalog.lifecycle_status
              and lifecycle_status not in ('archived', 'rejected', 'published')
          `;
        }
        await tx`
          update catalog.places
          set lifecycle_status = 'published'::catalog.lifecycle_status,
              published_at = coalesce(published_at, now())
          where id = ${placeId}::uuid
            and lifecycle_status = 'approved'::catalog.lifecycle_status
        `;
      }

      const units = await tx`
        select id from catalog.accommodation_units
        where place_id = ${placeId}::uuid and slug = 'deluxe'
        limit 1
      `;
      let unitId = units[0]?.id as string | undefined;
      if (!unitId) {
        const insertedUnit = await tx`
          insert into catalog.accommodation_units (
            place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children
          ) values (
            ${placeId}::uuid, 'deluxe', 'Deluxe', 'ديلوكس', 'room', 3, 2, 1
          )
          returning id
        `;
        unitId = insertedUnit[0]!.id as string;
      }

      await tx`
        insert into pricing.currencies (code, name_en, name_ar, minor_units)
        values ('THB', 'Thai Baht', 'بات', 2), ('EGP', 'Egyptian Pound', 'جنيه', 2)
        on conflict (code) do nothing
      `;
      await tx`
        insert into pricing.fx_references (base_currency, quote_currency, rate, effective_on, source)
        values ('THB', 'EGP', 1.5, '2026-01-01', ${ACTOR_NOTE})
        on conflict do nothing
      `;

      const suppliers = await tx`
        select id from pricing.suppliers where code = ${SUPPLIER_CODE} limit 1
      `;
      let supplierId = suppliers[0]?.id as string | undefined;
      if (!supplierId) {
        const insertedSupplier = await tx`
          insert into pricing.suppliers (code, name_en)
          values (${SUPPLIER_CODE}, 'Bangkok Planner Stay Seed')
          returning id
        `;
        supplierId = insertedSupplier[0]!.id as string;
      }

      const offers = await tx`
        select id from pricing.offers
        where code = 'sukhumvit-planner-stay-bar' and accommodation_unit_id = ${unitId}::uuid
        limit 1
      `;
      let offerId = offers[0]?.id as string | undefined;
      if (!offerId) {
        const insertedOffer = await tx`
          insert into pricing.offers (
            subject_kind, accommodation_unit_id, supplier_id, code, name_en,
            availability_status, is_active
          ) values (
            'accommodation_unit', ${unitId}::uuid, ${supplierId}::uuid,
            'sukhumvit-planner-stay-bar', 'Sukhumvit Planner Stay', 'available', true
          )
          returning id
        `;
        offerId = insertedOffer[0]!.id as string;
      } else {
        await tx`
          update pricing.offers
          set is_active = true, availability_status = 'available'
          where id = ${offerId}::uuid
        `;
      }

      const rates = await tx`
        select id from pricing.offer_rate_versions where offer_id = ${offerId}::uuid limit 1
      `;
      if (!rates[0]) {
        // 3200 THB/night planning seed — labeled seed, not a scraped OTA price.
        await tx`
          insert into pricing.offer_rate_versions (
            offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
            amount_kind, amount, currency, tax_inclusion, effective_from, effective_until, verification_status
          ) values
            (${offerId}::uuid, 1, 'base', 'unit', '2a', 'per_night',
             'supplier_provided', 3200, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified'),
            (${offerId}::uuid, 1, 'base', 'unit', '2a1c', 'per_night',
             'supplier_provided', 3200, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified'),
            (${offerId}::uuid, 1, 'cleaning_fee', 'unit', 'any', 'per_stay',
             'supplier_provided', 400, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified')
        `;
      }

      console.log(JSON.stringify({ placeId, unitId, offerId, externalKey: EXTERNAL_KEY }, null, 2));
    });

    const transferMigration = path.join(
      repoRoot,
      'supabase/migrations/20261211140000_bangkok_airport_transfers.sql',
    );
    await sql.unsafe(readFileSync(transferMigration, 'utf8'));
    console.log('migration: ensured bangkok airport transfers');
  } finally {
    await sql.end({ timeout: 1 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
