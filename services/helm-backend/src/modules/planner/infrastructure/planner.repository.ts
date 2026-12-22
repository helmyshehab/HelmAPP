import type { TransferEstimate } from '../domain/thailand-expansion-preview';
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import {
  DRIZZLE,
  type DrizzleClient,
} from '../../../infrastructure/adapters/drizzle/drizzle.client';
import type { FreeAttraction } from '../domain/templates/place-free-attraction';
import type { NearbyCafe, PlacePoint } from '../domain/templates/place-nearest-cafe';
import { listingHoursSpan } from '../domain/opening-hours';
import { nightlifeDurationMinutes } from '../domain/nightlife-preferences';
import type { ExperienceCandidate, StayCandidate } from '../domain/types';
import type { ExactUnitBinding } from '../domain/quotes/exact-unit-quote';

function asRecord(row: unknown): Record<string, unknown> {
  return (row ?? {}) as Record<string, unknown>;
}

function str(v: unknown): string {
  return String(v);
}

function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function strArr(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  return [];
}

function numberList(v: unknown): number[] | null {
  if (!Array.isArray(v)) return null;
  const numbers = v.map((item) => Number(item)).filter((item) => Number.isFinite(item));
  return numbers.length > 0 ? numbers : null;
}

function tokensFromAmenities(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (raw && typeof raw === 'object') {
    // Occasionally stored as { items: [] }
    const items = (raw as { items?: unknown }).items;
    if (Array.isArray(items)) return items.map(String);
  }
  return [];
}

function deriveRestrictionFacts(
  tokens: string[],
  ageRestriction: number | null,
  ageRestrictionVerified: boolean,
) {
  const accessibilityFacts = tokens.filter((t) => t.startsWith('accessibility:'));
  const safetyFacts = tokens.filter((t) => t.startsWith('safety:'));
  const minAgeToken = tokens.find((t) => t.startsWith('min_age:'));
  // Honor age_restriction_verified: unverified nightlife ages are not confirmed facts.
  const verifiedAge =
    ageRestriction != null && ageRestrictionVerified ? ageRestriction : null;
  const tokenAge = minAgeToken ? Number(minAgeToken.split(':')[1]) : null;
  const minAgeYears = verifiedAge ?? (Number.isFinite(tokenAge as number) ? tokenAge : null);
  return {
    accessibilityFacts,
    safetyFacts,
    minAgeYears: Number.isFinite(minAgeYears as number) ? (minAgeYears as number) : null,
    ageFactKnown: verifiedAge != null || Boolean(minAgeToken),
    accessibilityFactKnown: accessibilityFacts.length > 0,
    safetyFactKnown: safetyFacts.length > 0,
  };
}

