import { z } from 'zod';
import { assertCalendarDate } from './normalize';
import { AppException } from '../../../common/errors/app.exception';
import { addDays } from './thailand-combo';

export const thailandCities = ['bangkok', 'krabi', 'phuket'] as const;
type City = typeof thailandCities[number];
const paidActivityIds = ['emerald-pool', 'bangkok-museum', 'museum-siam', 'phuket-thai-hua',
  'phuket-james-bond', 'phuket-phi-phi', 'bangkok-grand-palace', 'bangkok-muay-thai'] as const;
const paidActivityId = z.enum(paidActivityIds);

export const thailandExpansionRequest = z.object({
  checkIn: z.string().superRefine((value, ctx) => {
    try { assertCalendarDate(value, 'checkIn'); }
    catch { ctx.addIssue({ code: 'custom', message: 'Choose a valid check-in date' }); }
  }),
  adults: z.number().int().min(1).max(12),
  segments: z.array(z.object({
    city: z.enum(thailandCities), nights: z.number().int().min(1).max(14),
    zone: z.string().trim().min(1).max(100).optional(),
    arrivalAirport: z.string().regex(/^[A-Z]{3}$/).optional(),
    departureAirport: z.string().regex(/^[A-Z]{3}$/).optional(),
  }).strict()).min(1).max(3),
  boat: z.object({
    status: z.enum(['unknown', 'available', 'unavailable']),
    includesPickup: z.boolean().optional(), includesDropoff: z.boolean().optional(),
  }).strict().optional(),
  mockPricing: z.object({
    upgrade: z.boolean(), includeActivity: z.boolean(),
    activityId: z.enum(['emerald-pool', 'bangkok-museum']).optional(),
    activitySelections: z.object({
      bangkok: paidActivityId.nullable().optional(),
      krabi: paidActivityId.nullable().optional(),
      phuket: paidActivityId.nullable().optional(),
    }).strict().optional(),
    rankedActivities: z.boolean().optional(),
    selectedActivityIds: z.array(paidActivityId).max(10).refine((ids) => new Set(ids).size === ids.length).optional(),
    phuketHotel: z.enum(['marina-phuket', 'peranakan-boutique']).optional(),
    acceptHotelUpgrade: z.boolean().optional(),
    budgetEgp: z.number().int().positive().max(10_000_000).optional(),
  }).strict().optional(),
  reviewedTotalMinor: z.number().int().positive().max(1_000_000_000).optional(),
  liveQuoteId: z.string().uuid().optional(),
  itinerary: z.object({
    interests: z.array(z.enum(['culture', 'adventure', 'food', 'nature', 'nightlife'])).max(5),
    pace: z.enum(['relaxed', 'balanced', 'packed']),
    gateAttractionIds: z.array(z.string().regex(/^[a-z0-9-]{1,100}$/)).max(14)
      .refine((ids) => new Set(ids).size === ids.length).optional(),
    selection: z.record(z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.string().regex(/^[a-f0-9]{16}$/))
      .refine((rows) => Object.keys(rows).length <= 15).optional(),
  }).strict().optional(),
}).strict();

export type ThailandExpansionRequest = z.infer<typeof thailandExpansionRequest>;

const phuketHotels = {
  'marina-phuket': { name: 'The Marina Phuket Hotel', zone: 'patong', roomMinor: 410_000, airportMinor: 115_000 },
  'peranakan-boutique': { name: 'Peranakan Boutique Hotel', zone: 'phuket-town', roomMinor: 320_000, airportMinor: 125_000 },
} as const;

export const THAILAND_EXPANSION_DEMO_KIND = 'thailand_expansion_demo_v1';

export type TransferEstimate = {
  airport: string;
  city: City;
  zone: string;
  aliases: string[];
  oneWayMinor: number;
  currency: 'THB';
  passengerCapacityReference: number | null;
  unit: string;
  status: string;
};

const airports = { bangkok: ['BKK', 'DMK'], krabi: ['KBV'], phuket: ['HKT'] };
const normalizeZone = (zone: string) => zone.trim().toLowerCase().replace(/[\s_]+/g, '-');

