import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import postgres from 'postgres';
import { migrationFailureMessage } from '../../common/errors/postgres-error';
import {
  PLANNER_SCHEMA_CHECKPOINTS,
  checkpointKey,
  migrationDirectory,
  migrationVersion,
  selectPendingMigrations,
} from './pending-migration-plan';

export type MigrationApplyResult = {
  baselined: string[];
  applied: string[];
};

/**
 * Staging Render has no pre-deploy migration step. The API image can move ahead of
 * Postgres, and the planner then fails closed on the first missing relation.
 * This applies only files the ledger does not already list, or — on a database with
 * no ledger — files from the first missing planner object forward.
 */
export async function applyPendingMigrations(
  databaseUrl: string,
  directory = migrationDirectory(),
): Promise<MigrationApplyResult> {
  if (!directory || !existsSync(directory)) {
    throw new Error('Migration directory was not found next to the backend build');
  }
  const sql = postgres(databaseUrl, {
    max: 1,
    connect_timeout: 30,
    idle_timeout: 30,
    prepare: false,
    connection: {
      statement_timeout: 120000,
      application_name: 'helm-pending-migrations',
    },
    onnotice: () => undefined,
  });

  try {
    await sql.unsafe(`
      create schema if not exists helm_ops;
      create table if not exists helm_ops.schema_migrations (
        version text primary key,
        filename text not null,
        applied_at timestamptz not null default now()
      );
    `);

    const helmRows = await sql<{ version: string }[]>`
      select version from helm_ops.schema_migrations
    `;
    const supabaseVersions = await readSupabaseLedger(sql);
    const files = (await readdir(directory)).filter((name) => name.endsWith('.sql'));
    const presentKeys = await readPresentCheckpointKeys(sql);
    const plan = selectPendingMigrations({
      files,
      appliedVersions: [...helmRows.map((row) => row.version), ...supabaseVersions],
      ledgerBootstrapped: helmRows.length > 0 || supabaseVersions.length > 0,
      presentKeys,
    });

    for (const filename of plan.baseline) {
      await recordMigration(sql, filename);
    }

    const applied: string[] = [];
    for (const filename of plan.pending) {
      const body = await readFile(path.join(directory, filename), 'utf8');
      try {
        await sql.unsafe(body);
      } catch (err) {
        throw new Error(migrationFailureMessage(filename, err));
      }
      await recordMigration(sql, filename);
      applied.push(filename);
    }

    return { baselined: plan.baseline, applied };
  } finally {
    await sql.end({ timeout: 5 }).catch(() => undefined);
  }
}

async function recordMigration(
  sql: ReturnType<typeof postgres>,
  filename: string,
): Promise<void> {
  await sql`
    insert into helm_ops.schema_migrations (version, filename)
    values (${migrationVersion(filename)}, ${filename})
    on conflict (version) do nothing
  `;
}

async function readSupabaseLedger(sql: ReturnType<typeof postgres>): Promise<string[]> {
  try {
    const present = await sql<{ present: boolean }[]>`
      select to_regclass('supabase_migrations.schema_migrations') is not null as present
    `;
    if (!present[0]?.present) return [];
    const rows = await sql<{ version: string }[]>`
      select version::text as version from supabase_migrations.schema_migrations
    `;
    return rows.map((row) => row.version).filter((version) => version.length > 0);
  } catch {
    return [];
  }
}

async function readPresentCheckpointKeys(sql: ReturnType<typeof postgres>): Promise<string[]> {
  const relations = PLANNER_SCHEMA_CHECKPOINTS.flatMap((checkpoint) =>
    checkpoint.relation ? [checkpoint.relation] : [],
  );
  const procedures = PLANNER_SCHEMA_CHECKPOINTS.flatMap((checkpoint) =>
    checkpoint.procedure ? [checkpoint.procedure] : [],
  );
  const present = new Set<string>();

  if (relations.length > 0) {
    const rows = await sql<{ relation: string }[]>`
      select (n.nspname || '.' || c.relname) as relation
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where (n.nspname || '.' || c.relname) = any(${relations})
    `;
    for (const row of rows) present.add(row.relation);
  }

  for (const procedure of procedures) {
    const rows = await sql<{ present: boolean }[]>`
      select to_regprocedure(${procedure}) is not null as present
    `;
    if (rows[0]?.present) present.add(procedure);
  }

  return PLANNER_SCHEMA_CHECKPOINTS.map(checkpointKey).filter((key) => present.has(key));
}
