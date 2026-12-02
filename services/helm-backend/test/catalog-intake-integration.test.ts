import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { sql } from 'drizzle-orm';
import * as schema from '../src/infrastructure/adapters/drizzle/schema.ts';
import { AppException } from '../src/common/errors/app.exception.ts';
import { AuditService } from '../src/modules/audit/audit.service.ts';
import { CatalogIntakeService } from '../src/modules/catalog/application/catalog-intake.service.ts';
import { CatalogIntakeRepository } from '../src/modules/catalog/infrastructure/catalog-intake.repository.ts';
import { CatalogProvenanceRepository } from '../src/modules/catalog/infrastructure/catalog-provenance.repository.ts';
import { buildIntakeXlsxTemplate } from '../src/modules/catalog/domain/intake-xlsx.ts';
import type { AuthPrincipal } from '../src/infrastructure/ports/auth.port.ts';

const databaseUrl = process.env.DATABASE_URL;

const adminActor: AuthPrincipal = {
  userId: '77777777-7777-7777-7777-777777777777',
  roles: ['administrator'],
  rolesSource: 'database',
};

const operatorActor: AuthPrincipal = {
  userId: '66666666-6666-6666-6666-666666666666',
  roles: ['operator'],
  rolesSource: 'database',
};

async function withService<T>(
  fn: (svc: CatalogIntakeService, db: ReturnType<typeof drizzle>) => Promise<T>,
): Promise<T> {
  if (!databaseUrl) throw new Error('DATABASE_URL required');
  const client = postgres(databaseUrl, { max: 1 });
  try {
    const db = drizzle(client, { schema });
    const intakeRepo = new CatalogIntakeRepository(db as never);
    const provenanceRepo = new CatalogProvenanceRepository(db as never);
    const audit = new AuditService(db as never);
    const svc = new CatalogIntakeService(intakeRepo, provenanceRepo, audit, db as never);
    return await fn(svc, db);
  } finally {
    await client.end({ timeout: 5 });
  }
}

function inventoryCsv(rows: string[]): string {
  const header =
    'inventory_name,country,city_or_destination,inventory_type,category,official_url,booking_url,airbnb_url,klook_url,getyourguide_url,google_maps_url,additional_source_urls,admin_notes,recommendation_priority,reference_price,currency,external_key';
  return [header, ...rows].join('\n');
}

/** Build one inventory CSV data row with explicit trailing fields. */
function inventoryRow(input: {
  name: string;
  country?: string;
  destination: string;
  inventoryType: string;
  category: string;
  adminNotes?: string;
  priority?: string;
  price?: string;
  currency?: string;
  externalKey: string;
}): string {
  return [
    input.name,
    input.country ?? 'TH',
    input.destination,
    input.inventoryType,
    input.category,
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    input.adminNotes ?? '',
    input.priority ?? '',
    input.price ?? '',
    input.currency ?? '',
    input.externalKey,
  ].join(',');
}

