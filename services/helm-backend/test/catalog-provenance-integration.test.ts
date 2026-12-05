import assert from 'node:assert/strict';

import test from 'node:test';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { sql } from 'drizzle-orm';
import * as schema from '../src/infrastructure/adapters/drizzle/schema.ts';
import { CatalogRepository } from '../src/modules/catalog/infrastructure/catalog.repository.ts';
import { CatalogImportWriter } from '../src/modules/catalog/infrastructure/catalog-import.writer.ts';
import { CatalogProvenanceRepository } from '../src/modules/catalog/infrastructure/catalog-provenance.repository.ts';
import { CatalogProvenanceService } from '../src/modules/catalog/application/catalog-provenance.service.ts';
import { AppException } from '../src/common/errors/app.exception.ts';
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

async function withDb<T>(
  fn: (
    repo: CatalogRepository,
    writer: CatalogImportWriter,
    provenance: CatalogProvenanceService,
    db: ReturnType<typeof drizzle>,
  ) => Promise<T>,
): Promise<T> {
  if (!databaseUrl) throw new Error('DATABASE_URL required');
  const target = new URL(databaseUrl);
  const localHost = ['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname);
  if (localHost && target.port === '54322' && target.pathname === '/postgres') {
    throw new Error(
      'Catalog provenance tests create published fixtures. Use a disposable PostgreSQL database instead of the local Supabase app database.',
    );
  }
  const client = postgres(databaseUrl, { max: 1 });
  try {
    const db = drizzle(client, { schema });
    const repo = new CatalogRepository(db as never);
    const writer = new CatalogImportWriter(db as never);
    const provRepo = new CatalogProvenanceRepository(db as never);
    const provenance = new CatalogProvenanceService(provRepo);
    return await fn(repo, writer, provenance, db);
  } finally {
    await client.end({ timeout: 5 });
  }
}

test('place import update bumps content_revision once (place row + details)', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withDb(async (repo, writer, _provenance, db) => {
    const runId = `prov-${Date.now()}`;
    await db.execute(sql`
      insert into geo.countries (code, name_en, name_ar, default_currency)
      values ('TH', 'Thailand', 'تايلاند', 'THB')
      on conflict (code) do nothing
    `);

    const dest = await writer.importDestination({
      externalKey: `th:chain-${runId}`,
      slug: `chain-root-${runId}`,
      nameEn: 'Chain Root',
      nameAr: 'جذر',
      countryCode: 'TH',
      updateIfExists: false,
    });

    const placePayload = {
      externalKey: `th:chain-${runId}:hotel`,
      destinationSlug: `chain-root-${runId}`,
      category: 'accommodation' as const,
      subcategory: 'hotel',
      slug: `hotel-${runId}`,
      nameEn: 'Hotel One',
      nameAr: 'فندق',
      updateIfExists: false,
      accommodation: {
        accommodationType: 'hotel',
        starRating: 4,
        amenities: ['pool'],
      },
    };

    await writer.importPlace(placePayload as never, dest.id);
    const before = await db.execute(sql`
      select content_revision as rev from catalog.places
      where external_key = ${placePayload.externalKey}
    `);
    const rev0 = Number((before as { rev: number }[])[0]?.rev ?? 0);
    assert.equal(rev0, 1);

    const updated = await writer.importPlace(
      {
        ...placePayload,
        nameEn: 'Hotel One Revised',
        updateIfExists: true,
        accommodation: { accommodationType: 'hotel', starRating: 5, amenities: ['spa'] },
      } as never,
      dest.id,
    );
    assert.equal(updated.action, 'updated');

    const after = await db.execute(sql`
      select content_revision as rev from catalog.places
      where external_key = ${placePayload.externalKey}
    `);
    assert.equal(Number((after as { rev: number }[])[0]?.rev), 2);
  });
});

test('lifecycle transition does not bump content_revision', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withDb(async (repo, writer, _provenance, db) => {
    const runId = `life-${Date.now()}`;
    const dest = await writer.importDestination({
      externalKey: `th:life-${runId}`,
      slug: `life-dest-${runId}`,
      nameEn: 'Life Dest',
      nameAr: 'عمر',
      countryCode: 'TH',
      updateIfExists: false,
    });

    const place = await writer.importPlace(
      {
        externalKey: `th:life-${runId}:p`,
        destinationSlug: `life-dest-${runId}`,
        category: 'restaurant',
        subcategory: 'restaurant',
        slug: `life-place-${runId}`,
        nameEn: 'Life Place',
        nameAr: 'مكان',
        updateIfExists: false,
      } as never,
      dest.id,
    );

    const before = await db.execute(sql`
      select content_revision as rev, lifecycle_status as st
      from catalog.places where id = ${place.id}::uuid
    `);
    const revBefore = Number((before as { rev: number }[])[0]?.rev);

    const transitioned = await repo.transitionPlace({
      id: place.id,
      from: 'draft',
      to: 'pending_verification',
      actorId: adminActor.userId,
    });
    assert.ok(transitioned);

    const after = await db.execute(sql`
      select content_revision as rev, lifecycle_status as st
      from catalog.places where id = ${place.id}::uuid
    `);
    assert.equal(Number((after as { rev: number }[])[0]?.rev), revBefore);
    assert.equal(String((after as { st: string }[])[0]?.st), 'pending_verification');
  });
});

