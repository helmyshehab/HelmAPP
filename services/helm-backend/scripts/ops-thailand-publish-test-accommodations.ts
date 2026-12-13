import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { drizzle } from 'drizzle-orm/postgres-js';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import * as schema from '../src/infrastructure/adapters/drizzle/schema.ts';
import { AuditService } from '../src/modules/audit/audit.service.ts';
import { CatalogAdminService } from '../src/modules/catalog/application/catalog-admin.service.ts';
import { AccommodationCandidateReviewService } from '../src/modules/catalog/application/accommodation-candidate-review.service.ts';
import { CatalogRepository } from '../src/modules/catalog/infrastructure/catalog.repository.ts';
import { CatalogImportWriter } from '../src/modules/catalog/infrastructure/catalog-import.writer.ts';
import { normalizedHotelName, type ProviderProperty } from '../src/modules/catalog/domain/accommodation-enrichment.ts';
import { catalogImportSchema } from '../src/modules/catalog/domain/import-format.ts';
import type { LifecycleStatus } from '../src/modules/catalog/domain/lifecycle.ts';
import type { AuthPrincipal } from '../src/infrastructure/ports/auth.port.ts';

type TestRoom = {
  slug: string; nameAr: string; room: string; roomAr: string;
  source: string; area: string | null; kind: 'hotel' | 'apartment' | 'resort';
};

const rooms: Record<string, TestRoom> = {
  'HLM-BKK-APT-001': {
    slug: 'citadines-sukhumvit-8-bangkok', nameAr: 'سيتادين سوخومفيت 8 بانكوك', room: 'Studio Executive',
    roomAr: 'استوديو تنفيذي', source: 'https://www.discoverasr.com/en/citadines/thailand/citadines-sukhumvit-8-bangkok/studio-executive',
    area: 'sukhumvit', kind: 'apartment',
  },
  'HLM-BKK-APT-002': {
    slug: 'citadines-sukhumvit-11-bangkok', nameAr: 'سيتادين سوخومفيت 11 بانكوك', room: 'Studio Executive',
    roomAr: 'استوديو تنفيذي', source: 'https://www.discoverasr.com/en/citadines/thailand/citadines-sukhumvit-11-bangkok',
    area: 'sukhumvit', kind: 'apartment',
  },
  'HLM-BKK-HTL-001': {
    slug: 's-box-sukhumvit-hotel', nameAr: 'فندق إس بوكس سوخومفيت', room: 'Box 5.5 Room',
    roomAr: 'غرفة بوكس 5.5', source: 'https://www.sboxhotel.com/', area: 'sukhumvit', kind: 'hotel',
  },
  'HLM-BKK-HTL-002': {
    slug: 's33-compact-sukhumvit-hotel', nameAr: 'فندق إس 33 كومباكت سوخومفيت', room: 'Deluxe Plus Double Room',
    roomAr: 'غرفة ديلوكس بلس مزدوجة', source: 'https://www.s33hotel.com/', area: 'sukhumvit', kind: 'hotel',
  },
  'HLM-BKK-HTL-003': {
    slug: 'ibis-bangkok-sukhumvit-24', nameAr: 'إيبيس بانكوك سوخومفيت 24', room: 'Standard Room with Two Single Beds',
    roomAr: 'غرفة قياسية بسريرين مفردين', source: 'https://all.accor.com/hotel/B0M5/index.en.shtml', area: 'sukhumvit', kind: 'hotel',
  },
  'HLM-BKK-HTL-004': {
    slug: 'ibis-styles-bangkok-sukhumvit-4', nameAr: 'إيبيس ستايلز بانكوك سوخومفيت 4', room: 'Standard Queen Room',
    roomAr: 'غرفة قياسية بسرير كوين', source: 'https://all.accor.com/hotel/A237/index.en.shtml', area: 'sukhumvit', kind: 'hotel',
  },
  'HLM-BKK-HTL-005': {
    slug: 'travelodge-sukhumvit-11', nameAr: 'ترافيلودج سوخومفيت 11', room: 'Premium Deluxe Plus',
    roomAr: 'بريميوم ديلوكس بلس', source: 'https://booking.travelodgehotels.asia/ibe/index.aspx?hotelid=16809&lang=en',
    area: 'sukhumvit', kind: 'hotel',
  },
  'HLM-HKT-APT-003': {
    slug: 'the-charm-resort-phuket', nameAr: 'منتجع ذا تشارم بوكيت', room: 'Deluxe Room',
    roomAr: 'غرفة ديلوكس', source: 'https://thecharmresortphuket.com/accommodations/deluxe-room', area: 'patong', kind: 'resort',
  },
  'HLM-HKT-APT-009': {
    slug: 'homa-phuket-town', nameAr: 'هوما بوكيت تاون', room: 'Studio Classic',
    roomAr: 'استوديو كلاسيك', source: 'https://www.homa.co/phuket-town', area: 'rassada', kind: 'apartment',
  },
  'HLM-HKT-HTL-005': {
    slug: 'the-marina-phuket-hotel', nameAr: 'فندق ذا مارينا بوكيت', room: 'Deluxe Double Room',
    roomAr: 'غرفة ديلوكس مزدوجة', source: 'https://www.themarinaphuket.com/our-rooms/deluxe-double-room',
    area: 'patong', kind: 'hotel',
  },
  'HLM-HKT-HTL-008': {
    slug: 'hotel-clover-patong-phuket', nameAr: 'فندق كلوفر باتونغ بوكيت', room: 'Superior Balcony Room',
    roomAr: 'غرفة سوبيريور بشرفة', source: 'https://patongphuket.hotelclover.com/rooms/', area: 'patong', kind: 'hotel',
  },
  'HLM-HKT-HTL-009': {
    slug: 'holiday-inn-express-phuket-patong-beach-central', nameAr: 'هوليداي إن إكسبرس بوكيت باتونغ بيتش سنترال', room: 'Standard Room',
    roomAr: 'غرفة قياسية', source: 'https://www.ihg.com/holidayinnexpress/hotels/us/en/phuket/phuex/hoteldetail/rooms',
    area: 'patong', kind: 'hotel',
  },
  'HLM-HKT-HTL-010': {
    slug: 'ozo-phuket', nameAr: 'أوزو بوكيت', room: 'Superior Room', roomAr: 'غرفة سوبيريور',
    source: 'https://www.ozohotels.com/phuket/rooms', area: 'kata', kind: 'resort',
  },
  'HLM-HKT-HTL-018': {
    slug: 'novotel-phuket-vintage-park-resort', nameAr: 'منتجع نوفوتيل بوكيت فينتج بارك', room: 'Superior King Room',
    roomAr: 'غرفة سوبيريور بسرير كينغ', source: 'https://all.accor.com/hotel/8099/index.en.shtml', area: 'patong', kind: 'resort',
  },
};

