/**
 * Emit the §14 Bangkok curated seed import report from transform + import artifacts.
 *
 * Usage:
 *   npx tsx scripts/report-bangkok-curated-seed.ts
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function readJson(filePath: string): Record<string, unknown> | null {
  if (!existsSync(filePath)) return null;
  return JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, unknown>;
}

async function main() {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const bangkokDir = path.join(repoRoot, 'data/imports/thailand/bangkok');
  const transform = readJson(path.join(bangkokDir, 'curated-seed-transform-report.json')) ?? {};
  const imported = readJson(path.join(bangkokDir, 'curated-seed-import-report.json'));

  const dining = readJson(path.join(bangkokDir, 'curated-dining-seed.v1.json'));
  const activities = readJson(path.join(bangkokDir, 'curated-activities-seed.v1.json'));
  const nightlife = readJson(path.join(bangkokDir, 'curated-nightlife-seed.v1.json'));

  const diningCount = Array.isArray(dining?.venues) ? dining.venues.length : 0;
  const activityCount = Array.isArray(activities?.activities) ? activities.activities.length : 0;
  const nightlifeCount = Array.isArray(nightlife?.venues) ? nightlife.venues.length : 0;

  const report = {
    title: 'HELM Bangkok Curated Destination Database — import report',
    generatedAt: new Date().toISOString(),
    totals: {
      recordsProcessed: transform.processed ?? diningCount + activityCount + nightlifeCount,
      recordsSuccessfullyImported:
        imported
          ? Number((imported.import as { dining?: { count?: number } })?.dining?.count ?? 0)
            + Number((imported.import as { activities?: { count?: number } })?.activities?.count ?? 0)
            + Number((imported.import as { nightlife?: { count?: number } })?.nightlife?.count ?? 0)
          : diningCount + activityCount + nightlifeCount,
      recordsUpdated: imported
        ? Number((imported.import as { dining?: { updated?: number } })?.dining?.updated ?? 0)
          + Number((imported.import as { activities?: { updated?: number } })?.activities?.updated ?? 0)
          + Number((imported.import as { nightlife?: { updated?: number } })?.nightlife?.updated ?? 0)
        : null,
      recordsCreated: imported
        ? Number((imported.import as { dining?: { created?: number } })?.dining?.created ?? 0)
          + Number((imported.import as { activities?: { created?: number } })?.activities?.created ?? 0)
          + Number((imported.import as { nightlife?: { created?: number } })?.nightlife?.created ?? 0)
        : null,
      recordsRejected: Array.isArray(transform.rejected) ? transform.rejected.length : 0,
      duplicateRecordsPrevented: 'handled by externalKey + normalized-name upserts in seed writers',
      publishedFromCuratedSeed: imported?.publishedFromCuratedSeed ?? 'run import-bangkok-curated-seed.ts',
      autoPublished: false,
    },
    recordsPerCategory: transform.byCategory ?? {},
    recordsPerVenueType: transform.byVenueType ?? {
      dining: diningCount,
      activity: activityCount,
      nightlife_and_rooftop: nightlifeCount,
    },
    quality: {
      recordsPassingQualityScreening: transform.qualityScreenPassed ?? null,
      recordsRequiringVerification: transform.requiringVerification ?? null,
      qualityHold: transform.qualityHold ?? null,
      pendingReview: transform.pendingReview ?? null,
    },
    missingFields: {
      missingRatings: transform.missingRating ?? null,
      missingPrices: transform.missingPrice ?? null,
      missingUrls: transform.missingUrl ?? null,
      missingCoordinates: transform.missingCoordinates ?? null,
      missingOpeningHours: transform.missingHours ?? null,
    },
    databaseMigrations: [
      'supabase/migrations/20261211160000_bangkok_curated_seed_lifecycle.sql',
    ],
    modifiedFiles: [
      'services/helm-backend/src/modules/catalog/domain/lifecycle.ts',
      'services/helm-backend/src/modules/catalog/domain/dining-seed.ts',
      'services/helm-backend/src/modules/catalog/domain/activity-seed.ts',
      'services/helm-backend/src/modules/catalog/domain/nightlife-seed.ts',
      'services/helm-backend/src/modules/catalog/domain/bangkok-curated-seed.transform.ts',
      'services/helm-backend/src/modules/catalog/infrastructure/dining-seed.writer.ts',
      'services/helm-backend/src/modules/catalog/infrastructure/activity-seed.writer.ts',
      'services/helm-backend/src/modules/catalog/infrastructure/nightlife-seed.writer.ts',
      'services/helm-backend/scripts/transform-bangkok-curated-seed.ts',
      'services/helm-backend/scripts/import-bangkok-curated-seed.ts',
      'services/helm-backend/scripts/report-bangkok-curated-seed.ts',
      'services/helm-backend/scripts/publish-bangkok-nightlife.ts',
      'data/imports/thailand/bangkok/helm_bangkok_seed.v1.json',
      'data/imports/thailand/bangkok/curated-dining-seed.v1.json',
      'data/imports/thailand/bangkok/curated-activities-seed.v1.json',
      'data/imports/thailand/bangkok/curated-nightlife-seed.v1.json',
      'docs/ops/bangkok-curated-loop.md',
    ],
    apiChanges: [
      'Lifecycle enum adds quality_hold (admin transition + OpenAPI via LIFECYCLE_STATUSES)',
      'No new traveler endpoints; public catalog remains published-only',
    ],
    uiChanges: [
      'None this PR (reuse Discover destination browse + place detail; branded Must Visit sections deferred for design approval)',
    ],
    aiPlannerIntegrationChanges: [
      'No planner rewrite; Bangkok personalize continues to use published curated inventory only',
      'Curated seed rows stay invisible to travelers until staff verification + publish bar',
    ],
    travelerVisibility: {
      onlyPublishedAppearInRecommendations: true,
      curatedSeedExpectedPublishedCount: 0,
    },
    adminWorkflow:
      'Staff verify pins/hours/maps via existing admin catalog APIs, transition quality_hold → pending_verification → verified → approved → published when dining/activity/nightlife publish bars pass.',
    importReport: imported,
    remainingIssues: [
      'All 64 curated seed records lack verified lat/lng and opening hours',
      'Maps URLs are generated search URLs (not place-verified)',
      'Arabic names currently mirror English until editorial translation',
      'Thin verified Bangkok pilot inventory remains the only publishable traveler set until enrichment',
    ],
  };

  const outPath = path.join(bangkokDir, 'curated-seed-section14-report.json');
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  const mdPath = path.join(repoRoot, 'docs/ops/bangkok-curated-seed-report.md');
  const md = `# Bangkok curated seed import report

Generated: ${report.generatedAt}

## Totals

- Records processed: **${report.totals.recordsProcessed}**
- Successfully transformed/imported: **${report.totals.recordsSuccessfullyImported}**
- Updated (last import): **${report.totals.recordsUpdated ?? 'n/a — run import'}**
- Created (last import): **${report.totals.recordsCreated ?? 'n/a — run import'}**
- Rejected: **${report.totals.recordsRejected}**
- Auto-published: **false** (fail-closed)
- Published from curated seed: **${report.totals.publishedFromCuratedSeed}**

## Categories / types

\`\`\`json
${JSON.stringify({ categories: report.recordsPerCategory, venueTypes: report.recordsPerVenueType }, null, 2)}
\`\`\`

## Quality

\`\`\`json
${JSON.stringify(report.quality, null, 2)}
\`\`\`

## Missing fields

\`\`\`json
${JSON.stringify(report.missingFields, null, 2)}
\`\`\`

## Remaining issues

${report.remainingIssues.map((i) => `- ${i}`).join('\n')}

## Admin path

${report.adminWorkflow}

Machine-readable JSON: \`data/imports/thailand/bangkok/curated-seed-section14-report.json\`
`;
  writeFileSync(mdPath, md, 'utf8');
  console.log(JSON.stringify({ json: outPath, markdown: mdPath, totals: report.totals, quality: report.quality }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
