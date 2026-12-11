import assert from 'node:assert/strict';
import test from 'node:test';
import { noEligibleStayMessage } from '../src/modules/planner/domain/no-eligible-stay.ts';

test('noEligibleStayMessage names the destination scope', () => {
  assert.equal(
    noEligibleStayMessage('bangkok'),
    'No eligible single-unit Bangkok stay matched mandatory constraints',
  );
  assert.equal(
    noEligibleStayMessage('phuket'),
    'No eligible single-unit Phuket stay matched mandatory constraints',
  );
  assert.equal(
    noEligibleStayMessage('chiang-mai'),
    'No eligible single-unit Chiang Mai stay matched mandatory constraints',
  );
});