const originalPilotRooms = new Set(Object.keys(rooms));
const roomCatalog = z.record(z.string().regex(/^(?:HLM-(?:BKK|HKT)-(?:APT|HTL)-\d{3}|krabi_[a-z0-9_]+)$/), z.object({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  nameAr: z.string().min(1), room: z.string().min(1), roomAr: z.string().min(1),
  source: z.string().url().startsWith('https://'),
  area: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).nullable(),
  kind: z.enum(['hotel', 'apartment', 'resort']),
}));
const reviewedRoomFile = new URL('../../../data/imports/thailand/accommodation-reviewed-rooms.v1.json', import.meta.url);
Object.assign(rooms, roomCatalog.parse(JSON.parse(readFileSync(reviewedRoomFile, 'utf-8'))));

const actor: AuthPrincipal = {
  userId: '77777777-7777-7777-7777-777777777777', roles: ['administrator'], rolesSource: 'database',
};
const lifecycle: LifecycleStatus[] = ['draft', 'pending_verification', 'verified', 'approved', 'published'];
type Row = {
  helmId: string; name: string; provider: ProviderProperty; verifiedOn: string;
  destinationId: string; destinationSlug: string; destinationName: string; cityId: string; pricedMarket: 'us' | 'eg' | null;
};

const krabiAreas = [
  ['ao-nang', 'Ao Nang', 'آو نانغ'],
  ['krabi-town', 'Krabi Town', 'مدينة كرابي'],
  ['nopparat-thara', 'Nopparat Thara', 'نوبارات ثارا'],
  ['railay', 'Railay', 'رايلاي'],
  ['klong-muang', 'Klong Muang', 'كلونغ موانغ'],
  ['tubkaek', 'Tubkaek', 'توب كايك'],
  ['khao-thong', 'Khao Thong', 'خاو ثونغ'],
] as const;