test('field evidence mismatch returns validation error', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withDb(async (_repo, writer, provenance, db) => {
    const runId = `ev-${Date.now()}`;
    const dest = await writer.importDestination({
      externalKey: `th:ev-${runId}`,
      slug: `ev-dest-${runId}`,
      nameEn: 'Ev Dest',
      nameAr: 'دليل',
      countryCode: 'TH',
      updateIfExists: false,
    });
    const place = await writer.importPlace(
      {
        externalKey: `th:ev-${runId}:p`,
        destinationSlug: `ev-dest-${runId}`,
        category: 'activity',
        subcategory: 'tour',
        slug: `ev-place-${runId}`,
        nameEn: 'Ev Place',
        nameAr: 'مكان',
        updateIfExists: false,
      } as never,
      dest.id,
    );

    const revision = await provenance.createRevision(adminActor, {
      entity: 'place',
      entityId: place.id,
      proposedFields: { 'place.name_en': 'Proposed Name' },
    });
    assert.ok(revision?.id);

    await assert.rejects(
      () =>
        provenance.attachFieldEvidence(operatorActor, {
          revisionId: String(revision.id),
          fieldKey: 'place.name_ar',
          classification: 'reported_fact',
          extractionMethod: 'manual',
          approvedReference: 'ops-note-1',
        }),
      (err: unknown) => err instanceof AppException && err.code === 'VALIDATION_FAILED',
    );
  });
});

test('public list hides place when 3-level ancestry is not all published', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withDb(async (repo, _writer, _provenance, db) => {
    const runId = `anc-${Date.now()}`;
    const root = await repo.createDestination({
      slug: `anc-root-${runId}`,
      nameEn: 'Anc Root',
      nameAr: 'جذر',
      countryCode: 'TH',
    });
    const mid = await repo.createDestination({
      slug: `anc-mid-${runId}`,
      nameEn: 'Anc Mid',
      nameAr: 'وسط',
      countryCode: 'TH',
      parentId: String(root?.id),
    });
    const leaf = await repo.createDestination({
      slug: `anc-leaf-${runId}`,
      nameEn: 'Anc Leaf',
      nameAr: 'ورقة',
      countryCode: 'TH',
      parentId: String(mid?.id),
    });

    // Walk leaf to published; leave root unpublished so ancestry fails.
    for (const step of [
      'pending_verification',
      'verified',
      'approved',
      'published',
    ] as const) {
      const current = await db.execute(sql`
        select lifecycle_status as st from catalog.destinations where id = ${String(leaf?.id)}::uuid
      `);
      const from = String((current as { st: string }[])[0]?.st);
      await repo.transitionDestination({
        id: String(leaf?.id),
        from: from as never,
        to: step,
        actorId: adminActor.userId,
      });
    }

    const publicDests = await repo.listDestinations({
      publicOnly: true,
      limit: 50,
      offset: 0,
      q: `anc-leaf-${runId}`,
    });
    assert.equal(publicDests.total, 0);

    // Fully published chain becomes visible.
    for (const id of [String(root?.id), String(mid?.id)]) {
      for (const step of [
        'pending_verification',
        'verified',
        'approved',
        'published',
      ] as const) {
        const current = await db.execute(sql`
          select lifecycle_status as st from catalog.destinations where id = ${id}::uuid
        `);
        const from = String((current as { st: string }[])[0]?.st);
        if (from === 'published') break;
        await repo.transitionDestination({
          id,
          from: from as never,
          to: step,
          actorId: adminActor.userId,
        });
      }
    }
    const visible = await repo.listDestinations({
      publicOnly: true,
      limit: 50,
      offset: 0,
      q: `anc-leaf-${runId}`,
    });
    assert.equal(visible.total, 1);
  });
});