export function previewThailandExpansion(args: {
  checkIn: string;
  adults: number;
  segments: Array<{ city: City; nights: number; zone?: string; arrivalAirport?: string; departureAirport?: string }>;
  boat?: { status: 'unknown' | 'available' | 'unavailable'; includesPickup?: boolean; includesDropoff?: boolean };
  mockPricing?: ThailandExpansionRequest['mockPricing'];
}, rates: TransferEstimate[]) {
  const cities = new Set(args.segments.map(({ city }) => city));
  if (cities.size !== args.segments.length || args.segments.reduce((sum, row) => sum + row.nights, 0) > 14) {
    throw AppException.validation('Choose unique cities and a maximum of 14 total nights');
  }
  let checkIn = args.checkIn;
  const stays = [...args.segments].sort((a, b) => thailandCities.indexOf(a.city) - thailandCities.indexOf(b.city))
    .map((segment) => {
      for (const airport of [segment.arrivalAirport, segment.departureAirport]) {
        if (airport && !airports[segment.city].includes(airport)) {
          throw AppException.validation('Airport does not serve the selected segment');
        }
      }
      const hotelId = segment.city === 'phuket'
        ? args.mockPricing?.phuketHotel ?? (args.mockPricing?.rankedActivities ? 'peranakan-boutique' : undefined)
        : undefined;
      const stay = { ...segment, hotelId, zone: hotelId ? phuketHotels[hotelId].zone : segment.zone,
        checkIn, checkOut: addDays(checkIn, segment.nights) };
      checkIn = stay.checkOut;
      return stay;
    });

  const transfer = (stay: typeof stays[number], airport: string | undefined, direction: 'arrival' | 'departure') => {
    const day = direction === 'arrival' ? stay.checkIn : stay.checkOut;
    const zone = normalizeZone(stay.zone ?? '');
    const lookup = (target: string) => rates.find((row) => row.airport === airport && row.city === stay.city &&
      (row.zone === target || row.aliases.includes(target)));
    // Railay's bundled estimate does not describe separate supplier charges.
    const accessByBoat = stay.city === 'krabi' && zone === 'railay';
    const road = lookup(accessByBoat ? 'ao-nam-mao' : zone);
    return {
      day, airport: airport ?? null, city: stay.city, direction, zone: road?.zone ?? (zone || null),
      road: road && road.passengerCapacityReference && args.adults <= road.passengerCapacityReference
        ? { estimateMinor: road.oneWayMinor, currency: road.currency, status: road.status, unit: road.unit }
        : { estimateMinor: null, status: road ? 'capacity_review' : 'zone_or_airport_review' },
      boat: accessByBoat ? { estimateMinor: null, status: 'pier_and_supplier_confirmation_required' } : null,
    };
  };

  const legs = stays.slice(1).map((next, index) => {
    const previous = stays[index]!;
    const seaRoute = previous.city === 'krabi' && next.city === 'phuket';
    if (!seaRoute) return {
      from: previous.city, to: next.city, date: next.checkIn, mode: 'domestic_flight',
      departureAirport: previous.departureAirport ?? null, arrivalAirport: next.arrivalAirport ?? null,
      status: 'supplier_confirmation_required',
    };
    const road = args.boat?.status === 'unavailable';
    return {
      from: previous.city, to: next.city, date: next.checkIn,
      mode: road ? 'private_road_transfer' : 'ferry_or_speedboat',
      needsRailayBoatAccess: road && normalizeZone(previous.zone ?? '') === 'railay',
      needsSeparatePickup: !road && !(args.boat?.status === 'available' && args.boat.includesPickup),
      needsSeparateDropoff: !road && !(args.boat?.status === 'available' && args.boat.includesDropoff),
      status: 'supplier_confirmation_required',
    };
  });

  const first = stays[0]!;
  const last = stays.at(-1)!;
  return {
    status: 'planning_preview',
    bookable: false,
    accommodationsConfirmed: false,
    packageTotal: null,
    stays,
    international: [
      { from: 'CAI', to: first.city, airport: first.arrivalAirport ?? null, arriveOn: first.checkIn },
      { from: last.city, to: 'CAI', airport: last.departureAirport ?? null, departOn: last.checkOut },
    ],
    legs,
    airportTransfers: stays.flatMap((stay, index) => [
      ...(legs[index - 1] && legs[index - 1]!.mode !== 'domestic_flight' ? [] : [transfer(stay, stay.arrivalAirport, 'arrival')]),
      ...(legs[index] && legs[index]!.mode !== 'domestic_flight' ? [] : [transfer(stay, stay.departureAirport, 'departure')]),
    ]),
  };
}