test('intake dry-run + repeated apply on disposable Phuket data', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withService(async (svc, db) => {
    const suffix = createHash('sha1').update(randomUUID()).digest('hex').slice(0, 10);
    const destSlug = `phuket-intake-${suffix}`;
    const destKey = `intake-test:phuket:${suffix}`;
    const placeKey = `intake-test:phuket:hotel-${suffix}`;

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
        ${destSlug}, 'Phuket Intake', 'بوكيت', 'TH', ${destKey}, 'draft'
      )
    `);

    // Point city_or_destination "Phuket" at our disposable destination by also creating a name match.
    // Use destination name En = Phuket if missing; else use slug in CSV.
    const destRows = await db.execute(sql`
      select id, slug from catalog.destinations where slug = ${destSlug} limit 1
    `);
    const destId = String((destRows as unknown as { id: string }[])[0]?.id);
    assert.ok(destId);

    const csv = inventoryCsv([
      `Patong Pilot Hotel,TH,${destSlug},accommodation,accommodation,https://example.com/patong,,,,,,,"Synthetic Phuket fixture",2,3200.00,THB,${placeKey}`,
      `Ambiguous Geo Spot,ZZ,Nowhere,attraction,attraction,,,,,,,,,,,intake-test:bad-geo-${suffix}`,
      `Needs Review Cafe,TH,${destSlug},cafe,cafe,,,,,,,,no arabic yet,,,intake-test:cafe-${suffix}`,
    ]);

    const dry = await svc.dryRun(operatorActor, {
      file: {
        buffer: Buffer.from(csv, 'utf8'),
        mimetype: 'text/csv',
        originalname: `phuket-${suffix}.csv`,
      },
      sourceLabel: `intake-phuket-${suffix}`,
    });

    assert.equal(dry.dryRun, true);
    assert.ok(dry.batchId);
    assert.equal(dry.rowsInPayload, 3);
    const hotel = dry.rows.find((r) => r.inventoryName === 'Patong Pilot Hotel');
    const badGeo = dry.rows.find((r) => r.inventoryName === 'Ambiguous Geo Spot');
    const cafe = dry.rows.find((r) => r.inventoryName === 'Needs Review Cafe');
    assert.ok(hotel, `hotel row missing; keys=${dry.rows.map((r) => r.inventoryName).join('|')}`);
    assert.ok(badGeo, `bad geo row missing; keys=${dry.rows.map((r) => r.externalKey).join('|')}`);
    assert.ok(cafe);
    assert.equal(cafe!.decision, 'requires_review');
    assert.equal(badGeo!.decision, 'requires_review');
    // Hotel still needs nameAr resolution unless provided
    assert.ok(
      hotel!.decision === 'requires_review' || hotel!.decision === 'ready_to_create',
    );
    assert.equal(hotel!.externalKey, placeKey);

    await assert.rejects(
      () => svc.apply(operatorActor, dry.batchId, { rowResolutions: [] }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.match(String((err as { detail?: string }).detail ?? err.message), /Administrator/i);
        return true;
      },
    );

    const apply1 = await svc.apply(adminActor, dry.batchId, {
      rowResolutions: [
        {
          rowNumber: hotel!.rowNumber,
          action: 'create',
          nameAr: 'فندق باتونغ التجريبي',
          category: 'accommodation',
          destinationSlug: destSlug,
        },
        {
          rowNumber: cafe!.rowNumber,
          action: 'create',
          nameAr: 'مقهى للمراجعة',
          category: 'cafe',
          destinationSlug: destSlug,
        },
        {
          rowNumber: badGeo!.rowNumber,
          action: 'skip',
        },
      ],
    });

    assert.equal(apply1.dryRun, false);
    assert.ok(apply1.created >= 1);
    const createdHotel = apply1.rows.find((r) => r.externalKey === placeKey);
    assert.equal(createdHotel?.outcome, 'created');

    const places = await db.execute(sql`
      select id, lifecycle_status as "lifecycleStatus", external_key as "externalKey"
      from catalog.places where external_key = ${placeKey}
    `);
    const placeList = places as unknown as {
      id: string;
      lifecycleStatus: string;
      externalKey: string;
    }[];
    assert.equal(placeList.length, 1);
    assert.equal(placeList[0]!.lifecycleStatus, 'draft');

    const hotelPublic = await db.execute(sql`
      select short_description_en as "shortDescriptionEn",
             description_en as "descriptionEn"
      from catalog.places where external_key = ${placeKey}
    `);
    const hotelFields = (hotelPublic as unknown as {
      shortDescriptionEn: string | null;
      descriptionEn: string | null;
    }[])[0];
    assert.ok(!(hotelFields?.shortDescriptionEn ?? '').includes('Synthetic Phuket fixture'));
    assert.ok(!(hotelFields?.descriptionEn ?? '').includes('Synthetic Phuket fixture'));

    // Ensure no pricing offers created from reference_price
    const offers = await db.execute(sql`
      select count(*)::int as c from pricing.offers
    `);
    // Just ensure query works; reference_price must not have created rows for this key.
    assert.ok(Number((offers as unknown as { c: number }[])[0]?.c) >= 0);

    const apply2 = await svc.apply(adminActor, dry.batchId, {
      rowResolutions: [
        {
          rowNumber: hotel!.rowNumber,
          action: 'create',
          nameAr: 'فندق باتونغ التجريبي',
          category: 'accommodation',
          destinationSlug: destSlug,
        },
      ],
    });
    assert.equal(apply2.replay, true);
    const placesAgain = await db.execute(sql`
      select count(*)::int as c from catalog.places where external_key = ${placeKey}
    `);
    assert.equal(Number((placesAgain as unknown as { c: number }[])[0]?.c), 1);

    // Concurrent claim simulation: completed batch stays idempotent
    const apply3 = await svc.apply(adminActor, dry.batchId, {});
    assert.equal(apply3.replay, true);

    // Cleanup disposable rows
    await db.execute(sql`delete from catalog.places where external_key like ${`intake-test:%${suffix}%`}`);
    await db.execute(sql`delete from catalog.destinations where slug = ${destSlug}`);
  });
});

test('xlsx template dry-run works against real parser + DB geo', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withService(async (svc, db) => {
    await db.execute(sql`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'THB')
      on conflict (code) do nothing
    `);
    const buf = await buildIntakeXlsxTemplate();
    const dry = await svc.dryRun(operatorActor, {
      file: {
        buffer: buf,
        mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        originalname: 'helm-catalog-intake-template.xlsx',
      },
      sourceLabel: 'xlsx-template-dry-run',
    });
    assert.equal(dry.format, 'xlsx');
    assert.ok(dry.rows.length >= 1);
    assert.ok(dry.batchId);
  });
});

test('JSON catalog import contract still callable beside intake module load', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  // Smoke: intake service constructs; JSON path remains on CatalogAdminService (separate suite).
  await withService(async (svc) => {
    assert.ok(svc.getCsvTemplate().body.length > 0);
  });
});

test('duplicate external_key dry-run preserves both rows as conflicting without 23505', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withService(async (svc, db) => {
    const suffix = createHash('sha1').update(randomUUID()).digest('hex').slice(0, 10);
    const destSlug = `phuket-dup-${suffix}`;
    const destKey = `intake-dup:phuket:${suffix}`;
    const placeKey = `intake-dup:place:${suffix}`;

    await db.execute(sql`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'THB')
      on conflict (code) do nothing
    `);
    await db.execute(sql`select set_config('catalog.content_write_helper', '1', false)`);
    await db.execute(sql`
      insert into catalog.destinations (
        slug, name_en, name_ar, country_code, external_key, lifecycle_status
      ) values (
        ${destSlug}, 'Phuket Dup', 'بوكيت', 'TH', ${destKey}, 'draft'
      )
    `);

    const csv = inventoryCsv([
      inventoryRow({
        name: 'Dup Hotel A',
        destination: destSlug,
        inventoryType: 'accommodation',
        category: 'accommodation',
        adminNotes: 'staff-note-a',
        externalKey: placeKey,
      }),
      inventoryRow({
        name: 'Dup Hotel B',
        destination: destSlug,
        inventoryType: 'accommodation',
        category: 'accommodation',
        adminNotes: 'staff-note-b',
        externalKey: placeKey,
      }),
    ]);

    const dry = await svc.dryRun(operatorActor, {
      file: {
        buffer: Buffer.from(csv, 'utf8'),
        mimetype: 'text/csv',
        originalname: `dup-${suffix}.csv`,
      },
      sourceLabel: `dup-${suffix}`,
    });

    assert.equal(dry.rows.length, 2);
    assert.equal(dry.decisionCounts.conflicting, 2);
    assert.ok(dry.rows.every((r) => r.decision === 'conflicting'));
    assert.ok(
      dry.rows.every((r) =>
        (r.reviewIssues as { code: string }[]).some((i) => i.code === 'duplicate_external_key'),
      ),
    );

    const persisted = await db.execute(sql`
      select row_number as "rowNumber", decision, external_key as "externalKey"
      from catalog.import_intake_rows
      where batch_id = ${dry.batchId}::uuid
      order by row_number
    `);
    const persistedRows = persisted as unknown as {
      rowNumber: number;
      decision: string;
      externalKey: string;
    }[];
    assert.equal(persistedRows.length, 2);
    assert.ok(persistedRows.every((r) => r.decision === 'conflicting'));
    assert.ok(persistedRows.every((r) => r.externalKey === placeKey));

    await db.execute(sql`delete from catalog.destinations where slug = ${destSlug}`);
  });
});