test('concurrent import then approve marks revision stale; approve retry returns applied_result', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withDb(async (_repo, writer, provenance, db) => {
    const runId = `race-${Date.now()}`;
    const dest = await writer.importDestination({
      externalKey: `th:race-${runId}`,
      slug: `race-${runId}`,
      nameEn: 'Race Dest',
      nameAr: 'سباق',
      countryCode: 'TH',
      updateIfExists: false,
    });
    const placePayload = {
      externalKey: `th:race-${runId}:p`,
      destinationSlug: `race-${runId}`,
      category: 'attraction' as const,
      subcategory: 'landmark',
      slug: `race-place-${runId}`,
      nameEn: 'Race Place',
      nameAr: 'مكان',
      updateIfExists: false,
    };
    const place = await writer.importPlace(placePayload as never, dest.id);

    const revision = await provenance.createRevision(adminActor, {
      entity: 'place',
      entityId: place.id,
      proposedFields: {
        'place.name_en': { value: 'Approved Name', evidenceIds: [] },
      },
    });
    await provenance.submitRevision(adminActor, String(revision.id));

    // Import wins first → advances content_revision and stales open proposals.
    await writer.importPlace(
      { ...placePayload, nameEn: 'Imported First', updateIfExists: true } as never,
      dest.id,
    );

    await assert.rejects(
      () => provenance.approveRevision(adminActor, String(revision.id)),
      (err: unknown) => err instanceof AppException && err.code === 'CONFLICT',
    );
    const stale = await db.execute(sql`
      select status from catalog.entity_revisions where id = ${String(revision.id)}::uuid
    `);
    assert.equal(String((stale as { status: string }[])[0]?.status), 'stale');

    // Fresh revision approved, then later import; retry approve returns recorded result.
    const rev2 = await provenance.createRevision(adminActor, {
      entity: 'place',
      entityId: place.id,
      proposedFields: {
        'place.name_en': { value: 'Second Approve', evidenceIds: [] },
      },
    });
    await provenance.submitRevision(adminActor, String(rev2.id));
    const first = await provenance.approveRevision(adminActor, String(rev2.id));
    assert.equal(first.idempotent, false);
    await writer.importPlace(
      { ...placePayload, nameEn: 'After Approve', updateIfExists: true } as never,
      dest.id,
    );
    const retry = await provenance.approveRevision(adminActor, String(rev2.id));
    assert.equal(retry.idempotent, true);
    assert.deepEqual(retry.appliedResult, first.appliedResult);
  });
});

test('approve revision requires administrator', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withDb(async (_repo, writer, provenance) => {
    const runId = `authz-${Date.now()}`;
    const dest = await writer.importDestination({
      externalKey: `th:authz-${runId}`,
      slug: `authz-${runId}`,
      nameEn: 'Authz',
      nameAr: 'صلاحية',
      countryCode: 'TH',
      updateIfExists: false,
    });
    const place = await writer.importPlace(
      {
        externalKey: `th:authz-${runId}:p`,
        destinationSlug: `authz-${runId}`,
        category: 'restaurant',
        subcategory: 'cafe',
        slug: `authz-place-${runId}`,
        nameEn: 'Authz Place',
        nameAr: 'مقهى',
        updateIfExists: false,
      } as never,
      dest.id,
    );
    const revision = await provenance.createRevision(adminActor, {
      entity: 'place',
      entityId: place.id,
      proposedFields: { 'place.name_en': 'X' },
    });
    await assert.rejects(
      () => provenance.approveRevision(operatorActor, String(revision?.id)),
      (err: unknown) => err instanceof AppException && err.code === 'FORBIDDEN',
    );
    await assert.rejects(
      () =>
        provenance.rejectRevision(operatorActor, String(revision?.id), 'nope'),
      (err: unknown) => err instanceof AppException && err.code === 'FORBIDDEN',
    );
  });
});

test('create → attach evidence → submit → approve cites evidence; wrong revision/field rejected', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withDb(async (_repo, writer, provenance, db) => {
    const runId = `flow-${Date.now()}`;
    const dest = await writer.importDestination({
      externalKey: `th:flow-${runId}`,
      slug: `flow-${runId}`,
      nameEn: 'Flow Dest',
      nameAr: 'تدفق',
      countryCode: 'TH',
      updateIfExists: false,
    });
    const place = await writer.importPlace(
      {
        externalKey: `th:flow-${runId}:p`,
        destinationSlug: `flow-${runId}`,
        category: 'activity',
        subcategory: 'tour',
        slug: `flow-place-${runId}`,
        nameEn: 'Flow Place',
        nameAr: 'مكان',
        updateIfExists: false,
      } as never,
      dest.id,
    );

    const revision = await provenance.createRevision(adminActor, {
      entity: 'place',
      entityId: place.id,
      proposedFields: { 'place.name_en': { value: 'Cited Name' } },
    });

    const evidence = await provenance.attachFieldEvidence(operatorActor, {
      revisionId: String(revision.id),
      fieldKey: 'place.name_en',
      classification: 'reported_fact',
      extractionMethod: 'manual',
      approvedReference: 'ops-note-flow',
    });
    assert.ok(evidence?.id);

    const afterAttach = await db.execute(sql`
      select proposed_fields as pf from catalog.entity_revisions
      where id = ${String(revision.id)}::uuid
    `);
    const pf = (afterAttach as { pf: Record<string, { evidenceIds?: string[] }> }[])[0]?.pf;
    assert.ok(pf?.['place.name_en']?.evidenceIds?.includes(String(evidence.id)));

    await provenance.submitRevision(adminActor, String(revision.id));
    const approved = await provenance.approveRevision(adminActor, String(revision.id));
    assert.equal(approved.idempotent, false);
    assert.ok((approved.appliedResult as { appliedKeys: string[] }).appliedKeys.includes('place.name_en'));

    // Wrong-field evidence rejected at attach time.
    const rev2 = await provenance.createRevision(adminActor, {
      entity: 'place',
      entityId: place.id,
      proposedFields: { 'place.name_en': { value: 'Other' } },
    });
    await assert.rejects(
      () =>
        provenance.attachFieldEvidence(operatorActor, {
          revisionId: String(rev2.id),
          fieldKey: 'place.name_ar',
          classification: 'reported_fact',
          extractionMethod: 'manual',
          approvedReference: 'wrong-field',
        }),
      (err: unknown) => err instanceof AppException && err.code === 'VALIDATION_FAILED',
    );

    // Wrong-revision citation rejected on submit.
    const rev3 = await provenance.createRevision(adminActor, {
      entity: 'place',
      entityId: place.id,
      proposedFields: {
        'place.name_en': {
          value: 'Bad Cite',
          evidenceIds: [String(evidence.id)],
        },
      },
    });
    await assert.rejects(
      () => provenance.submitRevision(adminActor, String(rev3.id)),
      (err: unknown) => err instanceof AppException && err.code === 'VALIDATION_FAILED',
    );
  });
});