type RoutePreview = ReturnType<typeof previewThailandExpansion>;

type DemoOptions = NonNullable<ThailandExpansionRequest['mockPricing']>;
const HOTEL_UPGRADE_LIMIT_PERCENT = 15;
const STAGING_THB_TO_EGP_MINOR = 160;

type TourPrices = Record<string, Record<string, number>>;

export function priceThailandExpansionDemo(plan: RoutePreview, adults: number, options: DemoOptions, tourPrices?: TourPrices) {
  const priced = priceThailandExpansionStay(plan, adults, options, tourPrices);
  const phuketHotelOptions = plan.stays.some(({ city }) => city === 'phuket')
    ? (Object.keys(phuketHotels) as Array<keyof typeof phuketHotels>).map((hotelId) => {
      const hotel = phuketHotels[hotelId];
      const projected = priceThailandExpansionStay({
        ...plan,
        stays: plan.stays.map((stay) => stay.city === 'phuket' ? { ...stay, hotelId, zone: hotel.zone } : stay),
      }, adults, { ...options, phuketHotel: hotelId, acceptHotelUpgrade: options.rankedActivities && hotelId === 'marina-phuket' },
      tourPrices);
      return { id: hotelId, name: hotel.name, zone: hotel.zone,
        differenceMinor: projected.packageTotal.totalMinor - priced.packageTotal.totalMinor,
        tripTotalMinor: projected.packageTotal.totalMinor,
        overBudgetMinor: projected.packageTotal.overBudgetMinor,
        selectable: !options.rankedActivities || projected.packageTotal.checkoutAllowed,
        upgrade: hotelId === 'marina-phuket',
      };
    }) : [];
  return { ...priced, phuketHotelOptions };
}

