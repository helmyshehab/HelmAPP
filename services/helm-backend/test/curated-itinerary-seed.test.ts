import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  assessDayTightness,
  planningEstimatesForDay,
  replaceActivityStop,
} from '../src/modules/planner/domain/curated-itinerary-customization.ts';
import { mealStopsForDay, parseCuratedItinerarySeed } from '../src/modules/planner/domain/curated-itinerary.ts';
import { PHUKET_AREA_DRIVE_MINUTES } from '../src/modules/planner/domain/transfers/phuket-area-drive-minutes.v1.ts';

test('Phuket 3-day demo curated itinerary seed parses', () => {
  const file = path.join(
    process.cwd(),
    '..',
    '..',
    'data',
    'imports',
    'thailand',
    'phuket',
    'demo-itinerary.v1.json',
  );
  const parsed = parseCuratedItinerarySeed(JSON.parse(fs.readFileSync(file, 'utf8')));
  assert.equal(parsed.slug, 'phuket-balanced-first-timer-3d');
  assert.equal(parsed.segments[0]?.stayAreaSlug, 'patong');
  assert.equal(parsed.planningBudgetPerPerson?.minMinor, 700000);
  for (const day of [1, 2, 3]) {
    assert.equal(mealStopsForDay(parsed.stops, day), 3, `day ${day} food stops`);
  }
  const linked = parsed.stops.filter((stop) => stop.catalogLink && !stop.demoOnly);
  assert.ok(linked.length >= 8);
  const swapped = replaceActivityStop(
    parsed.stops,
    'd2-phi-phi-maya',
    'alt-james-bond-tour',
    parsed.alternativesCatalog,
  );
  assert.equal(
    swapped.find((stop) => stop.stopId === 'd2-phi-phi-maya')?.catalogLink?.intakeSourceRef,
    'intake:phuket:james-bond-phang-nga-hong-tour',
  );
  const day2Before = parsed.dayPlanningEstimates?.find((d) => d.dayNumber === 2);
  assert.ok(day2Before);
  assert.equal(day2Before!.planningEstimatePerPerson.minMinor, 330000);
  // Day-level planning band stays the editorial day estimate; per-stop sums may be sparse.
  const stopSum = planningEstimatesForDay(swapped, 2);
  assert.ok(stopSum == null || stopSum.maxMinor >= stopSum.minMinor);
  const warnings = assessDayTightness({
    stops: parsed.stops,
    dayNumber: 1,
    matrix: PHUKET_AREA_DRIVE_MINUTES,
  });
  assert.ok(Array.isArray(warnings));
  assert.ok(!JSON.stringify(parsed).includes('s.klook.com'));
});