test('protected fields skip individually; all-skipped import leaves content_revision unchanged', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withDb(async (_repo, writer, provenance, db) => {
    const runId = `prot-${Date.now()}`;
    const dest = await writer.importDestination({
      externalKey: `th:prot-${runId}`,
      slug: `prot-${runId}`,
      nameEn: 'Prot Dest',
      nameAr: 'حماية',
      countryCode: 'TH',
      updateIfExists: false,
    });
    const placePayload = {
      externalKey: `th:prot-${runId}:p`,
      destinationSlug: `prot-${runId}`,
      category: 'accommodation' as const,
      subcategory: 'hotel',
      slug: `prot-place-${runId}`,
      nameEn: 'Prot Hotel',
      nameAr: 'فندق',
      updateIfExists: false,
      accommodation: {
        accommodationType: 'hotel',
        starRating: 4,
        amenities: ['pool'],
      },
    };
    const place = await writer.importPlace(placePayload as never, dest.id);

    await provenance.protectField(adminActor, {
      entity: 'place',
      entityId: place.id,
      fieldKey: 'place.name_en',
    });
    await provenance.protectField(adminActor, {
      entity: 'place',
      entityId: place.id,
      fieldKey: 'place_accommodation_details.star_rating',
    });

    const before = await db.execute(sql`
      select p.content_revision as "rev", p.name_en as "name",
             d.star_rating as "stars", d.amenities as "amenities"
      from catalog.places p
      join catalog.place_accommodation_details d on d.place_id = p.id
      where p.id = ${place.id}::uuid
    `);
    const rev0 = Number((before as { rev: number }[])[0]?.rev);

    const partial = await writer.importPlace(
      {
        ...placePayload,
        nameEn: 'Should Stay Protected',
        nameAr: 'اسم جديد',
        updateIfExists: true,
        accommodation: {
          accommodationType: 'hotel',
          starRating: 5,
          amenities: ['spa'],
        },
      } as never,
      dest.id,
    );
    assert.equal(partial.action, 'updated');

    const mid = await db.execute(sql`
      select p.content_revision as "rev", p.name_en as "name", p.name_ar as "nameAr",
             d.star_rating as "stars", d.amenities as "amenities"
      from catalog.places p
      join catalog.place_accommodation_details d on d.place_id = p.id
      where p.id = ${place.id}::uuid
    `);
    const midRow = (mid as {
      rev: number;
      name: string;
      nameAr: string;
      stars: number;
      amenities: unknown;
    }[])[0];
    assert.equal(midRow.name, 'Prot Hotel');
    assert.equal(midRow.nameAr, 'اسم جديد');
    assert.equal(Number(midRow.stars), 4);
    assert.equal(Number(midRow.rev), rev0 + 1);

    await provenance.protectField(adminActor, {
      entity: 'place',
      entityId: place.id,
      fieldKey: 'place.name_ar',
    });
    await provenance.protectField(adminActor, {
      entity: 'place',
      entityId: place.id,
      fieldKey: 'place_accommodation_details.amenities',
    });
    await provenance.protectField(adminActor, {
      entity: 'place',
      entityId: place.id,
      fieldKey: 'place_accommodation_details.accommodation_type',
    });

    const allSkipped = await writer.importPlace(
      {
        ...placePayload,
        nameEn: 'Still Protected',
        nameAr: 'محمي',
        updateIfExists: true,
        accommodation: {
          accommodationType: 'resort',
          starRating: 5,
          amenities: ['gym'],
        },
      } as never,
      dest.id,
    );
    assert.equal(allSkipped.action, 'skipped');
    const after = await db.execute(sql`
      select content_revision as rev from catalog.places where id = ${place.id}::uuid
    `);
    assert.equal(Number((after as { rev: number }[])[0]?.rev), rev0 + 1);
  });
});

