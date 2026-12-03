/**
 * Prompt 4 enrichment HTTP path — staff can start mock enrichment; anonymous/customer denied.
 * Approve + publish through HTTP; rejected re-enrichment leaves public response unchanged.
 * Single Nest boot. Must not skip when DATABASE_URL is set.
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { sql } from 'drizzle-orm';
import * as schema from '../src/infrastructure/adapters/drizzle/schema.ts';

const databaseUrl = process.env.DATABASE_URL;
const jwtSecret =
  process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!';
const ADMIN_ID = '77777777-7777-7777-7777-777777777777';
const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';

async function jsonFetch(
  url: string,
  init: RequestInit,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(url, init);
  const text = await response.text();
  let body: Record<string, unknown> = {};
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    body = { raw: text };
  }
  return { status: response.status, body };
}

async function transition(
  baseUrl: string,
  token: string,
  kind: 'places' | 'destinations',
  id: string,
  to: string,
) {
  const res = await jsonFetch(`${baseUrl}/v1/admin/catalog/${kind}/${id}/transition`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ to }),
  });
  assert.ok(
    [200, 201].includes(res.status),
    `transition ${kind}→${to} status=${res.status} body=${JSON.stringify(res.body)}`,
  );
  return res.body;
}

test('enrichment HTTP: approve+publish; rejected re-enrichment leaves public unchanged', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  process.env.NODE_ENV = 'test';
  process.env.AUTH_PROVIDER = 'mock';
  process.env.SUPABASE_JWT_SECRET = jwtSecret;
  process.env.SUPABASE_JWT_AUDIENCE = process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated';
  process.env.DATABASE_URL = databaseUrl;
  process.env.LOG_LEVEL = 'error';
  process.env.API_VERSION = 'v1';
  process.env.AI_PROVIDER = 'mock';
  process.env.PAYMENT_PROVIDER = 'mock';
  process.env.FLIGHT_PROVIDER = 'mock';
  process.env.NOTIFY_PROVIDER = 'console';

  const suffix = createHash('sha1').update(randomUUID()).digest('hex').slice(0, 10);
  const destSlug = `phuket-enrich-http-${suffix}`;
  let destId = '';
  const client = postgres(databaseUrl, { max: 1 });
  const db = drizzle(client, { schema });
  try {
    await db.execute(sql`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'THB')
      on conflict (code) do nothing
    `);
    await db.execute(sql`
      insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('THB', 'Thai Baht', 'بات تايلاندي', 2)
      on conflict (code) do nothing
    `);
    await db.execute(sql`
      insert into geo.cities (country_code, slug, name_en, name_ar, timezone)
      values ('TH', 'phuket', 'Phuket', 'بوكيت', 'Asia/Bangkok')
      on conflict (country_code, slug) do nothing
    `);
    await db.execute(sql`select set_config('catalog.content_write_helper', '1', false)`);
    await db.execute(sql`
      insert into catalog.destinations (
        slug, name_en, name_ar, country_code, external_key, lifecycle_status
      ) values (
        ${destSlug}, 'Phuket HTTP Enrich', 'بوكيت', 'TH', ${`enrich-http:${suffix}`}, 'draft'
      )
    `);
    const destRows = await db.execute(sql`
      select id from catalog.destinations where slug = ${destSlug} limit 1
    `);
    destId = String((destRows as unknown as { id: string }[])[0]?.id ?? '');
    assert.ok(destId);
  } finally {
    await client.end({ timeout: 5 });
  }

  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../src/app.module.ts');
  const { MockAuthAdapter } = await import(
    '../src/infrastructure/adapters/mock/mock-auth.adapter.ts'
  );

  const nestApp = await NestFactory.create(AppModule, { logger: false });
  nestApp.setGlobalPrefix('v1');
  await nestApp.listen(0, '127.0.0.1');
  try {
    const baseUrl = await nestApp.getUrl();
    const auth = nestApp.get(MockAuthAdapter);
    const adminToken = await auth.issueAccessToken({
      userId: ADMIN_ID,
      email: 'demo.admin@helm.local',
    });
    const customerToken = await auth.issueAccessToken({
      userId: CUSTOMER_ID,
      email: 'demo.customer@helm.local',
    });

    const anon = await fetch(`${baseUrl}/v1/admin/catalog/enrichment/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ intakeRowId: randomUUID(), excerptIds: [randomUUID()] }),
    });
    assert.ok([401, 403].includes(anon.status), `anon status=${anon.status}`);

    const customer = await fetch(`${baseUrl}/v1/admin/catalog/enrichment/permissions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${customerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        approvalReference: 'should-fail',
        retentionUntil: new Date(Date.now() + 86400000).toISOString(),
        allowRetain: true,
        allowModelProcessing: true,
      }),
    });
    assert.equal(customer.status, 403);

    const header =
      'inventory_name,country,city_or_destination,inventory_type,category,official_url,booking_url,airbnb_url,klook_url,getyourguide_url,google_maps_url,additional_source_urls,admin_notes,recommendation_priority,reference_price,currency,external_key';
    const placeKey = `enrich-http-place:${suffix}`;
    const csv = [
      header,
      `HTTP Kata Hotel,TH,${destSlug},accommodation,accommodation,,,,,,,,,,,,${placeKey}`,
    ].join('\n');
    const form = new FormData();
    form.set('file', new Blob([csv], { type: 'text/csv' }), 'http.csv');
    form.set('sourceLabel', `enrich-http-${suffix}`);

    const dry = await fetch(`${baseUrl}/v1/admin/catalog/intake/dry-run`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form,
    });
    const dryBodyText = await dry.text();
    assert.ok([200, 201].includes(dry.status), `dry status=${dry.status} body=${dryBodyText}`);
    const dryJson = JSON.parse(dryBodyText) as {
      batchId: string;
      rows: Array<{ rowNumber: number }>;
    };
    assert.ok(dryJson.batchId);
    const dryRowNumber = dryJson.rows[0]?.rowNumber ?? 2;

    const apply = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/intake/batches/${dryJson.batchId}/apply`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          rowResolutions: [
            {
              rowNumber: dryRowNumber,
              action: 'create',
              nameAr: `فندق ${suffix}`,
              category: 'accommodation',
              destinationSlug: destSlug,
            },
          ],
        }),
      },
    );
    assert.ok(
      [200, 201].includes(apply.status),
      `apply status=${apply.status} body=${JSON.stringify(apply.body)}`,
    );
    const applyRows = apply.body.rows as Array<{
      id: string;
      outcome: string;
      outcomeEntityId?: string;
    }>;
    assert.equal(applyRows[0]?.outcome, 'created', JSON.stringify(applyRows[0]));
    const intakeRowId = applyRows[0]!.id;
    const placeId = String(applyRows[0]!.outcomeEntityId);
    assert.ok(placeId);

    // Publish destination then place (public visibility requires published ancestry).
    for (const to of ['pending_verification', 'verified', 'approved', 'published'] as const) {
      await transition(baseUrl, adminToken, 'destinations', destId, to);
    }
    for (const to of ['pending_verification', 'verified', 'approved', 'published'] as const) {
      await transition(baseUrl, adminToken, 'places', placeId, to);
    }

    const perm = await jsonFetch(`${baseUrl}/v1/admin/catalog/enrichment/permissions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        approvalReference: `http-approval-${suffix}`,
        retentionUntil: new Date(Date.now() + 7 * 86400000).toISOString(),
        allowRetain: true,
        allowModelProcessing: true,
        allowTravelerDisplay: true,
        sourceName: 'HTTP Phuket fixture',
      }),
    });
    assert.ok([200, 201].includes(perm.status), `perm status=${perm.status}`);
    const permJson = perm.body as { id: string; sourceId: string };

    const listPerms = await jsonFetch(`${baseUrl}/v1/admin/catalog/enrichment/permissions`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(listPerms.status, 200);
    assert.ok(Array.isArray(listPerms.body.items));

    const excerpt = await jsonFetch(`${baseUrl}/v1/admin/catalog/enrichment/excerpts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sourceId: permJson.sourceId,
        permissionId: permJson.id,
        localEvidenceId: 'ev1',
        excerptText:
          'Address: 5 Rawai Beach, Phuket. Opening hours 08:00-18:00. Rating 4.2/5. Available.',
        fieldHints: ['place.address_text', 'observation.hours'],
        entityId: placeId,
      }),
    });
    assert.ok([200, 201].includes(excerpt.status), `excerpt status=${excerpt.status}`);
    const excerptJson = excerpt.body as { id: string };

    const listExcerpts = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/enrichment/permissions/${permJson.id}/excerpts`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
      },
    );
    assert.equal(listExcerpts.status, 200);

    const job = await jsonFetch(`${baseUrl}/v1/admin/catalog/enrichment/jobs`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        intakeRowId,
        excerptIds: [excerptJson.id],
      }),
    });
    assert.ok([200, 201].includes(job.status), `job status=${job.status} body=${JSON.stringify(job.body)}`);
    const jobJson = job.body as {
      id: string;
      status: string;
      outcomeRevisionId: string | null;
      resultSummary: { providerSpendUsd?: number; mockLatencyMs?: number };
    };
    assert.equal(jobJson.status, 'succeeded');
    assert.ok(jobJson.outcomeRevisionId);
    assert.equal(jobJson.resultSummary.providerSpendUsd, 0);
    assert.ok(typeof jobJson.resultSummary.mockLatencyMs === 'number');

    const submit = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/revisions/${jobJson.outcomeRevisionId}/submit`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      },
    );
    assert.ok([200, 201].includes(submit.status), `submit status=${submit.status}`);

    const approve = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/revisions/${jobJson.outcomeRevisionId}/approve`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ failOnProtected: true }),
      },
    );
    assert.ok(
      [200, 201].includes(approve.status),
      `approve status=${approve.status} body=${JSON.stringify(approve.body)}`,
    );

    const placeAdmin = await jsonFetch(`${baseUrl}/v1/admin/catalog/places/${placeId}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(placeAdmin.status, 200);
    const placeSlug = String(placeAdmin.body.slug ?? '');
    assert.ok(placeSlug);

    const publicPlace = await jsonFetch(`${baseUrl}/v1/catalog/places/${placeSlug}`, {
      method: 'GET',
      headers: {},
    });
    assert.equal(publicPlace.status, 200);
    const publicAddress = String(publicPlace.body.addressText ?? '');
    assert.match(publicAddress, /5 Rawai Beach/i);

    // Re-enrichment with alternate address, then reject — public stays unchanged
    const excerpt2 = await jsonFetch(`${baseUrl}/v1/admin/catalog/enrichment/excerpts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sourceId: permJson.sourceId,
        permissionId: permJson.id,
        localEvidenceId: 'ev2',
        excerptText:
          'Address: 88 Should Not Publish Road, Phuket. Opening hours 08:00-18:00. Available.',
        fieldHints: ['place.address_text'],
        entityId: placeId,
      }),
    });
    assert.ok([200, 201].includes(excerpt2.status));
    const job2 = await jsonFetch(`${baseUrl}/v1/admin/catalog/enrichment/jobs`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        intakeRowId,
        excerptIds: [String((excerpt2.body as { id: string }).id)],
      }),
    });
    assert.equal(job2.body.status, 'succeeded');
    const rev2 = String(job2.body.outcomeRevisionId);
    await jsonFetch(`${baseUrl}/v1/admin/catalog/revisions/${rev2}/submit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    const reject = await jsonFetch(`${baseUrl}/v1/admin/catalog/revisions/${rev2}/reject`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ rejectionReason: 'Must not change published place' }),
    });
    assert.ok([200, 201].includes(reject.status), `reject status=${reject.status}`);

    const publicAfter = await jsonFetch(`${baseUrl}/v1/catalog/places/${placeSlug}`, {
      method: 'GET',
      headers: {},
    });
    assert.equal(publicAfter.status, 200);
    assert.equal(String(publicAfter.body.addressText ?? ''), publicAddress);

    const purge = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/enrichment/excerpts/purge-expired`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      },
    );
    assert.ok([200, 201].includes(purge.status), `purge status=${purge.status}`);
    assert.ok(typeof purge.body.purged === 'number');
  } catch (err) {
    // Surface assertion failures even if Nest close hangs afterward.
    // eslint-disable-next-line no-console
    console.error('HTTP_TEST_FAILURE', err);
    throw err;
  } finally {
    await Promise.race([
      nestApp.close().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
  }
});

test('enrichment HTTP: approve then revoke blocks publication; place stays private', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  process.env.NODE_ENV = 'test';
  process.env.AUTH_PROVIDER = 'mock';
  process.env.SUPABASE_JWT_SECRET = jwtSecret;
  process.env.SUPABASE_JWT_AUDIENCE = process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated';
  process.env.DATABASE_URL = databaseUrl;
  process.env.LOG_LEVEL = 'error';
  process.env.API_VERSION = 'v1';
  process.env.AI_PROVIDER = 'mock';
  process.env.PAYMENT_PROVIDER = 'mock';
  process.env.FLIGHT_PROVIDER = 'mock';
  process.env.NOTIFY_PROVIDER = 'console';

  const suffix = createHash('sha1').update(randomUUID()).digest('hex').slice(0, 10);
  const destSlug = `phuket-enrich-pubblock-${suffix}`;
  let destId = '';
  const client = postgres(databaseUrl, { max: 1 });
  const db = drizzle(client, { schema });
  try {
    await db.execute(sql`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'THB')
      on conflict (code) do nothing
    `);
    await db.execute(sql`
      insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('THB', 'Thai Baht', 'بات تايلاندي', 2)
      on conflict (code) do nothing
    `);
    await db.execute(sql`
      insert into geo.cities (country_code, slug, name_en, name_ar, timezone)
      values ('TH', 'phuket', 'Phuket', 'بوكيت', 'Asia/Bangkok')
      on conflict (country_code, slug) do nothing
    `);
    await db.execute(sql`select set_config('catalog.content_write_helper', '1', false)`);
    await db.execute(sql`
      insert into catalog.destinations (
        slug, name_en, name_ar, country_code, external_key, lifecycle_status
      ) values (
        ${destSlug}, 'Phuket PubBlock', 'بوكيت', 'TH', ${`enrich-pubblock:${suffix}`}, 'draft'
      )
    `);
    const destRows = await db.execute(sql`
      select id from catalog.destinations where slug = ${destSlug} limit 1
    `);
    destId = String((destRows as unknown as { id: string }[])[0]?.id ?? '');
    assert.ok(destId);
  } finally {
    await client.end({ timeout: 5 });
  }

  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../src/app.module.ts');
  const { MockAuthAdapter } = await import(
    '../src/infrastructure/adapters/mock/mock-auth.adapter.ts'
  );

  const nestApp = await NestFactory.create(AppModule, { logger: false });
  nestApp.setGlobalPrefix('v1');
  await nestApp.listen(0, '127.0.0.1');
  try {
    const baseUrl = await nestApp.getUrl();
    const auth = nestApp.get(MockAuthAdapter);
    const adminToken = await auth.issueAccessToken({
      userId: ADMIN_ID,
      email: 'demo.admin@helm.local',
    });

    const header =
      'inventory_name,country,city_or_destination,inventory_type,category,official_url,booking_url,airbnb_url,klook_url,getyourguide_url,google_maps_url,additional_source_urls,admin_notes,recommendation_priority,reference_price,currency,external_key';
    const placeKey = `enrich-pubblock-place:${suffix}`;
    const csv = [
      header,
      `PubBlock Kata,TH,${destSlug},accommodation,accommodation,,,,,,,,,,,,${placeKey}`,
    ].join('\n');
    const form = new FormData();
    form.set('file', new Blob([csv], { type: 'text/csv' }), 'pubblock.csv');
    form.set('sourceLabel', `enrich-pubblock-${suffix}`);

    const dry = await fetch(`${baseUrl}/v1/admin/catalog/intake/dry-run`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form,
    });
    const dryJson = JSON.parse(await dry.text()) as {
      batchId: string;
      rows: Array<{ rowNumber: number }>;
    };
    const apply = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/intake/batches/${dryJson.batchId}/apply`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          rowResolutions: [
            {
              rowNumber: dryJson.rows[0]?.rowNumber ?? 2,
              action: 'create',
              nameAr: `حظر نشر ${suffix}`,
              category: 'accommodation',
              destinationSlug: destSlug,
            },
          ],
        }),
      },
    );
    const applyRows = apply.body.rows as Array<{
      id: string;
      outcome: string;
      outcomeEntityId?: string;
    }>;
    assert.equal(applyRows[0]?.outcome, 'created');
    const intakeRowId = applyRows[0]!.id;
    const placeId = String(applyRows[0]!.outcomeEntityId);

    // Destination fully public; place stops at approved (not yet published).
    for (const to of ['pending_verification', 'verified', 'approved', 'published'] as const) {
      await transition(baseUrl, adminToken, 'destinations', destId, to);
    }
    for (const to of ['pending_verification', 'verified', 'approved'] as const) {
      await transition(baseUrl, adminToken, 'places', placeId, to);
    }

    const perm = await jsonFetch(`${baseUrl}/v1/admin/catalog/enrichment/permissions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        approvalReference: `pubblock-${suffix}`,
        retentionUntil: new Date(Date.now() + 7 * 86400000).toISOString(),
        allowRetain: true,
        allowModelProcessing: true,
        allowTravelerDisplay: true,
        sourceName: 'PubBlock fixture',
      }),
    });
    const permJson = perm.body as { id: string; sourceId: string };

    const excerpt = await jsonFetch(`${baseUrl}/v1/admin/catalog/enrichment/excerpts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sourceId: permJson.sourceId,
        permissionId: permJson.id,
        localEvidenceId: 'ev1',
        excerptText: 'Address: 41 Nai Harn Beach, Phuket. Opening hours 08:00-18:00.',
        fieldHints: ['place.address_text'],
        entityId: placeId,
      }),
    });
    const excerptId = String((excerpt.body as { id: string }).id);

    const job = await jsonFetch(`${baseUrl}/v1/admin/catalog/enrichment/jobs`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ intakeRowId, excerptIds: [excerptId] }),
    });
    assert.equal(job.body.status, 'succeeded');
    const revisionId = String(job.body.outcomeRevisionId);

    await jsonFetch(`${baseUrl}/v1/admin/catalog/revisions/${revisionId}/submit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    const approve = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/revisions/${revisionId}/approve`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ failOnProtected: true }),
      },
    );
    assert.ok([200, 201].includes(approve.status), `approve=${approve.status}`);

    const revoke = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/enrichment/permissions/${permJson.id}/revoke`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      },
    );
    assert.ok([200, 201].includes(revoke.status), `revoke=${revoke.status}`);

    const publish = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/places/${placeId}/transition`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ to: 'published' }),
      },
    );
    assert.equal(publish.status, 409, JSON.stringify(publish.body));
    assert.match(
      String(publish.body.detail ?? publish.body.title ?? ''),
      /revoked|enrichment|traveler display|permission/i,
    );

    const placeAdmin = await jsonFetch(`${baseUrl}/v1/admin/catalog/places/${placeId}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(placeAdmin.body.lifecycleStatus, 'approved');
    const placeSlug = String(placeAdmin.body.slug ?? '');

    const publicPlace = await jsonFetch(`${baseUrl}/v1/catalog/places/${placeSlug}`, {
      method: 'GET',
      headers: {},
    });
    assert.ok(
      [404, 403].includes(publicPlace.status),
      `public status=${publicPlace.status} (place must stay out of public catalog)`,
    );
  } finally {
    await Promise.race([
      nestApp.close().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
  }
});

async function seedApprovedEnrichmentPlace(input: {
  baseUrl: string;
  adminToken: string;
  destId: string;
  destSlug: string;
  suffix: string;
  label: string;
}): Promise<{ placeId: string; permissionId: string; enrichedAddress: string }> {
  const header =
    'inventory_name,country,city_or_destination,inventory_type,category,official_url,booking_url,airbnb_url,klook_url,getyourguide_url,google_maps_url,additional_source_urls,admin_notes,recommendation_priority,reference_price,currency,external_key';
  const placeKey = `enrich-${input.label}-place:${input.suffix}`;
  const csv = [
    header,
    `${input.label} Kata,TH,${input.destSlug},accommodation,accommodation,,,,,,,,,,,,${placeKey}`,
  ].join('\n');
  const form = new FormData();
  form.set('file', new Blob([csv], { type: 'text/csv' }), `${input.label}.csv`);
  form.set('sourceLabel', `enrich-${input.label}-${input.suffix}`);

  const dry = await fetch(`${input.baseUrl}/v1/admin/catalog/intake/dry-run`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${input.adminToken}` },
    body: form,
  });
  const dryJson = JSON.parse(await dry.text()) as {
    batchId: string;
    rows: Array<{ rowNumber: number }>;
  };
  const apply = await jsonFetch(
    `${input.baseUrl}/v1/admin/catalog/intake/batches/${dryJson.batchId}/apply`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        rowResolutions: [
          {
            rowNumber: dryJson.rows[0]?.rowNumber ?? 2,
            action: 'create',
            nameAr: `${input.label} ${input.suffix}`,
            category: 'accommodation',
            destinationSlug: input.destSlug,
          },
        ],
      }),
    },
  );
  const applyRows = apply.body.rows as Array<{
    id: string;
    outcome: string;
    outcomeEntityId?: string;
  }>;
  assert.equal(applyRows[0]?.outcome, 'created');
  const intakeRowId = applyRows[0]!.id;
  const placeId = String(applyRows[0]!.outcomeEntityId);

  for (const to of ['pending_verification', 'verified', 'approved', 'published'] as const) {
    await transition(input.baseUrl, input.adminToken, 'destinations', input.destId, to);
  }
  for (const to of ['pending_verification', 'verified', 'approved'] as const) {
    await transition(input.baseUrl, input.adminToken, 'places', placeId, to);
  }

  const enrichedAddress = `77 ${input.label} Beach, Phuket`;
  const perm = await jsonFetch(`${input.baseUrl}/v1/admin/catalog/enrichment/permissions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.adminToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      approvalReference: `${input.label}-${input.suffix}`,
      retentionUntil: new Date(Date.now() + 7 * 86400000).toISOString(),
      allowRetain: true,
      allowModelProcessing: true,
      allowTravelerDisplay: true,
      sourceName: `${input.label} fixture`,
    }),
  });
  const permJson = perm.body as { id: string; sourceId: string };
  const excerpt = await jsonFetch(`${input.baseUrl}/v1/admin/catalog/enrichment/excerpts`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.adminToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sourceId: permJson.sourceId,
      permissionId: permJson.id,
      localEvidenceId: 'ev1',
      excerptText: `Address: ${enrichedAddress}. Opening hours 08:00-18:00.`,
      fieldHints: ['place.address_text'],
      entityId: placeId,
    }),
  });
  const job = await jsonFetch(`${input.baseUrl}/v1/admin/catalog/enrichment/jobs`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.adminToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      intakeRowId,
      excerptIds: [String((excerpt.body as { id: string }).id)],
    }),
  });
  assert.equal(job.body.status, 'succeeded');
  const revisionId = String(job.body.outcomeRevisionId);
  await jsonFetch(`${input.baseUrl}/v1/admin/catalog/revisions/${revisionId}/submit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.adminToken}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });
  const approve = await jsonFetch(
    `${input.baseUrl}/v1/admin/catalog/revisions/${revisionId}/approve`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ failOnProtected: true }),
    },
  );
  assert.ok([200, 201].includes(approve.status), `approve=${approve.status}`);
  return { placeId, permissionId: permJson.id, enrichedAddress };
}

test('enrichment HTTP: permission expiry between approval and publication blocks publish', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  process.env.NODE_ENV = 'test';
  process.env.AUTH_PROVIDER = 'mock';
  process.env.SUPABASE_JWT_SECRET = jwtSecret;
  process.env.SUPABASE_JWT_AUDIENCE = process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated';
  process.env.DATABASE_URL = databaseUrl;
  process.env.LOG_LEVEL = 'error';
  process.env.API_VERSION = 'v1';
  process.env.AI_PROVIDER = 'mock';
  process.env.PAYMENT_PROVIDER = 'mock';
  process.env.FLIGHT_PROVIDER = 'mock';
  process.env.NOTIFY_PROVIDER = 'console';

  const suffix = createHash('sha1').update(randomUUID()).digest('hex').slice(0, 10);
  const destSlug = `phuket-enrich-expiry-${suffix}`;
  let destId = '';
  const seedClient = postgres(databaseUrl, { max: 1 });
  try {
    await seedClient`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'THB')
      on conflict (code) do nothing
    `;
    await seedClient`
      insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('THB', 'Thai Baht', 'بات تايلاندي', 2)
      on conflict (code) do nothing
    `;
    await seedClient`
      insert into geo.cities (country_code, slug, name_en, name_ar, timezone)
      values ('TH', 'phuket', 'Phuket', 'بوكيت', 'Asia/Bangkok')
      on conflict (country_code, slug) do nothing
    `;
    await seedClient`select set_config('catalog.content_write_helper', '1', false)`;
    const dest = await seedClient`
      insert into catalog.destinations (
        slug, name_en, name_ar, country_code, external_key, lifecycle_status
      ) values (
        ${destSlug}, 'Phuket Expiry', 'بوكيت', 'TH', ${`enrich-expiry:${suffix}`}, 'draft'
      )
      returning id
    `;
    destId = String(dest[0]?.id ?? '');
  } finally {
    await seedClient.end({ timeout: 5 });
  }

  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../src/app.module.ts');
  const { MockAuthAdapter } = await import(
    '../src/infrastructure/adapters/mock/mock-auth.adapter.ts'
  );
  const nestApp = await NestFactory.create(AppModule, { logger: false });
  nestApp.setGlobalPrefix('v1');
  await nestApp.listen(0, '127.0.0.1');
  try {
    const baseUrl = await nestApp.getUrl();
    const auth = nestApp.get(MockAuthAdapter);
    const adminToken = await auth.issueAccessToken({
      userId: ADMIN_ID,
      email: 'demo.admin@helm.local',
    });
    const seeded = await seedApprovedEnrichmentPlace({
      baseUrl,
      adminToken,
      destId,
      destSlug,
      suffix,
      label: 'expiry',
    });

    const expireClient = postgres(databaseUrl, { max: 1 });
    try {
      // Keep valid_until > valid_from while both are in the past (window check).
      await expireClient`
        update catalog.source_permission_records
        set valid_from = now() - interval '2 hours',
            valid_until = now() - interval '1 minute'
        where id = ${seeded.permissionId}::uuid
      `;
    } finally {
      await expireClient.end({ timeout: 5 });
    }

    const publish = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/places/${seeded.placeId}/transition`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ to: 'published' }),
      },
    );
    assert.equal(publish.status, 409, JSON.stringify(publish.body));
    assert.match(String(publish.body.detail ?? ''), /expired|permission/i);

    const placeAdmin = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/places/${seeded.placeId}`,
      { method: 'GET', headers: { Authorization: `Bearer ${adminToken}` } },
    );
    assert.equal(placeAdmin.body.lifecycleStatus, 'approved');
  } finally {
    await Promise.race([
      nestApp.close().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
  }
});

test('enrichment HTTP: staff-replaced enrichment value allows publication after revoke', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  process.env.NODE_ENV = 'test';
  process.env.AUTH_PROVIDER = 'mock';
  process.env.SUPABASE_JWT_SECRET = jwtSecret;
  process.env.SUPABASE_JWT_AUDIENCE = process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated';
  process.env.DATABASE_URL = databaseUrl;
  process.env.LOG_LEVEL = 'error';
  process.env.API_VERSION = 'v1';
  process.env.AI_PROVIDER = 'mock';
  process.env.PAYMENT_PROVIDER = 'mock';
  process.env.FLIGHT_PROVIDER = 'mock';
  process.env.NOTIFY_PROVIDER = 'console';

  const suffix = createHash('sha1').update(randomUUID()).digest('hex').slice(0, 10);
  const destSlug = `phuket-enrich-replace-${suffix}`;
  let destId = '';
  const seedClient = postgres(databaseUrl, { max: 1 });
  try {
    await seedClient`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'THB')
      on conflict (code) do nothing
    `;
    await seedClient`
      insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('THB', 'Thai Baht', 'بات تايلاندي', 2)
      on conflict (code) do nothing
    `;
    await seedClient`
      insert into geo.cities (country_code, slug, name_en, name_ar, timezone)
      values ('TH', 'phuket', 'Phuket', 'بوكيت', 'Asia/Bangkok')
      on conflict (country_code, slug) do nothing
    `;
    await seedClient`select set_config('catalog.content_write_helper', '1', false)`;
    const dest = await seedClient`
      insert into catalog.destinations (
        slug, name_en, name_ar, country_code, external_key, lifecycle_status
      ) values (
        ${destSlug}, 'Phuket Replace', 'بوكيت', 'TH', ${`enrich-replace:${suffix}`}, 'draft'
      )
      returning id
    `;
    destId = String(dest[0]?.id ?? '');
  } finally {
    await seedClient.end({ timeout: 5 });
  }

  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../src/app.module.ts');
  const { MockAuthAdapter } = await import(
    '../src/infrastructure/adapters/mock/mock-auth.adapter.ts'
  );
  const nestApp = await NestFactory.create(AppModule, { logger: false });
  nestApp.setGlobalPrefix('v1');
  await nestApp.listen(0, '127.0.0.1');
  try {
    const baseUrl = await nestApp.getUrl();
    const auth = nestApp.get(MockAuthAdapter);
    const adminToken = await auth.issueAccessToken({
      userId: ADMIN_ID,
      email: 'demo.admin@helm.local',
    });
    const seeded = await seedApprovedEnrichmentPlace({
      baseUrl,
      adminToken,
      destId,
      destSlug,
      suffix,
      label: 'replace',
    });

    const revoke = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/enrichment/permissions/${seeded.permissionId}/revoke`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      },
    );
    assert.ok([200, 201].includes(revoke.status));

    // Staff independently replaces every enrichment-backed public value still on
    // the place (address plus any editorial copy the mock also applied).
    const beforeStaff = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/places/${seeded.placeId}`,
      { method: 'GET', headers: { Authorization: `Bearer ${adminToken}` } },
    );
    const staffAddress = `99 Staff Verified Road, Phuket (${suffix})`;
    const proposedFields: Record<string, { value: string }> = {
      'place.address_text': { value: staffAddress },
    };
    if (String(beforeStaff.body.shortDescriptionEn ?? '').trim()) {
      proposedFields['place.short_description_en'] = {
        value: `Staff-verified summary for ${suffix}`,
      };
    }
    if (String(beforeStaff.body.descriptionEn ?? '').trim()) {
      proposedFields['place.description_en'] = {
        value: `Staff-verified description for ${suffix}`,
      };
    }
    const revision = await jsonFetch(`${baseUrl}/v1/admin/catalog/revisions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        entity: 'place',
        entityId: seeded.placeId,
        proposedFields,
      }),
    });
    assert.ok([200, 201].includes(revision.status), JSON.stringify(revision.body));
    const staffRevisionId = String(revision.body.id);
    const staffSubmit = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/revisions/${staffRevisionId}/submit`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      },
    );
    assert.ok([200, 201].includes(staffSubmit.status), JSON.stringify(staffSubmit.body));
    const staffApprove = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/revisions/${staffRevisionId}/approve`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ failOnProtected: true }),
      },
    );
    assert.ok([200, 201].includes(staffApprove.status), JSON.stringify(staffApprove.body));

    const afterReplace = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/places/${seeded.placeId}`,
      { method: 'GET', headers: { Authorization: `Bearer ${adminToken}` } },
    );
    assert.equal(
      String(afterReplace.body.addressText ?? ''),
      staffAddress,
      `staff replace must overwrite enrichment address; body=${JSON.stringify(afterReplace.body)}`,
    );

    const publish = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/places/${seeded.placeId}/transition`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ to: 'published' }),
      },
    );
    assert.ok(
      [200, 201].includes(publish.status),
      `publish after staff replace should succeed: ${JSON.stringify(publish.body)}`,
    );

    const placeAdmin = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/places/${seeded.placeId}`,
      { method: 'GET', headers: { Authorization: `Bearer ${adminToken}` } },
    );
    assert.equal(placeAdmin.body.lifecycleStatus, 'published');
    assert.equal(String(placeAdmin.body.addressText ?? ''), staffAddress);
    assert.notEqual(String(placeAdmin.body.addressText ?? ''), seeded.enrichedAddress);

    const publicPlace = await jsonFetch(
      `${baseUrl}/v1/catalog/places/${String(placeAdmin.body.slug)}`,
      { method: 'GET', headers: {} },
    );
    assert.equal(publicPlace.status, 200);
    assert.equal(String(publicPlace.body.addressText ?? ''), staffAddress);
  } finally {
    await Promise.race([
      nestApp.close().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
  }
});

test('enrichment HTTP: mixed-source revoke blocks only while B description remains', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  process.env.NODE_ENV = 'test';
  process.env.AUTH_PROVIDER = 'mock';
  process.env.SUPABASE_JWT_SECRET = jwtSecret;
  process.env.SUPABASE_JWT_AUDIENCE = process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated';
  process.env.DATABASE_URL = databaseUrl;
  process.env.LOG_LEVEL = 'error';
  process.env.API_VERSION = 'v1';
  process.env.AI_PROVIDER = 'mock';
  process.env.PAYMENT_PROVIDER = 'mock';
  process.env.FLIGHT_PROVIDER = 'mock';
  process.env.NOTIFY_PROVIDER = 'console';

  const suffix = createHash('sha1').update(randomUUID()).digest('hex').slice(0, 10);
  const destSlug = `phuket-enrich-mixed-${suffix}`;
  let destId = '';
  const seedClient = postgres(databaseUrl, { max: 1 });
  try {
    await seedClient`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'THB')
      on conflict (code) do nothing
    `;
    await seedClient`
      insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('THB', 'Thai Baht', 'بات تايلاندي', 2)
      on conflict (code) do nothing
    `;
    await seedClient`
      insert into geo.cities (country_code, slug, name_en, name_ar, timezone)
      values ('TH', 'phuket', 'Phuket', 'بوكيت', 'Asia/Bangkok')
      on conflict (country_code, slug) do nothing
    `;
    await seedClient`select set_config('catalog.content_write_helper', '1', false)`;
    const dest = await seedClient`
      insert into catalog.destinations (
        slug, name_en, name_ar, country_code, external_key, lifecycle_status
      ) values (
        ${destSlug}, 'Phuket Mixed', 'بوكيت', 'TH', ${`enrich-mixed:${suffix}`}, 'draft'
      )
      returning id
    `;
    destId = String(dest[0]?.id ?? '');
  } finally {
    await seedClient.end({ timeout: 5 });
  }

  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../src/app.module.ts');
  const { MockAuthAdapter } = await import(
    '../src/infrastructure/adapters/mock/mock-auth.adapter.ts'
  );
  const nestApp = await NestFactory.create(AppModule, { logger: false });
  nestApp.setGlobalPrefix('v1');
  await nestApp.listen(0, '127.0.0.1');
  try {
    const baseUrl = await nestApp.getUrl();
    const auth = nestApp.get(MockAuthAdapter);
    const adminToken = await auth.issueAccessToken({
      userId: ADMIN_ID,
      email: 'demo.admin@helm.local',
    });

    const header =
      'inventory_name,country,city_or_destination,inventory_type,category,official_url,booking_url,airbnb_url,klook_url,getyourguide_url,google_maps_url,additional_source_urls,admin_notes,recommendation_priority,reference_price,currency,external_key';
    const placeKey = `enrich-mixed-place:${suffix}`;
    const csv = [
      header,
      `Mixed Sources Stay,TH,${destSlug},accommodation,accommodation,,,,,,,,,,,,${placeKey}`,
    ].join('\n');
    const form = new FormData();
    form.set('file', new Blob([csv], { type: 'text/csv' }), 'mixed.csv');
    form.set('sourceLabel', `enrich-mixed-${suffix}`);

    const dry = await fetch(`${baseUrl}/v1/admin/catalog/intake/dry-run`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form,
    });
    const dryJson = JSON.parse(await dry.text()) as {
      batchId: string;
      rows: Array<{ rowNumber: number }>;
    };
    const apply = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/intake/batches/${dryJson.batchId}/apply`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          rowResolutions: [
            {
              rowNumber: dryJson.rows[0]?.rowNumber ?? 2,
              action: 'create',
              nameAr: `Mixed ${suffix}`,
              category: 'accommodation',
              destinationSlug: destSlug,
            },
          ],
        }),
      },
    );
    const applyRows = apply.body.rows as Array<{
      id: string;
      outcome: string;
      outcomeEntityId?: string;
    }>;
    assert.equal(applyRows[0]?.outcome, 'created');
    const intakeRowId = applyRows[0]!.id;
    const placeId = String(applyRows[0]!.outcomeEntityId);

    for (const to of ['pending_verification', 'verified', 'approved', 'published'] as const) {
      await transition(baseUrl, adminToken, 'destinations', destId, to);
    }
    for (const to of ['pending_verification', 'verified', 'approved'] as const) {
      await transition(baseUrl, adminToken, 'places', placeId, to);
    }

    const addressA = `12 Source A Lane, Phuket (${suffix})`;
    const descriptionB =
      'Quiet cove mornings with coral gardens and soft sand await guests who prefer unhurried snorkel trips.';

    const permA = await jsonFetch(`${baseUrl}/v1/admin/catalog/enrichment/permissions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        approvalReference: `mixed-a-${suffix}`,
        retentionUntil: new Date(Date.now() + 7 * 86400000).toISOString(),
        allowRetain: true,
        allowModelProcessing: true,
        allowTravelerDisplay: true,
        sourceName: `mixed-a-${suffix}`,
      }),
    });
    const permAJson = permA.body as { id: string; sourceId: string };
    const permB = await jsonFetch(`${baseUrl}/v1/admin/catalog/enrichment/permissions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        approvalReference: `mixed-b-${suffix}`,
        retentionUntil: new Date(Date.now() + 7 * 86400000).toISOString(),
        allowRetain: true,
        allowModelProcessing: true,
        allowTravelerDisplay: true,
        sourceName: `mixed-b-${suffix}`,
      }),
    });
    const permBJson = permB.body as { id: string; sourceId: string };

    const excerptA = await jsonFetch(`${baseUrl}/v1/admin/catalog/enrichment/excerpts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sourceId: permAJson.sourceId,
        permissionId: permAJson.id,
        localEvidenceId: 'evA',
        excerptText: `Address: ${addressA}.`,
        fieldHints: ['place.address_text'],
        entityId: placeId,
      }),
    });
    const excerptB = await jsonFetch(`${baseUrl}/v1/admin/catalog/enrichment/excerpts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sourceId: permBJson.sourceId,
        permissionId: permBJson.id,
        localEvidenceId: 'evB',
        excerptText: descriptionB,
        fieldHints: ['place.description_en'],
        entityId: placeId,
      }),
    });
    assert.ok([200, 201].includes(excerptA.status), JSON.stringify(excerptA.body));
    assert.ok([200, 201].includes(excerptB.status), JSON.stringify(excerptB.body));

    const job = await jsonFetch(`${baseUrl}/v1/admin/catalog/enrichment/jobs`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        intakeRowId,
        excerptIds: [
          String((excerptA.body as { id: string }).id),
          String((excerptB.body as { id: string }).id),
        ],
      }),
    });
    assert.equal(job.body.status, 'succeeded', JSON.stringify(job.body));
    const revisionId = String(job.body.outcomeRevisionId);

    await jsonFetch(`${baseUrl}/v1/admin/catalog/revisions/${revisionId}/submit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    const approve = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/revisions/${revisionId}/approve`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ failOnProtected: true }),
      },
    );
    assert.ok([200, 201].includes(approve.status), JSON.stringify(approve.body));

    const afterApprove = await jsonFetch(`${baseUrl}/v1/admin/catalog/places/${placeId}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(String(afterApprove.body.addressText ?? ''), addressA);
    const enrichedDescription = String(afterApprove.body.descriptionEn ?? '');
    assert.ok(
      enrichedDescription.length > 0,
      `expected enrichment description from source B; body=${JSON.stringify(afterApprove.body)}`,
    );

    const revokeB = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/enrichment/permissions/${permBJson.id}/revoke`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      },
    );
    assert.ok([200, 201].includes(revokeB.status), JSON.stringify(revokeB.body));

    const blockedPublish = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/places/${placeId}/transition`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ to: 'published' }),
      },
    );
    assert.equal(blockedPublish.status, 409, JSON.stringify(blockedPublish.body));
    assert.match(String(blockedPublish.body.detail ?? ''), /revoked|permission|enrichment/i);

    const stillBlocked = await jsonFetch(`${baseUrl}/v1/admin/catalog/places/${placeId}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(stillBlocked.body.lifecycleStatus, 'approved');
    assert.equal(String(stillBlocked.body.descriptionEn ?? ''), enrichedDescription);
    assert.equal(String(stillBlocked.body.addressText ?? ''), addressA);

    const staffDescription = `Staff-verified mixed description for ${suffix}`;
    const staffRevision = await jsonFetch(`${baseUrl}/v1/admin/catalog/revisions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        entity: 'place',
        entityId: placeId,
        proposedFields: {
          'place.description_en': { value: staffDescription },
        },
      }),
    });
    assert.ok([200, 201].includes(staffRevision.status), JSON.stringify(staffRevision.body));
    const staffRevisionId = String(staffRevision.body.id);
    await jsonFetch(`${baseUrl}/v1/admin/catalog/revisions/${staffRevisionId}/submit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    const staffApprove = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/revisions/${staffRevisionId}/approve`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ failOnProtected: true }),
      },
    );
    assert.ok([200, 201].includes(staffApprove.status), JSON.stringify(staffApprove.body));

    const publish = await jsonFetch(
      `${baseUrl}/v1/admin/catalog/places/${placeId}/transition`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ to: 'published' }),
      },
    );
    assert.ok(
      [200, 201].includes(publish.status),
      `publish after replacing B description should succeed: ${JSON.stringify(publish.body)}`,
    );

    const placeAdmin = await jsonFetch(`${baseUrl}/v1/admin/catalog/places/${placeId}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(placeAdmin.body.lifecycleStatus, 'published');
    assert.equal(String(placeAdmin.body.addressText ?? ''), addressA);
    assert.equal(String(placeAdmin.body.descriptionEn ?? ''), staffDescription);

    const publicPlace = await jsonFetch(
      `${baseUrl}/v1/catalog/places/${String(placeAdmin.body.slug)}`,
      { method: 'GET', headers: {} },
    );
    assert.equal(publicPlace.status, 200);
    assert.equal(String(publicPlace.body.addressText ?? ''), addressA);
    assert.equal(String(publicPlace.body.descriptionEn ?? ''), staffDescription);
  } finally {
    await Promise.race([
      nestApp.close().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
  }
});
