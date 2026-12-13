import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../../common/errors/app.exception';
import { DRIZZLE, type DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import { normalizedHotelName } from '../domain/accommodation-enrichment';
import { AuditService } from '../../audit/audit.service';

type Market = 'eg' | 'us';

@Injectable()
export class AccommodationCandidateReviewService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleClient,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list() {
    const rows = await this.db.execute(sql`
      select c.helm_id as "helmId", c.source_name as name, c.destination_slug as destination,
        c.identity_state as "identityState", c.booking_mode as "bookingMode",
        c.source_record ->> 'target_tier' as tier, c.last_checked_at as "lastCheckedAt",
        c.evidence ->> 'reason' as reason,
        (c.evidence -> 'provider' ->> 'address') as address,
        sample.price_count as "priceCount", sample.latest_price as "latestPrice"
      from catalog.accommodation_candidates c
      left join lateral (
        select count(*)::int as price_count,
          (jsonb_agg(jsonb_build_object('market', o.market, 'checkIn', o.check_in,
            'checkOut', o.check_out, 'totalMinor', o.total_minor, 'currency', o.currency,
            'observedAt', o.observed_at) order by o.observed_at desc) -> 0) as latest_price
        from catalog.accommodation_price_observations o where o.helm_id = c.helm_id
      ) sample on true
      order by c.destination_slug, c.helm_id
    `);
    return { items: rows };
  }

  async linkPublished(args: {
    helmId: string; placeId: string; market: Market; note: string; actorId: string;
  }) {
    return this.db.transaction(async (tx) => {
      const [candidate] = await tx.execute<{
        googleToken: string | null; mode: string | null;
        providerName: string | null; latitude: string | null; longitude: string | null;
      }>(sql`
        select c.google_property_token as "googleToken", c.booking_mode as mode,
          c.evidence #>> '{provider,name}' as "providerName",
          c.evidence #>> '{provider,gps_coordinates,latitude}' as latitude,
          c.evidence #>> '{provider,gps_coordinates,longitude}' as longitude
        from catalog.accommodation_candidates c where c.helm_id = ${args.helmId}
          and c.identity_state = 'provider_matched'
          and exists (
            select 1 from catalog.accommodation_price_observations o
            where o.helm_id = c.helm_id and o.property_token = c.google_property_token
              and o.market = ${args.market} and o.check_in >= current_date
              and o.observed_at >= now() - interval '30 days'
          )
        for update of c
      `);
      if (!candidate?.googleToken || !candidate.providerName || !candidate.mode) {
        throw AppException.conflict('The candidate needs a matched property and a recent after-tax price in this market');
      }
      const [place] = await tx.execute<{
        name: string; externalKey: string | null; latitude: string | null; longitude: string | null;
      }>(sql`
        select p.name_en as name, p.external_key as "externalKey", p.latitude::text as latitude,
          p.longitude::text as longitude
        from catalog.places p join catalog.destinations d on d.id = p.destination_id
        join catalog.accommodation_candidates c on c.helm_id = ${args.helmId} and c.destination_slug = d.slug
        where p.id = ${args.placeId}::uuid and p.category = 'accommodation'
          and p.lifecycle_status = 'published' and catalog.destination_ancestry_is_public(p.destination_id)
          and exists (select 1 from catalog.accommodation_units u where u.place_id = p.id and u.is_active)
        for update of p
      `);
      if (!place) throw AppException.conflict('The place must be published in the same destination with an active unit');
      const byCoordinates = [place.latitude, place.longitude, candidate.latitude, candidate.longitude]
        .every((value) => value != null && Number.isFinite(Number(value))) &&
        Math.abs(Number(place.latitude) - Number(candidate.latitude)) <= 0.002 &&
        Math.abs(Number(place.longitude) - Number(candidate.longitude)) <= 0.002 &&
        normalizedHotelName(place.name) === normalizedHotelName(candidate.providerName);
      if (place.externalKey !== args.helmId && !byCoordinates) {
        throw AppException.conflict('Use a published place with the same HELM ID or corroborating name and coordinates');
      }
      const mappingKey = 'serpapi:google_hotels:' + candidate.googleToken;
      const [previous] = await tx.execute(sql`
        select id from catalog.intake_identity_mappings
        where place_id = ${args.placeId}::uuid and supplier_code = 'serpapi-google-hotels'
          and approved and mapping_key <> ${mappingKey}
        limit 1
      `);
      if (previous) throw AppException.conflict('Resolve the existing approved supplier mapping first');
      const metadata = JSON.stringify({ name: candidate.providerName, market: args.market,
        mode: candidate.mode, helmId: args.helmId });
      const [linked] = await tx.execute<{ id: string }>(sql`
        insert into catalog.intake_identity_mappings
          (mapping_key, place_id, supplier_code, provider_metadata, notes, approved, approved_by, approved_at)
        values (${mappingKey}, ${args.placeId}::uuid, 'serpapi-google-hotels', ${metadata}::text::jsonb,
          ${args.note}, true, ${args.actorId}::uuid, now())
        on conflict (mapping_key) do update
          set provider_metadata = excluded.provider_metadata, notes = excluded.notes,
            approved = true, approved_by = excluded.approved_by, approved_at = excluded.approved_at
          where catalog.intake_identity_mappings.place_id = excluded.place_id
            and catalog.intake_identity_mappings.supplier_code = excluded.supplier_code
        returning id::text
      `);
      if (!linked) throw AppException.conflict('This SerpApi property is already linked to another catalog record');
      const result = { id: linked.id, placeId: args.placeId, helmId: args.helmId, market: args.market };
      await this.audit.record({
        actorUserId: args.actorId, action: 'catalog.accommodation.serpapi_link',
        entityType: 'place', entityId: args.placeId, after: result, reason: args.note,
      }, tx);
      return result;
    });
  }
}
