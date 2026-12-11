import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { recommendThailandMultiCity } from '../src/modules/planner/domain/thailand-multi-city-recommend.ts';

describe('recommendThailandMultiCity', () => {
  it('splits 6 nights bangkok-first', () => {
    const rec = recommendThailandMultiCity(6);
    assert.deepEqual(rec.order, ['bangkok', 'phuket']);
    assert.equal(rec.segments[0]?.nights, 3);
    assert.equal(rec.segments[1]?.nights, 3);
    assert.equal(rec.requiresExactDates, true);
  });

  it('ceil-splits odd nights toward bangkok', () => {
    const rec = recommendThailandMultiCity(5);
    assert.equal(rec.segments[0]?.nights, 3);
    assert.equal(rec.segments[1]?.nights, 2);
  });

  it('rejects fewer than 2 nights', () => {
    assert.throws(() => recommendThailandMultiCity(1));
  });
});
