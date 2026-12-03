import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import {
  DRIZZLE,
  type DrizzleClient,
} from '../../../infrastructure/adapters/drizzle/drizzle.client';
import type { ExperienceCandidate, StayCandidate } from '../domain/types';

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

  /**
   * Resolve the Phuket pilot destination id (published ancestry required).
   * Prefer exact slug "phuket"; fall back to any published TH destination
   * whose slug starts with "phuket".
   */
  async resolvePhuketDestinationId(): Promise<string | null> {
    const rows = await this.db.execute(sql`
      select d.id
      from catalog.destinations d
      where d.country_code = 'TH'
        and catalog.destination_ancestry_is_public(d.id)
        and (d.slug = 'phuket' or d.slug like 'phuket-%')
      order by case when d.slug = 'phuket' then 0 else 1 end, d.slug
      limit 1
    `);
    const row = asRecord((rows as unknown[])[0]);
    return row.id ? str(row.id) : null;
  }

  async listEligibleStayCandidates(destinationId: string, unitId?: string): Promise<StayCandidate[]> {
    const rows = await this.db.execute(sql`
      select
        p.id as place_id,
        p.slug as place_slug,
        p.name_en as place_name_en,
        p.destination_id,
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
      join lateral (
        select candidate.id, candidate.availability_status::text as availability_status, candidate.code
        from pricing.offers candidate
        where candidate.accommodation_unit_id = u.id and candidate.is_active = true

        union all

        select null::uuid, 'unknown'::text, null::text
        where not exists (
          select 1 from pricing.offers unavailable
          where unavailable.accommodation_unit_id = u.id and unavailable.is_active = true
            and unavailable.availability_status = 'unavailable'
        ) or exists (
          select 1 from pricing.offers eligible
          where eligible.accommodation_unit_id = u.id and eligible.is_active = true
            and eligible.availability_status is distinct from 'unavailable'
        )
      ) o on true
      where p.destination_id = ${destinationId}::uuid
        ${unitId ? sql`and u.id = ${unitId}::uuid` : sql``}
        and u.is_active = true
        and p.lifecycle_status = 'published'
        and catalog.destination_ancestry_is_public(p.destination_id)
      order by u.id, o.code nulls first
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
        coalesce(pact.typical_duration_minutes, patr.typical_duration_minutes) as duration_minutes,
        coalesce(pdd.opening_hours, '{}'::jsonb) as opening_hours,
        coalesce(pdd.dietary_options, '{}'::text[]) as dietary_options,
        coalesce(pact.suitable_for, coalesce(patr.suitable_for, '{}'::text[])) as suitable_for,
        pnd.age_restriction,
        coalesce(pnd.age_restriction_verified, false) as age_restriction_verified
      from catalog.experiences e
      join catalog.places v on v.id = e.venue_place_id
      left join geo.areas a on a.id = v.area_id
      left join catalog.place_activity_details pact on pact.place_id = v.id
      left join catalog.place_attraction_details patr on patr.place_id = v.id
      left join catalog.place_dining_details pdd on pdd.place_id = v.id
      left join catalog.place_nightlife_details pnd on pnd.place_id = v.id
      join pricing.offers o
        on o.experience_id = e.id
       and o.is_active = true
       and o.availability_status is distinct from 'unavailable'
      where v.destination_id = ${destinationId}::uuid
        ${experienceIds ? sql`and e.id in (${sql.join(experienceIds.map((id) => sql`${id}::uuid`), sql`, `)})` : sql``}
        and e.lifecycle_status = 'published'
        and v.lifecycle_status = 'published'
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
        durationMinutes: num(row.duration_minutes),
        openingWindows: parseOpeningWindows(row.opening_hours),
        dietaryOptions,
        suitableFor,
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