async function prepareKrabi(db: ReturnType<typeof drizzle<typeof schema>>, importer: CatalogImportWriter) {
  const [city] = await db.execute<{ id: string }>(sql`
    with added as (
      insert into geo.cities (country_code, slug, name_en, name_ar, timezone)
      values ('TH', 'krabi', 'Krabi', 'كرابي', 'Asia/Bangkok')
      on conflict (country_code, slug) do nothing returning id
    )
    select id::text from added union all
    select id::text from geo.cities where country_code = 'TH' and slug = 'krabi' limit 1
  `);
  if (!city) throw new Error('Krabi city is unavailable');
  await db.execute(sql`insert into geo.areas (city_id, slug, name_en, name_ar)
    values ${sql.join(krabiAreas.map(([slug, name, nameAr]) =>
      sql`(${city.id}::uuid, ${slug}, ${name}, ${nameAr})`), sql`, `)}
    on conflict (city_id, slug) do nothing`);
  const file = new URL('../../../data/imports/thailand/krabi/krabi-curated-v1.json', import.meta.url);
  const { destinations: [destination] } = catalogImportSchema.pick({ destinations: true }).parse(JSON.parse(readFileSync(file, 'utf-8')));
  if (destination?.slug !== 'krabi') throw new Error('Krabi destination seed is unavailable');
  await importer.importDestination({ ...destination, citySlug: 'krabi', timezone: 'Asia/Bangkok',
    sources: [{ sourceType: 'official_website', name: 'Tourism Authority of Thailand, Krabi',
      url: 'https://www.tourismthailand.org/Destinations/Provinces/Krabi/344' }] });
}

