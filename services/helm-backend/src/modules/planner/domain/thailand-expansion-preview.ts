import { z } from 'zod';
import { assertCalendarDate } from './normalize';
import { AppException } from '../../../common/errors/app.exception';
import { addDays } from './thailand-combo';

export const thailandCities = ['bangkok', 'krabi', 'phuket'] as const;
type City = typeof thailandCities[number];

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
    budgetEgp: z.number().int().positive().max(10_000_000).optional(),
  }).strict().optional(),
}).strict();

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
      const stay = { ...segment, checkIn, checkOut: addDays(checkIn, segment.nights) };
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

export function priceThailandExpansionDemo(plan: RoutePreview, adults: number, options: {
  upgrade: boolean;
  includeActivity: boolean;
  budgetEgp?: number;
}) {
  // Test fixtures in EGP minor units. They make no supplier or FX claim.
  const roomFixture = { bangkok: 320_000, krabi: 370_000, phuket: 410_000 };
  const rooms = Math.ceil(adults / 2);
  const stays = plan.stays.map((stay) => ({
    ...stay, roomLabel: options.upgrade ? 'Upgraded test room' : 'Standard test room', rooms,
  }));
  const hotelTotal = stays.reduce((sum, stay) =>
    sum + stay.nights * rooms * (roomFixture[stay.city] + (options.upgrade ? 80_000 : 0)), 0);
  const flightTotal = adults * (2 * 1_550_000 + plan.legs.filter(({ mode }) => mode === 'domestic_flight').length * 215_000);
  const vehicleCount = Math.ceil(adults / 2);
  const transferTotal = plan.airportTransfers.length * vehicleCount * 115_000 +
    plan.airportTransfers.filter(({ boat }) => boat).length * adults * 60_000;
  const intercityTotal = plan.legs.reduce((sum, leg) => {
    if (leg.mode === 'domestic_flight') return sum;
    if (leg.mode === 'private_road_transfer') {
      return sum + 250_000 * vehicleCount + (leg.needsRailayBoatAccess ? 60_000 * adults : 0);
    }
    return sum + 110_000 * adults +
      (Number(leg.needsSeparatePickup) + Number(leg.needsSeparateDropoff)) * 65_000 * vehicleCount;
  }, 0);
  const activity = plan.stays.some(({ city }) => city === 'krabi')
    ? { id: 'krabi_emerald_pool_and_hot_springs_tour', name: 'Emerald Pool and hot springs tour' }
    : { id: 'sample_guided_walk', name: 'Sample guided walk' };
  const activityStay = stays.find(({ city }) => city === 'krabi') ?? stays[0]!;
  const activityDate = activityStay.nights >= 2 ? addDays(activityStay.checkIn, 1) : null;
  const includeActivity = options.includeActivity && activityDate != null;
  const activityMinor = adults * 68_000;
  const total = hotelTotal + flightTotal + transferTotal + intercityTotal +
    (includeActivity ? activityMinor : 0);
  return {
    ...plan, stays, syntheticPricing: true,
    lines: [
      { key: 'sample-flight', kind: 'transport', label: 'International and domestic flights', totalMinor: flightTotal },
      { key: 'sample-stay', kind: 'accommodation_night', label: 'Sample rooms', totalMinor: hotelTotal },
      { key: 'sample-airport-transfer', kind: 'transport', label: 'Airport transfers', totalMinor: transferTotal },
      ...(intercityTotal ? [{ key: 'sample-intercity-transfer', kind: 'transport',
        label: 'Intercity road or boat service', totalMinor: intercityTotal }] : []),
      ...(includeActivity ? [{ key: 'sample-activity', kind: 'experience',
        label: activity.name, totalMinor: activityMinor }] : []),
    ].map((line) => ({ ...line, currency: 'EGP' })),
    activity: { ...activity, date: activityDate, selected: includeActivity, priceMinor: activityMinor },
    days: stays.flatMap((stay) => Array.from({ length: stay.nights }, (_, offset) => {
      const date = addDays(stay.checkIn, offset);
      return {
        date, city: stay.city, kind: offset === 0 ? 'arrival' : 'free_time',
        experience: includeActivity && date === activityDate ? activity.name : null,
      };
    })),
    packageTotal: {
      currency: 'EGP', totalMinor: total, rangeLowMinor: Math.floor(total * 0.9),
      rangeHighMinor: Math.ceil(total * 1.1),
      upgradeDifferenceMinor: stays.reduce((sum, stay) => sum + stay.nights * rooms * 80_000, 0),
      withinBudget: options.budgetEgp == null ? null : total <= options.budgetEgp * 100,
    },
  };
}
