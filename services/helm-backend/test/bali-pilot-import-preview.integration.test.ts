import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
const enrichmentFile = fileURLToPath(new URL('../../../data/research/bali-enrichment-2027-03/enrichment.json', import.meta.url));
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

type Json = Record<string, any>;
type Row = Json & { seedId: string; outcome: string; importFields: Record<string, Json> };

test('Bali preview enrichment mode writes its own folder, records the evidence hash and keeps labels', { skip, timeout: 600_000 }, async () => {
  const { name, url } = disposableUrl();
  const outDir = mkdtempSync(path.join(tmpdir(), 'helm-bali-enriched-'));
  const alteredDir = mkdtempSync(path.join(tmpdir(), 'helm-bali-enrichment-'));
  try {
    const fixture = runScript('bali-pilot-import-preview-fixture.ts', [url], url);
    assert.equal(fixture.status, 0, fixture.stderr);

    const baselineBefore = readFileSync(checkpoint);
    const refused = runScript('bali-pilot-import-preview.ts', ['--enrichment', enrichmentFile, path.dirname(checkpoint)], url);
    assert.notEqual(refused.status, 0, 'enrichment must not write over the baseline');
    assert.match(refused.stderr, /Refusing: write an enriched preview to its own outDir/);
    const nested = runScript('bali-pilot-import-preview.ts', ['--enrichment', enrichmentFile, path.join(path.dirname(checkpoint), 'enriched')], url);
    assert.notEqual(nested.status, 0, 'enrichment must not write inside the baseline folder');
    assert.match(nested.stderr, /Refusing: write an enriched preview to its own outDir/);
    assert.ok(!existsSync(path.join(path.dirname(checkpoint), 'enriched')));
    assert.ok(readFileSync(checkpoint).equals(baselineBefore), 'baseline checkpoint must be untouched');

    const unblocking = JSON.parse(readFileSync(enrichmentFile, 'utf8'));
    unblocking.outcomeHolds['uluwatu--uluwatu-surf-villas'].outcome = 'proposed_draft_create_pending_identity_clearance';
    const unblockingFile = path.join(alteredDir, 'unblocking.json');
    writeFileSync(unblockingFile, JSON.stringify(unblocking));
    const unblocked = runScript('bali-pilot-import-preview.ts', ['--enrichment', unblockingFile, path.join(alteredDir, 'out')], url);
    assert.notEqual(unblocked.status, 0, 'an enrichment hold must not unblock a lead');
    assert.match(unblocked.stderr, /enrichment holds may only block a lead/);

    const written = runScript('bali-pilot-import-preview.ts', ['--enrichment', enrichmentFile, outDir], url);
    assert.equal(written.status, 0, written.stderr);
    const preview = JSON.parse(readFileSync(path.join(outDir, 'preview.json'), 'utf8'));
    const expectedSha = createHash('sha256').update(readFileSync(enrichmentFile, 'utf8').replace(/\r\n/g, '\n')).digest('hex');
    assert.equal(preview.enrichment.sha256, expectedSha);
    assert.equal(preview.counts.link_existing_property, 1);
    assert.equal(preview.counts.proposed_draft_create_pending_identity_clearance, 24);
    assert.equal(preview.counts.blocked, 3);
    assert.equal(preview.counts.applicable, 0);
    assert.deepEqual(
      [preview.gapChanges.closed, preview.gapChanges.closedPendingReview, preview.gapChanges.stillOpenWithNewEvidence, preview.gapChanges.outcomeChanges],
      [5, 28, 3, 0],
    );
    assert.deepEqual(preview.database.tablesChangedDuringPreview, []);
    assert.equal(preview.database.alila.id, ALILA_PLACE_ID);
    assert.equal(preview.database.manualRates[0].amount, '9000000.000000');
    assert.deepEqual(preview.database.publishedBali, []);

    const outcomes: Row[] = preview.outcomes;
    const drafts = outcomes.filter((o) => o.outcome === 'proposed_draft_create_pending_identity_clearance');
    assert.ok(drafts.every((o) => o.importFields.nameAr.status === 'editorial_draft' && o.importFields.nameAr.officialArabicName === null));
    assert.ok(drafts.every((o) => o.contractCheck.valid), 'draft rows satisfy helm.catalog.import.v1');
    assert.equal(outcomes.filter((o) => o.importFields.nameAr.pronunciationReview === true).length, 6);
    const withCoordinates = (status: string) =>
      outcomes.filter((o) => o.importFields.coordinates.status === status).map((o) => o.seedId).sort();
    assert.deepEqual(withCoordinates('verified_corroborated'), [
      'canggu--the-bali-dream-villa-resort-echo-beach-canggu', 'seminyak--disini-luxury-spa-villas',
      'seminyak--pradha-villas-seminyak', 'ubud--ubud-padi-villas', 'uluwatu--mahi-mahi-villa-suites',
    ]);
    assert.deepEqual(withCoordinates('verified_official_only'), [
      'seminyak--the-wolas-villas', 'ubud--adiwana-bisma', 'uluwatu--uluwatu-surf-villas',
    ]);
    for (const o of outcomes) {
      for (const field of ['addressText', 'coordinates']) {
        if (['conflicted', 'inconclusive', 'missing', 'candidate_only'].includes(o.importFields[field].status)) {
          assert.equal(o.importFields[field].value ?? null, null, `${o.seedId} ${field} must stay blank`);
        }
      }
    }
    const bySeed = (id: string) => outcomes.find((o) => o.seedId === id)!;
    assert.ok(Object.values(bySeed('uluwatu--alila-villas-uluwatu').importFields).every((f) => f.status === 'not_applicable'));
    assert.equal(bySeed('uluwatu--uluwatu-surf-villas').outcome, 'blocked');
    assert.equal(bySeed('canggu--villa-berawa').importFields.addressText.status, 'candidate_only');
    assert.equal(bySeed('canggu--villa-m-bali-umalas').importFields.destinationSlug.status, 'pending_decision');
    const pending = outcomes.filter((o) => o.outcome !== 'link_existing_property');
    assert.equal(pending.length, 27);
    assert.ok(pending.every((o) => o.remainingEvidence.identity.some((e: string) => e.startsWith('Unpublished-record match: pending'))));

    const check = runScript('bali-pilot-import-preview.ts', ['--check', '--enrichment', enrichmentFile, outDir], url);
    assert.equal(check.status, 0, check.stderr);
    assert.equal(JSON.parse(check.stdout).check, 'pass');

    const altered = JSON.parse(readFileSync(enrichmentFile, 'utf8'));
    altered.checkedOn = '2000-01-01';
    const alteredFile = path.join(alteredDir, 'enrichment.json');
    writeFileSync(alteredFile, JSON.stringify(altered));
    const mismatch = runScript('bali-pilot-import-preview.ts', ['--check', '--enrichment', alteredFile, outDir], url);
    assert.notEqual(mismatch.status, 0, '--check must fail when the evidence file changes');
    assert.match(mismatch.stderr, /enrichment file differs from the saved preview/);
  } finally {
    rmSync(outDir, { recursive: true, force: true });
    rmSync(alteredDir, { recursive: true, force: true });
    await dropDatabase(name);
  }
});
