import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { adaptExpansionResearchSeed } from '../src/modules/catalog/domain/expansion-research-seed.ts';
import { loadExpansionResearchIdentityIndex } from './expansion-research-identity-index.ts';

async function main(): Promise<void> {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const seedPath = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.join(repoRoot, 'data/research/helm_expansion_seed_v2.json');
  const outDir = process.argv[3]
    ? path.resolve(process.argv[3])
    : path.join(repoRoot, 'data/research/out');

  const raw = readFileSync(seedPath);
  const sourceSha256 = createHash('sha256').update(raw).digest('hex');
  const identityDatabaseUrl = process.env.HELM_EXPANSION_IDENTITY_DATABASE_URL;
  const identityIndex = identityDatabaseUrl ? await loadExpansionResearchIdentityIndex(identityDatabaseUrl) : [];
  const result = adaptExpansionResearchSeed(JSON.parse(raw.toString('utf8')), { sourceSha256, identityIndex });

  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    path.join(outDir, 'expansion-v2-research-records.json'),
    `${JSON.stringify({
      formatVersion: result.formatVersion,
      sourceFile: 'helm_expansion_seed_v2.json',
      sourceSha256,
      applyAuthorized: false,
      records: result.records,
    }, null, 2)}\n`,
  );
  writeFileSync(
    path.join(outDir, 'expansion-v2-dry-run.preview.json'),
    `${JSON.stringify(result.preview, null, 2)}\n`,
  );

  const summary = {
    ok: result.ok,
    sourceSha256,
    indexedPlaces: identityIndex.length,
    proposedIdentityLinks: result.preview.counts.proposedIdentityLinks,
    records: result.preview.counts.records,
    applicable: result.preview.counts.applicable,
    quarantine: result.preview.quarantine,
    invalid: result.preview.invalid.length,
    genericConcepts: result.preview.genericConcepts,
    proposedCreate: result.preview.counts.proposedCreate,
    proposedUpdate: result.preview.counts.proposedUpdate,
    skip: result.preview.counts.skip,
    conflict: result.preview.counts.conflict,
    duplicate: result.preview.counts.duplicate,
    airportsMissing: result.preview.airports.filter((airport) => !airport.present),
    corridorsMissing: result.preview.corridors.filter((corridor) => !corridor.present),
    baliSeedLeads: result.preview.baliSeedLeads,
  };
  console.log(JSON.stringify(summary, null, 2));
  if (!result.ok) process.exitCode = 1;
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
