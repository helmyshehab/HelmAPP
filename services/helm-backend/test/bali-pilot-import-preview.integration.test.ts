import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import {
  ALILA_EXTERNAL_KEY,
  ALILA_PLACE_ID,
  assertDisposableDatabaseUrl,
} from '../scripts/bali-pilot-import-preview-fixture.ts';

const backendRoot = fileURLToPath(new URL('../', import.meta.url));
const checkpoint = fileURLToPath(new URL('../../../data/research/bali-import-preview-2027-03/preview.json', import.meta.url));
const localServer = process.env.HELM_EXPANSION_TEST_SERVER_URL;
const skip = !localServer && 'Set HELM_EXPANSION_TEST_SERVER_URL to a local Postgres server with CREATE DATABASE.';
const clientOptions = { max: 1, onnotice() {} };

function runScript(script: string, args: string[], databaseUrl: string) {
  return spawnSync(process.execPath, ['--import', 'tsx', `scripts/${script}`, ...args], {
    cwd: backendRoot,
    env: { ...process.env, HELM_EXPANSION_IDENTITY_DATABASE_URL: databaseUrl },
    encoding: 'utf8',
    timeout: 240_000,
  });
}

function disposableUrl(): { name: string; url: string } {
  const server = new URL(localServer!);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(server.hostname), 'runs only on loopback');
  const name = `helm_qa_bali_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(server.href);
  url.pathname = `/${name}`;
  return { name, url: url.href };
}

async function dropDatabase(name: string): Promise<void> {
  const maintenance = postgres(localServer!, clientOptions);
  try {
    await maintenance.unsafe(`drop database if exists ${name} with (force)`);
  } finally {
    await maintenance.end();
  }
}

test('Bali preview scripts refuse remote, non-helm_qa_ and local Supabase databases', () => {
  for (const url of [
    'postgres://postgres:postgres@db.example.com:5432/helm_qa_bali',
    'postgres://postgres:postgres@127.0.0.1:5432/postgres',
    'postgres://postgres:postgres@127.0.0.1:54322/helm_qa_bali',
    'mysql://root@127.0.0.1:3306/helm_qa_bali',
  ]) {
    assert.throws(() => assertDisposableDatabaseUrl(url), /Refusing/, url);
  }
  assert.doesNotThrow(() => assertDisposableDatabaseUrl('postgres://postgres:postgres@127.0.0.1:55539/helm_qa_bali_preview'));
});

test('Bali preview fixture refuses to recreate an existing database it does not own', { skip, timeout: 120_000 }, async () => {
  const { name, url } = disposableUrl();
  const maintenance = postgres(localServer!, clientOptions);
  try {
    await maintenance.unsafe(`create database ${name}`);
    const foreign = postgres(url, clientOptions);
    try {
      await foreign`create table sentinel (id int primary key)`;
      await foreign`insert into sentinel values (1)`;
    } finally {
      await foreign.end();
    }

    const result = runScript('bali-pilot-import-preview-fixture.ts', [url], url);
    assert.notEqual(result.status, 0, 'fixture must refuse');
    assert.match(result.stderr, /exists and is not owned by the Bali preview fixture/);

    const after = postgres(url, clientOptions);
    try {
      const [row] = await after<{ n: number }[]>`select count(*)::int as n from sentinel`;
      assert.equal(row?.n, 1, 'foreign database must be left intact');
    } finally {
      await after.end();
    }
  } finally {
    await maintenance.end();
    await dropDatabase(name);
  }
});

test('Bali preview reproduces the saved checkpoint read-only and rejects a changed copy', { skip, timeout: 600_000 }, async () => {
  const { name, url } = disposableUrl();
  const changedDir = mkdtempSync(path.join(tmpdir(), 'helm-bali-preview-'));
  try {
    const fixture = runScript('bali-pilot-import-preview-fixture.ts', [url], url);
    assert.equal(fixture.status, 0, fixture.stderr);
    const rerun = runScript('bali-pilot-import-preview-fixture.ts', [url], url);
    assert.equal(rerun.status, 0, `fixture must recreate its own database: ${rerun.stderr}`);

    const check = runScript('bali-pilot-import-preview.ts', ['--check'], url);
    assert.equal(check.status, 0, check.stderr);
    const report = JSON.parse(check.stdout);
    assert.equal(report.check, 'pass');
    assert.deepEqual(report.counts, { leads: 28, link: 1, proposedDraftCreate: 24, blocked: 3, applicable: 0 });
    assert.deepEqual(report.tablesChanged, []);
    assert.equal(report.alila.id, ALILA_PLACE_ID);
    assert.equal(report.alila.external_key, ALILA_EXTERNAL_KEY);
    assert.equal(report.manualRates.length, 1);
    assert.equal(report.manualRates[0].amount, '9000000.000000');
    assert.equal(report.manualRates[0].currency, 'IDR');
    assert.equal(report.manualRates[0].verification_status, 'manual_verified');

    const saved = JSON.parse(readFileSync(checkpoint, 'utf8'));
    const berawa = saved.outcomes.find((o: { seedId: string }) => o.seedId === 'canggu--villa-berawa');
    berawa.outcome = 'proposed_draft_create_pending_identity_clearance';
    writeFileSync(path.join(changedDir, 'preview.json'), JSON.stringify(saved));
    const changed = runScript('bali-pilot-import-preview.ts', ['--check', changedDir], url);
    assert.notEqual(changed.status, 0, '--check must fail on a changed checkpoint');
    assert.match(changed.stderr, /outcomes differ from saved preview\.json/);
  } finally {
    rmSync(changedDir, { recursive: true, force: true });
    await dropDatabase(name);
  }
});