test('reject after lock cannot overwrite approved revision', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withDb(async (_repo, writer, provenance, db) => {
    const runId = `rej-${Date.now()}`;
    const dest = await writer.importDestination({
      externalKey: `th:rej-${runId}`,
      slug: `rej-${runId}`,
      nameEn: 'Rej Dest',
      nameAr: 'رفض',
      countryCode: 'TH',
      updateIfExists: false,
    });
    const place = await writer.importPlace(
      {
        externalKey: `th:rej-${runId}:p`,
        destinationSlug: `rej-${runId}`,
        category: 'cafe',
        subcategory: 'cafe',
        slug: `rej-place-${runId}`,
        nameEn: 'Rej Place',
        nameAr: 'مكان',
        updateIfExists: false,
      } as never,
      dest.id,
    );
    const revision = await provenance.createRevision(adminActor, {
      entity: 'place',
      entityId: place.id,
      proposedFields: { 'place.name_en': { value: 'Approved Then Reject' } },
    });
    await provenance.submitRevision(adminActor, String(revision.id));
    await provenance.approveRevision(adminActor, String(revision.id));

    await assert.rejects(
      () =>
        provenance.rejectRevision(adminActor, String(revision.id), 'too late'),
      (err: unknown) => err instanceof AppException && err.code === 'CONFLICT',
    );
    const status = await db.execute(sql`
      select status::text as status from catalog.entity_revisions
      where id = ${String(revision.id)}::uuid
    `);
    assert.equal(String((status as { status: string }[])[0]?.status), 'approved');
  });
});

test('destination PATCH under lock keeps concurrent untouched fields', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withDb(async (repo, writer) => {
    const runId = `patch-${Date.now()}`;
    const dest = await writer.importDestination({
      externalKey: `th:patch-${runId}`,
      slug: `patch-${runId}`,
      nameEn: 'Patch Dest',
      nameAr: 'تصحيح',
      countryCode: 'TH',
      shortDescriptionEn: 'original short',
      updateIfExists: false,
    });

    const clientA = postgres(databaseUrl!, { max: 1 });
    const clientB = postgres(databaseUrl!, { max: 1 });
    const repoB = new CatalogRepository(drizzle(clientB, { schema }) as never);
    try {
      let releaseA!: () => void;
      const holdA = new Promise<void>((resolve) => {
        releaseA = resolve;
      });

      const sessionA = clientA.begin(async (tx) => {
        await tx`select set_config('catalog.content_write_helper', '1', true)`;
        await tx`
          select content_revision from catalog.destinations
          where id = ${dest.id}::uuid for update
        `;
        await tx`
          update catalog.destinations
          set short_description_en = 'from writer one',
              content_revision = content_revision + 1
          where id = ${dest.id}::uuid
        `;
        await holdA;
      });

      await new Promise((r) => setTimeout(r, 100));
      const patchB = repoB.updateDestination(dest.id, { nameEn: 'from writer two' });
      await new Promise((r) => setTimeout(r, 100));
      releaseA();
      await sessionA;
      const updated = await patchB;
      assert.equal(String(updated?.nameEn), 'from writer two');
      assert.equal(String(updated?.shortDescriptionEn), 'from writer one');
    } finally {
      await clientA.end({ timeout: 5 });
      await clientB.end({ timeout: 5 });
    }
  });
});

