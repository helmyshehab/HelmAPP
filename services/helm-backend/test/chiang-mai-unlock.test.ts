import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { destinationAirportForScope } from '../src/modules/planner/domain/destination-airports';
import {
  buildDestinationTransferMatrices,
  transferMatrixForDestination,
  transferMatrixVersionFor,
} from '../src/modules/planner/domain/transfers/destination-transfer-matrix';
import { CHIANG_MAI_AREA_DRIVE_MINUTES } from '../src/modules/planner/domain/transfers/chiang-mai-area-drive-minutes.v1';

describe('chiang-mai thin unlock registries', () => {
  it('maps chiang-mai scope to CNX', () => {
    assert.equal(destinationAirportForScope('chiang-mai'), 'CNX');
    assert.equal(destinationAirportForScope('bangkok'), 'BKK');
    assert.equal(destinationAirportForScope('phuket'), 'HKT');
  });

  it('serves Chiang Mai transfer matrix with old_city/nimman/riverside', () => {
    const matrix = transferMatrixForDestination('chiang-mai', {});
    assert.deepEqual(matrix, CHIANG_MAI_AREA_DRIVE_MINUTES);
    assert.equal(matrix.old_city?.nimman, 12);
    assert.equal(transferMatrixVersionFor('chiang-mai'), 'chiang-mai-area-transfer-matrix.v1');
  });

  it('includes chiang-mai in destination-keyed matrix map', () => {
    const all = buildDestinationTransferMatrices({});
    assert.ok(all['chiang-mai']);
    assert.ok(all.bangkok);
    assert.ok(all.phuket);
  });
});