@Injectable()
export class PlannerRepository {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleClient) {}

  async listRankedThailandTourPrices(checkIn: string, checkOut: string) {
    const rows = await this.db.execute<{ slug: string; date: string; amount: string }>(sql`
      select distinct on (e.slug, day) e.slug, to_char(day, 'YYYY-MM-DD') as date, r.amount::text as amount
      from generate_series(${checkIn}::date + 1, ${checkOut}::date - 1, interval '1 day') as days(day)
      join pricing.offer_rate_versions r on day >= r.effective_from and
        (r.effective_until is null or day < r.effective_until)
      join pricing.offers o on o.id = r.offer_id and o.is_active and o.availability_status <> 'unavailable'
      join catalog.experiences e on e.id = o.experience_id and e.lifecycle_status = 'published'
      join catalog.places p on p.id = e.venue_place_id and p.lifecycle_status = 'published'
      join catalog.destinations d on d.id = p.destination_id and d.slug = 'phuket'
      where catalog.destination_ancestry_is_public(p.destination_id)
        and o.code = 'phuket-pilot-workbook'
        and e.slug in ('james-bond-phang-nga-bay-and-hong-island-tour-from-phuket-ong-tour',
          'phuket-maya-phi-phi-and-bamboo-island-with-buffet-lunch-boo-tour')
        and r.price_component = 'base' and r.party_basis = 'adult' and r.price_unit = 'per_person'
        and r.currency = 'THB' and r.amount > 0 and r.verification_status not in ('rejected', 'stale')
      order by e.slug, day, r.version_no desc
    `);
    const prices: Record<string, Record<string, number>> = {};
    for (const { slug, date, amount } of rows) {
      (prices[slug] ??= {})[date] = Number(amount);
    }
    return prices;
  }

  async listThailandGateAttractions(destinationId: string, checkIn: string, checkOut: string) {
    return this.db.execute<{ slug: string; name: string; date: string; adultMinor: number;
      hours: unknown; minutes: number; priority: number }>(sql`
      select distinct on (priority.rank, e.slug, day) e.slug, e.name_en as name,
        to_char(day, 'YYYY-MM-DD') as date, round(r.amount * 100)::int as "adultMinor",
        profile.opening_hours as hours, profile.duration_minutes as minutes, priority.rank as priority
      from planner.thailand_live_route_rules route
      cross join lateral jsonb_to_recordset(route.rules->'gateAttractions')
        as priority(slug text, offer_code text, rank integer)
      join catalog.experiences e on e.slug = priority.slug and e.lifecycle_status = 'published'
      join catalog.places p on p.id = e.venue_place_id and p.lifecycle_status = 'published'
      join catalog.experience_profiles profile on profile.experience_id = e.id
      join pricing.offers o on o.experience_id = e.id and o.code = priority.offer_code and o.is_active
        and o.availability_status <> 'unavailable'
      join pricing.offer_rate_versions r on r.offer_id = o.id and r.price_component = 'base'
        and r.party_basis = 'adult' and r.price_unit = 'per_person'
        and r.amount_kind = 'supplier_provided' and r.currency = 'THB'
        and r.amount > 0 and r.verification_status = 'manual_verified'
      join generate_series(${checkIn}::date + 1, ${checkOut}::date - 1, interval '1 day') as days(day)
        on day >= r.effective_from and (r.effective_until is null or day < r.effective_until)
      where route.route_key = 'bkk-kbv-hkt' and p.destination_id = ${destinationId}::uuid
        and catalog.destination_ancestry_is_public(p.destination_id)
        and profile.is_closed is distinct from true and profile.is_unsafe is distinct from true
        and profile.duration_minutes > 0 and profile.opening_hours is not null
      order by priority.rank, e.slug, day, r.version_no desc
    `);
  }

  async listThailandStagedTransferEstimates(): Promise<TransferEstimate[]> {
    const rows = await this.db.execute<{ payload: TransferEstimate }>(sql`
      select payload from planner.thailand_expansion_seed
      where version = 'thailand-expansion-v1' and kind = 'airport_transfer'
    `);
    return rows.map(({ payload }) => payload);
  }


  /**
   * Resolve a Thailand planner destination id (published ancestry required).
   * Prefer exact slug; fall back to any published destination in the country whose slug
   * starts with `${slug}-` (Phuket sub-destinations).
   */
  async resolveDestinationIdBySlug(slug: string, countryCode = 'TH'): Promise<string | null> {
    const rows = await this.db.execute(sql`
      select d.id
      from catalog.destinations d
      where d.country_code = ${countryCode}
        and catalog.destination_ancestry_is_public(d.id)
        and (d.slug = ${slug} or d.slug like ${`${slug}-%`})
      order by case when d.slug = ${slug} then 0 else 1 end, d.slug
      limit 1
    `);
    const row = asRecord((rows as unknown[])[0]);
    return row.id ? str(row.id) : null;
  }

  /**
   * Resolve the Phuket pilot destination id (published ancestry required).
   * Prefer exact slug "phuket"; fall back to any published TH destination
   * whose slug starts with "phuket".
   */
  async resolvePhuketDestinationId(): Promise<string | null> {
    return this.resolveDestinationIdBySlug('phuket');
  }

  async getCuratedItineraryBySlug(args: {
    destinationSlug: string;
    slug: string;
  }): Promise<{
    id: string;
    destinationId: string;
    slug: string;
    titleEn: string;
    isDemo: boolean;
    payload: unknown;
  } | null> {
    const rows = await this.db.execute(sql`
      select
        ci.id,
        ci.destination_id as "destinationId",
        ci.slug,
        ci.title_en as "titleEn",
        ci.is_demo as "isDemo",
        ci.payload
      from planner.curated_itineraries ci
      join catalog.destinations d on d.id = ci.destination_id
      where d.slug = ${args.destinationSlug}
        and ci.slug = ${args.slug}
      limit 1
    `);
    const row = asRecord((rows as unknown[])[0]);
    if (!row.id) return null;
    return {
      id: str(row.id),
      destinationId: str(row.destinationId),
      slug: str(row.slug),
      titleEn: str(row.titleEn),
      isDemo: row.isDemo === true,
      payload: row.payload,
    };
  }

  async listCuratedItineraries(destinationSlug: string): Promise<Array<{
    id: string;
    slug: string;
    titleEn: string;
    isDemo: boolean;
  }>> {
    const rows = await this.db.execute(sql`
      select
        ci.id,
        ci.slug,
        ci.title_en as "titleEn",
        ci.is_demo as "isDemo"
      from planner.curated_itineraries ci
      join catalog.destinations d on d.id = ci.destination_id
      where d.slug = ${destinationSlug}
      order by ci.is_demo desc, ci.slug asc
    `);
    return (rows as unknown[]).map((value) => {
      const row = asRecord(value);
      return {
        id: str(row.id),
        slug: str(row.slug),
        titleEn: str(row.titleEn),
        isDemo: row.isDemo === true,
      };
    });
  }

  async resolveCuratedCatalogLink(link: {
    linkKind: string;
    experienceSlug?: string;
    placeSlug?: string;
    externalKey?: string;
    intakeSourceRef?: string;
  }): Promise<{
    placeId: string | null;
    experienceId: string | null;
    offerId: string | null;
    resolved: boolean;
  }> {
    if (link.linkKind === 'dining' || link.linkKind === 'place') {
      const rows = await this.db.execute(sql`
        select p.id as place_id
        from catalog.places p
        where p.lifecycle_status = 'published'
          and (
            (${link.externalKey ?? null}::text is not null and p.external_key = ${link.externalKey ?? null})
            or (${link.placeSlug ?? null}::text is not null and p.slug = ${link.placeSlug ?? null})
          )
        order by case when p.external_key = ${link.externalKey ?? null} then 0 else 1 end
        limit 1
      `);
      const row = asRecord((rows as unknown[])[0]);
      return {
        placeId: row.place_id ? str(row.place_id) : null,
        experienceId: null,
        offerId: null,
        resolved: Boolean(row.place_id),
      };
    }
    if (link.linkKind === 'experience') {
      const rows = await this.db.execute(sql`
        select e.id as experience_id, e.venue_place_id as place_id
        from catalog.experiences e
        where e.lifecycle_status = 'published'
          and e.slug = ${link.experienceSlug ?? ''}
        limit 1
      `);
      const row = asRecord((rows as unknown[])[0]);
      return {
        placeId: row.place_id ? str(row.place_id) : null,
        experienceId: row.experience_id ? str(row.experience_id) : null,
        offerId: null,
        resolved: Boolean(row.experience_id),
      };
    }
    if (link.linkKind === 'intake_offer') {
      const rows = await this.db.execute(sql`
        select o.id as offer_id, e.id as experience_id, e.venue_place_id as place_id
        from pricing.offers o
        join catalog.experiences e on e.id = o.experience_id
        join pricing.offer_rate_versions rv on rv.offer_id = o.id
        where o.is_active = true
          and e.lifecycle_status = 'published'
          and (
            rv.source_ref = ${link.intakeSourceRef ?? ''}
            or exists (
              select 1 from catalog.places p
              where p.id = e.venue_place_id
                and p.external_key = ${link.intakeSourceRef ?? ''}
            )
          )
        order by rv.version_no desc
        limit 1
      `);
      const row = asRecord((rows as unknown[])[0]);
      return {
        placeId: row.place_id ? str(row.place_id) : null,
        experienceId: row.experience_id ? str(row.experience_id) : null,
        offerId: row.offer_id ? str(row.offer_id) : null,
        resolved: Boolean(row.offer_id),
      };
    }
    return { placeId: null, experienceId: null, offerId: null, resolved: false };
  }

  /**
   * Resolve the staff-configured arrival airport for an origin → destination search.
   * Phuket routes use HKT; Bangkok routes use BKK. Prefer an explicit preferredArrival
   * when the caller already knows the destination scope airport.
   */
  async findFlightSearchRoute(
    destinationId: string,
    origin: string,
    preferredArrival?: string | null,
  ): Promise<string | null> {
    const preferred = preferredArrival?.trim().toUpperCase() || null;
    const rows = preferred
      ? await this.db.execute(sql`
          select arrival_airport from planner.flight_search_routes
          where destination_id = ${destinationId}::uuid
            and departure_airport = ${origin}
            and arrival_airport = ${preferred}
          limit 1
        `)
      : await this.db.execute(sql`
          select arrival_airport from planner.flight_search_routes
          where destination_id = ${destinationId}::uuid
            and departure_airport = ${origin}
          order by case when arrival_airport = 'HKT' then 0 when arrival_airport = 'BKK' then 1 else 2 end,
            arrival_airport
          limit 1
        `);
    const row = asRecord((rows as unknown[])[0]);
    return row.arrival_airport ? str(row.arrival_airport) : null;
  }

  async listAirportTransferObservations(
    placeId: string, airport: string, checkIn: string, checkOut: string, allowPreviousEvening = false,
  ) {
    const rows = await this.db.execute(sql`
      select direction, to_char(pickup_at at time zone 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') as pickup_local,
        total_minor, currency, vehicle, source, drive_minutes
      from planner.airport_transfer_observations
      where place_id = ${placeId}::uuid and airport = ${airport} and quoted_adults = 2
        and (
          (direction = 'airport_to_hotel' and (pickup_at at time zone 'Asia/Bangkok')::date = ${checkIn}::date)
          or (direction = 'hotel_to_airport' and (pickup_at at time zone 'Asia/Bangkok')::date
              between ${checkOut}::date - ${allowPreviousEvening ? 1 : 0}::integer and ${checkOut}::date)
        )
      order by pickup_at, total_minor, id
      limit 10
    `);
    return (rows as unknown[]).map((value) => {
      const row = asRecord(value);
      return {
        direction: str(row.direction),
        pickupLocal: str(row.pickup_local),
        totalMinor: Number(row.total_minor),
        currency: str(row.currency),
        vehicle: str(row.vehicle),
        source: str(row.source),
        driveMinutes: num(row.drive_minutes),
      };
    });
  }

  /**
   * Flat area-wide airport transfer rates (no pickup time). Drive minutes come from the
   * sourced observation used as provenance — never charged as a second transfer line.
   */
  async listAirportAreaTransferRates(
    areaId: string,
    airport: string,
    quotedAdults: number,
  ): Promise<Array<{
    areaRateId: string;
    direction: string;
    totalMinor: number;
    currency: string;
    vehicle: string;
    source: string;
    priceBasis: string;
    driveMinutes: number | null;
    sourceObservationId: string;
  }>> {
    const rows = await this.db.execute(sql`
      select r.id::text as area_rate_id,
        r.direction,
        r.total_minor,
        r.currency,
        r.vehicle,
        r.price_basis,
        o.source,
        o.drive_minutes,
        r.source_observation_id::text as source_observation_id
      from planner.airport_area_transfer_rates r
      join planner.airport_transfer_observations o on o.id = r.source_observation_id
      where r.area_id = ${areaId}::uuid
        and r.airport = ${airport}
        and r.quoted_adults = ${quotedAdults}
      order by r.direction, r.vehicle, r.id
    `);
    return (rows as unknown[]).map((value) => {
      const row = asRecord(value);
      return {
        areaRateId: str(row.area_rate_id),
        direction: str(row.direction),
        totalMinor: Number(row.total_minor),
        currency: str(row.currency),
        vehicle: str(row.vehicle),
        source: str(row.source),
        priceBasis: str(row.price_basis),
        driveMinutes: num(row.drive_minutes),
        sourceObservationId: str(row.source_observation_id),
      };
    });
  }

  async getAirportAreaTransferRatesByIds(ids: string[]): Promise<Map<string, { totalMinor: number; currency: string }>> {
    const rows = await this.db.execute<{ id: string; total_minor: number; currency: string }>(sql`
      select id::text, total_minor, currency
      from planner.airport_area_transfer_rates
      where id in (select value::uuid from jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))
    `);
    return new Map(rows.map((row) => [row.id, { totalMinor: Number(row.total_minor), currency: row.currency }]));
  }

  /**
   * Active rate plans of active units with verified exact-unit identity, each reached through one active
   * supplier's verified property → unit → rate plan mappings. Units without that chain have no binding.
   */
  async listExactUnitBindings(unitIds: string[]): Promise<ExactUnitBinding[]> {
    if (unitIds.length === 0) return [];
    return this.exactUnitBindings(sql`
      u.id in (select value::uuid from jsonb_array_elements_text(${JSON.stringify(unitIds)}::jsonb))
    `);
  }

  /** The binding a supplier's own property, unit, and rate plan IDs resolve to, if every link is verified. */
  /**
   * With `lock`, the mappings, supplier, unit, evidence, and offer rows are share-locked until `executor`'s
   * transaction ends, so a concurrent rejection or deactivation waits and the binding cannot change under a write.
   */
  async findExactUnitBinding(ref: {
    supplier: string; supplierPropertyRef: string; supplierUnitRef: string; supplierRatePlanRef: string;
  }, options: { executor?: Pick<DrizzleClient, 'execute'>; lock?: boolean } = {}): Promise<ExactUnitBinding | null> {
    const [binding] = await this.exactUnitBindings(sql`
      s.code = ${ref.supplier} and pm.external_id = ${ref.supplierPropertyRef}
      and um.external_id = ${ref.supplierUnitRef} and rm.external_id = ${ref.supplierRatePlanRef}
    `, options.executor, options.lock === true);
    return binding ?? null;
  }

  private async exactUnitBindings(
    filter: ReturnType<typeof sql>, executor: Pick<DrizzleClient, 'execute'> = this.db, lock = false,
  ): Promise<ExactUnitBinding[]> {
    const rows = await executor.execute<{
      place_id: string; unit_id: string; offer_id: string; unit_name: string; supplier: string;
      property_ref: string; unit_ref: string; rate_plan_ref: string;
      property_mapping_id: string; unit_mapping_id: string; rate_plan_mapping_id: string;
    }>(sql`
      select u.place_id::text as place_id, u.id::text as unit_id, o.id::text as offer_id,
        coalesce(nullif(btrim(e.claimed_value->>'unitName'), ''), u.name_en) as unit_name,
        s.code as supplier, pm.external_id as property_ref, um.external_id as unit_ref,
        rm.external_id as rate_plan_ref, pm.id::text as property_mapping_id, um.id::text as unit_mapping_id,
        rm.id::text as rate_plan_mapping_id
      from pricing.supplier_inventory_mappings rm
      join pricing.supplier_inventory_mappings um
        on um.id = rm.parent_mapping_id and um.mapping_level = 'unit' and um.verification_status = 'verified'
      join pricing.supplier_inventory_mappings pm
        on pm.id = um.parent_mapping_id and pm.mapping_level = 'property' and pm.verification_status = 'verified'
      join pricing.suppliers s on s.id = rm.supplier_id and s.is_active
      join catalog.accommodation_units u
        on u.id = rm.accommodation_unit_id and u.id = um.accommodation_unit_id and u.place_id = pm.place_id
      join catalog.accommodation_unit_evidence e
        on e.id = u.exact_unit_evidence_id and e.accommodation_unit_id = u.id
        and e.field_key = 'exact_unit_identity' and e.evidence_state = 'verified'
      join pricing.offers o
        on o.id = rm.offer_id and o.accommodation_unit_id = u.id and o.is_active
        and o.availability_status is distinct from 'unavailable'
      where rm.mapping_level = 'rate_plan' and rm.verification_status = 'verified' and u.is_active
        and ${filter}
      order by u.id, s.code, rm.external_id
      ${lock ? sql`for share of rm, um, pm, s, u, e, o` : sql``}
    `);
    return rows.map((row) => ({
      placeId: row.place_id, unitId: row.unit_id, offerId: row.offer_id, unitName: row.unit_name,
      supplier: row.supplier, supplierPropertyRef: row.property_ref, supplierUnitRef: row.unit_ref,
      supplierRatePlanRef: row.rate_plan_ref,
      mappingIds: { property: row.property_mapping_id, unit: row.unit_mapping_id, ratePlan: row.rate_plan_mapping_id },
    }));
  }

  /**
   * The referenced rate versions that still apply on their service dates: not rejected or stale,
   * covering the date, and with no later version of the same price component covering it.
   */
  async listCurrentOfferRateVersions(refs: Array<{ rateVersionId: string; serviceDate: string }>) {
    const rows = await this.db.execute<{ id: string; service_date: string; amount: string; currency: string }>(sql`
      select r.id::text, to_char(ref."serviceDate", 'YYYY-MM-DD') as service_date,
        r.amount::text as amount, r.currency::text as currency
      from jsonb_to_recordset(${JSON.stringify(refs)}::jsonb) as ref("rateVersionId" uuid, "serviceDate" date)
      join pricing.offer_rate_versions r on r.id = ref."rateVersionId"
      where r.verification_status not in ('rejected', 'stale')
        and ref."serviceDate" >= r.effective_from
        and (r.effective_until is null or ref."serviceDate" < r.effective_until)
        and not exists (
          select 1 from pricing.offer_rate_versions newer
          where newer.offer_id = r.offer_id and newer.price_component = r.price_component
            and newer.party_basis = r.party_basis and newer.price_unit = r.price_unit
            and newer.occupancy_code is not distinct from r.occupancy_code
            and newer.version_no > r.version_no
            and newer.verification_status not in ('rejected', 'stale')
            and ref."serviceDate" >= newer.effective_from
            and (newer.effective_until is null or ref."serviceDate" < newer.effective_until)
        )
    `);
    return rows.map((row) => ({
      rateVersionId: row.id, serviceDate: row.service_date, amount: row.amount, currency: row.currency,
    }));
  }

  /**
   * Round-trip airport transfer total for each published place whose area has both
   * directions at this party size. The first vehicle per direction is the one charged.
   */
  async listTransferRoundTripMinorByPlace(
    airport: string,
    quotedAdults: number,
  ): Promise<Map<string, number>> {
    const rows = await this.db.execute(sql`
      select p.id::text as place_id, sum(chosen.total_minor)::int as round_trip_minor
      from catalog.places p
      join (
        select distinct on (area_id, direction)
          area_id, direction, total_minor
        from planner.airport_area_transfer_rates
        where airport = ${airport}
          and quoted_adults = ${quotedAdults}
        order by area_id, direction, vehicle, id
      ) chosen on chosen.area_id = p.area_id
      where p.lifecycle_status = 'published'
      group by p.id
      having count(distinct chosen.direction) >= 2
    `);
    const totals = new Map<string, number>();
    for (const value of rows as unknown[]) {
      const row = asRecord(value);
      totals.set(str(row.place_id), Number(row.round_trip_minor));
    }
    return totals;
  }

  async listPlacesWithTransferCoverage(
    airport: string,
    checkIn: string,
    checkOut: string,
    quotedAdults = 2,
  ): Promise<Set<string>> {
    const rows = await this.db.execute(sql`
      select place_id::text as place_id from (
        select p.id as place_id
        from catalog.places p
        where p.area_id in (
          select area_id
          from planner.airport_area_transfer_rates
          where airport = ${airport} and quoted_adults = ${quotedAdults}
          group by area_id
          having count(distinct direction) >= 2
        )
        union
        select place_id
        from planner.airport_transfer_observations
        where airport = ${airport} and quoted_adults = ${quotedAdults}
          and (
            (direction = 'airport_to_hotel' and (pickup_at at time zone 'Asia/Bangkok')::date = ${checkIn}::date)
            or
            (direction = 'hotel_to_airport' and (pickup_at at time zone 'Asia/Bangkok')::date = ${checkOut}::date)
          )
        group by place_id
        having count(distinct direction) >= 2
      ) covered
    `);
    return new Set(
      (rows as unknown[]).map((value) => str(asRecord(value).place_id)),
    );
  }

  async listApprovedAccommodationMappings(destinationId: string) {
    const rows = await this.db.execute<{ placeId: string; mappingKey: string; metadata: unknown }>(sql`
      select p.id::text as "placeId", m.mapping_key as "mappingKey", m.provider_metadata as metadata
      from catalog.intake_identity_mappings m
      join catalog.places p on p.id = m.place_id
      where p.destination_id = ${destinationId}::uuid
        and p.category = 'accommodation' and p.lifecycle_status = 'published'
        and catalog.destination_ancestry_is_public(p.destination_id)
        and m.supplier_code = 'serpapi-google-hotels' and m.approved
        and m.approved_at is not null and m.approved_by is not null
      order by m.approved_at desc, m.id
    `);
    return rows;
  }
  async listEligibleStayCandidates(destinationId: string, unitId?: string): Promise<StayCandidate[]> {
    const rows = await this.db.execute(sql`
      select
        p.id as place_id,
        p.slug as place_slug,
        p.name_en as place_name_en,
        p.destination_id,
        p.area_id::text as area_id,
        a.slug as area_slug,
        u.id as unit_id,
        u.slug as unit_slug,
        u.unit_kind,
        u.max_occupancy,
        u.max_adults,
        u.max_children,
        o.id as offer_id,
        o.availability_status as offer_availability,
        coalesce(
          (
            select array_agg(t.slug order by t.slug)
            from catalog.place_tags pt
            join catalog.tags t on t.id = pt.tag_id and t.is_active = true
            where pt.place_id = p.id
          ),
          '{}'::text[]
        ) as tags,
        p.is_featured,
        p.rating_value,
        to_char(pad.check_in_time, 'HH24:MI') as check_in_time,
        to_char(pad.check_out_time, 'HH24:MI') as check_out_time,
        coalesce(pad.amenities, '[]'::jsonb) as amenities,
        coalesce(pdd.dietary_options, '{}'::text[]) as dietary_options
      from catalog.accommodation_units u
      join catalog.places p on p.id = u.place_id
      left join geo.areas a on a.id = p.area_id
      left join catalog.place_accommodation_details pad on pad.place_id = p.id
      left join catalog.place_dining_details pdd on pdd.place_id = p.id
      left join pricing.offers o
        on o.accommodation_unit_id = u.id
        and o.is_active = true
        and o.availability_status is distinct from 'unavailable'
      where p.destination_id = ${destinationId}::uuid
        ${unitId ? sql`and u.id = ${unitId}::uuid` : sql``}
        and u.is_active = true
        and p.lifecycle_status = 'published'
        and catalog.destination_ancestry_is_public(p.destination_id)
        -- Keep units that only have unavailable offers out of the shortlist.
        and (
          o.id is not null
          or not exists (
            select 1 from pricing.offers blocked
            where blocked.accommodation_unit_id = u.id
              and blocked.is_active = true
              and blocked.availability_status = 'unavailable'
          )
        )
      order by u.id, o.code nulls last
    `);

    return (rows as unknown[]).map((raw) => {
      const row = asRecord(raw);
      const amenityTokens = tokensFromAmenities(row.amenities);
      const facts = deriveRestrictionFacts(amenityTokens, null, false);
      const dietaryOptions = strArr(row.dietary_options);
      return {
        placeId: str(row.place_id),
        placeSlug: str(row.place_slug),
        placeNameEn: str(row.place_name_en),
        destinationId: str(row.destination_id),
        areaId: row.area_id ? str(row.area_id) : null,
        areaSlug: row.area_slug ? str(row.area_slug) : null,
        unitId: str(row.unit_id),
        unitSlug: str(row.unit_slug),
        unitKind: str(row.unit_kind) as 'room' | 'whole_unit',
        maxOccupancy: Number(row.max_occupancy),
        maxAdults: Number(row.max_adults),
        maxChildren: Number(row.max_children),
        // null offerId = monthly-profile pricing path for eligible units
        offerId: row.offer_id ? str(row.offer_id) : null,
        offerAvailability: (row.offer_availability
          ? str(row.offer_availability)
          : row.offer_id
            ? 'unknown'
            : 'unknown') as StayCandidate['offerAvailability'],
        tags: strArr(row.tags),
        isFeatured: Boolean(row.is_featured),
        ratingValue: num(row.rating_value),
        checkInTime: row.check_in_time ? str(row.check_in_time) : null,
        checkOutTime: row.check_out_time ? str(row.check_out_time) : null,
        dietaryOptions,
        suitableFor: amenityTokens,
        accessibilityFacts: facts.accessibilityFacts,
        safetyFacts: facts.safetyFacts,
        minAgeYears: facts.minAgeYears,
        ageFactKnown: facts.ageFactKnown,
        accessibilityFactKnown: facts.accessibilityFactKnown,
        dietaryFactKnown: dietaryOptions.length > 0,
        safetyFactKnown: facts.safetyFactKnown,
      };
    });
  }

  async listEligibleExperienceCandidates(
    destinationId: string,
    experienceIds?: string[],
  ): Promise<ExperienceCandidate[]> {
    if (experienceIds?.length === 0) return [];
    const rows = await this.db.execute(sql`
      select
        e.id as experience_id,
        e.slug as experience_slug,
        e.name_en,
        v.id as place_id,
        v.slug as place_slug,
        a.slug as area_slug,
        o.id as offer_id,
        o.availability_status as offer_availability,
        coalesce(
          (
            select array_agg(t.slug order by t.slug)
            from catalog.place_tags pt
            join catalog.tags t on t.id = pt.tag_id and t.is_active = true
            where pt.place_id = v.id
          ),
          '{}'::text[]
        ) as tags,
        v.is_featured,
        v.rating_value,
        coalesce(
          prof.duration_minutes,
          pact.typical_duration_minutes,
          patr.typical_duration_minutes,
          pnd.recommended_duration_minutes
        ) as duration_minutes,
        coalesce(prof.opening_hours, pdd.opening_hours, pnd.opening_hours, '{}'::jsonb) as opening_hours,
        coalesce(pnd.event_dependent_hours, false) as event_dependent_hours,
        prof.editorial_score,
        prof.season_months,
        prof.suitable_parties,
        prof.is_closed,
        prof.is_unsafe,
        coalesce((
          select array_agg(c.category order by c.category)
          from catalog.experience_curation_categories c
          where c.experience_id = e.id
        ), '{}') as curation_categories,
        pickup.hotel_place_id as pickup_hotel_id,
        to_char(pickup.pickup_time, 'HH24:MI') as pickup_start,
        to_char(pickup.return_time, 'HH24:MI') as pickup_end,
        pickup.service_from::text as pickup_service_from,
        pickup.service_until::text as pickup_service_until,
        coalesce(pdd.dietary_options, '{}'::text[]) as dietary_options,
        coalesce(pact.suitable_for, coalesce(patr.suitable_for, '{}'::text[])) as suitable_for,
        coalesce(prof.min_age_years, pnd.age_restriction) as age_restriction,
        case
          when prof.min_age_years is not null then true
          else coalesce(pnd.age_restriction_verified, false)
        end as age_restriction_verified
      from catalog.experiences e
      join catalog.places v on v.id = e.venue_place_id
      left join geo.areas a on a.id = v.area_id
      left join catalog.place_activity_details pact on pact.place_id = v.id
      left join catalog.place_attraction_details patr on patr.place_id = v.id
      left join catalog.place_dining_details pdd on pdd.place_id = v.id
      left join catalog.place_nightlife_details pnd on pnd.place_id = v.id
      left join catalog.experience_profiles prof on prof.experience_id = e.id
      join pricing.offers o
        on o.experience_id = e.id
       and o.is_active = true
       and o.availability_status is distinct from 'unavailable'
      left join planner.activity_hotel_pickups pickup on pickup.offer_id = o.id
      where v.destination_id = ${destinationId}::uuid
        ${experienceIds ? sql`and e.id in (${sql.join(experienceIds.map((id) => sql`${id}::uuid`), sql`, `)})` : sql``}
        and e.lifecycle_status = 'published'
        and v.lifecycle_status = 'published'
        and prof.is_closed is distinct from true
        and prof.is_unsafe is distinct from true
        and catalog.destination_ancestry_is_public(v.destination_id)
        and (
          e.offering_place_id is null
          or exists (
            select 1 from catalog.places op
            where op.id = e.offering_place_id and op.lifecycle_status = 'published'
          )
        )
      order by e.id, o.code
    `);

    return (rows as unknown[]).map((raw) => {
      const row = asRecord(raw);
      const suitableFor = strArr(row.suitable_for);
      const facts = deriveRestrictionFacts(
        suitableFor,
        num(row.age_restriction),
        Boolean(row.age_restriction_verified),
      );
      const dietaryOptions = strArr(row.dietary_options);
      return {
        experienceId: str(row.experience_id),
        experienceSlug: str(row.experience_slug),
        nameEn: str(row.name_en),
        placeId: str(row.place_id),
        placeSlug: str(row.place_slug),
        areaSlug: row.area_slug ? str(row.area_slug) : null,
        offerId: str(row.offer_id),
        offerAvailability: str(row.offer_availability) as ExperienceCandidate['offerAvailability'],
        tags: strArr(row.tags),
        isFeatured: Boolean(row.is_featured),
        ratingValue: num(row.rating_value),
        durationMinutes:
          nightlifeDurationMinutes(str(row.place_slug), num(row.duration_minutes)) ??
          num(row.duration_minutes),
        openingWindows: row.pickup_hotel_id
          ? [{ start: str(row.pickup_start), end: str(row.pickup_end) }]
          : Boolean(row.event_dependent_hours)
            ? []
            : parseOpeningWindows(row.opening_hours),
        ...(row.pickup_hotel_id ? { fixedHotelPickup: {
          hotelPlaceId: str(row.pickup_hotel_id),
          start: str(row.pickup_start),
          end: str(row.pickup_end),
          serviceFrom: str(row.pickup_service_from),
          serviceUntil: str(row.pickup_service_until),
        } } : {}),
        dietaryOptions,
        suitableFor,
        accessibilityFacts: facts.accessibilityFacts,
        safetyFacts: facts.safetyFacts,
        minAgeYears: facts.minAgeYears,
        ageFactKnown: facts.ageFactKnown,
        accessibilityFactKnown: facts.accessibilityFactKnown,
        dietaryFactKnown: dietaryOptions.length > 0,
        safetyFactKnown: facts.safetyFactKnown,
        editorialScore: num(row.editorial_score),
        curationCategories: strArr(row.curation_categories),
        suitableParties: strArr(row.suitable_parties),
        eventDependentHours: Boolean(row.event_dependent_hours),
        seasonMonths: numberList(row.season_months),
        isClosed: row.is_closed === true,
        isUnsafe: row.is_unsafe === true,
      };
    });
  }

  /** EXPLAIN for representative stay shortlist (benchmark / review). */
  async explainStayShortlist(destinationId: string): Promise<string> {
    const rows = await this.db.execute(sql`
      explain
      select u.id
      from catalog.accommodation_units u
      join catalog.places p on p.id = u.place_id
      where p.destination_id = ${destinationId}::uuid
        and u.is_active = true
        and p.lifecycle_status = 'published'
        and catalog.destination_ancestry_is_public(p.destination_id)
    `);
    return (rows as unknown[])
      .map((r) => {
        const rec = asRecord(r);
        return String(rec['QUERY PLAN'] ?? Object.values(rec)[0] ?? '');
      })
      .join('\n');
  }

  async listFreeAttractionVisits(destinationId: string): Promise<FreeAttraction[]> {
    const rows = await this.db.execute(sql`
      select
        e.id as experience_id,
        e.name_en,
        v.id as place_id,
        a.slug as area_slug,
        v.latitude,
        v.longitude,
        prof.opening_hours,
        prof.duration_minutes
      from catalog.experiences e
      join catalog.places v on v.id = e.venue_place_id
      join geo.areas a on a.id = v.area_id
      join catalog.experience_profiles prof on prof.experience_id = e.id
      where v.destination_id = ${destinationId}::uuid
        and e.lifecycle_status = 'published'
        and v.lifecycle_status = 'published'
        and catalog.destination_ancestry_is_public(v.destination_id)
        and prof.activity_kind = 'free_attraction'
        and prof.is_closed is distinct from true
        and prof.is_unsafe is distinct from true
        and v.latitude is not null
        and v.longitude is not null
        and not exists (
          select 1 from pricing.offers o
          where o.experience_id = e.id and o.is_active = true
        )
    `);
    const attractions: FreeAttraction[] = [];
    for (const raw of rows as unknown[]) {
      const row = asRecord(raw);
      const hours = dailyHours(row.opening_hours);
      const duration = num(row.duration_minutes);
      const latitude = num(row.latitude);
      const longitude = num(row.longitude);
      if (!hours || duration == null || latitude == null || longitude == null || !row.area_slug) continue;
      attractions.push({
        experienceId: str(row.experience_id),
        placeId: str(row.place_id),
        nameEn: str(row.name_en),
        areaSlug: str(row.area_slug),
        latitude,
        longitude,
        opens: hours.opens,
        closes: hours.closes,
        durationMinutes: duration,
        openingHoursRaw: row.opening_hours,
      });
    }
    return attractions;
  }

  async listCafeVisitContext(
    destinationId: string,
    placeIds: readonly string[],
  ): Promise<{ cafes: NearbyCafe[]; places: PlacePoint[] }> {
    const cafeRows = await this.db.execute(sql`
      select
        p.id as place_id,
        p.name_en,
        a.slug as area_slug,
        p.latitude,
        p.longitude,
        p.price_level,
        p.category,
        d.opening_hours,
        d.recommended_visit_windows,
        d.light_meal_minor,
        d.standard_meal_minor,
        d.premium_meal_minor,
        d.halal_status,
        d.meal_types,
        d.dietary_options,
        coalesce((
          select array_agg(t.slug order by t.slug)
          from catalog.place_tags pt
          join catalog.tags t on t.id = pt.tag_id
          where pt.place_id = p.id
        ), '{}') as tags,
        coalesce((
          select array_agg(c.category order by c.category)
          from catalog.place_dining_categories c
          where c.place_id = p.id
        ), '{}') as curation_categories
      from catalog.places p
      join geo.areas a on a.id = p.area_id
      join catalog.place_dining_details d on d.place_id = p.id
      where p.destination_id = ${destinationId}::uuid
        and p.category in ('restaurant', 'cafe')
        and p.lifecycle_status = 'published'
        and catalog.destination_ancestry_is_public(p.destination_id)
        and p.latitude is not null
        and p.longitude is not null
    `);
    const cafes: NearbyCafe[] = [];
    for (const raw of cafeRows as unknown[]) {
      const row = asRecord(raw);
      const span = listingHoursSpan(row.opening_hours);
      const recommended = dailyHours(row.recommended_visit_windows);
      const latitude = num(row.latitude);
      const longitude = num(row.longitude);
      if (!span || latitude == null || longitude == null || !row.area_slug) continue;
      cafes.push({
        placeId: str(row.place_id),
        nameEn: str(row.name_en),
        category: str(row.category),
        areaSlug: str(row.area_slug),
        latitude,
        longitude,
        opens: span.start,
        closes: span.end,
        openingHoursRaw: row.opening_hours,
        tags: textList(row.tags),
        curationCategories: textList(row.curation_categories),
        mealTypes: textList(row.meal_types),
        dietaryOptions: textList(row.dietary_options),
        halalStatus: row.halal_status ? str(row.halal_status) : null,
        priceLevel: num(row.price_level),
        lightMealMinor: num(row.light_meal_minor),
        standardMealMinor: num(row.standard_meal_minor),
        premiumMealMinor: num(row.premium_meal_minor),
        recommendedOpens: recommended?.opens ?? null,
        recommendedCloses: recommended?.closes ?? null,
      });
    }

    const ids = [...new Set(placeIds.filter(Boolean))];
    if (ids.length === 0) return { cafes, places: [] };
    const idList = sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);
    const placeRows = await this.db.execute(sql`
      select p.id as place_id, a.slug as area_slug, p.latitude, p.longitude
      from catalog.places p
      left join geo.areas a on a.id = p.area_id
      where p.id in (${idList})
    `);
    const places: PlacePoint[] = (placeRows as unknown[]).map((raw) => {
      const row = asRecord(raw);
      return {
        placeId: str(row.place_id),
        areaSlug: row.area_slug ? str(row.area_slug) : null,
        latitude: num(row.latitude),
        longitude: num(row.longitude),
      };
    });
    return { cafes, places };
  }
}