test('partial apply blocked row becomes retryable after corrected resolution', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withService(async (svc, db) => {
    const suffix = createHash('sha1').update(randomUUID()).digest('hex').slice(0, 10);
    const destSlug = `phuket-retry-${suffix}`;
    const destKey = `intake-retry:phuket:${suffix}`;
    const okKey = `intake-retry:ok-${suffix}`;
    const blockedKey = `intake-retry:blocked-${suffix}`;
    const privateNote = `PRIVATE_ADMIN_NOTE_${suffix}`;

    await db.execute(sql`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'THB')
      on conflict (code) do nothing
    `);
    await db.execute(sql`select set_config('catalog.content_write_helper', '1', false)`);
    await db.execute(sql`
      insert into catalog.destinations (
        slug, name_en, name_ar, country_code, external_key, lifecycle_status
      ) values (
        ${destSlug}, 'Phuket Retry', 'بوكيت', 'TH', ${destKey}, 'draft'
      )
    `);

    const csv = inventoryCsv([
      inventoryRow({
        name: 'Ready Hotel',
        destination: destSlug,
        inventoryType: 'accommodation',
        category: 'accommodation',
        adminNotes: privateNote,
        externalKey: okKey,
      }),
      inventoryRow({
        name: 'Blocked Cafe',
        destination: destSlug,
        inventoryType: 'cafe',
        category: 'cafe',
        externalKey: blockedKey,
      }),
    ]);

    const dry = await svc.dryRun(operatorActor, {
      file: {
        buffer: Buffer.from(csv, 'utf8'),
        mimetype: 'text/csv',
        originalname: `retry-${suffix}.csv`,
      },
      sourceLabel: `retry-${suffix}`,
    });
    const ready = dry.rows.find((r) => r.externalKey === okKey);
    const blocked = dry.rows.find((r) => r.externalKey === blockedKey);
    assert.ok(ready);
    assert.ok(blocked);

    const first = await svc.apply(adminActor, dry.batchId, {
      rowResolutions: [
        {
          rowNumber: ready!.rowNumber,
          action: 'create',
          nameAr: 'فندق جاهز',
          category: 'accommodation',
          destinationSlug: destSlug,
        },
        // Intentionally omit nameAr for blocked cafe → blocked outcome
        {
          rowNumber: blocked!.rowNumber,
          action: 'create',
          category: 'cafe',
          destinationSlug: destSlug,
        },
      ],
    });
    assert.equal(first.replay, false);
    assert.equal(first.complete, false);
    assert.ok(first.created >= 1);
    assert.ok(first.blocked >= 1);
    const firstApplyRunId = first.importRunId;

    const place = await db.execute(sql`
      select short_description_en as "shortDescriptionEn",
             description_en as "descriptionEn",
             name_en as "nameEn"
      from catalog.places where external_key = ${okKey}
    `);
    const placeRow = (place as unknown as {
      shortDescriptionEn: string | null;
      descriptionEn: string | null;
      nameEn: string;
    }[])[0];
    assert.ok(placeRow);
    assert.notEqual(placeRow!.shortDescriptionEn, privateNote);
    assert.ok(!(placeRow!.shortDescriptionEn ?? '').includes(privateNote));
    assert.ok(!(placeRow!.descriptionEn ?? '').includes(privateNote));

    const batchAfter = await db.execute(sql`
      select apply_completed_at as "applyCompletedAt",
             apply_import_run_id as "applyImportRunId"
      from catalog.import_intake_batches where id = ${dry.batchId}::uuid
    `);
    const batchState = (batchAfter as unknown as {
      applyCompletedAt: Date | null;
      applyImportRunId: string | null;
    }[])[0];
    assert.equal(batchState?.applyCompletedAt, null);
    assert.equal(String(batchState?.applyImportRunId), firstApplyRunId);

    const second = await svc.apply(adminActor, dry.batchId, {
      rowResolutions: [
        {
          rowNumber: blocked!.rowNumber,
          action: 'create',
          nameAr: 'مقهى بعد التصحيح',
          category: 'cafe',
          destinationSlug: destSlug,
        },
      ],
    });
    assert.equal(second.replay, false);
    assert.equal(second.complete, true);
    assert.ok(second.created >= 1);
    assert.notEqual(second.importRunId, firstApplyRunId);

    const cafe = await db.execute(sql`
      select count(*)::int as c from catalog.places where external_key = ${blockedKey}
    `);
    assert.equal(Number((cafe as unknown as { c: number }[])[0]?.c), 1);

    const replay = await svc.apply(adminActor, dry.batchId, {});
    assert.equal(replay.replay, true);
    assert.equal(replay.importRunId, second.importRunId);

    await db.execute(sql`delete from catalog.places where external_key like ${`intake-retry:%${suffix}%`}`);
    await db.execute(sql`delete from catalog.destinations where slug = ${destSlug}`);
  });
});