function priceThailandExpansionStay(plan: RoutePreview, adults: number, options: DemoOptions, tourPrices?: TourPrices) {
  // Test fixtures in EGP minor units. They make no supplier or FX claim.
  const roomFixture = { bangkok: 320_000, krabi: 370_000, phuket: 410_000 };
  const rooms = Math.ceil(adults / 2);
  const roomUpgrade = options.upgrade && !options.rankedActivities;
  const stays = plan.stays.map((stay) => ({
    ...stay, hotelName: stay.hotelId ? phuketHotels[stay.hotelId].name : undefined,
    roomLabel: roomUpgrade ? 'Upgraded test room' : 'Standard test room', rooms,
  }));
  const hotelTotal = stays.reduce((sum, stay) =>
    sum + stay.nights * rooms * ((stay.hotelId ? phuketHotels[stay.hotelId].roomMinor : roomFixture[stay.city]) +
      (roomUpgrade ? 80_000 : 0)), 0);
  const flightTotal = adults * (2 * 1_550_000 + plan.legs.filter(({ mode }) => mode === 'domestic_flight').length * 215_000);
  const vehicleCount = Math.ceil(adults / 2);
  const transferTotal = plan.airportTransfers.reduce((sum, transfer) => {
    const hotelId = stays.find(({ city }) => city === transfer.city)?.hotelId;
    return sum + vehicleCount * (hotelId ? phuketHotels[hotelId].airportMinor : 115_000);
  }, 0) +
    plan.airportTransfers.filter(({ boat }) => boat).length * adults * 60_000;
  const intercityTotal = plan.legs.reduce((sum, leg) => {
    if (leg.mode === 'domestic_flight') return sum;
    if (leg.mode === 'private_road_transfer') {
      return sum + 250_000 * vehicleCount + (leg.needsRailayBoatAccess ? 60_000 * adults : 0);
    }
    return sum + 110_000 * adults +
      (Number(leg.needsSeparatePickup) + Number(leg.needsSeparateDropoff)) * 65_000 * vehicleCount;
  }, 0);
  const baseTotal = hotelTotal + flightTotal + transferTotal + intercityTotal;
  const budgetMinor = options.budgetEgp == null ? Infinity : options.budgetEgp * 100;
  const ranked = options.rankedActivities === true;
  const multiCityActivities = ranked || options.activitySelections != null;
  const upgradedHotel = ranked && options.acceptHotelUpgrade === true &&
    stays.some(({ hotelId }) => hotelId === 'marina-phuket');
  const phuket = stays.find(({ city }) => city === 'phuket');
  const upgradeRoomAndTransferDelta = phuket == null ? 0 : phuket.nights * rooms *
    (phuketHotels['marina-phuket'].roomMinor - phuketHotels['peranakan-boutique'].roomMinor) +
    plan.airportTransfers.filter(({ city }) => city === 'phuket').length * vehicleCount *
    (phuketHotels['marina-phuket'].airportMinor - phuketHotels['peranakan-boutique'].airportMinor);
  const upgradeLimit = Math.floor(budgetMinor * (100 + HOTEL_UPGRADE_LIMIT_PERCENT) / 100);
  const activityBudget = upgradedHotel ? Math.min(upgradeLimit, budgetMinor + upgradeRoomAndTransferDelta) : budgetMinor;
  const fixtures = [
    { key: 'emerald-pool', id: 'krabi_emerald_pool_and_hot_springs_tour',
      name: 'Emerald Pool and hot springs tour', city: 'krabi',
      unitMinor: multiCityActivities ? 310_000 : 68_000, tier: 'top_tier', closed: [], startLocal: '07:45', endLocal: '15:00' },
    { key: 'bangkok-museum', id: 'bangkok-national-museum', name: 'Bangkok National Museum',
      city: 'bangkok', unitMinor: 40_000, tier: 'major', closed: [1, 2], startLocal: '10:00', endLocal: '12:00' },
    { key: 'museum-siam', id: 'museum-siam', name: 'Museum Siam',
      city: 'bangkok', unitMinor: 34_000, tier: 'popular', closed: [1], startLocal: '10:00', endLocal: '12:00' },
    { key: 'phuket-thai-hua', id: 'phuket-thai-hua-museum', name: 'Phuket Thai Hua Museum',
      city: 'phuket', unitMinor: 32_000, tier: 'major', closed: [], startLocal: '10:00', endLocal: '11:30' },
    { key: 'phuket-james-bond', id: 'james-bond-phang-nga-bay-and-hong-island-tour-from-phuket-ong-tour',
      city: 'phuket', tier: 'top_tier',
      name: 'James Bond, Phang Nga Bay and Hong Island',
      unitMinor: 2150 * STAGING_THB_TO_EGP_MINOR, closed: [], startLocal: '07:30', endLocal: '18:30' },
    { key: 'phuket-phi-phi', id: 'phuket-maya-phi-phi-and-bamboo-island-with-buffet-lunch-boo-tour',
      city: 'phuket', tier: 'top_tier',
      name: 'Maya Bay, Phi Phi and Bamboo Island with buffet lunch',
      unitMinor: 2800 * STAGING_THB_TO_EGP_MINOR, closed: [], startLocal: '07:00', endLocal: '18:00' },
    { key: 'bangkok-muay-thai', id: 'rajadamnern-stadium', city: 'bangkok', tier: 'top_tier',
      name: 'Rajadamnern Stadium Muay Thai', unitMinor: 1800 * STAGING_THB_TO_EGP_MINOR,
      closed: [], startLocal: '16:30', endLocal: '22:30' },
  ] as const;
  // The ranked package contains bookable tours and activities. Admissions have their own itinerary controls.
  const eligibleFixtures = ranked ? fixtures.filter((item) => item.tier === 'top_tier')
    : fixtures.slice(0, multiCityActivities ? 4 : 2);
  const activityOptions = eligibleFixtures.filter((option) => stays.some(({ city }) => city === option.city)).map((option) => {
    const stay = stays.find(({ city }) => city === option.city)!;
    const area = normalizeZone(stay.zone ?? '');
    const hasPickup = !multiCityActivities || option.city !== 'krabi' ||
      ['ao-nang', 'krabi-town', 'klong-muang', 'tubkaek', 'tub-kaek'].includes(area);
    const dates = Array.from({ length: stay.nights - 1 }, (_, offset) => addDays(stay.checkIn, offset + 1));
    const pricedTour = option.key === 'phuket-james-bond' || option.key === 'phuket-phi-phi';
    const catalogPrices = pricedTour && tourPrices !== undefined ? tourPrices[option.id] ?? {} : undefined;
    const eligibleDates = hasPickup ? dates.filter((day) => !(option.closed as readonly number[])
      .includes(new Date(day + 'T12:00:00Z').getUTCDay())) : [];
    const openDates = eligibleDates.filter((day) => catalogPrices === undefined || catalogPrices[day] != null);
    const date = openDates[0] ?? null;
    const needsCityRide = multiCityActivities && (option.city === 'bangkok' ||
      (option.key === 'phuket-thai-hua' && area !== 'phuket-town'));
    const pickupMinor = option.city === 'krabi' && multiCityActivities &&
      ['klong-muang', 'tubkaek', 'tub-kaek'].includes(area) ? adults * 16_000 : 0;
    const rideMinor = needsCityRide ? vehicleCount * (option.city === 'phuket' ? 100_000 : 48_000) : 0;
    const datePrices = Object.fromEntries(openDates.map((day) =>
      [day, Math.round(adults * (catalogPrices ? catalogPrices[day]! * STAGING_THB_TO_EGP_MINOR : option.unitMinor)) +
        pickupMinor + rideMinor]));
    return {
      key: option.key, id: option.id, name: option.name, city: option.city, date, openDates, datePrices, tier: option.tier,
      startLocal: needsCityRide && option.tier !== 'top_tier' ? '09:00' : option.startLocal,
      endLocal: needsCityRide && option.tier !== 'top_tier' ? '13:00' : option.endLocal,
      priceMinor: date ? datePrices[date]! : adults * option.unitMinor + pickupMinor + rideMinor,
      availability: !hasPickup ? 'pickup_unavailable' : date ? 'scheduled'
        : eligibleDates.length && catalogPrices ? 'price_unavailable' : 'no_open_full_day',
    };
  });
  const activity = (options.activityId ? activityOptions.find(({ key }) => key === options.activityId)
    : activityOptions.find(({ key }) => key === 'emerald-pool')) ?? {
    id: 'sample_guided_walk', key: 'sample-walk', name: 'Sample guided walk', city: stays[0]!.city,
    date: stays[0]!.nights >= 2 ? addDays(stays[0]!.checkIn, 1) : null, priceMinor: adults * 68_000,
    startLocal: '10:00', endLocal: '11:00',
    tier: 'popular' as const,
  };
  if (options.activityId && activity.key !== options.activityId) {
    throw AppException.validation('The selected activity is outside this route');
  }
  const includeActivity = options.includeActivity && activity.date != null;
  const pricedByCity = stays.flatMap(({ city }) => {
    if (ranked || !options.activitySelections || options.activitySelections[city] === null) return [];
    const key = options.activitySelections[city];
    const choices = activityOptions.filter((entry) => entry.city === city && (key == null || entry.key === key));
    if (key && choices.length === 0) throw AppException.validation('The selected activity is outside this city');
    const available = choices.filter(({ date }) => date != null).sort((a, b) => a.priceMinor - b.priceMinor);
    return available[0] ? [{ ...available[0], requested: key != null }] : [];
  });
  if (!ranked && options.activitySelections && Object.keys(options.activitySelections).some((city) =>
    !stays.some((stay) => stay.city === city))) throw AppException.validation('The selected activity city is outside this route');
  let total = baseTotal;
  const tierOrder = { top_tier: 0, major: 1, popular: 2 } as const;
  const rankedOptions = [...activityOptions].sort((a, b) =>
    tierOrder[a.tier] - tierOrder[b.tier] || a.priceMinor - b.priceMinor);
  const requested = ranked ? options.selectedActivityIds : undefined;
  const retiredActivityIds = new Set(['bangkok-grand-palace', 'bangkok-museum', 'museum-siam', 'phuket-thai-hua']);
  if (requested?.some((id) => !retiredActivityIds.has(id) && !activityOptions.some(({ key }) => key === id))) {
    throw AppException.validation('The selected activity is outside this route');
  }
  const occupied = new Set<string>();
  const rankSelected = ranked ? rankedOptions.flatMap((item) => {
    if (requested && !requested.includes(item.key)) return [];
    const date = item.openDates.find((day) => !occupied.has(day) && total + item.datePrices[day]! <= activityBudget);
    if (!date) return [];
    const priceMinor = item.datePrices[date]!;
    occupied.add(date);
    total += priceMinor;
    return [{ ...item, date, priceMinor }];
  }) : [];
  const selected = ranked ? rankSelected : multiCityActivities
    ? pricedByCity.sort((a, b) => Number(b.requested) - Number(a.requested) || a.priceMinor - b.priceMinor).filter((item) => {
      if (total + item.priceMinor > budgetMinor) return false;
      total += item.priceMinor;
      return true;
    })
    : includeActivity ? [activity] : [];
  if (!multiCityActivities) total += selected.reduce((sum, item) => sum + item.priceMinor, 0);
  const hasTopTierActivity = selected.some(({ tier }) => tier === 'top_tier');
  const selectionComplete = requested == null || selected.length === requested.length;
  const withinBudget = total <= budgetMinor;
  const checkoutAllowed = selectionComplete && (withinBudget || upgradedHotel && total <= activityBudget) &&
    (!ranked || hasTopTierActivity);
  return {
    ...plan, stays, syntheticPricing: true, multiCityActivities, rankedActivities: ranked, hasTopTierActivity, selectionComplete,
    lines: [
      { key: 'sample-flight', kind: 'transport', label: 'International and domestic flights', totalMinor: flightTotal },
      { key: 'sample-stay', kind: 'accommodation_night', label: 'Sample rooms', totalMinor: hotelTotal },
      { key: 'sample-airport-transfer', kind: 'transport', label: 'Airport transfers', totalMinor: transferTotal },
      ...(intercityTotal ? [{ key: 'sample-intercity-transfer', kind: 'transport',
        label: 'Intercity road or boat service', totalMinor: intercityTotal }] : []),
      ...selected.map((item) => ({ key: multiCityActivities ? 'sample-activity-' + item.key : 'sample-activity',
        kind: 'experience', label: item.name, totalMinor: item.priceMinor })),
    ].map((line) => ({ ...line, currency: 'EGP' })),
    activity: { ...activity, selected: selected.some(({ id }) => id === activity.id) },
    activities: selected,
    activityOptions: (ranked ? rankedOptions : activityOptions).map(({ openDates, datePrices, ...item }) => {
      const current = selected.find(({ key, city }) => ranked ? key === item.key : city === item.city);
      const date = ranked ? current?.date ?? openDates.find((day) => !occupied.has(day)) ?? null : item.date;
      const priceMinor = date ? datePrices[date]! : item.priceMinor;
      const differenceMinor = priceMinor - (current?.priceMinor ?? 0);
      return { ...item, date, priceMinor, selected: current?.key === item.key, differenceMinor,
        extraBudgetMinor: Math.max(0, total + differenceMinor - activityBudget) };
    }),
    days: stays.flatMap((stay) => Array.from({ length: stay.nights }, (_, offset) => {
      const date = addDays(stay.checkIn, offset);
      const planned = selected.find((item) => item.date === date);
      return {
        date, city: stay.city, kind: offset === 0 ? 'arrival' : 'free_time',
        experience: planned?.name ?? null, activity: planned ?? null,
      };
    })),
    packageTotal: {
      currency: 'EGP', totalMinor: total, rangeLowMinor: Math.floor(total * 0.9),
      rangeHighMinor: Math.ceil(total * 1.1),
      upgradeDifferenceMinor: stays.reduce((sum, stay) => sum + stay.nights * rooms * 80_000, 0),
      withinBudget: options.budgetEgp == null ? null : withinBudget,
      checkoutAllowed, overBudgetMinor: Math.max(0, total - budgetMinor),
      hotelUpgradeAccepted: upgradedHotel, hotelUpgradeLimitPercent: HOTEL_UPGRADE_LIMIT_PERCENT,
    },
  };
}
