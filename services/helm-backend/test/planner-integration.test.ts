import { PHUKET_TRANSFER_TEST_FIXTURE } from './support/planner-transfers-fixture';
/**
 * Prompt 5 planner DB integration — disposable Postgres, zero skips when DATABASE_URL set.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/infrastructure/adapters/drizzle/schema.ts';
import { AllInBudgetService } from '../src/modules/planner/application/all-in-budget.service.ts';
import { PlannerAssemblyService } from '../src/modules/planner/application/planner-assembly.service.ts';
import { HotelLiveQuotesService } from '../src/modules/planner/application/hotel-live-quotes.service.ts';
import { LiveItineraryBudgetService } from '../src/modules/planner/application/live-itinerary-budget.service.ts';
import { LiveItinerarySearchOrchestrator } from '../src/modules/planner/application/live-itinerary-search.orchestrator.ts';
import { PlannerPreviewIssuerService } from '../src/modules/planner/application/planner-preview-issuer.service.ts';
import { PlannerPreviewRepository } from '../src/modules/planner/infrastructure/planner-preview.repository.ts';
import { SerpApiRoundTripQuotesService } from '../src/modules/planner/application/serpapi-round-trip-quotes.service.ts';
import { PlannerGenerateService } from '../src/modules/planner/application/planner-generate.service.ts';
import { ItineraryScheduleValidator } from '../src/modules/planner/application/itinerary-schedule.validator.ts';
import { PlannerRepository } from '../src/modules/planner/infrastructure/planner.repository.ts';
import { EstimateService } from '../src/modules/pricing/application/estimate.service.ts';
import { PricingRepository } from '../src/modules/pricing/infrastructure/pricing.repository.ts';
import type { AppEnv } from '../src/infrastructure/config/env.ts';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';
import {
  advanceLifecycle,
  seedPlannerPhuketFixtures,
} from './support/planner-phuket-fixtures.ts';

const databaseUrl = process.env.DATABASE_URL;

async function applyMigrations(targetUrl: string) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const migrationsDir = path.join(repoRoot, 'supabase/migrations');
  const files = listPlainPostgresMigrationFiles(repoRoot);
  const client = postgres(targetUrl, { max: 1 });
  try {
    for (const file of files) {
      await client.unsafe(readFileSync(path.join(migrationsDir, file), 'utf8'));
    }
  } finally {
    await client.end({ timeout: 1 });
  }
}

test('Prompt 5 planner integration: generate, filters, serviceDate, stale eligibility', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_planner_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let client: ReturnType<typeof postgres> | undefined;
  let primaryError: unknown;

  try {
    await adminSql.unsafe(`create database "${disposableDb}"`);
    const u = new URL(databaseUrl);
    u.pathname = `/${disposableDb}`;
    const disposableUrl = u.toString();
    await applyMigrations(disposableUrl);

    client = postgres(disposableUrl, { max: 1 });
    await client`select set_config('catalog.content_write_helper', '1', false)`;
    const db = drizzle(client, { schema });
    const pricingRepo = new PricingRepository(db as never);
    const estimates = new EstimateService(pricingRepo);
    const plannerRepo = new PlannerRepository(db as never);
    const env = {
      PLANNER_ALL_IN_MOCK_BUDGET_ENABLED: false,
    } as AppEnv;
    const validator = new ItineraryScheduleValidator(PHUKET_TRANSFER_TEST_FIXTURE);
    const allInBudget = new AllInBudgetService(pricingRepo);
    const hotelQuotes = new HotelLiveQuotesService(plannerRepo, env);
    const liveBudget = new LiveItineraryBudgetService(
      plannerRepo, pricingRepo, estimates, hotelQuotes, new SerpApiRoundTripQuotesService(env), env,
    );
    const assembly = new PlannerAssemblyService(
      plannerRepo, pricingRepo, estimates, validator, allInBudget, liveBudget,
    );
    const planner = new PlannerGenerateService(
      plannerRepo,
      pricingRepo,
      estimates,
      validator,
      allInBudget,
      liveBudget,
      hotelQuotes,
      new PlannerPreviewIssuerService(new PlannerPreviewRepository(db), env),
      new LiveItinerarySearchOrchestrator(env),
      assembly,
      env,
    );

    const ids = await seedPlannerPhuketFixtures(client);

    await t.test('exact dates happy path is stable and complete', async () => {
      const req = {
        destination: 'phuket' as const,
        dateMode: 'exact' as const,
        checkIn: '2026-08-10',
        checkOut: '2026-08-12',
        adults: 2,
        childrenAges: [8],
        interests: ['nature', 'culture'] as const,
        pace: 'relaxed' as const,
        budgetInclusions: ['stays', 'activities'] as const,
        // asOf on/after visit so open rate windows remain quotable
        asOfDate: '2026-08-15',
        displayCurrency: 'THB',
        restrictions: {
          dietary: ['vegetarian'],
          accessibility: ['wheelchair'],
          safety: ['life_jacket'],
        },
      };
      const a = await planner.generate(req);
      const b = await planner.generate(req);
      if (a.outcome !== 'validated_complete') {
        console.error(
          'happy-path debug',
          JSON.stringify(
            {
              outcome: a.outcome,
              limitations: a.limitations,
              missing: (a.estimate as { completeness?: { missing?: unknown } })?.completeness?.missing,
              lines: (a.estimate as { lineItems?: unknown })?.lineItems,
              selected: a.selected,
            },
            null,
            2,
          ),
        );
      }
      assert.equal(a.outcome, 'validated_complete');
      assert.equal(a.aiProviderCalls, 0);
      assert.deepEqual(a.selected?.accommodationUnitId, b.selected?.accommodationUnitId);
      assert.equal(a.selectedCheckIn, '2026-08-10');
      const lines = (a.estimate as { lineItems?: Array<{ kind: string; sourceAmount: string | null }> })
        .lineItems;
      const expLine = lines?.find((l) => l.kind === 'experience' && l.sourceAmount === '1800');
      assert.ok(expLine, 'expected visit-date experience rate 1800');
    });

    await t.test('flexible month returns datesEvaluated and picks deterministically', async () => {
      const res = await planner.generate({
        destination: 'help_me_choose',
        dateMode: 'flexible_month',
        preferredMonth: 8,
        preferredYear: 2026,
        nights: 2,
        adults: 2,
        asOfDate: '2026-07-01',
        displayCurrency: 'THB',
        restrictions: {
          dietary: ['vegetarian'],
          accessibility: ['wheelchair'],
          safety: ['life_jacket'],
        },
      });
      assert.ok(res.datesEvaluated.includes('2026-08-01'));
      assert.notEqual(res.outcome, 'no_match');
    });

    await t.test('cross-month stay prices nights across Jan/Feb + one-time cleaning', async () => {
      const res = await planner.generate({
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2026-01-30',
        checkOut: '2026-02-02',
        adults: 2,
        // asOf inside open rate windows (Jan v1 closes 2026-02-01)
        asOfDate: '2026-01-20',
        displayCurrency: 'THB',
        pace: 'relaxed',
        restrictions: {
          dietary: ['vegetarian'],
          accessibility: ['wheelchair'],
          safety: ['life_jacket'],
        },
      });
      assert.equal(
        res.outcome,
        'validated_complete',
        `missing=${JSON.stringify((res.estimate as { completeness?: { missing?: unknown } })?.completeness?.missing)}`,
      );
      const lines = (res.estimate as { lineItems: Array<{ kind: string }> }).lineItems;
      assert.ok(lines.some((l) => l.kind === 'cleaning_fee'));
      assert.equal(lines.filter((l) => l.kind === 'accommodation_night').length, 3);
    });

    await t.test('EstimateService serviceDate differs from asOf for experiences', async () => {
      const asOfOnly = await estimates.calculate({
        party: { adults: 2, children: 0 },
        stay: {
          checkIn: '2026-08-10',
          checkOut: '2026-08-11',
          placeId: ids.hotelId,
          accommodationUnitId: ids.unitId,
          offerId: ids.stayOfferId,
          occupancyCode: '2a',
          currency: 'THB',
        },
        experiences: [{ experienceId: ids.experienceId, offerId: ids.expOfferId }],
        asOfDate: '2026-07-01',
        displayCurrency: 'THB',
      });
      const visitDated = await estimates.calculate({
        party: { adults: 2, children: 0 },
        stay: {
          checkIn: '2026-08-10',
          checkOut: '2026-08-11',
          placeId: ids.hotelId,
          accommodationUnitId: ids.unitId,
          offerId: ids.stayOfferId,
          occupancyCode: '2a',
          currency: 'THB',
        },
        experiences: [
          {
            experienceId: ids.experienceId,
            offerId: ids.expOfferId,
            serviceDate: '2026-08-10',
          },
        ],
        asOfDate: '2026-07-01',
        displayCurrency: 'THB',
      });
      const asOfAmt = asOfOnly.lineItems.find((l) => l.kind === 'experience')?.sourceAmount;
      const visitAmt = visitDated.lineItems.find((l) => l.kind === 'experience')?.sourceAmount;
      assert.equal(asOfAmt, '1000');
      assert.equal(visitAmt, '1800');
    });

    await t.test('occupancy too large → multiple_units_required no_match', async () => {
      const res = await planner.generate({
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2026-08-10',
        checkOut: '2026-08-12',
        adults: 8,
        childrenAges: [2, 3, 4, 5],
        asOfDate: '2026-07-01',
        displayCurrency: 'THB',
      });
      assert.equal(res.outcome, 'no_match');
      assert.ok(
        res.blockingConstraints.some((b) => b.code === 'multiple_units_required') ||
          res.limitations.some((l) => l.code === 'multiple_units_required'),
      );
    });

    await t.test('unknown mandatory accessibility excludes and explains verification', async () => {
      // Strip accessibility facts from every Phuket stay under this destination —
      // fixture hotels plus migration planner stays must not silently satisfy wheelchair needs.
      const unknownAmenities = JSON.stringify(['safety:verified', 'min_age:0']);
      const previousAmenities = await client!`
        select pad.place_id::text as place_id, pad.amenities
        from catalog.place_accommodation_details pad
        join catalog.places p on p.id = pad.place_id
        where p.destination_id = ${ids.destId}::uuid
          and p.category = 'accommodation'
      `;
      try {
        await client!`
          update catalog.place_accommodation_details pad
          set amenities = ${unknownAmenities}::jsonb
          from catalog.places p
          where pad.place_id = p.id
            and p.destination_id = ${ids.destId}::uuid
            and p.category = 'accommodation'
        `;
        const res = await planner.generate({
          destination: 'phuket',
          dateMode: 'exact',
          checkIn: '2026-08-10',
          checkOut: '2026-08-12',
          adults: 2,
          asOfDate: '2026-07-01',
          displayCurrency: 'THB',
          restrictions: { accessibility: ['wheelchair'] },
        });
        assert.equal(res.outcome, 'no_match');
        assert.ok(
          [...res.limitations, ...res.blockingConstraints].some(
            (l) => l.code === 'verification_required',
          ),
        );
      } finally {
        for (const row of previousAmenities as Array<{ place_id: string; amenities: unknown }>) {
          await client!`
            update catalog.place_accommodation_details
            set amenities = ${JSON.stringify(row.amenities)}::jsonb
            where place_id = ${row.place_id}::uuid
          `;
        }
      }
    });

    await t.test('unpublished ancestor hides inventory', async () => {
      // Bypass lifecycle trigger: mark destination non-public for ancestry checks.
      await client!`select set_config('catalog.content_write_helper', '1', false)`;
      await client!`
        update catalog.destinations
        set lifecycle_status = 'archived', published_at = null
        where id = ${ids.destId}::uuid
      `;
      const res = await planner.generate({
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2026-08-10',
        checkOut: '2026-08-12',
        adults: 2,
        asOfDate: '2026-07-01',
        displayCurrency: 'THB',
      });
      assert.equal(res.outcome, 'no_match');
      await client!`
        update catalog.destinations
        set lifecycle_status = 'draft', published_at = null
        where id = ${ids.destId}::uuid
      `;
      await advanceLifecycle(client!, 'catalog.destinations', ids.destId);
    });

    await t.test('hard budget rejects incomplete estimate (missing FX)', async () => {
      await client!`delete from pricing.fx_references where base_currency = 'THB' and quote_currency = 'EGP'`;
      const res = await planner.generate({
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2026-08-10',
        checkOut: '2026-08-12',
        adults: 2,
        budgetKind: 'hard_cap',
        budgetAmountMinor: 999_999_999,
        budgetCurrency: 'EGP',
        displayCurrency: 'EGP',
        asOfDate: '2026-07-01',
        pace: 'relaxed',
        restrictions: {
          dietary: ['vegetarian'],
          accessibility: ['wheelchair'],
          safety: ['life_jacket'],
        },
      });
      assert.ok(
        res.outcome === 'no_match' || res.outcome === 'validated_incomplete_estimate',
        `unexpected outcome ${res.outcome}`,
      );
      if (res.outcome === 'no_match') {
        assert.ok(
          [...res.blockingConstraints, ...res.limitations].some(
            (l) =>
              l.code === 'hard_budget_incomplete_estimate' ||
              l.code === 'missing_fx' ||
              /fx|incomplete/i.test(l.message),
          ),
        );
      } else {
        assert.equal(res.hardBudgetFit, false);
        assert.ok(
          (res.estimate as { completeness?: { hardBudgetEligible?: boolean } })?.completeness
            ?.hardBudgetEligible === false,
        );
      }
      await client`
        insert into pricing.fx_references (base_currency, quote_currency, rate, effective_on, source)
        values ('THB', 'EGP', 1.5, '2026-01-01', 'staff_approved_sheet')
      `;
    });

    await t.test('expired primary offers give way to available stay and visit-date alternatives', async () => {
      const expiredStay = '00000000-0000-4000-8000-000000000001';
      const expiredExperience = '00000000-0000-4000-8000-000000000002';
      await client!`
        insert into pricing.offers (
          id, subject_kind, accommodation_unit_id, experience_id, supplier_id, code, name_en, availability_status, is_active
        ) values
          (${expiredStay}::uuid, 'accommodation_unit', ${ids.unitId}::uuid, null, ${ids.supplierId}::uuid,
           'expired-stay', 'Old Stay', 'available', true),
          (${expiredExperience}::uuid, 'experience', null, ${ids.experienceId}::uuid, ${ids.supplierId}::uuid,
           'expired-activity', 'Old Activity', 'available', true)
      `;
      await client!`
        insert into pricing.offer_rate_versions (
          offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
          amount_kind, amount, currency, tax_inclusion, effective_from, effective_until, verification_status
        ) values
          (${expiredStay}::uuid, 1, 'base', 'unit', '2a', 'per_night',
           'supplier_provided', 500, 'THB', 'exclusive', '2026-01-01', '2026-08-01', 'manual_verified'),
          (${expiredExperience}::uuid, 1, 'base', 'adult', 'any', 'per_person',
           'supplier_provided', 500, 'THB', 'exclusive', '2026-01-01', '2026-08-01', 'manual_verified')
      `;
      let sawBothPrimaryOffers = false;
      const result = await planner.generate({
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2026-08-10',
        checkOut: '2026-08-12',
        adults: 2,
        pace: 'relaxed',
        asOfDate: '2026-07-01',
        displayCurrency: 'THB',
        restrictions: { accessibility: ['wheelchair'] },
      }, {
        afterShortlist: ({ stays, experiences }) => {
          sawBothPrimaryOffers =
            stays.some((stay) => stay.offerId === expiredStay) &&
            experiences.some((experience) => experience.offerId === expiredExperience);
        },
      });
      assert.equal(sawBothPrimaryOffers, true);
      assert.equal(result.outcome, 'validated_complete', JSON.stringify(result.blockingConstraints));
      assert.equal(result.selected?.stayOfferId, ids.stayOfferId);
      assert.equal(result.selected?.experiences[0]?.offerId, ids.expOfferId);
      await client!`
        update pricing.offers set is_active = false
        where id in (${expiredStay}::uuid, ${expiredExperience}::uuid)
      `;
    });

    await t.test('mandatory catalog change after shortlist prevents a stale selection', async () => {
      let mutationRan = false;
      const res = await planner.generate({
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2026-08-10',
        checkOut: '2026-08-11',
        adults: 2,
        pace: 'relaxed',
        asOfDate: '2026-07-01',
        displayCurrency: 'THB',
        restrictions: {
          accessibility: ['wheelchair'],
        },
      }, {
        afterShortlist: async ({ experiences }) => {
          assert.ok(experiences.some(({ experienceId }) => experienceId === ids.experienceId));
          await client!`
            update catalog.place_activity_details
            set suitable_for = array_remove(suitable_for, 'accessibility:wheelchair')
            where place_id = ${ids.activityPlaceId}::uuid
          `;
          mutationRan = true;
        },
      });
      assert.equal(mutationRan, true);
      assert.equal(res.outcome, 'no_match');
      assert.ok(res.blockingConstraints.some((item) => item.code === 'stale_eligibility'));
      assert.equal(res.selected, undefined);
    });
  } catch (err) {
    primaryError = err;
  } finally {
    if (client) await client.end({ timeout: 1 }).catch(() => undefined);
    await adminSql.unsafe(`drop database if exists "${disposableDb}"`).catch(() => undefined);
    await adminSql.end({ timeout: 1 }).catch(() => undefined);
  }

  if (primaryError) throw primaryError;
});