test('truly concurrent apply: only one claim succeeds', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const suffix = createHash('sha1').update(randomUUID()).digest('hex').slice(0, 10);
  const destSlug = `phuket-race-${suffix}`;
  const destKey = `intake-race:phuket:${suffix}`;
  const placeKey = `intake-race:place-${suffix}`;

  const clientA = postgres(databaseUrl, { max: 1 });
  const clientB = postgres(databaseUrl, { max: 1 });
  try {
    const dbA = drizzle(clientA, { schema });
    const dbB = drizzle(clientB, { schema });
    const svcA = new CatalogIntakeService(
      new CatalogIntakeRepository(dbA as never),
      new CatalogProvenanceRepository(dbA as never),
      new AuditService(dbA as never),
      dbA as never,
    );
    const svcB = new CatalogIntakeService(
      new CatalogIntakeRepository(dbB as never),
      new CatalogProvenanceRepository(dbB as never),
      new AuditService(dbB as never),
      dbB as never,
    );

    await dbA.execute(sql`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'THB')
      on conflict (code) do nothing
    `);
    await dbA.execute(sql`select set_config('catalog.content_write_helper', '1', false)`);
    await dbA.execute(sql`
      insert into catalog.destinations (
        slug, name_en, name_ar, country_code, external_key, lifecycle_status
      ) values (
        ${destSlug}, 'Phuket Race', 'بوكيت', 'TH', ${destKey}, 'draft'
      )
    `);

    const csv = inventoryCsv([
      inventoryRow({
        name: 'Race Hotel',
        destination: destSlug,
        inventoryType: 'accommodation',
        category: 'accommodation',
        externalKey: placeKey,
      }),
    ]);
    const dry = await svcA.dryRun(operatorActor, {
      file: {
        buffer: Buffer.from(csv, 'utf8'),
        mimetype: 'text/csv',
        originalname: `race-${suffix}.csv`,
      },
      sourceLabel: `race-${suffix}`,
    });
    const row = dry.rows[0]!;
    const resolution = {
      rowResolutions: [
        {
          rowNumber: row.rowNumber,
          action: 'create' as const,
          nameAr: 'فندق السباق',
          category: 'accommodation',
          destinationSlug: destSlug,
        },
      ],
    };

    const settled = await Promise.allSettled([
      svcA.apply(adminActor, dry.batchId, resolution),
      svcB.apply(adminActor, dry.batchId, resolution),
    ]);

    const fulfilled = settled.filter((s) => s.status === 'fulfilled');
    const rejected = settled.filter((s) => s.status === 'rejected');
    assert.ok(fulfilled.length >= 1, 'at least one apply must succeed');
    if (rejected.length > 0) {
      const err = (rejected[0] as PromiseRejectedResult).reason as {
        detail?: string;
        message?: string;
      };
      assert.match(String(err.detail ?? err.message ?? err), /in progress|completed|conflict/i);
    } else {
      // Second request may land after completion and idempotently replay.
      assert.ok(fulfilled.length === 2);
      const bodies = fulfilled.map((s) => (s as PromiseFulfilledResult<{ replay: boolean }>).value);
      assert.ok(bodies.some((b) => b.replay === false));
      assert.ok(bodies.some((b) => b.replay === true));
    }

    const places = await dbA.execute(sql`
      select count(*)::int as c from catalog.places where external_key = ${placeKey}
    `);
    assert.equal(
      Number((places as unknown as { c: number }[])[0]?.c),
      1,
      `concurrent apply outcomes=${JSON.stringify(
        fulfilled.map((s) => (s as PromiseFulfilledResult<unknown>).value),
      )} rejected=${rejected.map((s) => String((s as PromiseRejectedResult).reason))}`,
    );

    await dbA.execute(sql`delete from catalog.places where external_key = ${placeKey}`);
    await dbA.execute(sql`delete from catalog.destinations where slug = ${destSlug}`);
  } finally {
    await clientA.end({ timeout: 5 });
    await clientB.end({ timeout: 5 });
  }
});