test('separate sessions: import-then-approve and approve-then-import commit orders', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withDb(async (_repo, writer, provenance, db) => {
    const runId = `sess-${Date.now()}`;
    const dest = await writer.importDestination({
      externalKey: `th:sess-${runId}`,
      slug: `sess-${runId}`,
      nameEn: 'Sess Dest',
      nameAr: 'جلسة',
      countryCode: 'TH',
      updateIfExists: false,
    });
    const placePayload = {
      externalKey: `th:sess-${runId}:p`,
      destinationSlug: `sess-${runId}`,
      category: 'attraction' as const,
      subcategory: 'landmark',
      slug: `sess-place-${runId}`,
      nameEn: 'Sess Place',
      nameAr: 'مكان',
      updateIfExists: false,
    };
    const place = await writer.importPlace(placePayload as never, dest.id);

    const importClient = postgres(databaseUrl!, { max: 1 });
    const approveClient = postgres(databaseUrl!, { max: 1 });
    try {
      const approveDb = drizzle(approveClient, { schema });
      const importDb = drizzle(importClient, { schema });
      const importWriter = new CatalogImportWriter(importDb as never);
      const approveService = new CatalogProvenanceService(
        new CatalogProvenanceRepository(approveDb as never),
      );

      // Order 1: import session commits first while approve session waits on entity lock.
      const revImportFirst = await provenance.createRevision(adminActor, {
        entity: 'place',
        entityId: place.id,
        proposedFields: { 'place.name_en': { value: 'Approve Loses' } },
      });
      await provenance.submitRevision(adminActor, String(revImportFirst.id));

      let releaseImport!: () => void;
      const holdImport = new Promise<void>((resolve) => {
        releaseImport = resolve;
      });

      const importPromise = importClient.begin(async (tx) => {
        await tx`select set_config('catalog.content_write_helper', '1', true)`;
        await tx`
          select content_revision from catalog.places
          where id = ${place.id}::uuid for update
        `;
        await tx`
          select id from catalog.protected_fields
          where place_id = ${place.id}::uuid and protected
          order by field_key asc for update
        `;
        await tx`
          select id from catalog.entity_revisions
          where place_id = ${place.id}::uuid
          order by id asc for update
        `;
        await tx`
          update catalog.places
          set name_en = 'Imported Winner',
              content_revision = content_revision + 1
          where id = ${place.id}::uuid
        `;
        await tx`
          update catalog.entity_revisions
          set status = 'stale'
          where place_id = ${place.id}::uuid
            and status in ('draft', 'pending_review')
        `;
        await holdImport;
      });

      await new Promise((r) => setTimeout(r, 100));
      const approvePromise = approveService.approveRevision(
        adminActor,
        String(revImportFirst.id),
      );
      await new Promise((r) => setTimeout(r, 150));
      releaseImport();
      await importPromise;
      await assert.rejects(
        () => approvePromise,
        (err: unknown) => err instanceof AppException && err.code === 'CONFLICT',
      );
      const stale = await db.execute(sql`
        select status::text as status from catalog.entity_revisions
        where id = ${String(revImportFirst.id)}::uuid
      `);
      assert.equal(String((stale as { status: string }[])[0]?.status), 'stale');

      // Order 2: approve commits on its session; import on another session follows.
      const revApproveFirst = await provenance.createRevision(adminActor, {
        entity: 'place',
        entityId: place.id,
        proposedFields: { 'place.name_en': { value: 'Approved Winner' } },
      });
      await provenance.submitRevision(adminActor, String(revApproveFirst.id));
      const applied = await approveService.approveRevision(
        adminActor,
        String(revApproveFirst.id),
      );
      assert.equal(applied.idempotent, false);
      const afterImport = await importWriter.importPlace(
        {
          ...placePayload,
          nameEn: 'Import After Approve',
          updateIfExists: true,
        } as never,
        dest.id,
      );
      assert.equal(afterImport.action, 'updated');
      const name = await db.execute(sql`
        select name_en as name, content_revision as rev
        from catalog.places where id = ${place.id}::uuid
      `);
      assert.equal(String((name as { name: string }[])[0]?.name), 'Import After Approve');
      assert.ok(
        Number((name as { rev: number }[])[0]?.rev) >
          Number(
            (applied.appliedResult as { appliedContentRevision: number })
              .appliedContentRevision,
          ),
      );
    } finally {
      await importClient.end({ timeout: 5 });
      await approveClient.end({ timeout: 5 });
    }
  });
});

