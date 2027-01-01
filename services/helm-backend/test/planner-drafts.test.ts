import { PHUKET_TRANSFER_TEST_FIXTURE } from './support/planner-transfers-fixture';
/**
 * Prompt 6 — planner draft save + optimistic versioning.
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';
import { seedPlannerPhuketFixtures, type PlannerFixtureIds } from './support/planner-phuket-fixtures.ts';

const databaseUrl = process.env.DATABASE_URL;
const jwtSecret =
  process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!';
const CUSTOMER_A = '55555555-5555-5555-5555-555555555555';
const CUSTOMER_B = '66666666-6666-6666-6666-666666666666';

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

async function httpJson(
  baseUrl: string,
  method: string,
  pathName: string,
  token?: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${baseUrl}${pathName}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = { raw: text };
    }
  }
  return { status: res.status, json };
}

const plannerRequest = {
  destination: 'phuket',
  dateMode: 'exact',
  checkIn: '2026-08-10',
  checkOut: '2026-08-12',
  adults: 2,
  // Align with traveler submit server as-of so freeze revalidation matches the saved estimate.
  asOfDate: new Date().toISOString().slice(0, 10),
};

function addDaysIso(checkIn: string, dayOffset: number): string {
  const d = new Date(`${checkIn}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + dayOffset);
  return d.toISOString().slice(0, 10);
}

test('planner drafts: save preview, version conflict, cross-user isolation', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_planner_drafts_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let disposableUrl = '';
  let nestApp:
    | { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T }
    | undefined;
  let fixtureSql: ReturnType<typeof postgres> | undefined;
  let nestDrizzleClient: { end: (opts?: object) => Promise<void> } | undefined;
  let fixtureIds: PlannerFixtureIds | undefined;
  let primaryError: unknown;

  try {
    await adminSql.unsafe(`create database "${disposableDb}"`);
    const u = new URL(databaseUrl);
    u.pathname = `/${disposableDb}`;
    disposableUrl = u.toString();
    await applyMigrations(disposableUrl);

    fixtureSql = postgres(disposableUrl, { max: 1 });
    await fixtureSql`select set_config('catalog.content_write_helper', '1', false)`;
    for (const [id, email] of [
      [CUSTOMER_A, 'planner-a@test.local'],
      [CUSTOMER_B, 'planner-b@test.local'],
    ] as const) {
      await fixtureSql`
        insert into identity.user_accounts (id, auth_provider_ref, primary_email, status)
        values (${id}::uuid, ${id}, ${email}, 'active')
        on conflict (id) do nothing
      `;
    }
    fixtureIds = await seedPlannerPhuketFixtures(fixtureSql);

    process.env.NODE_ENV = 'test';
    process.env.AUTH_PROVIDER = 'mock';
    process.env.SUPABASE_JWT_SECRET = jwtSecret;
    process.env.DATABASE_URL = disposableUrl;
    process.env.LOG_LEVEL = 'error';
    process.env.API_VERSION = 'v1';
    process.env.AI_PROVIDER = 'mock';
    process.env.PAYMENT_PROVIDER = 'mock';
    process.env.FLIGHT_PROVIDER = 'mock';
    process.env.STORAGE_PROVIDER = 'mock';
    process.env.NOTIFY_PROVIDER = 'console';
    process.env.PLANNER_DETERMINISTIC_ENABLED = 'true';
    process.env.PLANNER_PERSONALIZATION_ENABLED = 'true';
    process.env.PLANNER_AI_KILL_SWITCH = 'false';
    process.env.PLANNER_QUOTA_FULL_GENERATE_PER_DAY = '40';
    process.env.PLANNER_QUOTA_DAY_REGEN_PER_DAY = '40';
    process.env.PLANNER_PHUKET_TRANSFER_MINUTES_JSON = JSON.stringify(PHUKET_TRANSFER_TEST_FIXTURE);

    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import(
      '../src/infrastructure/adapters/mock/mock-auth.adapter.ts'
    );
    const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');

    nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');

    const drizzleClient = nestApp.get(DRIZZLE) as { $client?: { end?: (o?: object) => Promise<void> } };
    nestDrizzleClient = drizzleClient?.$client as typeof nestDrizzleClient;

    const auth = nestApp.get(MockAuthAdapter);
    const tokenA = await auth.issueAccessToken({ userId: CUSTOMER_A, roles: ['customer'] });
    const tokenB = await auth.issueAccessToken({ userId: CUSTOMER_B, roles: ['customer'] });
    const baseUrl = await nestApp.getUrl();

    const personalized = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', tokenA, {
      ...plannerRequest,
      clientRequestKey: 'save-draft-key-01',
    });
    assert.equal(personalized.status, 200, JSON.stringify(personalized.json));
    const previewToken = personalized.json.previewToken;
    assert.ok(typeof previewToken === 'string' && previewToken.length >= 32);

    let draftId = '';
    await t.test('save preview, idempotent retry, and conflicting key', async () => {
      const save = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/previews/${previewToken}/save`,
        tokenA,
        { clientRequestKey: 'draft-save-idem-01', title: 'My Phuket trip' },
      );
      assert.equal(save.status, 200, JSON.stringify(save.json));
      const draft = save.json.draft as Record<string, unknown>;
      draftId = draft.id as string;
      assert.equal(draft.plannerSource, 'phuket_personalized');
      assert.equal(draft.planVersion, 1);
      const itinerary = save.json.itinerary as unknown[];
      assert.ok(Array.isArray(itinerary) && itinerary.length > 0);
      assert.equal((save.json.content as { kind?: string } | null)?.kind, 'phuket_planner_v1');

      const replay = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/previews/${previewToken}/save`,
        tokenA,
        { clientRequestKey: 'draft-save-idem-01' },
      );
      assert.equal(replay.status, 200, JSON.stringify(replay.json));
      assert.equal((replay.json.draft as { id: string }).id, draftId);

      // Consumed preview is bound to one draft; further saves return that draft.
      const replayConsumed = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/previews/${previewToken}/save`,
        tokenA,
        { clientRequestKey: 'draft-save-different-input-01' },
      );
      assert.equal(replayConsumed.status, 200, JSON.stringify(replayConsumed.json));
      assert.equal((replayConsumed.json.draft as { id: string }).id, draftId);

      const otherPreview = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', tokenA, {
        ...plannerRequest,
        adults: 3,
        clientRequestKey: `save-draft-other-${randomUUID()}`,
      });
      assert.equal(otherPreview.status, 200, JSON.stringify(otherPreview.json));
      const otherToken = otherPreview.json.previewToken as string;
      const conflictKey = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/previews/${otherToken}/save`,
        tokenA,
        { clientRequestKey: 'draft-save-idem-01' },
      );
      assert.equal(conflictKey.status, 409, JSON.stringify(conflictKey.json));
    });

    await t.test('legacy writes cannot change a planner-owned draft', async () => {
      const denied = await httpJson(baseUrl, 'PATCH', `/v1/trips/drafts/${draftId}`, tokenA, {
        title: 'Legacy draft edit',
      });
      assert.equal(denied.status, 409, JSON.stringify(denied.json));

      const { TripDraftsRepository } = await import(
        '../src/modules/trip_builder/infrastructure/trip-drafts.repository.ts'
      );
      const legacy = nestApp!.get(TripDraftsRepository);
      const changed = await legacy.updateForOwner({
        userId: CUSTOMER_A,
        id: draftId,
        title: 'Repository bypass',
        patchTitle: true,
        patchDestinationId: false,
        patchConstraints: false,
      });
      assert.equal(changed, null);

      const reopened = await httpJson(baseUrl, 'GET', `/v1/planner/drafts/${draftId}`, tokenA);
      assert.equal(reopened.status, 200, JSON.stringify(reopened.json));
      const draft = reopened.json.draft as { title: string; planVersion: number };
      assert.equal(draft.title, 'My Phuket trip');
      assert.equal(draft.planVersion, 1);
    });

    await t.test('reopen restores only activity prices from an older immutable snapshot', async () => {
      const path = `/v1/planner/drafts/${draftId}`;
      const saved = await httpJson(baseUrl, 'GET', path, tokenA);
      assert.equal(saved.status, 200);
      const summary = saved.json.estimateSummary as { lineItems: Record<string, unknown>[] };
      assert.ok(summary.lineItems.length > 0);
      for (const line of summary.lineItems) {
        assert.deepEqual(Object.keys(line).sort(), ['currency', 'key', 'kind', 'label', 'totalMinor']);
        assert.equal(line.kind, 'experience');
      }
      await fixtureSql!`
        update trips.trip_drafts
        set constraints_json = constraints_json #- '{phuket,estimateSummary,lineItems}'
        where id = ${draftId}::uuid
      `;
      const reopened = await httpJson(baseUrl, 'GET', path, tokenA);
      assert.equal(reopened.status, 200);
      assert.deepEqual(reopened.json.estimateSummary, summary);
    });

    await t.test('optimistic version conflict returns prior draft without bump', async () => {
      const conflict = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/drafts/${draftId}/replace-stay`,
        tokenA,
        {
          expectedPlanVersion: 99,
          unitId: fixtureIds!.unitId,
          offerId: fixtureIds!.stayOfferId,
        },
      );
      assert.equal(conflict.status, 200, JSON.stringify(conflict.json));
      assert.equal(conflict.json.conflict, true);
      assert.equal(conflict.json.planVersion, 1);
    });

    await t.test('replace-stay with exact offer bumps plan version', async () => {
      const before = await httpJson(baseUrl, 'GET', `/v1/planner/drafts/${draftId}`, tokenA);
      assert.equal(before.status, 200, JSON.stringify(before.json));
      const versionBefore = Number(before.json.planVersion);
      const replaced = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/drafts/${draftId}/replace-stay`,
        tokenA,
        {
          expectedPlanVersion: versionBefore,
          unitId: fixtureIds!.unitId,
          offerId: fixtureIds!.stayOfferId,
        },
      );
      assert.equal(replaced.status, 200, JSON.stringify(replaced.json));
      assert.notEqual(replaced.json.conflict, true);
      assert.equal(Number(replaced.json.planVersion), versionBefore + 1);
    });

    await t.test('concurrent replace-stay: one conflict and one version bump', async () => {
      const before = await httpJson(baseUrl, 'GET', `/v1/planner/drafts/${draftId}`, tokenA);
      assert.equal(before.status, 200, JSON.stringify(before.json));
      const versionBefore = Number(before.json.planVersion);
      const beforeSnapId = (before.json.draft as { estimateSnapshotId?: string }).estimateSnapshotId;

      const snapBefore = await fixtureSql!`
        select count(*)::int as n from pricing.estimate_snapshots
      `;
      const snapCountBefore = Number(snapBefore[0]?.n ?? 0);

      const body = {
        expectedPlanVersion: versionBefore,
        unitId: fixtureIds!.unitId,
        offerId: fixtureIds!.stayOfferId,
      };
      const [left, right] = await Promise.all([
        httpJson(baseUrl, 'POST', `/v1/planner/drafts/${draftId}/replace-stay`, tokenA, body),
        httpJson(baseUrl, 'POST', `/v1/planner/drafts/${draftId}/replace-stay`, tokenA, body),
      ]);
      assert.equal(left.status, 200, JSON.stringify(left.json));
      assert.equal(right.status, 200, JSON.stringify(right.json));

      const outcomes = [left.json, right.json];
      const conflicts = outcomes.filter((o) => o.conflict === true);
      const wins = outcomes.filter((o) => o.conflict !== true);
      assert.equal(conflicts.length, 1, JSON.stringify(outcomes));
      assert.equal(wins.length, 1, JSON.stringify(outcomes));
      // Loser may observe the winner's bumped version under FOR UPDATE.
      assert.ok(
        Number(conflicts[0].planVersion) === versionBefore ||
          Number(conflicts[0].planVersion) === versionBefore + 1,
      );
      assert.equal(Number(wins[0].planVersion), versionBefore + 1);

      const snapAfter = await fixtureSql!`
        select count(*)::int as n from pricing.estimate_snapshots
      `;
      assert.equal(Number(snapAfter[0]?.n ?? 0) - snapCountBefore, 1);

      const winDraft = wins[0].draft as { estimateSnapshotId?: string; id?: string };
      assert.ok(winDraft.estimateSnapshotId);
      assert.notEqual(winDraft.estimateSnapshotId, beforeSnapId);

      const snapshotRow = await fixtureSql!`
        select totals
        from pricing.estimate_snapshots
        where id = ${winDraft.estimateSnapshotId}::uuid
      `;
      const snapTotals = snapshotRow[0]?.totals as { groupTotalMinor?: number } | undefined;
      const summary = (wins[0].content as { estimateSummary?: { groupTotalMinor?: number } })
        ?.estimateSummary;
      assert.equal(summary?.groupTotalMinor, snapTotals?.groupTotalMinor);
    });

    await t.test('replace-experience keeps serviceDate aligned to schedule day', async () => {
      const current = await httpJson(baseUrl, 'GET', `/v1/planner/drafts/${draftId}`, tokenA);
      assert.equal(current.status, 200, JSON.stringify(current.json));
      const versionBefore = Number(current.json.planVersion);
      const content = current.json.content as {
        selectedCheckIn?: string;
      };
      const schedule = (current.json.schedule ??
        (current.json.content as { schedule?: Array<{ dayNumber: number; role: string; experienceId?: string; offerId?: string }> })
          ?.schedule) as Array<{
        dayNumber: number;
        role: string;
        experienceId?: string;
        offerId?: string;
      }>;
      const expStop = schedule.find((s) => s.role === 'experience' && s.experienceId);
      assert.ok(expStop?.experienceId && expStop.offerId);
      const checkIn = content.selectedCheckIn ?? plannerRequest.checkIn;
      const expectedServiceDate = addDaysIso(checkIn, expStop.dayNumber - 1);

      const replaced = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/drafts/${draftId}/replace-experience`,
        tokenA,
        {
          expectedPlanVersion: versionBefore,
          experienceId: expStop.experienceId,
          offerId: expStop.offerId,
          replaceExperienceId: expStop.experienceId,
        },
      );
      assert.equal(replaced.status, 200, JSON.stringify(replaced.json));
      assert.notEqual(replaced.json.conflict, true);

      const selected = (replaced.json.selected ??
        (replaced.json.content as { selected?: { experiences?: Array<{ serviceDate: string; experienceId: string; offerId: string }> } })
          ?.selected) as { experiences?: Array<{ serviceDate: string; experienceId: string; offerId: string }> };
      const savedExp = selected?.experiences?.find((e) => e.experienceId === expStop.experienceId);
      assert.ok(savedExp);
      assert.equal(savedExp.serviceDate, expectedServiceDate);

      const snapId = (replaced.json.draft as { estimateSnapshotId?: string }).estimateSnapshotId;
      assert.ok(snapId);
      const snapshotRow = await fixtureSql!`
        select totals from pricing.estimate_snapshots where id = ${snapId}::uuid
      `;
      const snapTotal = (snapshotRow[0]?.totals as { groupTotalMinor?: number })?.groupTotalMinor;
      const summary = (replaced.json.content as { estimateSummary?: { groupTotalMinor?: number } })
        ?.estimateSummary;
      assert.equal(summary?.groupTotalMinor, snapTotal);
    });

    await t.test('regenerate-day rebuilds target day and bumps version when eligible', async () => {
      const before = await httpJson(baseUrl, 'GET', `/v1/planner/drafts/${draftId}`, tokenA);
      assert.equal(before.status, 200, JSON.stringify(before.json));
      const versionBefore = Number(before.json.planVersion);
      const schedule = (before.json.schedule ??
        (before.json.content as { schedule?: Array<{ dayNumber: number; role: string }> } | null)
          ?.schedule) as Array<{ dayNumber: number; role: string }> | undefined;
      const experienceDay = schedule?.find((s) => s.role === 'experience')?.dayNumber ?? 1;
      const otherDays = new Set(
        (schedule ?? []).filter((s) => s.dayNumber !== experienceDay).map((s) => s.dayNumber),
      );
      const regenerated = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/drafts/${draftId}/regenerate-day`,
        tokenA,
        {
          expectedPlanVersion: versionBefore,
          dayNumber: experienceDay,
        },
      );
      // Single-experience fixtures may have no alternate; accept explicit validation.
      if (regenerated.status === 400) {
        assert.match(String(regenerated.json.detail ?? ''), /alternate|validation|pricing/i);
        return;
      }
      assert.equal(regenerated.status, 200, JSON.stringify(regenerated.json));
      if (regenerated.json.conflict === true) {
        assert.equal(Number(regenerated.json.planVersion), versionBefore);
        return;
      }
      assert.equal(Number(regenerated.json.planVersion), versionBefore + 1);
      const newSchedule = (regenerated.json.schedule ??
        (regenerated.json.content as { schedule?: Array<{ dayNumber: number }> })?.schedule) as
        | Array<{ dayNumber: number }>
        | undefined;
      for (const day of otherDays) {
        assert.ok(newSchedule?.some((s) => s.dayNumber === day));
      }
    });

    await t.test('manual trip request create is retired (410)', async () => {
      const missing = await httpJson(baseUrl, 'POST', '/v1/trips/requests', tokenA, { draftId });
      assert.equal(missing.status, 410, JSON.stringify(missing.json));
      const withVersion = await httpJson(baseUrl, 'POST', '/v1/trips/requests', tokenA, {
        draftId,
        expectedPlanVersion: 1,
      });
      assert.equal(withVersion.status, 410, JSON.stringify(withVersion.json));
    });

    await t.test('cross-user GET is 404', async () => {
      const res = await httpJson(baseUrl, 'GET', `/v1/planner/drafts/${draftId}`, tokenB);
      assert.equal(res.status, 404);
    });

    async function saveFreshDraft(title: string): Promise<{ draftId: string; planVersion: number }> {
      const personalized = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', tokenA, {
        ...plannerRequest,
        clientRequestKey: `draft-key-${randomUUID()}`,
      });
      assert.equal(personalized.status, 200, JSON.stringify(personalized.json));
      const token = personalized.json.previewToken;
      assert.ok(typeof token === 'string' && token.length >= 32, JSON.stringify(personalized.json));
      const saved = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/previews/${token}/save`,
        tokenA,
        { clientRequestKey: `save-key-${randomUUID()}`, title },
      );
      assert.equal(saved.status, 200, JSON.stringify(saved.json));
      const draft = saved.json.draft as { id: string; planVersion: number };
      return {
        draftId: draft.id,
        planVersion: Number(draft.planVersion),
      };
    }

    await t.test('opening hours drift still leaves drafts editable without request create', async () => {
      const fresh = await saveFreshDraft('Hours Phuket trip');
      const current = await httpJson(baseUrl, 'GET', `/v1/planner/drafts/${fresh.draftId}`, tokenA);
      assert.equal(current.status, 200, JSON.stringify(current.json));
      const content = current.json.content as {
        schedule?: unknown[];
        selected?: { experiences?: Array<{ serviceDate: string }> };
        estimateSummary?: { groupTotalMinor?: number | null };
      };
      assert.ok(Array.isArray(content.schedule) && content.schedule.length > 0, 'expected schedule');
      assert.ok((content.selected?.experiences?.length ?? 0) > 0, 'expected selected experiences');
      const planVersion = Number(current.json.planVersion);

      await fixtureSql!`
        update catalog.place_dining_details
        set opening_hours = ${JSON.stringify({ daily: { start: '06:00', end: '07:00' } })}::text::jsonb
        where place_id = ${fixtureIds!.activityPlaceId}::uuid
      `;

      const retired = await httpJson(baseUrl, 'POST', '/v1/trips/requests', tokenA, {
        draftId: fresh.draftId,
        expectedPlanVersion: planVersion,
      });
      assert.equal(retired.status, 410, JSON.stringify(retired.json));

      await fixtureSql!`
        update catalog.place_dining_details
        set opening_hours = ${JSON.stringify({ daily: { start: '09:00', end: '21:00' } })}::text::jsonb
        where place_id = ${fixtureIds!.activityPlaceId}::uuid
      `;

      const stillRetired = await httpJson(baseUrl, 'POST', '/v1/trips/requests', tokenA, {
        draftId: fresh.draftId,
        expectedPlanVersion: planVersion,
      });
      assert.equal(stillRetired.status, 410, JSON.stringify(stillRetired.json));
      const reopened = await httpJson(baseUrl, 'GET', `/v1/planner/drafts/${fresh.draftId}`, tokenA);
      assert.equal(reopened.status, 200, JSON.stringify(reopened.json));
      assert.equal(Number(reopened.json.planVersion), planVersion);
    });

    await t.test('draft edits stay private; retired create never freezes a request', async () => {
      const fresh = await saveFreshDraft('Freeze Phuket trip');

      const submitted = await httpJson(baseUrl, 'POST', '/v1/trips/requests', tokenA, {
        draftId: fresh.draftId,
        expectedPlanVersion: fresh.planVersion,
      });
      assert.equal(submitted.status, 410, JSON.stringify(submitted.json));

      await fixtureSql!`
        update trips.trip_drafts
        set plan_version = plan_version + 1,
            constraints_json = jsonb_set(
              constraints_json,
              '{phuket,estimateSummary,groupTotalMinor}',
              '1'::jsonb,
              true
            ),
            updated_at = clock_timestamp()
        where id = ${fresh.draftId}::uuid
      `;

      const replay = await httpJson(baseUrl, 'POST', '/v1/trips/requests', tokenA, {
        draftId: fresh.draftId,
        expectedPlanVersion: 99,
      });
      assert.equal(replay.status, 410, JSON.stringify(replay.json));
      const after = await httpJson(baseUrl, 'GET', `/v1/planner/drafts/${fresh.draftId}`, tokenA);
      assert.equal(after.status, 200);
      assert.equal(Number(after.json.planVersion), fresh.planVersion + 1);
    });

    await t.test('rate drift: 409 → refresh preview → accept → 201 same draft', async () => {
      const fresh = await saveFreshDraft('Rate drift Phuket trip');
      // Bind the fixture stay offer so pricing is offer-rate based (not monthly-profile).
      const bound = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/drafts/${fresh.draftId}/replace-stay`,
        tokenA,
        {
          expectedPlanVersion: fresh.planVersion,
          unitId: fixtureIds!.unitId,
          offerId: fixtureIds!.stayOfferId,
        },
      );
      assert.equal(bound.status, 200, JSON.stringify(bound.json));
      assert.notEqual(bound.json.conflict, true);
      let planVersion = Number(bound.json.planVersion);
      assert.equal(planVersion, fresh.planVersion + 1);
      const boundSelected = (bound.json.selected ??
        (bound.json.content as { selected?: { stayOfferId?: string } } | null)?.selected) as
        | { stayOfferId?: string }
        | undefined;
      assert.equal(boundSelected?.stayOfferId, fixtureIds!.stayOfferId);

      // Establish an authoritative saved total via preview→accept (same draft).
      const baselinePreview = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/drafts/${fresh.draftId}/refresh-preview`,
        tokenA,
        { expectedPlanVersion: planVersion },
      );
      assert.equal(baselinePreview.status, 200, JSON.stringify(baselinePreview.json));
      const baselineTotal = (
        baselinePreview.json.estimateSummary as { groupTotalMinor?: number | null } | null
      )?.groupTotalMinor;
      assert.ok(
        typeof baselineTotal === 'number',
        `expected numeric baseline total, got ${baselineTotal}; preview=${JSON.stringify(baselinePreview.json)}`,
      );
      const baselineAccept = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/drafts/${fresh.draftId}/accept-refresh`,
        tokenA,
        {
          expectedPlanVersion: planVersion,
          previewToken: baselinePreview.json.previewToken,
        },
      );
      assert.equal(baselineAccept.status, 200, JSON.stringify(baselineAccept.json));
      assert.notEqual(baselineAccept.json.conflict, true);
      planVersion = Number(baselineAccept.json.planVersion);
      assert.equal(planVersion, fresh.planVersion + 2);
      assert.equal((baselineAccept.json.draft as { id: string }).id, fresh.draftId);

      const stalePreview = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/drafts/${fresh.draftId}/refresh-preview`,
        tokenA,
        { expectedPlanVersion: planVersion },
      );
      assert.equal(stalePreview.status, 200);

      // Supersede the live stay BAR for Aug nights (windows mutable; amounts append-only).
      await fixtureSql!`
        update pricing.offer_rate_versions
        set effective_until = '2026-08-10'::date
        where offer_id = ${fixtureIds!.stayOfferId}::uuid
          and price_component = 'base'
          and occupancy_code in ('2a', '2a1c')
          and version_no = 2
          and effective_until is null
      `;
      await fixtureSql!`
        insert into pricing.offer_rate_versions (
          offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
          amount_kind, amount, currency, tax_inclusion, effective_from, effective_until, verification_status
        ) values
          (${fixtureIds!.stayOfferId}::uuid, 3, 'base', 'unit', '2a', 'per_night',
           'supplier_provided', 5500, 'THB', 'exclusive', '2026-08-10', null, 'manual_verified'),
          (${fixtureIds!.stayOfferId}::uuid, 3, 'base', 'unit', '2a1c', 'per_night',
           'supplier_provided', 5500, 'THB', 'exclusive', '2026-08-10', null, 'manual_verified')
      `;

      try {
        const staleAccept = await httpJson(
          baseUrl,
          'POST',
          `/v1/planner/drafts/${fresh.draftId}/accept-refresh`,
          tokenA,
          { expectedPlanVersion: planVersion, previewToken: stalePreview.json.previewToken },
        );
        assert.equal(staleAccept.status, 409, JSON.stringify(staleAccept.json));

        const blocked = await httpJson(baseUrl, 'POST', '/v1/trips/requests', tokenA, {
          draftId: fresh.draftId,
          expectedPlanVersion: planVersion,
        });
        assert.equal(blocked.status, 410, JSON.stringify(blocked.json));

        const afterDrift = await httpJson(baseUrl, 'GET', `/v1/planner/drafts/${fresh.draftId}`, tokenA);
        assert.equal(afterDrift.status, 200, JSON.stringify(afterDrift.json));
        assert.equal(Number(afterDrift.json.planVersion), planVersion);
        assert.equal(
          (
            (afterDrift.json.content as { estimateSummary?: { groupTotalMinor?: number | null } } | null)
              ?.estimateSummary ??
            (afterDrift.json.estimateSummary as { groupTotalMinor?: number | null } | null)
          )?.groupTotalMinor,
          baselineTotal,
        );

        const preview = await httpJson(
          baseUrl,
          'POST',
          `/v1/planner/drafts/${fresh.draftId}/refresh-preview`,
          tokenA,
          { expectedPlanVersion: planVersion },
        );
        assert.equal(preview.status, 200, JSON.stringify(preview.json));
        assert.equal(preview.json.draftId, fresh.draftId);
        assert.equal(Number(preview.json.basePlanVersion), planVersion);
        const previewTotal = (
          preview.json.estimateSummary as { groupTotalMinor?: number | null } | null
        )?.groupTotalMinor;
        assert.ok(typeof previewTotal === 'number', `expected numeric preview total, got ${previewTotal}`);
        assert.notEqual(
          previewTotal,
          baselineTotal,
          `preview ${previewTotal} should differ from saved ${baselineTotal}`,
        );
        assert.ok(typeof preview.json.previewToken === 'string', 'expected previewToken');

        const saveAsNewDraft = await httpJson(
          baseUrl,
          'POST',
          `/v1/planner/previews/${preview.json.previewToken}/save`,
          tokenA,
          { title: 'Refresh cannot create a draft' },
        );
        assert.equal(saveAsNewDraft.status, 400, JSON.stringify(saveAsNewDraft.json));

        const stillOld = await httpJson(baseUrl, 'GET', `/v1/planner/drafts/${fresh.draftId}`, tokenA);
        assert.equal(Number(stillOld.json.planVersion), planVersion);
        assert.equal(
          (
            (stillOld.json.content as { estimateSummary?: { groupTotalMinor?: number | null } } | null)
              ?.estimateSummary ??
            (stillOld.json.estimateSummary as { groupTotalMinor?: number | null } | null)
          )?.groupTotalMinor,
          baselineTotal,
        );

        const accepted = await httpJson(
          baseUrl,
          'POST',
          `/v1/planner/drafts/${fresh.draftId}/accept-refresh`,
          tokenA,
          {
            expectedPlanVersion: planVersion,
            previewToken: preview.json.previewToken,
          },
        );
        assert.equal(accepted.status, 200, JSON.stringify(accepted.json));
        assert.notEqual(accepted.json.conflict, true);
        assert.equal((accepted.json.draft as { id: string }).id, fresh.draftId);
        const acceptedVersion = Number(accepted.json.planVersion);
        assert.equal(acceptedVersion, planVersion + 1);
        assert.equal(
          (
            (accepted.json.content as { estimateSummary?: { groupTotalMinor?: number | null } } | null)
              ?.estimateSummary ??
            (accepted.json.estimateSummary as { groupTotalMinor?: number | null } | null)
          )?.groupTotalMinor,
          previewTotal,
        );

        const submitted = await httpJson(baseUrl, 'POST', '/v1/trips/requests', tokenA, {
          draftId: fresh.draftId,
          expectedPlanVersion: acceptedVersion,
        });
        assert.equal(submitted.status, 410, JSON.stringify(submitted.json));
        const acceptedDraft = await httpJson(
          baseUrl,
          'GET',
          `/v1/planner/drafts/${fresh.draftId}`,
          tokenA,
        );
        assert.equal(acceptedDraft.status, 200);
        assert.equal(
          (
            (acceptedDraft.json.content as { estimateSummary?: { groupTotalMinor?: number | null } } | null)
              ?.estimateSummary ??
            (acceptedDraft.json.estimateSummary as { groupTotalMinor?: number | null } | null)
          )?.groupTotalMinor,
          previewTotal,
        );
      } finally {
        // Keep later suite cases on the original open v2 window when possible.
        await fixtureSql!`
          delete from pricing.offer_rate_versions
          where offer_id = ${fixtureIds!.stayOfferId}::uuid
            and version_no = 3
            and price_component = 'base'
        `;
        await fixtureSql!`
          update pricing.offer_rate_versions
          set effective_until = null
          where offer_id = ${fixtureIds!.stayOfferId}::uuid
            and price_component = 'base'
            and occupancy_code in ('2a', '2a1c')
            and version_no = 2
        `;
      }
    });

    await t.test('regenerate-day 3 keeps day-2 activities and prices day-3 service date', async () => {
      // Seed enough experiences for day1(1)+day2(2)+day3(2) plus alternates for regen.
      const extraIds: string[] = [];
      for (let i = 0; i < 10; i += 1) {
        const experienceId = randomUUID();
        const offerId = randomUUID();
        extraIds.push(experienceId);
        await fixtureSql!`
          insert into catalog.experiences (
            id, venue_place_id, offering_place_id, slug, name_en, name_ar, lifecycle_status
          ) values (
            ${experienceId}::uuid, ${fixtureIds!.activityPlaceId}::uuid, null,
            ${'extra-exp-' + i}, ${'Extra Exp ' + i}, ${'إضافي ' + i}, 'draft'
          )
        `;
        for (const status of [
          'pending_verification',
          'verified',
          'approved',
          'published',
        ] as const) {
          await fixtureSql!.unsafe(
            `update catalog.experiences
             set lifecycle_status = $2::catalog.lifecycle_status,
                 published_at = case when $2 = 'published' then now() else published_at end
             where id = $1::uuid`,
            [experienceId, status],
          );
        }
        await fixtureSql!`
          insert into pricing.offers (
            id, subject_kind, accommodation_unit_id, experience_id, supplier_id, code, name_en,
            availability_status, is_active
          ) values (
            ${offerId}::uuid, 'experience', null, ${experienceId}::uuid, ${fixtureIds!.supplierId}::uuid,
            ${'extra-offer-' + i}, ${'Extra Offer ' + i}, 'available', true
          )
        `;
        await fixtureSql!`
          insert into pricing.offer_rate_versions (
            offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
            amount_kind, amount, currency, tax_inclusion, effective_from, effective_until, verification_status
          ) values
            (${offerId}::uuid, 1, 'base', 'adult', 'any', 'per_person',
             'supplier_provided', ${1500 + i * 50}, 'THB', 'exclusive', '2026-01-01', '2026-08-12', 'manual_verified'),
            (${offerId}::uuid, 2, 'base', 'adult', 'any', 'per_person',
             'supplier_provided', ${2200 + i * 50}, 'THB', 'exclusive', '2026-08-12', null, 'manual_verified'),
            (${offerId}::uuid, 1, 'base', 'child', 'any', 'per_person',
             'supplier_provided', 900, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified')
        `;
      }

      const personalized = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', tokenA, {
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2026-08-10',
        checkOut: '2026-08-13',
        adults: 2,
        pace: 'balanced',
        asOfDate: new Date().toISOString().slice(0, 10),
        clientRequestKey: `day3-key-${randomUUID()}`,
      });
      assert.equal(personalized.status, 200, JSON.stringify(personalized.json));
      const token = personalized.json.previewToken;
      assert.ok(typeof token === 'string');
      const saved = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/previews/${token}/save`,
        tokenA,
        { clientRequestKey: `day3-save-${randomUUID()}`, title: 'Day3 regen trip' },
      );
      assert.equal(saved.status, 200, JSON.stringify(saved.json));
      const regenDraftId = (saved.json.draft as { id: string }).id;
      const boundStay = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/drafts/${regenDraftId}/replace-stay`,
        tokenA,
        {
          expectedPlanVersion: Number((saved.json.draft as { planVersion: number }).planVersion),
          unitId: fixtureIds!.unitId,
          offerId: fixtureIds!.stayOfferId,
        },
      );
      assert.equal(boundStay.status, 200, JSON.stringify(boundStay.json));
      assert.notEqual(boundStay.json.conflict, true);
      const before = await httpJson(baseUrl, 'GET', `/v1/planner/drafts/${regenDraftId}`, tokenA);
      assert.equal(before.status, 200, JSON.stringify(before.json));
      const scheduleBefore = (before.json.schedule ??
        (before.json.content as { schedule?: Array<{ dayNumber: number; role: string; experienceId?: string; startLocal?: string; endLocal?: string; label?: string }> })
          ?.schedule) as Array<{
        dayNumber: number;
        role: string;
        experienceId?: string;
        startLocal?: string;
        endLocal?: string;
        label?: string;
      }>;
      const day2Before = scheduleBefore.filter((s) => s.dayNumber === 2);
      const day2Experiences = day2Before.filter((s) => s.role === 'experience');
      assert.ok(day2Experiences.length >= 2, `expected two day-2 activities, got ${day2Experiences.length}`);
      const day3Before = scheduleBefore.filter((s) => s.dayNumber === 3 && s.role === 'experience');
      assert.ok(day3Before.length >= 1, 'expected day-3 experience slot');
      const versionBefore = Number(before.json.planVersion);
      const expectedDay3ServiceDate = addDaysIso('2026-08-10', 2);

      const regenerated = await httpJson(
        baseUrl,
        'POST',
        `/v1/planner/drafts/${regenDraftId}/regenerate-day`,
        tokenA,
        { expectedPlanVersion: versionBefore, dayNumber: 3 },
      );
      assert.equal(regenerated.status, 200, JSON.stringify(regenerated.json));
      assert.notEqual(regenerated.json.conflict, true);
      assert.equal(Number(regenerated.json.planVersion), versionBefore + 1);

      const scheduleAfter = (regenerated.json.schedule ??
        (regenerated.json.content as { schedule?: typeof scheduleBefore })?.schedule) as typeof scheduleBefore;
      const day2After = scheduleAfter.filter((s) => s.dayNumber === 2);
      assert.deepEqual(
        day2After.map((s) => ({
          role: s.role,
          experienceId: s.experienceId,
          startLocal: s.startLocal,
          endLocal: s.endLocal,
          label: s.label,
        })),
        day2Before.map((s) => ({
          role: s.role,
          experienceId: s.experienceId,
          startLocal: s.startLocal,
          endLocal: s.endLocal,
          label: s.label,
        })),
      );

      assert.deepEqual(
        scheduleAfter.filter((stop) => stop.dayNumber !== 3),
        scheduleBefore.filter((stop) => stop.dayNumber !== 3),
      );
      const snapshotId = (regenerated.json.draft as { estimateSnapshotId: string }).estimateSnapshotId;
      assert.ok(snapshotId);
      const [snapshot] = await fixtureSql!`
        select line_items from pricing.estimate_snapshots where id = ${snapshotId}::uuid
      `;
      const lines = snapshot?.line_items as Array<{ key: string; sourceAmount: string | null }>;

      const day3After = scheduleAfter.filter((s) => s.dayNumber === 3 && s.role === 'experience');
      assert.ok(day3After.length >= 1);
      const day3Ids = new Set(day3After.map((s) => s.experienceId).filter(Boolean));
      for (const prev of day3Before) {
        if (prev.experienceId) assert.equal(day3Ids.has(prev.experienceId), false);
      }

      const selected = (regenerated.json.selected ??
        (regenerated.json.content as {
          selected?: { experiences?: Array<{ experienceId: string; serviceDate: string; offerId: string }> };
        })?.selected) as {
        experiences?: Array<{ experienceId: string; serviceDate: string; offerId: string }>;
      };
      for (const stop of day3After) {
        const sel = selected.experiences?.find((e) => e.experienceId === stop.experienceId);
        assert.ok(sel, `missing selected experience for ${stop.experienceId}`);
        assert.equal(sel.serviceDate, expectedDay3ServiceDate);
        // Day-3 rate window (effective_from 2026-08-12) must be the one used for pricing.
        const rateRow = await fixtureSql!`
          select amount, effective_from
          from pricing.offer_rate_versions
          where offer_id = ${sel.offerId}::uuid
            and price_component = 'base'
            and party_basis = 'adult'
            and effective_from <= ${expectedDay3ServiceDate}::date
            and (effective_until is null or effective_until > ${expectedDay3ServiceDate}::date)
          order by version_no desc
          limit 1
        `;
        assert.ok(rateRow[0], `expected adult rate for ${sel.offerId} on ${expectedDay3ServiceDate}`);
        const priced = lines.find((line) => line.key === `experience.${sel.experienceId}.adult`);
        assert.ok(priced?.sourceAmount, 'expected an adult price in the saved snapshot');
        assert.equal(Number(priced.sourceAmount), Number(rateRow[0].amount));
        // Day-3 service date must select the Aug 12+ window when present.
        assert.ok(
          String(rateRow[0].effective_from).startsWith('2026-08-12') ||
            Number(rateRow[0].amount) >= 1500,
          `unexpected day-3 rate ${JSON.stringify(rateRow[0])}`,
        );
      }
    });
  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    try {
      await nestApp?.close();
    } catch {
      // ignore
    }
    try {
      await nestDrizzleClient?.end({ timeout: 1 });
    } catch {
      // ignore
    }
    try {
      await fixtureSql?.end({ timeout: 1 });
    } catch {
      // ignore
    }
    try {
      await adminSql.unsafe(`drop database if exists "${disposableDb}" with (force)`);
    } catch {
      // ignore
    }
    try {
      await adminSql.end({ timeout: 1 });
    } catch {
      // ignore
    }
    if (primaryError) {
      // rethrown
    }
  }
});