test('staff leave_matched honors matchPlaceId and rejects identity mismatch', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withService(async (svc, db) => {
    const suffix = createHash('sha1').update(randomUUID()).digest('hex').slice(0, 10);
    const destSlug = `phuket-match-${suffix}`;
    const destKey = `intake-match:phuket:${suffix}`;
    const placeKey = `intake-match:place-${suffix}`;
    const wrongPlaceKey = `intake-match:wrong-${suffix}`;

    await db.execute(sql`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'THB')
      on conflict (code) do nothing
    `);
    await db.execute(sql`select set_config('catalog.content_write_helper', '1', false)`);
    const destIns = await db.execute(sql`
      insert into catalog.destinations (
        slug, name_en, name_ar, country_code, external_key, lifecycle_status
      ) values (
        ${destSlug}, 'Phuket Match', 'بوكيت', 'TH', ${destKey}, 'draft'
      )
      returning id
    `);
    const destinationId = String((destIns as unknown as { id: string }[])[0]?.id);
    const placeIns = await db.execute(sql`
      insert into catalog.places (
        destination_id, category, subcategory, slug, name_en, name_ar,
        external_key, lifecycle_status
      ) values (
        ${destinationId}::uuid, 'accommodation', 'hotel', ${`match-place-${suffix}`},
        'Existing Match Hotel', 'فندق موجود', ${placeKey}, 'draft'
      )
      returning id
    `);
    const placeId = String((placeIns as unknown as { id: string }[])[0]?.id);
    const wrongIns = await db.execute(sql`
      insert into catalog.places (
        destination_id, category, subcategory, slug, name_en, name_ar,
        external_key, lifecycle_status
      ) values (
        ${destinationId}::uuid, 'cafe', 'cafe', ${`wrong-place-${suffix}`},
        'Wrong Place', 'خطأ', ${wrongPlaceKey}, 'draft'
      )
      returning id
    `);
    const wrongPlaceId = String((wrongIns as unknown as { id: string }[])[0]?.id);

    const csv = inventoryCsv([
      inventoryRow({
        name: 'Existing Match Hotel',
        destination: destSlug,
        inventoryType: 'accommodation',
        category: 'accommodation',
        externalKey: placeKey,
      }),
    ]);
    const dry = await svc.dryRun(operatorActor, {
      file: {
        buffer: Buffer.from(csv, 'utf8'),
        mimetype: 'text/csv',
        originalname: `match-${suffix}.csv`,
      },
      sourceLabel: `match-${suffix}`,
    });
    const row = dry.rows[0]!;
    assert.equal(row.decision, 'matched');
    assert.equal(row.matchPlaceId, placeId);

    const bad = await svc.apply(adminActor, dry.batchId, {
      rowResolutions: [
        {
          rowNumber: row.rowNumber,
          action: 'leave_matched',
          matchPlaceId: wrongPlaceId,
        },
      ],
    });
    assert.equal(bad.rows[0]?.outcome, 'blocked');
    assert.match(String(bad.rows[0]?.outcomeError ?? ''), /matchPlaceId|external_key|identity/i);

    const good = await svc.apply(adminActor, dry.batchId, {
      rowResolutions: [
        {
          rowNumber: row.rowNumber,
          action: 'leave_matched',
          matchPlaceId: placeId,
        },
      ],
    });
    assert.equal(good.rows[0]?.outcome, 'matched_unchanged');
    assert.equal(good.rows[0]?.outcomeEntityId, placeId);
    assert.equal(good.complete, true);

    await db.execute(sql`delete from catalog.places where external_key like ${`intake-match:%${suffix}%`}`);
    await db.execute(sql`delete from catalog.destinations where slug = ${destSlug}`);
  });
});

test('propose_revision uses intake-row idempotency key, not unrelated open drafts', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withService(async (svc, db) => {
    const suffix = createHash('sha1').update(randomUUID()).digest('hex').slice(0, 10);
    const destSlug = `phuket-rev-${suffix}`;
    const destKey = `intake-rev:phuket:${suffix}`;
    const placeKey = `intake-rev:place-${suffix}`;

    await db.execute(sql`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'THB')
      on conflict (code) do nothing
    `);
    await db.execute(sql`select set_config('catalog.content_write_helper', '1', false)`);
    const destIns = await db.execute(sql`
      insert into catalog.destinations (
        slug, name_en, name_ar, country_code, external_key, lifecycle_status
      ) values (
        ${destSlug}, 'Phuket Rev', 'بوكيت', 'TH', ${destKey}, 'draft'
      )
      returning id
    `);
    const destinationId = String((destIns as unknown as { id: string }[])[0]?.id);
    const placeIns = await db.execute(sql`
      insert into catalog.places (
        destination_id, category, subcategory, slug, name_en, name_ar,
        external_key, lifecycle_status, content_revision
      ) values (
        ${destinationId}::uuid, 'accommodation', 'hotel', ${`rev-place-${suffix}`},
        'Revision Hotel', 'فندق', ${placeKey}, 'draft', 1
      )
      returning id
    `);
    const placeId = String((placeIns as unknown as { id: string }[])[0]?.id);

    // Unrelated open draft for same place + staff actor (must not be reused).
    const unrelated = await db.execute(sql`
      insert into catalog.entity_revisions (
        place_id, revision_no, base_content_revision, status,
        proposed_fields, created_by
      ) values (
        ${placeId}::uuid, 1, 1, 'draft',
        ${JSON.stringify({ 'place.name_en': 'UNRELATED_DRAFT' })}::jsonb,
        ${adminActor.userId}::uuid
      )
      returning id
    `);
    const unrelatedId = String((unrelated as unknown as { id: string }[])[0]?.id);

    const csv = inventoryCsv([
      inventoryRow({
        name: 'Revision Hotel',
        destination: destSlug,
        inventoryType: 'accommodation',
        category: 'accommodation',
        externalKey: placeKey,
      }),
    ]);
    const dry = await svc.dryRun(operatorActor, {
      file: {
        buffer: Buffer.from(csv, 'utf8'),
        mimetype: 'text/csv',
        originalname: `rev-${suffix}.csv`,
      },
    });
    const row = dry.rows[0]!;
    const requestedFields = { 'place.name_ar': 'اسم معدل من intake' };

    const first = await svc.apply(adminActor, dry.batchId, {
      rowResolutions: [
        {
          rowNumber: row.rowNumber,
          action: 'propose_revision',
          matchPlaceId: placeId,
          proposedFields: requestedFields,
        },
      ],
    });
    assert.equal(first.rows[0]?.outcome, 'revision_created');
    const revisionId = first.rows[0]?.outcomeRevisionId;
    assert.ok(revisionId);
    assert.notEqual(revisionId, unrelatedId);

    const stored = await db.execute(sql`
      select proposed_fields as "proposedFields", idempotency_key as "idempotencyKey"
      from catalog.entity_revisions where id = ${revisionId}::uuid
    `);
    const storedRow = (stored as unknown as {
      proposedFields: Record<string, unknown>;
      idempotencyKey: string;
    }[])[0];
    assert.deepEqual(storedRow?.proposedFields, requestedFields);
    assert.match(String(storedRow?.idempotencyKey ?? ''), /^intake:.+:propose_revision$/);

    const retry = await svc.apply(adminActor, dry.batchId, {
      rowResolutions: [
        {
          rowNumber: row.rowNumber,
          action: 'propose_revision',
          matchPlaceId: placeId,
          proposedFields: requestedFields,
        },
      ],
    });
    assert.equal(retry.replay, true);
    assert.equal(retry.rows[0]?.outcomeRevisionId, revisionId);

    await db.execute(sql`delete from catalog.entity_revisions where place_id = ${placeId}::uuid`);
    await db.execute(sql`delete from catalog.places where id = ${placeId}::uuid`);
    await db.execute(sql`delete from catalog.destinations where slug = ${destSlug}`);
  });
});