test('experience create vs place move: commit-time same-destination invariant', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withDb(async (_repo, writer, _provenance, db) => {
    const runId = `exp-race-${Date.now()}`;
    const destA = await writer.importDestination({
      externalKey: `th:exp-a-${runId}`,
      slug: `exp-a-${runId}`,
      nameEn: 'Exp Dest A',
      nameAr: 'أ',
      countryCode: 'TH',
      updateIfExists: false,
    });
    const destB = await writer.importDestination({
      externalKey: `th:exp-b-${runId}`,
      slug: `exp-b-${runId}`,
      nameEn: 'Exp Dest B',
      nameAr: 'ب',
      countryCode: 'TH',
      updateIfExists: false,
    });
    const venue = await writer.importPlace(
      {
        externalKey: `th:exp-a-${runId}:venue`,
        destinationSlug: `exp-a-${runId}`,
        category: 'nightlife',
        subcategory: 'club',
        slug: `exp-venue-${runId}`,
        nameEn: 'Venue',
        nameAr: 'مكان',
        updateIfExists: false,
      } as never,
      destA.id,
    );
    const offering = await writer.importPlace(
      {
        externalKey: `th:exp-a-${runId}:offer`,
        destinationSlug: `exp-a-${runId}`,
        category: 'activity',
        subcategory: 'tour',
        slug: `exp-offer-${runId}`,
        nameEn: 'Offering',
        nameAr: 'عرض',
        updateIfExists: false,
      } as never,
      destA.id,
    );

    const clientExp = postgres(databaseUrl!, {
      max: 1,
      prepare: false,
      onnotice: () => undefined,
    });
    const clientMove = postgres(databaseUrl!, {
      max: 1,
      prepare: false,
      onnotice: () => undefined,
    });

    function gate() {
      let release!: () => void;
      let signalReady!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const ready = new Promise<void>((resolve) => {
        signalReady = resolve;
      });
      return {
        held,
        ready,
        release: () => release(),
        signalReady: () => signalReady(),
      };
    }

    async function assertNoSpannedExperience() {
      const spanned = await db.execute(sql`
        select count(*)::int as n
        from catalog.experiences e
        join catalog.places v on v.id = e.venue_place_id
        join catalog.places o on o.id = e.offering_place_id
        where e.venue_place_id = ${venue.id}::uuid
          and e.offering_place_id = ${offering.id}::uuid
          and v.destination_id is distinct from o.destination_id
      `);
      assert.equal(Number((spanned as { n: number }[])[0]?.n), 0);
    }

    async function resetOfferingToA() {
      await clientMove.begin(async (tx) => {
        await tx`select set_config('catalog.content_write_helper', '1', true)`;
        await tx`
          update catalog.places
          set destination_id = ${destA.id}::uuid
          where id = ${offering.id}::uuid
        `;
      });
    }

    try {
      // Order A (commit-first): experience commits, then overlapping place move is rejected.
      await clientExp.begin(async (tx) => {
        await tx`select set_config('catalog.content_write_helper', '1', true)`;
        await tx`
          insert into catalog.experiences (
            venue_place_id, offering_place_id, slug, name_en, name_ar, lifecycle_status
          ) values (
            ${venue.id}::uuid, ${offering.id}::uuid,
            ${`exp-race-a-${runId}`}, 'Race A', 'أ', 'draft'
          )
        `;
      });

      await assert.rejects(
        () =>
          clientMove.begin(async (tx) => {
            await tx`select set_config('catalog.content_write_helper', '1', true)`;
            await tx`
              update catalog.places
              set destination_id = ${destB.id}::uuid
              where id = ${offering.id}::uuid
            `;
          }),
        (err: unknown) =>
          /span destinations|share destination_id/i.test(
            err instanceof Error ? err.message : String(err),
          ),
      );

      const afterA = await db.execute(sql`
        select
          e.id as "experienceId",
          v.destination_id as "venueDest",
          o.destination_id as "offerDest"
        from catalog.experiences e
        join catalog.places v on v.id = e.venue_place_id
        join catalog.places o on o.id = e.offering_place_id
        where e.slug = ${`exp-race-a-${runId}`}
      `);
      const rowA = (afterA as {
        experienceId: string;
        venueDest: string;
        offerDest: string;
      }[])[0];
      assert.ok(rowA?.experienceId);
      assert.equal(String(rowA.venueDest), destA.id);
      assert.equal(String(rowA.offerDest), destA.id);
      await assertNoSpannedExperience();

      // Order B (true BEFORE-trigger race): move holds the place row first so the
      // experience BEFORE check still sees destA, then waits on FK KEY SHARE. After
      // the move commits, the deferred experience constraint must reject create.
      await db.execute(sql`
        delete from catalog.experiences where slug like ${`exp-race-%${runId}`}
      `);
      await resetOfferingToA();

      const moveGate = gate();
      const moveFirst = clientMove.begin(async (tx) => {
        await tx`select set_config('catalog.content_write_helper', '1', true)`;
        await tx`
          update catalog.places
          set destination_id = ${destB.id}::uuid
          where id = ${offering.id}::uuid
        `;
        moveGate.signalReady();
        await moveGate.held;
      });

      await moveGate.ready;

      let expError: unknown;
      const expAfter = clientExp
        .begin(async (tx) => {
          await tx`select set_config('catalog.content_write_helper', '1', true)`;
          await tx`
            insert into catalog.experiences (
              venue_place_id, offering_place_id, slug, name_en, name_ar, lifecycle_status
            ) values (
              ${venue.id}::uuid, ${offering.id}::uuid,
              ${`exp-race-b-${runId}`}, 'Race B', 'ب', 'draft'
            )
          `;
        })
        .catch((err) => {
          expError = err;
        });

      await new Promise((r) => setTimeout(r, 150));
      moveGate.release();
      await moveFirst;
      await expAfter;
      assert.ok(expError, 'experience create must fail after place move commits');
      assert.match(
        String(expError instanceof Error ? expError.message : expError),
        /share destination_id/i,
      );

      const dangling = await db.execute(sql`
        select count(*)::int as n from catalog.experiences
        where slug = ${`exp-race-b-${runId}`}
      `);
      assert.equal(Number((dangling as { n: number }[])[0]?.n), 0);

      const finals = await db.execute(sql`
        select
          v.destination_id as "venueDest",
          o.destination_id as "offerDest"
        from catalog.places v
        cross join catalog.places o
        where v.id = ${venue.id}::uuid and o.id = ${offering.id}::uuid
      `);
      const finalRow = (finals as { venueDest: string; offerDest: string }[])[0];
      assert.equal(String(finalRow.venueDest), destA.id);
      assert.equal(String(finalRow.offerDest), destB.id);
      await assertNoSpannedExperience();
    } finally {
      await clientExp.end({ timeout: 5 });
      await clientMove.end({ timeout: 5 });
    }
  });
});

