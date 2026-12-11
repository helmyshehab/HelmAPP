import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Objects the Bangkok–Phuket planner query needs, in migration order.
 * The first missing one is where a database that predates the planner code must resume.
 * Earlier foundation files are recorded as already applied and are not replayed.
 */
export const PLANNER_SCHEMA_CHECKPOINTS: SchemaCheckpoint[] = [
  { version: '20261202120000', relation: 'catalog.experiences' },
  { version: '20261202120000', procedure: 'catalog.destination_ancestry_is_public(uuid)' },
  { version: '20261203120000', relation: 'pricing.offers' },
  { version: '20261203120000', relation: 'catalog.accommodation_units' },
  { version: '20261206122000', relation: 'planner.preview_sessions' },
  { version: '20261207130000', relation: 'planner.preview_session_tokens' },
  { version: '20261208120000', relation: 'bookings.checkout_offers' },
  { version: '20261208130000', relation: 'planner.flight_search_routes' },
  { version: '20261208131000', relation: 'planner.activity_hotel_pickups' },
  { version: '20261208133000', relation: 'planner.airport_area_transfer_rates' },
  { version: '20261208140000', relation: 'planner.provider_quote_evidence' },
  { version: '20261210140000', relation: 'catalog.place_dining_categories' },
  { version: '20261210160000', relation: 'catalog.experience_profiles' },
  { version: '20261210201000', relation: 'planner.curated_itineraries' },
  { version: '20261210220000', relation: 'catalog.place_nightlife_categories' },
];

export type SchemaCheckpoint = {
  version: string;
  relation?: string;
  procedure?: string;
};

export function checkpointKey(checkpoint: SchemaCheckpoint): string {
  return checkpoint.relation ?? checkpoint.procedure ?? checkpoint.version;
}

export function migrationVersion(filename: string): string {
  const match = /^(\d{8,})/.exec(filename);
  if (!match?.[1]) {
    throw new Error(`Migration filename has no version: ${filename}`);
  }
  return match[1];
}

function compiledModuleDir(): string {
  try {
    return __dirname;
  } catch {
    return '';
  }
}

/** dist/infrastructure/db and src/infrastructure/db are both five levels below the repo root. */
export function migrationDirectoryFromModule(moduleDir: string): string {
  return path.resolve(moduleDir, '../../../../../supabase/migrations');
}

/**
 * pnpm runs the service with cwd at services/helm-backend. A repo-root cwd is the other candidate.
 */
export function migrationDirectory(moduleDir = compiledModuleDir()): string {
  const candidates = [
    moduleDir ? migrationDirectoryFromModule(moduleDir) : '',
    path.resolve(process.cwd(), '../../supabase/migrations'),
    path.resolve(process.cwd(), 'supabase/migrations'),
  ].filter((dir) => dir.length > 0);
  return candidates.find((dir) => existsSync(dir)) ?? candidates[0] ?? '';
}

export function isMigrationRecorded(filename: string, applied: ReadonlySet<string>): boolean {
  const version = migrationVersion(filename);
  const stem = filename.replace(/\.sql$/, '');
  return applied.has(version) || applied.has(filename) || applied.has(stem);
}

export type PendingMigrationPlan = {
  baseline: string[];
  pending: string[];
};

/**
 * ledgerBootstrapped: helm_ops or supabase_migrations already lists applied versions.
 * Otherwise resume at the first missing planner checkpoint and do not replay earlier files.
 */
export function selectPendingMigrations(input: {
  files: string[];
  appliedVersions: readonly string[];
  ledgerBootstrapped: boolean;
  presentKeys: readonly string[];
  checkpoints?: readonly SchemaCheckpoint[];
}): PendingMigrationPlan {
  const files = input.files.filter((file) => file.endsWith('.sql')).sort();
  const applied = new Set(input.appliedVersions);
  const recorded = (file: string) => isMigrationRecorded(file, applied);

  if (input.ledgerBootstrapped) {
    return {
      baseline: [],
      pending: files.filter((file) => !recorded(file)),
    };
  }

  const present = new Set(input.presentKeys);
  const checkpoints = [...(input.checkpoints ?? PLANNER_SCHEMA_CHECKPOINTS)].sort((a, b) =>
    a.version.localeCompare(b.version) || checkpointKey(a).localeCompare(checkpointKey(b)),
  );
  const missing = checkpoints.find((checkpoint) => !present.has(checkpointKey(checkpoint)));
  const lastCheckpoint = checkpoints[checkpoints.length - 1]?.version ?? '';

  if (!missing) {
    return {
      baseline: files.filter((file) => migrationVersion(file) <= lastCheckpoint && !recorded(file)),
      pending: files.filter((file) => migrationVersion(file) > lastCheckpoint && !recorded(file)),
    };
  }

  return {
    baseline: files.filter((file) => migrationVersion(file) < missing.version && !recorded(file)),
    pending: files.filter((file) => migrationVersion(file) >= missing.version && !recorded(file)),
  };
}