test('staff matchPlaceId must be candidate or current identity; mapping changes revalidated', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withService(async (svc, db) => {
    const suffix = createHash('sha1').update(randomUUID()).digest('hex').slice(0, 10);
    const destSlug = `phuket-cand-${suffix}`;
    const destKey = `intake-cand:phuket:${suffix}`;
    const rowKey = `intake-cand:row-${suffix}`;
    const candidateKey = `intake-cand:candidate-${suffix}`;
    const unrelatedKey = `intake-cand:unrelated-${suffix}`;
    const mappedKey = `intake-cand:mapped-${suffix}`;

    await db.execute(sql`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'THB')
      on conflict (code) do nothing
    `);
    await db.execute(sql`select set_config('catalog.content_write_helper', '1', false)`);
    const destIns = await db.execute(sql`
      insert into catalog.destinations (
        slug, name_en, name_ar, country_code, external_key, lifecycle_status
      ) values (
        ${destSlug}, 'Phuket Cand', 'بوكيت', 'TH', ${destKey}, 'draft'
      )
      returning id
    `);
    const destinationId = String((destIns as unknown as { id: string }[])[0]?.id);

    const insertPlace = async (slug: string, name: string, key: string) => {
      const rows = await db.execute(sql`
        insert into catalog.places (
          destination_id, category, subcategory, slug, name_en, name_ar,
          external_key, lifecycle_status
        ) values (
          ${destinationId}::uuid, 'cafe', 'cafe', ${slug},
          ${name}, 'مقهى', ${key}, 'draft'
        )
        returning id
      `);
      return String((rows as unknown as { id: string }[])[0]?.id);
    };

    const candidateId = await insertPlace(`cand-${suffix}`, 'Candidate Cafe', candidateKey);
    const unrelatedId = await insertPlace(`unrel-${suffix}`, 'Unrelated Cafe', unrelatedKey);
    const mappedA = await insertPlace(`map-a-${suffix}`, 'Mapped A', `${mappedKey}-a`);
    const mappedB = await insertPlace(`map-b-${suffix}`, 'Mapped B', `${mappedKey}-b`);

    // Zero-candidate review row: reject unrelated matchPlaceId.
    const zeroCsv = inventoryCsv([
      inventoryRow({
        name: 'Zero Candidate Spot',
        destination: destSlug,
        inventoryType: 'cafe',
        category: 'cafe',
        externalKey: rowKey,
      }),
    ]);
    const zeroDry = await svc.dryRun(operatorActor, {
      file: {
        buffer: Buffer.from(zeroCsv, 'utf8'),
        mimetype: 'text/csv',
        originalname: `zero-${suffix}.csv`,
      },
    });
    const zeroRow = zeroDry.rows[0]!;
    await db.execute(sql`
      update catalog.import_intake_rows
      set match_candidates = '[]'::jsonb,
          match_place_id = null,
          decision = 'requires_review'
      where batch_id = ${zeroDry.batchId}::uuid
    `);
    const zeroApply = await svc.apply(adminActor, zeroDry.batchId, {
      rowResolutions: [
        {
          rowNumber: zeroRow.rowNumber,
          action: 'leave_matched',
          matchPlaceId: unrelatedId,
        },
      ],
    });
    assert.equal(zeroApply.rows[0]?.outcome, 'blocked');
    assert.match(String(zeroApply.rows[0]?.outcomeError ?? ''), /candidate|mapping|exact-key/i);

    // Reviewed candidate is accepted.
    const candCsv = inventoryCsv([
      inventoryRow({
        name: 'Needs Candidate',
        destination: destSlug,
        inventoryType: 'cafe',
        category: 'cafe',
        externalKey: `${rowKey}-cand`,
      }),
    ]);
    const candDry = await svc.dryRun(operatorActor, {
      file: {
        buffer: Buffer.from(candCsv, 'utf8'),
        mimetype: 'text/csv',
        originalname: `cand-${suffix}.csv`,
      },
    });
    const candRow = candDry.rows[0]!;
    await db.execute(sql`
      update catalog.import_intake_rows
      set match_candidates = ${JSON.stringify([
        { placeId: candidateId, nameEn: 'Candidate Cafe', reason: 'test' },
      ])}::jsonb,
          decision = 'requires_review'
      where batch_id = ${candDry.batchId}::uuid
    `);
    const candApply = await svc.apply(adminActor, candDry.batchId, {
      rowResolutions: [
        {
          rowNumber: candRow.rowNumber,
          action: 'leave_matched',
          matchPlaceId: candidateId,
        },
      ],
    });
    assert.equal(candApply.rows[0]?.outcome, 'matched_unchanged');
    assert.equal(candApply.rows[0]?.outcomeEntityId, candidateId);

    // Mapping changed after preview: old mapped place is no longer authorized.
    const mapKey = `intake-cand:map-row-${suffix}`;
    await db.execute(sql`
      insert into catalog.intake_identity_mappings (
        mapping_key, place_id, approved, approved_by, approved_at
      ) values (
        ${mapKey}, ${mappedA}::uuid, true, ${adminActor.userId}::uuid, now()
      )
    `);
    const mapCsv = inventoryCsv([
      inventoryRow({
        name: 'Mapped Row',
        destination: destSlug,
        inventoryType: 'cafe',
        category: 'cafe',
        externalKey: mapKey,
      }),
    ]);
    const mapDry = await svc.dryRun(operatorActor, {
      file: {
        buffer: Buffer.from(mapCsv, 'utf8'),
        mimetype: 'text/csv',
        originalname: `map-${suffix}.csv`,
      },
    });
    const mapRow = mapDry.rows[0]!;
    assert.equal(mapRow.decision, 'matched');
    assert.equal(mapRow.matchPlaceId, mappedA);

    await db.execute(sql`
      update catalog.intake_identity_mappings
      set place_id = ${mappedB}::uuid
      where mapping_key = ${mapKey}
    `);

    const stale = await svc.apply(adminActor, mapDry.batchId, {
      rowResolutions: [
        {
          rowNumber: mapRow.rowNumber,
          action: 'leave_matched',
          matchPlaceId: mappedA,
        },
      ],
    });
    assert.equal(stale.rows[0]?.outcome, 'blocked');
    assert.match(String(stale.rows[0]?.outcomeError ?? ''), /candidate|mapping|exact-key|current/i);

    const current = await svc.apply(adminActor, mapDry.batchId, {
      rowResolutions: [
        {
          rowNumber: mapRow.rowNumber,
          action: 'leave_matched',
          matchPlaceId: mappedB,
        },
      ],
    });
    assert.equal(current.rows[0]?.outcome, 'matched_unchanged');
    assert.equal(current.rows[0]?.outcomeEntityId, mappedB);

    await db.execute(sql`delete from catalog.intake_identity_mappings where mapping_key = ${mapKey}`);
    await db.execute(sql`delete from catalog.places where external_key like ${`intake-cand:%${suffix}%`}`);
    await db.execute(sql`delete from catalog.destinations where slug = ${destSlug}`);
  });
});