function textList(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((value) => String(value));
  if (typeof raw !== 'string' || raw === '{}') return [];
  return raw.replace(/^\{|\}$/g, '').split(',').map((value) => value.replace(/^"|"$/g, '')).filter(Boolean);
}

function dailyHours(raw: unknown): { opens: string; closes: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const daily = (raw as { daily?: { start?: unknown; end?: unknown } }).daily;
  if (!daily?.start || !daily?.end) return null;
  const opens = String(daily.start).slice(0, 5);
  const closes = String(daily.end).slice(0, 5);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(opens) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(closes)) {
    return null;
  }
  return { opens, closes };
}

function parseOpeningWindows(raw: unknown): Array<{ start: string; end: string }> {
  if (!raw || typeof raw !== 'object') return [];
  const obj = raw as Record<string, unknown>;
  if (Array.isArray(obj.windows)) {
    return obj.windows
      .map((w) => {
        const rec = asRecord(w);
        if (!rec.start || !rec.end) return null;
        return { start: str(rec.start).slice(0, 5), end: str(rec.end).slice(0, 5) };
      })
      .filter((w): w is { start: string; end: string } => Boolean(w));
  }
  if (obj.daily && typeof obj.daily === 'object') {
    const d = asRecord(obj.daily);
    if (d.start && d.end) {
      return [{ start: str(d.start).slice(0, 5), end: str(d.end).slice(0, 5) }];
    }
  }
  return [];
}
