import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildThailandExpansionItinerary } from '../src/modules/planner/application/thailand-expansion-itinerary';
import {
  previewThailandExpansion, priceThailandExpansionDemo, thailandExpansionRequest,
} from '../src/modules/planner/domain/thailand-expansion-preview';

const request = thailandExpansionRequest.parse({
  checkIn: '2027-03-16', adults: 2,
  segments: [
    { city: 'bangkok', nights: 3, zone: 'asok-nana' },
    { city: 'krabi', nights: 3, zone: 'ao-nang' },
    { city: 'phuket', nights: 3, zone: 'patong' },
  ],
  mockPricing: { upgrade: false, includeActivity: true, phuketHotel: 'peranakan-boutique' },
  itinerary: { interests: ['food'], pace: 'packed' },
});
const price = priceThailandExpansionDemo(previewThailandExpansion(request, []), 2, request.mockPricing!);
const cafe = (placeId: string, areaSlug: string, mealTypes: string[], hours?: unknown) => ({
  placeId, nameEn: placeId, areaSlug, mealTypes,
  latitude: 7, longitude: 98, opens: '09:00', closes: '21:00',
  openingHoursRaw: hours ?? { daily: { start: '09:00', end: '21:00' } },
});
const repository = {
  resolveDestinationIdBySlug: async (city: string) => city,
  listFreeAttractionVisits: async () => [],
  listCafeVisitContext: async (id: string) => ({
    places: [],
    cafes: id !== 'phuket' ? [] : [
      cafe('Old Town restaurant A', 'phuket-town', ['lunch']),
      cafe('Old Town restaurant B', 'phuket-town', ['lunch']),
      cafe('Old Town coffee', 'phuket-town', ['coffee']),
      cafe('Closed on Tuesday', 'phuket-town', ['lunch'], { weekly: { tue: { closed: true } } }),
      cafe('Patong restaurant', 'patong', ['lunch']),
    ],
  }),
};
const env = { NODE_ENV: 'test' as const, PLANNER_AI_KILL_SWITCH: false, PLANNER_THAILAND_LOCAL_AI_MODEL: 'test-model' };

test('local AI picks only day options in the swapped hotel area and checkout reuses the saved choices', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'http://127.0.0.1:11434/api/chat');
    const { messages } = JSON.parse(String(init.body));
    assert.ok(!messages[1].content.includes('Patong restaurant'));
    assert.ok(!messages[1].content.includes('Closed on Tuesday'));
    return Response.json({ message: { content: '{"choices":[1,0]}' } });
  });
  const preview = await buildThailandExpansionItinerary(price, request, repository, env);
  assert.equal(preview?.source, 'ollama');
  assert.equal(preview.days.length, 10);
  assert.equal(preview.days.find(({ date }) => date === '2027-03-23')?.stops[0]?.label, 'Old Town restaurant B');
  assert.equal(preview.days.at(-1)?.stops[0]?.role, 'transfer');
  const replay = await buildThailandExpansionItinerary(price, {
    ...request, itinerary: { ...request.itinerary!, selection: preview.selection },
  }, repository, env, false);
  assert.deepEqual(replay?.days, preview.days);
  assert.equal(fetch.mock.callCount(), 1);
});

test('invalid model picks and an enabled kill switch both retain the catalog itinerary', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ message: { content: '{"choices":[99,0]}' } }));
  const fallback = await buildThailandExpansionItinerary(price, request, repository, env);
  const disabled = await buildThailandExpansionItinerary(price, request, repository, { ...env, PLANNER_AI_KILL_SWITCH: true });
  assert.equal(fallback?.source, 'validated_catalog');
  assert.deepEqual(fallback, disabled);
  assert.equal(fetch.mock.callCount(), 1);
});