test('destination PATCH vs approve parent_id: shared lock order does not deadlock', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  await withDb(async (repo, writer, provenance, db) => {
    const runId = `hier-${Date.now()}`;
    const root = await writer.importDestination({
      externalKey: `th:hier-root-${runId}`,
      slug: `hier-root-${runId}`,
      nameEn: 'Hier Root',
      nameAr: 'جذر',
      countryCode: 'TH',
      updateIfExists: false,
    });
    const altParent = await writer.importDestination({
      externalKey: `th:hier-alt-${runId}`,
      slug: `hier-alt-${runId}`,
      nameEn: 'Hier Alt',
      nameAr: 'بديل',
      countryCode: 'TH',
      updateIfExists: false,
    });
    const child = await writer.importDestination({
      externalKey: `th:hier-child-${runId}`,
      slug: `hier-child-${runId}`,
      nameEn: 'Hier Child',
      nameAr: 'طفل',
      countryCode: 'TH',
      updateIfExists: false,
    });
    await repo.updateDestination(child.id, { parentId: root.id });

    const revision = await provenance.createRevision(adminActor, {
      entity: 'destination',
      entityId: child.id,
      proposedFields: {
        'destination.parent_id': { value: altParent.id, evidenceIds: [] },
      },
    });
    await provenance.submitRevision(adminActor, String(revision.id));

    const patchClient = postgres(databaseUrl!, {
      max: 1,
      prepare: false,
      onnotice: () => undefined,
    });
    const approveClient = postgres(databaseUrl!, {
      max: 1,
      prepare: false,
      onnotice: () => undefined,
    });
    const approveService = new CatalogProvenanceService(
      new CatalogProvenanceRepository(drizzle(approveClient, { schema }) as never),
    );
    const patchRepo = new CatalogRepository(
      drizzle(patchClient, { schema }) as never,
    );

    function readyBarrier() {
      let release!: () => void;
      let signalReady!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const ready = new Promise<void>((resolve) => {
        signalReady = resolve;
      });
      return {
        held,
        ready,
        release: () => release(),
        signalReady: () => signalReady(),
      };
    }

    try {
      const patchGate = readyBarrier();
      const patchHold = patchClient.begin(async (tx) => {
        await tx`select set_config('catalog.content_write_helper', '1', true)`;
        await tx`select set_config('lock_timeout', '5000', true)`;
        await tx`
          select pg_advisory_xact_lock(hashtext('catalog.destinations.parent_hierarchy'))
        `;
        await tx`
          select content_revision from catalog.destinations
          where id = ${child.id}::uuid for update
        `;
        patchGate.signalReady();
        await patchGate.held;
      });
      await patchGate.ready;

      const approvePromise = approveService.approveRevision(
        adminActor,
        String(revision.id),
      );
      await new Promise((r) => setTimeout(r, 150));
      patchGate.release();
      await patchHold;
      const approved = await approvePromise;
      assert.equal(approved.idempotent, false);
      const afterApprove = await repo.getDestinationById(child.id);
      assert.equal(String(afterApprove?.parentId), altParent.id);

      const approveGate = readyBarrier();
      const approveHoldClient = postgres(databaseUrl!, {
        max: 1,
        prepare: false,
        onnotice: () => undefined,
      });
      try {
        const approveHold = approveHoldClient.begin(async (tx) => {
          await tx`select set_config('catalog.content_write_helper', '1', true)`;
          await tx`select set_config('lock_timeout', '5000', true)`;
          await tx`
            select pg_advisory_xact_lock(hashtext('catalog.destinations.parent_hierarchy'))
          `;
          await tx`
            select content_revision from catalog.destinations
            where id = ${child.id}::uuid for update
          `;
          approveGate.signalReady();
          await approveGate.held;
        });
        await approveGate.ready;

        const patchPromise = patchRepo.updateDestination(child.id, {
          parentId: root.id,
        });
        await new Promise((r) => setTimeout(r, 150));
        approveGate.release();
        await approveHold;
        const patched = await patchPromise;
        assert.equal(String(patched?.parentId), root.id);
      } finally {
        await approveHoldClient.end({ timeout: 5 });
      }

      const finalParent = await db.execute(sql`
        select parent_id as "parentId" from catalog.destinations
        where id = ${child.id}::uuid
      `);
      assert.equal(
        String((finalParent as { parentId: string }[])[0]?.parentId),
        root.id,
      );
    } finally {
      await patchClient.end({ timeout: 5 });
      await approveClient.end({ timeout: 5 });
    }
  });
});
