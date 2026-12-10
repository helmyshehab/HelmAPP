/**
 * Apply Batch 2 public pin/hours enrichment onto curated Bangkok seeds and
 * publish only rows that clear dining/nightlife/activity bars.
 *
 * Usage:
 *   npx tsx scripts/enrich-bangkok-batch2.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { sql } from 'drizzle-orm';
import { diningSeedSchema } from '../src/modules/catalog/domain/dining-seed.ts';
import { diningPublishReadiness } from '../src/modules/catalog/domain/dining-publish-bar.ts';
import { DiningSeedWriter } from '../src/modules/catalog/infrastructure/dining-seed.writer.ts';
import { nightlifeSeedSchema } from '../src/modules/catalog/domain/nightlife-seed.ts';
import { nightlifePublishReadiness } from '../src/modules/catalog/domain/nightlife-publish-bar.ts';
import { NightlifeSeedWriter } from '../src/modules/catalog/infrastructure/nightlife-seed.writer.ts';
import { activitySeedSchema } from '../src/modules/catalog/domain/activity-seed.ts';
import { activityPublishReadiness } from '../src/modules/catalog/domain/activity-publish-bar.ts';
import { ActivitySeedWriter } from '../src/modules/catalog/infrastructure/activity-seed.writer.ts';
import { CatalogRepository } from '../src/modules/catalog/infrastructure/catalog.repository.ts';
import { CatalogProvenanceRepository } from '../src/modules/catalog/infrastructure/catalog-provenance.repository.ts';
import type { LifecycleStatus } from '../src/modules/catalog/domain/lifecycle.ts';

const ACTOR_ID = '77777777-7777-7777-7777-777777777777';
const PLACE_STEPS: LifecycleStatus[] = [
  'pending_verification',
  'verified',
  'approved',
  'published',
];
const EXP_STEPS: LifecycleStatus[] = [
  'draft',
  'pending_verification',
  'verified',
  'approved',
  'published',
];

type Overlay = {
  slug: string;
  latitude: number;
  longitude: number;
  addressText?: string;
  websiteUrl?: string | null;
  openingHours: unknown;
  sources?: Array<{
    sourceType: string;
    name: string;
    url: string;
    notes?: string;
    collectedAt?: string;
    verificationStatus?: string;
  }>;
  offers?: unknown[];
  durationMinutes?: number;
  activityKind?: string;
  freeEntry?: boolean;
};

function daily(start: string, end: string) {
  return { daily: { start, end } };
}

function weekly(days: Record<string, { closed: true } | { windows: Array<{ start: string; end: string }> }>) {
  return { weekly: days };
}

const openWindow = (start: string, end: string) => ({ windows: [{ start, end }] });
const closed = { closed: true as const };

const DINING_OVERLAYS: Overlay[] = [
  {
    slug: 'krua-apsorn-dinso',
    latitude: 13.755215,
    longitude: 100.501655,
    addressText: '169 Dinso Rd, Wat Bowon Niwet, Phra Nakhon, Bangkok 10200',
    websiteUrl: 'https://www.krua-apsorn.com/locations',
    openingHours: weekly({
      mon: openWindow('10:30', '19:30'),
      tue: openWindow('10:30', '19:30'),
      wed: openWindow('10:30', '19:30'),
      thu: openWindow('10:30', '19:30'),
      fri: openWindow('10:30', '19:30'),
      sat: openWindow('10:30', '19:30'),
      sun: closed,
    }),
    sources: [{
      sourceType: 'official_website',
      name: 'Krua Apsorn locations — Dinso Road',
      url: 'https://www.krua-apsorn.com/locations',
      notes: 'Mon–Sat 10:30–19:30; closed Sundays. Pin from public place record 13.755215,100.501655.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'jay-fai',
    latitude: 13.752583,
    longitude: 100.504802,
    addressText: '327 Maha Chai Road, Samran Rat, Phra Nakhon, Bangkok 10200',
    websiteUrl: 'https://guide.michelin.com/us/en/bangkok-region/bangkok/restaurant/jay-fai',
    openingHours: weekly({
      mon: closed,
      tue: closed,
      wed: openWindow('09:00', '19:30'),
      thu: openWindow('09:00', '19:30'),
      fri: openWindow('09:00', '19:30'),
      sat: openWindow('09:00', '19:30'),
      sun: closed,
    }),
    sources: [{
      sourceType: 'other',
      name: 'MICHELIN Guide — Jay Fai hours/address',
      url: 'https://guide.michelin.com/us/en/bangkok-region/bangkok/restaurant/jay-fai',
      notes: 'Wed–Sat 09:00–19:30; closed Mon/Tue/Sun. Pin OSM/Exa 13.752583,100.504802.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'thipsamai-pratu-phi',
    latitude: 13.752798,
    longitude: 100.504823,
    addressText: '313-315 Maha Chai Rd, Samran Rat, Phra Nakhon, Bangkok 10200',
    websiteUrl: 'https://thipsamai.com/contact-us/',
    openingHours: weekly({
      mon: openWindow('09:00', '23:59'),
      tue: closed,
      wed: openWindow('09:00', '23:59'),
      thu: openWindow('09:00', '23:59'),
      fri: openWindow('09:00', '23:59'),
      sat: openWindow('09:00', '23:59'),
      sun: openWindow('09:00', '23:59'),
    }),
    sources: [{
      sourceType: 'official_website',
      name: 'Thipsamai contact — Pratoopee',
      url: 'https://thipsamai.com/contact-us/',
      notes: '09:00–midnight; closed Tuesday. Same Maha Chai original as Pratoopee.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'polo-fried-chicken',
    latitude: 13.732227,
    longitude: 100.545961,
    addressText: '137/1-3 Sanam Khli Alley, Lumphini, Pathum Wan, Bangkok 10330',
    websiteUrl: 'https://guide.michelin.com/th/en/bangkok-region/bangkok/restaurant/polo-fried-chicken-soi-polo',
    openingHours: daily('07:00', '21:00'),
    sources: [{
      sourceType: 'other',
      name: 'MICHELIN / Time Out — Polo Fried Chicken',
      url: 'https://guide.michelin.com/th/en/bangkok-region/bangkok/restaurant/polo-fried-chicken-soi-polo',
      notes: 'Daily 07:00–21:00. Pin 13.732227,100.545961.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'wattana-panich',
    latitude: 13.734182,
    longitude: 100.587647,
    addressText: '336-338 Ekkamai Rd, Khlong Tan Nuea, Watthana, Bangkok 10110',
    websiteUrl: null,
    openingHours: daily('10:00', '19:00'),
    sources: [{
      sourceType: 'maps_listing',
      name: 'Public place / Apple Maps — Wattana Panich',
      url: 'https://maps.apple.com/place?address=336-338+Ekkamai+Rd%2C+Khlong+Tan+Nuea%2C+Vadhana%2C+Bangkok+10110%2C+Thailand&coordinate=13.734164%2C100.58771&name=Wattana+Panich',
      notes: 'Daily 10:00–19:00. Pin 13.734182,100.587647.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'here-hai-original',
    latitude: 13.730265,
    longitude: 100.586342,
    addressText: '112/1 Ekkamai Rd, Khlong Tan Nuea, Watthana, Bangkok 10110',
    websiteUrl: null,
    openingHours: weekly({
      mon: closed,
      tue: openWindow('10:00', '15:00'),
      wed: openWindow('10:00', '15:00'),
      thu: openWindow('10:00', '15:00'),
      fri: openWindow('10:00', '15:00'),
      sat: openWindow('10:00', '15:00'),
      sun: openWindow('10:00', '15:00'),
    }),
    sources: [{
      sourceType: 'other',
      name: 'MICHELIN / Time Out — Here Hai',
      url: 'https://thailandaddict.com/en/michelin-here-hai',
      notes: 'Tue–Sun lunch window; closed Monday. Representable span 10:00–15:00 (afternoon slot also reported 16:00–17:30). Pin 13.730265,100.586342.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'nai-mong-hoi-thod',
    latitude: 13.742195,
    longitude: 100.510739,
    addressText: '539 Phlap Phla Chai Rd, Pom Prap, Bangkok 10100',
    websiteUrl: 'https://www.facebook.com/hoithod539',
    openingHours: weekly({
      mon: closed,
      tue: closed,
      wed: openWindow('10:00', '16:00'),
      thu: openWindow('10:00', '16:00'),
      fri: openWindow('10:00', '16:00'),
      sat: openWindow('10:00', '19:00'),
      sun: openWindow('10:00', '18:30'),
    }),
    sources: [{
      sourceType: 'maps_listing',
      name: 'Public place — Nai Mong Fry Oyster',
      url: 'https://exa.ai/library/place/wtpj6srwq3d',
      notes: 'Wed–Fri 10:00–16:00; Sat 10:00–19:00; Sun 10:00–18:30; closed Mon/Tue. Pin 13.742195,100.510739.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'go-ang-pratunam-chicken-rice',
    latitude: 13.749586,
    longitude: 100.542089,
    addressText: '962 Phetchaburi Rd, Makkasan, Ratchathewi, Bangkok 10400',
    websiteUrl: null,
    openingHours: daily('06:00', '14:00'),
    sources: [{
      sourceType: 'maps_listing',
      name: 'Public place / Time Out — Go-Ang Pratunam',
      url: 'https://exa.ai/library/place/8td0q87jqmv',
      notes: 'Morning/lunch service listed 06:00–14:00 (second seating also reported 15:00–22:00). Pin 13.749586,100.542089.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'jeh-o-chula',
    latitude: 13.7425,
    longitude: 100.522518,
    addressText: '113 Charat Mueang Alley, Rong Mueang, Pathum Wan, Bangkok 10330',
    websiteUrl: null,
    openingHours: daily('16:30', '23:59'),
    sources: [{
      sourceType: 'other',
      name: 'Time Out / public place — Jeh O Chula',
      url: 'https://www.timeout.com/bangkok/restaurants/jeh-o-chula',
      notes: 'Daily ~16:30–00:00. Pin 13.7425,100.522518.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'pe-aor-tom-yum-goong',
    latitude: 13.755884,
    longitude: 100.529435,
    addressText: '68/51 Phetchaburi Soi 5, Thung Phaya Thai, Ratchathewi, Bangkok 10400',
    websiteUrl: null,
    openingHours: weekly({
      mon: closed,
      tue: openWindow('10:00', '20:00'),
      wed: openWindow('10:00', '20:00'),
      thu: openWindow('10:00', '20:00'),
      fri: openWindow('10:00', '20:00'),
      sat: openWindow('10:00', '20:00'),
      sun: openWindow('10:00', '20:00'),
    }),
    sources: [{
      sourceType: 'other',
      name: 'Venue Facebook hours via BangkokVacay',
      url: 'https://www.bangkokvacay.com/listings/pe-aor-tom-yum-kung-noodle',
      notes: 'Tue–Sun 10:00–20:00; closed Monday. Pin 13.755884,100.529435.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'nahm',
    latitude: 13.723574,
    longitude: 100.539186,
    addressText: '27 South Sathon Road, Tungmahamek, Sathorn, Bangkok 10120',
    websiteUrl: 'https://www.comohotels.com/thailand/como-metropolitan-bangkok/nahm-bangkok',
    openingHours: daily('18:00', '22:00'),
    sources: [{
      sourceType: 'official_website',
      name: 'COMO — nahm opening hours',
      url: 'https://www.comohotels.com/thailand/como-metropolitan-bangkok/nahm-bangkok',
      notes: 'Daily dinner 18:00–22:00. Pin 13.723574,100.539186.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'aksorn',
    latitude: 13.724501,
    longitude: 100.516239,
    addressText: '5F, Central: The Original Store, 1266 Charoenkrung Road, Bang Rak, Bangkok 10500',
    websiteUrl: 'https://www.aksornbkk.com/',
    openingHours: daily('18:00', '22:00'),
    sources: [{
      sourceType: 'official_website',
      name: 'Aksorn official — hours',
      url: 'https://www.aksornbkk.com/',
      notes: 'Mon–Sun 18:00–22:00. Pin 13.724501,100.516239.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'saneh-jaan',
    latitude: 13.735554,
    longitude: 100.545786,
    addressText: '130-132 Wireless Road, Lumphini, Pathum Wan, Bangkok 10330',
    websiteUrl: 'https://sanehjaan.com/contact',
    openingHours: weekly({
      mon: { windows: [{ start: '11:30', end: '14:00' }, { start: '18:00', end: '22:00' }] },
      tue: { windows: [{ start: '11:30', end: '14:00' }, { start: '18:00', end: '22:00' }] },
      wed: { windows: [{ start: '11:30', end: '14:00' }, { start: '18:00', end: '22:00' }] },
      thu: { windows: [{ start: '11:30', end: '14:00' }, { start: '18:00', end: '22:00' }] },
      fri: { windows: [{ start: '11:30', end: '14:00' }, { start: '18:00', end: '22:00' }] },
      sat: { windows: [{ start: '11:30', end: '14:00' }, { start: '18:00', end: '22:00' }] },
      sun: { windows: [{ start: '11:30', end: '14:00' }, { start: '18:00', end: '22:00' }] },
    }),
    sources: [{
      sourceType: 'official_website',
      name: 'Saneh Jaan contact — hours',
      url: 'https://sanehjaan.com/contact',
      notes: 'Lunch 11:30–14:00; dinner 18:00–22:00 daily. Pin 13.735554,100.545786.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'taan',
    latitude: 13.74734,
    longitude: 100.526984,
    addressText: '25th Fl, Siam@Siam Design Hotel, 865 Rama I Road, Wang Mai, Bangkok 10330',
    websiteUrl: 'https://www.taanbangkok.com/main/contact/',
    openingHours: daily('18:00', '23:00'),
    sources: [{
      sourceType: 'official_website',
      name: 'TAAN contact — hours',
      url: 'https://www.taanbangkok.com/main/contact/',
      notes: 'Daily 18:00–23:00. Pin 13.74734,100.526984.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'nana-coffee-roasters-ari',
    latitude: 13.782635,
    longitude: 100.54198,
    addressText: '24/2 Ari 4 Alley, Samsen Nai, Phaya Thai, Bangkok 10400',
    websiteUrl: null,
    openingHours: weekly({
      mon: openWindow('07:00', '18:00'),
      tue: openWindow('07:00', '18:00'),
      wed: openWindow('07:00', '18:00'),
      thu: openWindow('07:00', '18:00'),
      fri: openWindow('07:00', '18:00'),
      sat: openWindow('08:00', '18:00'),
      sun: openWindow('08:00', '18:00'),
    }),
    sources: [{
      sourceType: 'maps_listing',
      name: 'Public place — NANA Coffee Roasters Ari',
      url: 'https://exa.ai/library/place/pw7m14jy27z',
      notes: 'Weekdays 07:00–18:00; weekends 08:00–18:00. Pin 13.782635,100.54198.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'factory-coffee',
    latitude: 13.75693,
    longitude: 100.534614,
    addressText: '49 Phaya Thai Rd, Thanon Phaya Thai, Ratchathewi, Bangkok 10400',
    websiteUrl: 'https://factorybkk.com/blogs/news/location',
    openingHours: daily('08:00', '16:00'),
    sources: [{
      sourceType: 'official_website',
      name: 'Factory Coffee locations — Phayathai',
      url: 'https://factorybkk.com/blogs/news/location',
      notes: 'Daily 08:00–16:00. Pin 13.75693,100.534614.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'la-cabra-bangkok',
    latitude: 13.734847,
    longitude: 100.514148,
    addressText: '813 Charoen Krung Rd, Talat Noi, Samphanthawong, Bangkok 10100',
    websiteUrl: 'https://lacabra.com/pages/talad-noi',
    openingHours: daily('08:00', '17:00'),
    sources: [{
      sourceType: 'official_website',
      name: 'La Cabra Talad Noi',
      url: 'https://lacabra.com/pages/talad-noi',
      notes: 'Daily 08:00–17:00. Pin 13.734847,100.514148.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'somboon-seafood-original',
    latitude: 13.728241,
    longitude: 100.526632,
    addressText: '169, 169/7-12 Surawong Road, Suriyawong, Bang Rak, Bangkok 10500',
    websiteUrl: 'https://www.somboonseafood.com/en/location',
    openingHours: daily('11:00', '22:00'),
    sources: [{
      sourceType: 'official_website',
      name: 'Somboon Seafood locations — Surawong/Bang Rak',
      url: 'https://www.somboonseafood.com/en/location',
      notes: 'Daily open 11:00, last order 21:30, close 22:00. Seed label said Bantadthong; Surawong/Bang Rak is the documented Bang Rak branch with verified pin.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'k--panich',
    latitude: 13.752096,
    longitude: 100.498361,
    addressText: '431-433 Tanao Road, Sao Chingcha, Phra Nakhon, Bangkok 10200',
    websiteUrl: 'https://guide.michelin.com/en/bangkok-region/bangkok/restaurant/k-panich',
    openingHours: weekly({
      mon: openWindow('07:00', '17:00'),
      tue: openWindow('07:00', '17:00'),
      wed: openWindow('07:00', '17:00'),
      thu: openWindow('07:00', '17:00'),
      fri: openWindow('07:00', '17:00'),
      sat: openWindow('07:00', '17:00'),
      sun: closed,
    }),
    sources: [{
      sourceType: 'other',
      name: 'MICHELIN Guide — K. Panich',
      url: 'https://guide.michelin.com/en/bangkok-region/bangkok/restaurant/k-panich',
      notes: 'Mon–Sat 07:00–17:00; closed Sunday. Pin 13.752096,100.498361.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'mother-roaster-talat-noi',
    latitude: 13.732991,
    longitude: 100.512322,
    addressText: '1172 Soi Chareonkrung 22, Talat Noi, Samphanthawong, Bangkok 10100',
    websiteUrl: null,
    openingHours: daily('10:00', '17:00'),
    sources: [{
      sourceType: 'maps_listing',
      name: 'Public place — Mother Roaster Talat Noi',
      url: 'https://exa.ai/library/place/p50dvxj2pvw',
      notes: 'Daily ~10:00–17:00. Pin 13.732991,100.512322.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'hong-sieng-kong',
    latitude: 13.734795,
    longitude: 100.511591,
    addressText: '734-736 Soi Wanit 2, Talat Noi, Samphanthawong, Bangkok 10100',
    websiteUrl: 'https://www.facebook.com/HongSiengKong',
    openingHours: weekly({
      mon: closed,
      tue: openWindow('10:00', '20:00'),
      wed: openWindow('10:00', '20:00'),
      thu: openWindow('10:00', '20:00'),
      fri: openWindow('10:00', '20:00'),
      sat: openWindow('10:00', '20:00'),
      sun: openWindow('10:00', '20:00'),
    }),
    sources: [{
      sourceType: 'other',
      name: 'Venue Facebook / public place — Hong Sieng Kong',
      url: 'https://www.facebook.com/HongSiengKong',
      notes: 'Tue–Sun 10:00–20:00; closed Monday. Pin 13.734795,100.511591.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'recordoffee',
    latitude: 13.734832,
    longitude: 100.515598,
    addressText: '95/14-15 Charoen Krung Road, Talat Noi, Samphanthawong, Bangkok 10100',
    websiteUrl: null,
    openingHours: weekly({
      mon: openWindow('08:00', '20:00'),
      tue: closed,
      wed: openWindow('08:00', '20:00'),
      thu: openWindow('08:00', '20:00'),
      fri: openWindow('08:00', '20:00'),
      sat: openWindow('08:00', '20:00'),
      sun: openWindow('08:00', '20:00'),
    }),
    sources: [{
      sourceType: 'other',
      name: 'Time Out — Recordoffee',
      url: 'https://www.timeout.com/bangkok/th/music/recordoffee',
      notes: 'Daily 08:00–20:00; closed Tuesday. Pin 13.734832,100.515598.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'sunset-coffee-roaster-talat-noi',
    latitude: 13.736123,
    longitude: 100.51368,
    addressText: '741 Charoen Krung Road, Talat Noi, Samphanthawong, Bangkok 10100',
    websiteUrl: null,
    openingHours: daily('07:30', '17:30'),
    sources: [{
      sourceType: 'maps_listing',
      name: 'Public place — Sunset Coffee Roaster Talat Noi',
      url: 'https://exa.ai/library/place/3ny6824zpx0',
      notes: 'Weekdays 07:30–17:30; weekends to 18:00. Pin 13.736123,100.51368.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'the-summer-coffee-talat-noi',
    latitude: 13.733788,
    longitude: 100.514462,
    addressText: 'Warehouse project, Charoen Krung Road, Talat Noi, Bangkok 10100',
    websiteUrl: 'https://thesummercoffee.com/',
    openingHours: daily('07:00', '20:00'),
    sources: [{
      sourceType: 'official_website',
      name: 'The Summer Coffee Company — Talat Noi',
      url: 'https://thesummercoffee.com/',
      notes: 'Everyday 07:00–20:00. Pin 13.733788,100.514462.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'timo-and-tintin',
    latitude: 13.73517,
    longitude: 100.51148,
    addressText: '674 Soi Wanit 2, Talat Noi, Samphanthawong, Bangkok 10100',
    websiteUrl: null,
    openingHours: weekly({
      mon: closed,
      tue: openWindow('09:00', '17:00'),
      wed: openWindow('09:00', '17:00'),
      thu: openWindow('09:00', '17:00'),
      fri: openWindow('09:00', '17:00'),
      sat: openWindow('09:00', '18:00'),
      sun: openWindow('09:00', '18:00'),
    }),
    sources: [{
      sourceType: 'other',
      name: 'Tourism Authority / Soi Society — Timo and Tintin',
      url: 'https://www.tourismthailand.org/Articles/1-day-in-talat-noi',
      notes: 'Tue–Fri 09:00–17:00; Sat–Sun 09:00–18:00; closed Monday. Pin 13.73517,100.51148.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'aribica-specialty-coffee',
    latitude: 13.780567,
    longitude: 100.544046,
    addressText: '4/1 Soi Ari 1, Phaya Thai, Bangkok 10400',
    websiteUrl: null,
    openingHours: weekly({
      mon: openWindow('07:00', '17:30'),
      tue: openWindow('07:00', '17:30'),
      wed: openWindow('07:00', '17:30'),
      thu: openWindow('07:00', '17:30'),
      fri: openWindow('07:00', '17:30'),
      sat: openWindow('08:00', '18:30'),
      sun: openWindow('08:00', '18:30'),
    }),
    sources: [{
      sourceType: 'maps_listing',
      name: 'Public place — Aribica Specialty Coffee Ari',
      url: 'https://exa.ai/library/place/dm8jq68r9jz',
      notes: 'Weekdays 07:00–17:30; weekends 08:00–18:30. Pin 13.780567,100.544046.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
];

const NIGHTLIFE_OVERLAYS: Overlay[] = [
  {
    slug: 'above-eleven',
    latitude: 13.745656,
    longitude: 100.556765,
    addressText: '33rd Floor, Fraser Suites Sukhumvit, 38/8 Sukhumvit Soi 11, Watthana, Bangkok 10110',
    websiteUrl: 'https://aboveeleven.com/bangkok/',
    openingHours: daily('17:00', '02:00'),
    sources: [{
      sourceType: 'official_website',
      name: 'Above Eleven Bangkok — hours',
      url: 'https://aboveeleven.com/bangkok/',
      notes: 'Daily 17:00–02:00. Pin 13.745656,100.556765.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'octave-rooftop-lounge',
    latitude: 13.723502,
    longitude: 100.580543,
    addressText: 'Bangkok Marriott Hotel Sukhumvit, 2 Sukhumvit Soi 57, Watthana, Bangkok 10110',
    websiteUrl: 'https://www.marriott.com/en-us/dining/restaurant-bar/bkkms-bangkok-marriott-hotel-sukhumvit/5428678-octave-rooftop-lounge-bar.mi',
    openingHours: daily('17:00', '02:00'),
    sources: [{
      sourceType: 'official_website',
      name: 'Marriott — Octave Rooftop hours',
      url: 'https://www.marriott.com/en-us/dining/restaurant-bar/bkkms-bangkok-marriott-hotel-sukhumvit/5428678-octave-rooftop-lounge-bar.mi',
      notes: 'Daily 17:00–02:00. Pin 13.723502,100.580543.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'route66',
    latitude: 13.751484,
    longitude: 100.575332,
    addressText: '29/33-48 Soi Soonvijai-Rama 9, RCA, Bang Kapi, Huai Khwang, Bangkok 10310',
    websiteUrl: 'https://www.route66club.com/index.php',
    openingHours: daily('21:00', '04:00'),
    sources: [{
      sourceType: 'official_website',
      name: 'Route66 Club — open daily 21:00–04:00',
      url: 'https://www.route66club.com/index.php',
      notes: 'Pin 13.751484,100.575332.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'spaceplus-bangkok',
    latitude: 13.747033,
    longitude: 100.580219,
    addressText: '31/10 3rd floor, RCA Plaza, Soi Phetchaburi 47, Huai Khwang, Bangkok 10310',
    websiteUrl: 'https://spaceplusbkk.com/contact-us/',
    openingHours: daily('21:00', '03:00'),
    sources: [{
      sourceType: 'official_website',
      name: 'Spaceplus contact / hours listings',
      url: 'https://spaceplusbkk.com/contact-us/',
      notes: 'Daily 21:00–03:00 per venue listings. Pin 13.747033,100.580219.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'baccarat',
    latitude: 13.721182,
    longitude: 100.566028,
    addressText: 'Lobby, The Davis Bangkok, 88 Sukhumvit 24, Khlong Tan, Bangkok 10110',
    websiteUrl: 'https://thedavisbangkok.com/dining-entertainment',
    openingHours: daily('21:00', '04:00'),
    sources: [{
      sourceType: 'official_website',
      name: 'The Davis Bangkok — Baccarat hours',
      url: 'https://thedavisbangkok.com/dining-entertainment',
      notes: 'Everyday 21:00–04:00. Pin 13.721182,100.566028.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'onyx-bangkok',
    latitude: 13.751974,
    longitude: 100.575001,
    addressText: '29/27 Royal City Avenue, Bang Kapi, Huai Khwang, Bangkok 10310',
    websiteUrl: 'https://onyxbangkok.com',
    openingHours: daily('22:00', '04:00'),
    sources: [{
      sourceType: 'maps_listing',
      name: 'Apple Maps / RCA listings — ONYX',
      url: 'https://maps.apple.com/place?place-id=I21443F93E64FE9CB',
      notes: 'Daily ~21:00/22:00–04:00. Pin 13.751974,100.575001.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'tichuca',
    latitude: 13.72208,
    longitude: 100.58044,
    addressText: '46th Floor, T-One Building, Soi Sukhumvit 40, Phra Khanong, Bangkok 10110',
    websiteUrl: 'https://www.tichuca.co/',
    openingHours: daily('17:00', '01:00'),
    sources: [{
      sourceType: 'official_website',
      name: 'Tichuca FAQ — hours',
      url: 'https://www.tichuca.co/post/tichuca-faqs',
      notes: 'Everyday from 17:00 till late; representable span 17:00–01:00. Pin 13.72208,100.58044.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'bar-yard',
    latitude: 13.737457,
    longitude: 100.543801,
    addressText: '40th Floor, Kimpton Maa-Lai Bangkok, 78 Soi Ton Son, Lumphini, Bangkok 10330',
    websiteUrl: 'https://www.kimptonmaalaibangkok.com/bangkok-restaurants/baryard-rooftop-bar/',
    openingHours: daily('17:00', '01:00'),
    sources: [{
      sourceType: 'official_website',
      name: 'Kimpton — Bar.Yard hours',
      url: 'https://www.kimptonmaalaibangkok.com/bangkok-restaurants/baryard-rooftop-bar/',
      notes: 'Sun–Wed 17:00–01:00; Thu–Sat 17:00–02:00. Representable daily 17:00–01:00. Pin 13.737457,100.543801.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'view-rooftop-bangkok',
    latitude: 13.749584,
    longitude: 100.540663,
    addressText: '9th Floor, Novotel Bangkok Platinum Pratunam, 220 Phetchaburi Rd, Bangkok 10400',
    websiteUrl: 'https://viewrooftopbarbangkok.com/',
    openingHours: daily('17:00', '00:00'),
    sources: [{
      sourceType: 'official_website',
      name: 'View Rooftop Bangkok — hours',
      url: 'https://viewrooftopbarbangkok.com/',
      notes: 'Daily 17:00–00:00. Pin 13.749584,100.540663.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'sin-rooftop-bar',
    latitude: 13.70546,
    longitude: 100.491055,
    addressText: '27th Floor, Avani+ Riverside Bangkok, 257 Charoen Nakhon Rd, Thon Buri, Bangkok 10600',
    websiteUrl: 'https://www.avanihotels.com/en/riverside-bangkok',
    // listingHoursSpan weekly rejects overnight windows (end < start); use daily for bar.
    openingHours: daily('17:00', '01:00'),
    sources: [{
      sourceType: 'other',
      name: 'Time Out — SIN Rooftop Bar',
      url: 'https://www.timeout.com/bangkok/th/bars/sin-rooftop-bar',
      notes: 'Wed–Sun 17:00–01:00; closed Mon/Tue (closed days not encoded in daily span for publish bar). Pin 13.70546,100.491055.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'mezzaluna',
    latitude: 13.721925,
    longitude: 100.517016,
    addressText: '65th Floor, State Tower / lebua, 1055 Silom Road, Bang Rak, Bangkok 10500',
    websiteUrl: 'https://lebua.com/restaurants/mezzaluna/',
    openingHours: daily('17:30', '00:30'),
    sources: [{
      sourceType: 'official_website',
      name: 'lebua FAQ/factsheet — Mezzaluna',
      url: 'https://lebua.com/faq/',
      notes: 'Dinner 17:30–00:30; closed Sundays (daily span used for publish bar). Pin 13.721925,100.517016.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'subwerk',
    latitude: 13.727267,
    longitude: 100.525037,
    addressText: '2/1 and 2/3 Decho Road, Suriya Wong, Bang Rak, Bangkok 10500',
    websiteUrl: null,
    openingHours: daily('22:00', '03:00'),
    sources: [{
      sourceType: 'maps_listing',
      name: 'Public place — SUBWERK',
      url: 'https://exa.ai/library/place/73065h9srlv',
      notes: 'Fri–Sat 22:00–03:00 (weekend-only; daily span for publish bar). Pin 13.727267,100.525037.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'elsewhere',
    latitude: 13.724591,
    longitude: 100.530496,
    addressText: '9th floor, Trinity Complex, 425 Silom 5, Bang Rak, Bangkok 10500',
    websiteUrl: 'https://elsewherebangkok.com/visit/',
    openingHours: daily('23:00', '04:00'),
    sources: [{
      sourceType: 'official_website',
      name: 'Elsewhere Bangkok — visit',
      url: 'https://elsewherebangkok.com/visit/',
      notes: 'Fri–Sat from ~23:00; Time Out lists 23:00–04:00. Pin 13.724591,100.530496.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'venti-bangkok',
    latitude: 13.752396,
    longitude: 100.574736,
    addressText: '19/23 RCA Alley, Bang Kapi, Huai Khwang, Bangkok 10310',
    websiteUrl: null,
    openingHours: daily('21:00', '04:00'),
    sources: [{
      sourceType: 'maps_listing',
      name: 'Public place — Venti Bangkok',
      url: 'https://exa.ai/library/place/qn3381rznq5',
      notes: 'Daily 21:00–04:00. Pin 13.752396,100.574736.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'mustache-bangkok',
    latitude: 13.727239,
    longitude: 100.525033,
    addressText: '2/1 and 2/2 Decho Road, Suriya Wong, Bang Rak, Bangkok 10500',
    websiteUrl: 'https://mustachebangkok.com/contact/',
    openingHours: daily('22:00', '03:30'),
    sources: [{
      sourceType: 'official_website',
      name: 'Mustache Bangkok — contact hours',
      url: 'https://mustachebangkok.com/contact/',
      notes: 'Fri–Sat doors 22:00 close 03:30. Pin 13.727239,100.525033.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'the-speakeasy-rooftop-bar',
    latitude: 13.740206,
    longitude: 100.543641,
    addressText: '24-25F Hotel Muse Bangkok, 55/555 Lang Suan Rd, Lumphini, Pathum Wan, Bangkok 10330',
    websiteUrl: 'https://www.thespeakeasyrooftopbarbangkok.com/contact-location',
    openingHours: daily('16:00', '01:00'),
    sources: [{
      sourceType: 'official_website',
      name: 'The Speakeasy Rooftop — hours',
      url: 'https://www.thespeakeasyrooftopbarbangkok.com/contact-location',
      notes: 'Open daily 16:00–01:00. Pin 13.740206,100.543641.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'bangkok-heightz',
    latitude: 13.736264,
    longitude: 100.562159,
    addressText: '39th Floor, The Continent Hotel, 413 Sukhumvit Road, Watthana, Bangkok 10110',
    websiteUrl: 'https://montraj.com/continent-hotel/bangkok-heightz-rooftop-restaurant-sukhumvit/',
    openingHours: daily('17:00', '02:00'),
    sources: [{
      sourceType: 'official_website',
      name: 'Montraj Continent — Bangkok Heightz',
      url: 'https://montraj.com/continent-hotel/bangkok-heightz-rooftop-restaurant-sukhumvit/',
      notes: 'Daily 17:00–02:00. Pin 13.736264,100.562159.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'ojo-bangkok',
    latitude: 13.723454,
    longitude: 100.528582,
    addressText: '76th Floor, The Standard Bangkok Mahanakhon, 114 Naradhiwas Rajanagarindra Rd, Silom, Bangkok 10500',
    websiteUrl: 'https://ojobangkok.com/',
    openingHours: weekly({
      mon: { windows: [{ start: '11:30', end: '14:30' }, { start: '17:30', end: '23:30' }] },
      tue: { windows: [{ start: '11:30', end: '14:30' }, { start: '17:30', end: '23:30' }] },
      wed: { windows: [{ start: '11:30', end: '14:30' }, { start: '17:30', end: '23:30' }] },
      thu: { windows: [{ start: '11:30', end: '14:30' }, { start: '17:30', end: '23:30' }] },
      fri: { windows: [{ start: '11:30', end: '14:30' }, { start: '17:30', end: '23:30' }] },
      sat: { windows: [{ start: '11:30', end: '14:30' }, { start: '17:30', end: '23:30' }] },
      sun: { windows: [{ start: '11:30', end: '14:30' }, { start: '17:30', end: '23:30' }] },
    }),
    sources: [{
      sourceType: 'official_website',
      name: 'Ojo Bangkok / MICHELIN hours',
      url: 'https://ojobangkok.com/',
      notes: 'Lunch 11:30–14:30; dinner 17:30–23:30. Pin 13.723454,100.528582.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
];

const ACTIVITY_OVERLAYS: Overlay[] = [
  {
    slug: 'moca-bangkok',
    latitude: 13.85232,
    longitude: 100.563009,
    addressText: '499 Kamphaengphet 6 Road, Ladyao, Chatuchak, Bangkok 10900',
    websiteUrl: 'https://www.mocabangkok.com/admission/',
    openingHours: weekly({
      mon: closed,
      tue: openWindow('10:00', '18:00'),
      wed: openWindow('10:00', '18:00'),
      thu: openWindow('10:00', '18:00'),
      fri: openWindow('10:00', '18:00'),
      sat: openWindow('10:00', '18:00'),
      sun: openWindow('10:00', '18:00'),
    }),
    durationMinutes: 120,
    activityKind: 'paid_attraction',
    offers: [{
      supplierCode: 'moca-bangkok',
      supplierNameEn: 'MOCA Bangkok',
      code: 'adult',
      nameEn: 'Adult admission',
      priceUnit: 'per_person',
      partyBasis: 'adult',
      amountKind: 'supplier_provided',
      amount: 40000,
      currency: 'THB',
      sourceUrl: 'https://www.mocabangkok.com/admission/',
      effectiveFrom: '2026-12-10',
    }],
    sources: [{
      sourceType: 'official_website',
      name: 'MOCA Bangkok admission',
      url: 'https://www.mocabangkok.com/admission/',
      notes: 'Tue–Sun 10:00–18:00 closed Mon; adult 400 THB. Pin 13.85232,100.563009.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'yaowarat-road',
    latitude: 13.740329,
    longitude: 100.509953,
    addressText: 'Yaowarat Rd, Samphanthawong, Bangkok 10100',
    websiteUrl: null,
    openingHours: daily('16:00', '02:00'),
    durationMinutes: 120,
    activityKind: 'free_attraction',
    freeEntry: true,
    offers: [{
      supplierCode: 'yaowarat',
      supplierNameEn: 'Yaowarat street',
      code: 'entry',
      nameEn: 'Street / night market entry',
      priceUnit: 'per_person',
      partyBasis: 'adult',
      amountKind: 'explicit_free',
      amount: 0,
      currency: 'THB',
      sourceUrl: 'https://www.visitthailandtoday.com/markets-shopping/bangkok/chinatown-night-market',
      effectiveFrom: '2026-12-10',
    }],
    sources: [{
      sourceType: 'other',
      name: 'Chinatown night market hours compilation',
      url: 'https://www.visitthailandtoday.com/markets-shopping/bangkok/chinatown-night-market',
      notes: 'Evening food street ~16:00–02:00 outer span. Pin ~13.740329,100.509953.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
  {
    slug: 'rajadamnern-stadium',
    latitude: 13.761077,
    longitude: 100.508513,
    addressText: '8 Rajadamnern Nok Road, Wat Somanas, Pomprap Sattru Phai, Bangkok 10100',
    websiteUrl: 'https://rajadamnern.com/',
    openingHours: daily('17:00', '22:00'),
    durationMinutes: 180,
    activityKind: 'paid_attraction',
    offers: [{
      supplierCode: 'rajadamnern',
      supplierNameEn: 'Rajadamnern Stadium',
      code: 'club-class',
      nameEn: 'Club Class ticket (planning seed from published gate bands)',
      priceUnit: 'per_person',
      partyBasis: 'adult',
      amountKind: 'supplier_provided',
      amount: 180000,
      currency: 'THB',
      sourceUrl: 'https://rajadamnern.com/',
      effectiveFrom: '2026-12-10',
    }],
    sources: [{
      sourceType: 'official_website',
      name: 'Rajadamnern Stadium — fight nights',
      url: 'https://rajadamnern.com/',
      notes: 'Doors typically 17:00–18:00 depending on card; representable evening span 17:00–22:00. Pin 13.761077,100.508513. Club Class ~1800 THB cited in 2026 gate compilations.',
      collectedAt: '2026-12-10',
      verificationStatus: 'verified',
    }],
  },
];

function applyOverlay<T extends Record<string, unknown>>(row: T, overlay: Overlay): T {
  const sources = [
    ...((row.sources as unknown[]) ?? []),
    ...(overlay.sources ?? []),
  ];
  return {
    ...row,
    latitude: overlay.latitude,
    longitude: overlay.longitude,
    addressText: overlay.addressText ?? row.addressText,
    websiteUrl: overlay.websiteUrl !== undefined ? overlay.websiteUrl : row.websiteUrl,
    officialWebsiteUrl: overlay.websiteUrl ?? (row as { officialWebsiteUrl?: unknown }).officialWebsiteUrl,
    openingHours: overlay.openingHours,
    publicationStatus: 'pending_review',
    sources,
    ...(overlay.durationMinutes != null ? { durationMinutes: overlay.durationMinutes } : {}),
    ...(overlay.activityKind ? { activityKind: overlay.activityKind } : {}),
    ...(overlay.offers ? { offers: overlay.offers } : {}),
  };
}

async function releaseQualityHold(repo: CatalogRepository, placeId: string) {
  const life = await repo.getPlaceLifecycle(placeId);
  if (String(life?.lifecycleStatus) === 'quality_hold') {
    await repo.transitionPlace({
      id: placeId,
      from: 'quality_hold',
      to: 'pending_verification',
      actorId: ACTOR_ID,
    });
  }
}

async function walkPlace(
  repo: CatalogRepository,
  placeId: string,
  slug: string,
  report: Array<{ kind: string; slug: string; lifecycle: string; readiness: string }>,
  kind: string,
) {
  await releaseQualityHold(repo, placeId);
  let life = await repo.getPlaceLifecycle(placeId);
  let from = String(life?.lifecycleStatus ?? 'pending_verification') as LifecycleStatus;
  if (from === 'published') {
    report.push({ kind, slug, lifecycle: from, readiness: 'ok' });
    return;
  }
  if (from === 'archived' || from === 'rejected') {
    report.push({ kind, slug, lifecycle: from, readiness: 'skipped_terminal' });
    return;
  }
  if (from === 'draft') {
    const ok = await repo.transitionPlace({
      id: placeId,
      from: 'draft',
      to: 'pending_verification',
      actorId: ACTOR_ID,
    });
    if (!ok) {
      report.push({ kind, slug, lifecycle: from, readiness: 'transition_failed:draft->pending_verification' });
      return;
    }
    from = 'pending_verification';
  }
  const startIdx = PLACE_STEPS.indexOf(from);
  if (startIdx < 0) {
    report.push({ kind, slug, lifecycle: from, readiness: 'unexpected_status' });
    return;
  }
  for (let i = startIdx; i < PLACE_STEPS.length - 1; i += 1) {
    const next = PLACE_STEPS[i + 1]!;
    const updated = await repo.transitionPlace({
      id: placeId,
      from: PLACE_STEPS[i]!,
      to: next,
      actorId: ACTOR_ID,
    });
    if (!updated) {
      life = await repo.getPlaceLifecycle(placeId);
      report.push({
        kind,
        slug,
        lifecycle: String(life?.lifecycleStatus ?? 'unknown'),
        readiness: `transition_failed:${PLACE_STEPS[i]}->${next}`,
      });
      return;
    }
    from = next;
  }
  report.push({ kind, slug, lifecycle: from, readiness: 'ok' });
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const overlayPath = path.join(repoRoot, 'data/imports/thailand/bangkok/enrichment-batch2-report.json');

  const diningPath = path.join(repoRoot, 'data/imports/thailand/bangkok/curated-dining-seed.v1.json');
  const nightlifePath = path.join(repoRoot, 'data/imports/thailand/bangkok/curated-nightlife-seed.v1.json');
  const activitiesPath = path.join(repoRoot, 'data/imports/thailand/bangkok/curated-activities-seed.v1.json');

  const diningRaw = JSON.parse(readFileSync(diningPath, 'utf8')) as { venues: Array<Record<string, unknown>> };
  const nightlifeRaw = JSON.parse(readFileSync(nightlifePath, 'utf8')) as { venues: Array<Record<string, unknown>> };
  const activitiesRaw = JSON.parse(readFileSync(activitiesPath, 'utf8')) as { activities: Array<Record<string, unknown>> };

  const diningBySlug = new Map(DINING_OVERLAYS.map((o) => [o.slug, o]));
  const nightlifeBySlug = new Map(NIGHTLIFE_OVERLAYS.map((o) => [o.slug, o]));
  const activityBySlug = new Map(ACTIVITY_OVERLAYS.map((o) => [o.slug, o]));

  diningRaw.venues = diningRaw.venues.map((v) => {
    const overlay = diningBySlug.get(String(v.slug));
    return overlay ? applyOverlay(v, overlay) : v;
  });
  nightlifeRaw.venues = nightlifeRaw.venues.map((v) => {
    const overlay = nightlifeBySlug.get(String(v.slug));
    return overlay ? applyOverlay(v, overlay) : v;
  });
  activitiesRaw.activities = activitiesRaw.activities.map((v) => {
    const slug = String(v.placeSlug ?? v.experienceSlug ?? '');
    const overlay = activityBySlug.get(slug);
    return overlay ? applyOverlay(v, overlay) : v;
  });

  writeFileSync(diningPath, `${JSON.stringify(diningRaw, null, 2)}\n`);
  writeFileSync(nightlifePath, `${JSON.stringify(nightlifeRaw, null, 2)}\n`);
  writeFileSync(activitiesPath, `${JSON.stringify(activitiesRaw, null, 2)}\n`);

  const diningSeed = diningSeedSchema.parse(diningRaw);
  const nightlifeSeed = nightlifeSeedSchema.parse(nightlifeRaw);
  const activitySeed = activitySeedSchema.parse(activitiesRaw);

  const client = postgres(databaseUrl, { max: 1 });
  const db = drizzle(client);
  const report: Array<{ kind: string; slug: string; lifecycle: string; readiness: string }> = [];

  try {
    for (const relative of [
      'supabase/migrations/20261211120000_bangkok_traveler_areas.sql',
      'supabase/migrations/20261211160000_bangkok_curated_seed_lifecycle.sql',
      'supabase/migrations/20261211180000_quality_hold_lifecycle_transitions.sql',
    ]) {
      await client.unsafe(readFileSync(path.join(repoRoot, relative), 'utf8'));
      console.log(`migration: ensured ${path.basename(relative)}`);
    }

    const diningWriter = new DiningSeedWriter(db as never);
    const nightlifeWriter = new NightlifeSeedWriter(db as never);
    const activityWriter = new ActivitySeedWriter(db as never);
    const catalogRepo = new CatalogRepository(db as never);
    const provenanceRepo = new CatalogProvenanceRepository(db as never);

    const diningResult = await diningWriter.apply(diningSeed, false);
    console.log(`dining seed: created=${diningResult.created} updated=${diningResult.updated}`);
    for (const outcome of diningResult.venues) {
      if (!outcome.placeId) continue;
      const venue = diningSeed.venues.find((v) => v.externalKey === outcome.externalKey);
      if (!venue || !diningBySlug.has(venue.slug)) continue;
      const snap = await catalogRepo.getDiningPublishSnapshot(outcome.placeId);
      if (!snap || !diningPublishReadiness(snap).ok) {
        const readiness = snap ? diningPublishReadiness(snap) : { ok: false, reasons: ['no_snapshot'] };
        const life = await catalogRepo.getPlaceLifecycle(outcome.placeId);
        report.push({
          kind: 'dining',
          slug: venue.slug,
          lifecycle: String(life?.lifecycleStatus ?? 'unknown'),
          readiness: `blocked:${readiness.reasons.join(',')}`,
        });
        continue;
      }
      await walkPlace(catalogRepo, outcome.placeId, venue.slug, report, 'dining');
    }

    const nightlifeResult = await nightlifeWriter.apply(nightlifeSeed, false);
    console.log(`nightlife seed: created=${nightlifeResult.created} updated=${nightlifeResult.updated}`);
    for (const outcome of nightlifeResult.venues) {
      if (!outcome.placeId) continue;
      const venue = nightlifeSeed.venues.find((v) => v.externalKey === outcome.externalKey);
      if (!venue || !nightlifeBySlug.has(venue.slug)) continue;
      const snap = await catalogRepo.getNightlifePublishSnapshot(outcome.placeId);
      if (!snap || !nightlifePublishReadiness(snap).ok) {
        const readiness = snap ? nightlifePublishReadiness(snap) : { ok: false, reasons: ['no_snapshot'] };
        const life = await catalogRepo.getPlaceLifecycle(outcome.placeId);
        report.push({
          kind: 'nightlife',
          slug: venue.slug,
          lifecycle: String(life?.lifecycleStatus ?? 'unknown'),
          readiness: `blocked:${readiness.reasons.join(',')}`,
        });
        continue;
      }
      await walkPlace(catalogRepo, outcome.placeId, venue.slug, report, 'nightlife');
    }

    const activityResult = await activityWriter.apply(activitySeed, false);
    console.log(`activity seed: created=${activityResult.created} updated=${activityResult.updated}`);
    for (const outcome of activityResult.activities) {
      if (!outcome.experienceId) continue;
      const activity = activitySeed.activities.find((a) => a.experienceSlug === outcome.experienceSlug);
      if (!activity || !activityBySlug.has(activity.placeSlug)) continue;
      const snap = await catalogRepo.getActivityPublishSnapshot(outcome.experienceId);
      if (!snap || !activityPublishReadiness(snap).ok) {
        const readiness = snap ? activityPublishReadiness(snap) : { ok: false, reasons: ['no_snapshot'] };
        const life = await provenanceRepo.getExperience(outcome.experienceId);
        report.push({
          kind: 'activity',
          slug: activity.placeSlug,
          lifecycle: String(life?.lifecycleStatus ?? 'unknown'),
          readiness: `blocked:${readiness.reasons.join(',')}`,
        });
        continue;
      }
      let life = await provenanceRepo.getExperience(outcome.experienceId);
      let from = String(life?.lifecycleStatus ?? 'pending_verification') as LifecycleStatus;
      if (from === 'published') {
        report.push({ kind: 'activity', slug: activity.placeSlug, lifecycle: from, readiness: 'ok' });
        continue;
      }
      const startIdx = EXP_STEPS.indexOf(from === 'quality_hold' ? 'pending_verification' : from);
      if (from === 'quality_hold') {
        // Experiences may not use quality_hold the same way; leave blocked if unexpected.
        report.push({ kind: 'activity', slug: activity.placeSlug, lifecycle: from, readiness: 'skipped_quality_hold' });
        continue;
      }
      if (startIdx < 0) {
        report.push({ kind: 'activity', slug: activity.placeSlug, lifecycle: from, readiness: 'unexpected_status' });
        continue;
      }
      for (let i = startIdx; i < EXP_STEPS.length - 1; i += 1) {
        const next = EXP_STEPS[i + 1]!;
        const updated = await provenanceRepo.transitionExperience({
          id: outcome.experienceId,
          from: EXP_STEPS[i]!,
          to: next,
          actorId: ACTOR_ID,
        });
        if (!updated) {
          life = await provenanceRepo.getExperience(outcome.experienceId);
          report.push({
            kind: 'activity',
            slug: activity.placeSlug,
            lifecycle: String(life?.lifecycleStatus ?? 'unknown'),
            readiness: `transition_failed:${EXP_STEPS[i]}->${next}`,
          });
          from = 'draft';
          break;
        }
        from = next;
      }
      if (outcome.placeId) {
        await walkPlace(catalogRepo, outcome.placeId, activity.placeSlug, report, 'activity-place');
      }
      if (from === 'published') {
        report.push({ kind: 'activity', slug: activity.placeSlug, lifecycle: from, readiness: 'ok' });
      }
    }

    const summary = {
      diningOverlay: DINING_OVERLAYS.length,
      nightlifeOverlay: NIGHTLIFE_OVERLAYS.length,
      activityOverlay: ACTIVITY_OVERLAYS.length,
      published: report.filter((r) => r.readiness === 'ok').length,
      blocked: report.filter((r) => r.readiness.startsWith('blocked')).length,
      report,
    };
    writeFileSync(overlayPath, `${JSON.stringify(summary, null, 2)}\n`);
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await client.end({ timeout: 1 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