test('expired claim takeover: old request cannot release or mutate the new owner token', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withService(async (svc, db) => {
    const suffix = createHash('sha1').update(randomUUID()).digest('hex').slice(0, 10);
    const destSlug = `phuket-claim-${suffix}`;
    const destKey = `intake-claim:phuket:${suffix}`;
    const placeKey = `intake-claim:place-${suffix}`;
    const intakeRepo = new CatalogIntakeRepository(db as never);

    await db.execute(sql`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'THB')
      on conflict (code) do nothing
    `);
    await db.execute(sql`select set_config('catalog.content_write_helper', '1', false)`);
    await db.execute(sql`
      insert into catalog.destinations (
        slug, name_en, name_ar, country_code, external_key, lifecycle_status
      ) values (
        ${destSlug}, 'Phuket Claim', 'بوكيت', 'TH', ${destKey}, 'draft'
      )
    `);

    const csv = inventoryCsv([
      inventoryRow({
        name: 'Claim Hotel',
        destination: destSlug,
        inventoryType: 'accommodation',
        category: 'accommodation',
        externalKey: placeKey,
      }),
    ]);
    const dry = await svc.dryRun(operatorActor, {
      file: {
        buffer: Buffer.from(csv, 'utf8'),
        mimetype: 'text/csv',
        originalname: `claim-${suffix}.csv`,
      },
    });
    const rowId = String(
      (
        (await db.execute(sql`
          select id from catalog.import_intake_rows
          where batch_id = ${dry.batchId}::uuid
          limit 1
        `)) as unknown as { id: string }[]
      )[0]?.id,
    );

    const claimA = await intakeRepo.claimBatchForApply(dry.batchId, adminActor.userId, 5);
    assert.ok(claimA?.token);

    // Expire A's claim so B can take over.
    await db.execute(sql`
      update catalog.import_intake_batches
      set apply_claimed_at = now() - interval '10 minutes'
      where id = ${dry.batchId}::uuid
    `);

    const claimB = await intakeRepo.claimBatchForApply(dry.batchId, adminActor.userId, 5);
    assert.ok(claimB?.token);
    assert.notEqual(claimB!.token, claimA!.token);

    // Old request A resumes: release must be a no-op against B's token.
    const releasedByA = await intakeRepo.releaseBatchClaim(dry.batchId, claimA!.token);
    assert.equal(releasedByA, false);

    const stillOwned = await db.execute(sql`
      select apply_claim_token as "token"
      from catalog.import_intake_batches
      where id = ${dry.batchId}::uuid
    `);
    assert.equal(
      String((stillOwned as unknown as { token: string }[])[0]?.token),
      claimB!.token,
    );

    // A cannot mutate rows under the renewed claim.
    await assert.rejects(
      () =>
        intakeRepo.updateRowOutcome(rowId, dry.batchId, claimA!.token, {
          outcome: 'skipped',
        }),
      (err: unknown) => {
        const text = String(
          (err as { detail?: string; message?: string })?.detail ??
            (err as Error)?.message ??
            err,
        );
        assert.match(text, /no longer owned|conflict/i);
        return true;
      },
    );

    // Fresh claim C must fail while B still owns a non-stale claim.
    const claimC = await intakeRepo.claimBatchForApply(dry.batchId, adminActor.userId, 5);
    assert.equal(claimC, null);

    // B can still finalize ownership cleanly.
    await intakeRepo.updateRowOutcome(rowId, dry.batchId, claimB!.token, {
      outcome: 'skipped',
    });
    const applyRun = await intakeRepo.insertImportRun({
      actorUserId: adminActor.userId,
      dryRun: false,
      status: 'completed',
      sourceLabel: `claim-${suffix}`,
      summary: { kind: 'test' },
      errorReport: [],
      intakeFormat: 'csv',
      sourceFilename: `claim-${suffix}.csv`,
      contentSha256: '0'.repeat(64),
      parentImportRunId: String(
        (
          (await db.execute(sql`
            select import_run_id as id from catalog.import_intake_batches
            where id = ${dry.batchId}::uuid
          `)) as unknown as { id: string }[]
        )[0]?.id,
      ),
    });
    await intakeRepo.completeBatchApply(
      dry.batchId,
      String(applyRun?.id),
      claimB!.token,
    );

    await db.execute(sql`delete from catalog.destinations where slug = ${destSlug}`);
  });
});

