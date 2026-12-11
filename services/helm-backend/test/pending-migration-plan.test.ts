import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import {
  PLANNER_SCHEMA_CHECKPOINTS,
  checkpointKey,
  migrationDirectory,
  migrationDirectoryFromModule,
  selectPendingMigrations,
} from '../src/infrastructure/db/pending-migration-plan.ts';

const files = [
  '20261130200000_bootstrap_thailand_thb.sql',
  '20261202120000_catalog_integrity_provenance.sql',
  '20261203120000_pricing_offers_estimates.sql',
  '20261206122000_planner_personalization.sql',
  '20261208131000_planner_activity_hotel_pickups.sql',
  '20261210160000_curated_activities.sql',
  '20261210201000_planner_curated_itineraries.sql',
  '20261210220000_curated_nightlife.sql',
  '20261212120100_thailand_combo_booking_kind.sql',
];

test('planner checkpoints stay in migration order', () => {
  for (let i = 1; i < PLANNER_SCHEMA_CHECKPOINTS.length; i += 1) {
    assert.ok(
      PLANNER_SCHEMA_CHECKPOINTS[i]!.version >= PLANNER_SCHEMA_CHECKPOINTS[i - 1]!.version,
    );
  }
});

test('migration directory resolves to the repo supabase migrations', async () => {
  const names = await readdir(migrationDirectory());
  assert.ok(names.includes('20261202120000_catalog_integrity_provenance.sql'));
  assert.ok(names.includes('20261208131000_planner_activity_hotel_pickups.sql'));
});

function repoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    if (
      existsSync(path.join(dir, 'supabase/migrations'))
      && existsSync(path.join(dir, 'services/helm-backend'))
    ) {
      return dir;
    }
    dir = path.dirname(dir);
  }
  throw new Error('repo root not found from cwd');
}

test('compiled backend db module is five levels below the migrations folder', () => {
  const root = repoRoot();
  const fromDist = migrationDirectoryFromModule(
    path.join(root, 'services/helm-backend/dist/infrastructure/db'),
  );
  assert.equal(path.resolve(fromDist), path.resolve(root, 'supabase/migrations'));
});

test('a database without planner objects resumes at catalog integrity and keeps earlier files', () => {
  const plan = selectPendingMigrations({
    files,
    appliedVersions: [],
    ledgerBootstrapped: false,
    presentKeys: [],
  });
  assert.deepEqual(plan.baseline, ['20261130200000_bootstrap_thailand_thb.sql']);
  assert.equal(plan.pending[0], '20261202120000_catalog_integrity_provenance.sql');
  assert.ok(plan.pending.includes('20261208131000_planner_activity_hotel_pickups.sql'));
  assert.ok(plan.pending.includes('20261212120100_thailand_combo_booking_kind.sql'));
});

test('resume starts at the first missing checkpoint and does not replay the files before it', () => {
  const present = PLANNER_SCHEMA_CHECKPOINTS
    .filter((checkpoint) => checkpoint.version < '20261206122000')
    .map(checkpointKey);
  const plan = selectPendingMigrations({
    files,
    appliedVersions: [],
    ledgerBootstrapped: false,
    presentKeys: present,
  });
  assert.deepEqual(plan.baseline, [
    '20261130200000_bootstrap_thailand_thb.sql',
    '20261202120000_catalog_integrity_provenance.sql',
    '20261203120000_pricing_offers_estimates.sql',
  ]);
  assert.equal(plan.pending[0], '20261206122000_planner_personalization.sql');
  assert.ok(!plan.pending.includes('20261203120000_pricing_offers_estimates.sql'));
});

test('a current schema only applies files newer than the last checkpoint', () => {
  const plan = selectPendingMigrations({
    files,
    appliedVersions: [],
    ledgerBootstrapped: false,
    presentKeys: PLANNER_SCHEMA_CHECKPOINTS.map(checkpointKey),
  });
  assert.ok(plan.baseline.includes('20261210220000_curated_nightlife.sql'));
  assert.deepEqual(plan.pending, ['20261212120100_thailand_combo_booking_kind.sql']);
});

test('an existing ledger applies only versions it does not already list', () => {
  const plan = selectPendingMigrations({
    files,
    appliedVersions: ['20261130200000', '20261202120000'],
    ledgerBootstrapped: true,
    presentKeys: [],
  });
  assert.deepEqual(plan.baseline, []);
  assert.ok(!plan.pending.includes('20261202120000_catalog_integrity_provenance.sql'));
  assert.equal(plan.pending[0], '20261203120000_pricing_offers_estimates.sql');
});