async function main() {
  const target = new URL(process.env.DATABASE_URL ?? '');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)) {
    throw new Error('The test catalog publisher requires a localhost database');
  }
  const publish = process.argv.includes('--publish-test');
  const krabi = process.argv.includes('--krabi');
  const pg = postgres(target.toString(), { max: 1, onnotice() {} });
  try {
    const db = drizzle(pg, { schema });
    const repository = new CatalogRepository(db);
    const audit = new AuditService(db);
    const admin = new CatalogAdminService(repository, audit, db);
    const importer = new CatalogImportWriter(db);
    const review = new AccommodationCandidateReviewService(db, audit);
    const [staff] = await db.execute(sql`select 1 from identity.user_roles
      where user_id = ${actor.userId}::uuid and role = 'administrator'`);
    if (!staff) throw new Error('The local HELM test administrator is missing');
    if (krabi && publish) await prepareKrabi(db, importer);
    const queryRows = await db.execute<Row>(sql`
      select c.helm_id as "helmId", c.source_name as name, c.evidence -> 'provider' as provider,
        c.last_checked_at::date::text as "verifiedOn", d.id::text as "destinationId", g.id::text as "cityId",
        d.slug as "destinationSlug", d.name_en as "destinationName",
        (select o.market from catalog.accommodation_price_observations o
          where o.helm_id = c.helm_id and o.property_token = c.google_property_token
            and o.check_in >= current_date and o.observed_at >= now() - interval '30 days'
            and o.market in ('eg','us') order by (o.market = 'eg') desc, o.observed_at desc limit 1) as "pricedMarket"
      from catalog.accommodation_candidates c join catalog.destinations d on d.slug = c.destination_slug
      join geo.cities g on g.slug = d.slug and g.country_code = d.country_code
      where c.identity_state = 'provider_matched' and d.country_code = 'TH' and (
          (${krabi} and d.slug = 'krabi') or
          (not ${krabi} and d.slug in ('bangkok', 'phuket') and catalog.destination_ancestry_is_public(d.id))
        )
      order by c.helm_id
    `);
    const report: Array<{ helmId: string; name: string; status: string }> = [];
    for (const row of queryRows) {
      const room = rooms[row.helmId];
      if (!room || !row.provider?.address || !row.provider.gps_coordinates) {
        report.push({ helmId: row.helmId, name: row.name, status: 'awaiting_room_or_identity_evidence' });
        continue;
      }
      try {
        const [area] = room.area == null ? [] : await db.execute<{ id: string }>(sql`select id::text from geo.areas
          where city_id = ${row.cityId}::uuid and slug = ${room.area}`);
        if (room.area != null && !area) throw new Error('Approved local area is unavailable');
        const existing = await db.execute<{ name: string; externalKey: string | null }>(sql`
          select name_en as name, external_key as "externalKey" from catalog.places
          where destination_id = ${row.destinationId}::uuid and category = 'accommodation'
            and external_key is distinct from ${row.helmId} and lifecycle_status not in ('archived','rejected')
        `);
        if (existing.some(({ name }) =>
          [row.name, row.provider.name].some((match) => normalizedHotelName(name) === normalizedHotelName(match)))) {
          throw new Error('An accommodation with the same name requires a duplicate check');
        }
        const isOriginalPilotRoom = originalPilotRooms.has(row.helmId);
        if (!row.pricedMarket && !isOriginalPilotRoom) {
          report.push({ helmId: row.helmId, name: row.name, status: 'awaiting_after_tax_rate' });
          continue;
        }
        if (publish) {
          const { latitude, longitude } = row.provider.gps_coordinates;
          const { id } = await db.transaction(async (tx) => {
            const place = await importer.importPlace({
              externalKey: row.helmId, destinationSlug: row.destinationSlug,
              category: 'accommodation', subcategory: room.kind, slug: room.slug,
              nameEn: row.provider.name, nameAr: room.nameAr,
              shortDescriptionEn: (room.kind === 'apartment' ? 'Serviced apartment' : 'Accommodation') + ' in ' + (room.area?.replaceAll('-', ' ') ?? row.destinationName) + '.',
              latitude, longitude, addressText: row.provider.address, websiteUrl: room.source, updateIfExists: false,
              accommodation: { accommodationType: room.kind, amenities: row.provider.amenities },
              sources: [{ sourceType: 'hotel_website', name: row.provider.name + ' official room information',
                url: room.source, collectedAt: row.verifiedOn }],
              ...(row.provider.overall_rating != null ? { rating: {
                value: row.provider.overall_rating, scale: 5, reviewCount: row.provider.reviews,
                platform: 'Google Hotels', observedAt: row.verifiedOn,
              } } : {}),
            }, row.destinationId, tx);
            await tx.execute(sql`update catalog.places set city_id = ${row.cityId}::uuid, area_id = ${area?.id ?? null}::uuid
              where id = ${place.id}::uuid and (city_id is null or area_id is null)`);
            await tx.execute(sql`insert into catalog.accommodation_units
              (place_id,slug,name_en,name_ar,unit_kind,max_occupancy,max_adults,max_children)
              values (${place.id}::uuid,'helm-test-two-adults',${room.room},${room.roomAr},
                ${room.kind === 'apartment' ? 'whole_unit' : 'room'}::pricing.unit_kind,2,2,0)
              on conflict (place_id, slug) do nothing`);
            return place;
          });
          if (krabi) {
            const destination = await repository.getDestinationLifecycle(row.destinationId);
            const currentStage = lifecycle.indexOf(destination?.lifecycleStatus as LifecycleStatus);
            if (currentStage < 0) throw new Error('Krabi destination lifecycle needs manual review');
            for (const step of lifecycle.slice(currentStage + 1)) {
              await admin.transitionDestination(actor, row.destinationId, step);
            }
          }
          const current = await repository.getPlaceLifecycle(id);
          const index = lifecycle.indexOf(current?.lifecycleStatus as LifecycleStatus);
          if (index < 0) throw new Error('The existing place lifecycle needs manual review');
          for (const step of lifecycle.slice(index + 1)) await admin.transitionPlace(actor, id, step);
          if (row.pricedMarket) {
            const [linked] = await db.execute(sql`select 1 from catalog.intake_identity_mappings
              where place_id = ${id}::uuid and supplier_code = 'serpapi-google-hotels' and approved`);
            if (!linked) await review.linkPublished({
              helmId: row.helmId, placeId: id, market: row.pricedMarket, actorId: actor.userId,
              note: 'Local two-adult pilot. Reviewed supplier identity, official room and dated SerpApi rate.',
            });
          }
        }
        report.push({ helmId: row.helmId, name: row.name,
          status: publish ? (row.pricedMarket ? 'test_published_and_linked' : 'test_published_awaiting_rate')
            : (row.pricedMarket ? 'ready_for_test_publish_and_link' : 'ready_for_test_publish_awaiting_rate') });
      } catch (error) {
        const safe = error as { code?: string; message?: string; cause?: { code?: string } };
        report.push({ helmId: row.helmId, name: row.name, status: safe.cause?.code ?? safe.code ?? safe.message ?? 'test_publish_error' });
        process.exitCode = 1;
      }
    }
    console.log(JSON.stringify({ mode: publish ? 'local_test_publish' : 'dry_run', report }, null, 2));
  } finally {
    await pg.end({ timeout: 2 });
  }
}

main().catch((error: Error) => {
  console.error(error.name + ': ' + error.message);
  process.exitCode = 1;
});