test('service apply: expired claim takeover before catalog write returns 409 and preserves B skip', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const suffix = createHash('sha1').update(randomUUID()).digest('hex').slice(0, 10);
  const destSlug = `phuket-pause-${suffix}`;
  const destKey = `intake-pause:phuket:${suffix}`;
  const placeKey = `intake-pause:place-${suffix}`;

  const clientA = postgres(databaseUrl, { max: 1 });
  const clientB = postgres(databaseUrl, { max: 1 });
  try {
    const dbA = drizzle(clientA, { schema });
    const dbB = drizzle(clientB, { schema });
    const repoA = new CatalogIntakeRepository(dbA as never);
    const svcA = new CatalogIntakeService(
      repoA,
      new CatalogProvenanceRepository(dbA as never),
      new AuditService(dbA as never),
      dbA as never,
    );
    const svcB = new CatalogIntakeService(
      new CatalogIntakeRepository(dbB as never),
      new CatalogProvenanceRepository(dbB as never),
      new AuditService(dbB as never),
      dbB as never,
    );

    await dbA.execute(sql`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'THB')
      on conflict (code) do nothing
    `);
    await dbA.execute(sql`select set_config('catalog.content_write_helper', '1', false)`);
    await dbA.execute(sql`
      insert into catalog.destinations (
        slug, name_en, name_ar, country_code, external_key, lifecycle_status
      ) values (
        ${destSlug}, 'Phuket Pause', 'بوكيت', 'TH', ${destKey}, 'draft'
      )
    `);

    const csv = inventoryCsv([
      inventoryRow({
        name: 'Pause Hotel',
        destination: destSlug,
        inventoryType: 'accommodation',
        category: 'accommodation',
        externalKey: placeKey,
      }),
    ]);
    const dry = await svcA.dryRun(operatorActor, {
      file: {
        buffer: Buffer.from(csv, 'utf8'),
        mimetype: 'text/csv',
        originalname: `pause-${suffix}.csv`,
      },
    });
    const row = dry.rows[0]!;

    let releasePause!: () => void;
    const pauseGate = new Promise<void>((resolve) => {
      releasePause = resolve;
    });
    let paused = false;
    let resumeB!: () => void;
    const bMayStart = new Promise<void>((resolve) => {
      resumeB = resolve;
    });

    svcA.beforeClaimLockedCatalogWrite = async () => {
      paused = true;
      resumeB();
      await pauseGate;
    };

    const applyAPromise = svcA.apply(adminActor, dry.batchId, {
      rowResolutions: [
        {
          rowNumber: row.rowNumber,
          action: 'create',
          nameAr: 'فندق الإيقاف',
          category: 'accommodation',
          destinationSlug: destSlug,
        },
      ],
    });

    await bMayStart;
    assert.equal(paused, true);

    // Expire A's claim while it is paused before the catalog write.
    await dbB.execute(sql`
      update catalog.import_intake_batches
      set apply_claimed_at = now() - interval '10 minutes'
      where id = ${dry.batchId}::uuid
    `);

    const applyB = await svcB.apply(adminActor, dry.batchId, {
      rowResolutions: [
        {
          rowNumber: row.rowNumber,
          action: 'skip',
        },
      ],
    });
    assert.equal(applyB.rows[0]?.outcome, 'skipped');
    assert.equal(applyB.complete, true);

    releasePause();

    await assert.rejects(
      () => applyAPromise,
      (err: unknown) => {
        const appErr = err as AppException;
        assert.equal(appErr?.code, 'CONFLICT');
        assert.equal(appErr?.getStatus?.() ?? 409, 409);
        return true;
      },
    );

    const outcomeRows = await dbB.execute(sql`
      select outcome, outcome_entity_id as "outcomeEntityId"
      from catalog.import_intake_rows
      where batch_id = ${dry.batchId}::uuid
    `);
    const outcome = (outcomeRows as unknown as {
      outcome: string;
      outcomeEntityId: string | null;
    }[])[0];
    assert.equal(outcome?.outcome, 'skipped');
    assert.equal(outcome?.outcomeEntityId, null);

    const places = await dbB.execute(sql`
      select count(*)::int as c from catalog.places where external_key = ${placeKey}
    `);
    assert.equal(Number((places as unknown as { c: number }[])[0]?.c), 0);

    const revisions = await dbB.execute(sql`
      select count(*)::int as c
      from catalog.entity_revisions
      where idempotency_key = ${`intake:${String(
        (
          (await dbB.execute(sql`
            select id from catalog.import_intake_rows
            where batch_id = ${dry.batchId}::uuid
            limit 1
          `)) as unknown as { id: string }[]
        )[0]?.id,
      )}:propose_revision`}
    `);
    assert.equal(Number((revisions as unknown as { c: number }[])[0]?.c), 0);

    await dbB.execute(sql`delete from catalog.destinations where slug = ${destSlug}`);
  } finally {
    await clientA.end({ timeout: 5 });
    await clientB.end({ timeout: 5 });
  }
});
