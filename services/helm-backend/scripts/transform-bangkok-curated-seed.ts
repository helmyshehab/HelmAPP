/**
 * Copy helm_bangkok_seed.json into data/imports and emit helm.*.seed.v1 curated files.
 *
 * Usage:
 *   npx tsx scripts/transform-bangkok-curated-seed.ts
 *   npx tsx scripts/transform-bangkok-curated-seed.ts --input C:\path\helm_bangkok_seed.json
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { diningSeedSchema } from '../src/modules/catalog/domain/dining-seed.ts';
import { activitySeedSchema } from '../src/modules/catalog/domain/activity-seed.ts';
import { nightlifeSeedSchema } from '../src/modules/catalog/domain/nightlife-seed.ts';
import { transformBangkokCuratedSeed } from '../src/modules/catalog/domain/bangkok-curated-seed.transform.ts';

function argValue(flag: string): string | null {
  const idx = process.argv.indexOf(flag);
  if (idx < 0) return null;
  return process.argv[idx + 1] ?? null;
}

async function main() {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const outDir = path.join(repoRoot, 'data/imports/thailand/bangkok');
  mkdirSync(outDir, { recursive: true });

  const defaultDesktop = path.join(
    process.env.USERPROFILE ?? process.env.HOME ?? '',
    'Desktop',
    'helm_bangkok_seed.json',
  );
  const inputPath = argValue('--input')
    ?? (path.join(outDir, 'helm_bangkok_seed.v1.json'));
  const sourcePath = argValue('--input') ?? defaultDesktop;

  let rawText: string;
  try {
    rawText = readFileSync(sourcePath, 'utf8');
  } catch {
    rawText = readFileSync(path.join(outDir, 'helm_bangkok_seed.v1.json'), 'utf8');
  }

  const raw = JSON.parse(rawText) as unknown;
  const transformed = transformBangkokCuratedSeed(raw);

  const seedCopyPath = path.join(outDir, 'helm_bangkok_seed.v1.json');
  if (path.resolve(sourcePath) !== path.resolve(seedCopyPath)) {
    writeFileSync(seedCopyPath, `${JSON.stringify(raw, null, 2)}\n`, 'utf8');
  }

  const diningPath = path.join(outDir, 'curated-dining-seed.v1.json');
  const activitiesPath = path.join(outDir, 'curated-activities-seed.v1.json');
  const nightlifePath = path.join(outDir, 'curated-nightlife-seed.v1.json');
  const reportPath = path.join(outDir, 'curated-seed-transform-report.json');

  const dining = diningSeedSchema.parse(transformed.dining);
  const activities = activitySeedSchema.parse(transformed.activities);
  const nightlife = nightlifeSeedSchema.parse(transformed.nightlife);

  writeFileSync(diningPath, `${JSON.stringify(dining, null, 2)}\n`, 'utf8');
  writeFileSync(activitiesPath, `${JSON.stringify(activities, null, 2)}\n`, 'utf8');
  writeFileSync(nightlifePath, `${JSON.stringify(nightlife, null, 2)}\n`, 'utf8');
  writeFileSync(reportPath, `${JSON.stringify(transformed.report, null, 2)}\n`, 'utf8');

  console.log(JSON.stringify({
    input: sourcePath,
    seedCopy: seedCopyPath,
    diningPath,
    activitiesPath,
    nightlifePath,
    reportPath,
    report: transformed.report,
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
