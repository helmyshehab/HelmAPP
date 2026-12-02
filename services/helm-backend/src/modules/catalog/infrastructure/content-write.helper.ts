import { sql, type SQL } from 'drizzle-orm';
import type { DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';

export type ContentWriteTx = Parameters<Parameters<DrizzleClient['transaction']>[0]>[0];

export type CatalogContentEntity = 'place' | 'destination' | 'experience';

/**
 * Must match `hashtext(...)` key in `catalog.enforce_destination_parent_acyclic`
 * (Step 6.3). Acquire *before* destination row locks when `parent_id` may change.
 */
export const DESTINATION_PARENT_HIERARCHY_LOCK_KEY =
  'catalog.destinations.parent_hierarchy';

function rowsOf<T extends Record<string, unknown>>(result: unknown): T[] {
  return result as T[];
}

async function exec<T extends Record<string, unknown>>(
  tx: ContentWriteTx,
  query: SQL,
): Promise<T[]> {
  return rowsOf<T>(await tx.execute(query));
}

/** Enable DB content-write gate for the current transaction. */
export async function activateContentWriteHelper(tx: ContentWriteTx): Promise<void> {
  await tx.execute(sql`select set_config('catalog.content_write_helper', '1', true)`);
}

/** Transaction-scoped advisory lock for destination parent hierarchy mutations. */
export async function lockDestinationParentHierarchy(tx: ContentWriteTx): Promise<void> {
  await tx.execute(sql`
    select pg_advisory_xact_lock(hashtext(${DESTINATION_PARENT_HIERARCHY_LOCK_KEY}))
  `);
}

/**
 * Lock order: entity FOR UPDATE, protected_fields (field_key asc), entity_revisions (id asc).
 */
async function lockEntityRow(
  tx: ContentWriteTx,
  entity: CatalogContentEntity,
  entityId: string,
): Promise<{ contentRevision: number }> {
  let locked: { contentRevision: number }[] = [];
  if (entity === 'place') {
    locked = await exec<{ contentRevision: number }>(
      tx,
      sql`
        select content_revision as "contentRevision"
        from catalog.places where id = ${entityId}::uuid for update
      `,
    );
  } else if (entity === 'destination') {
    locked = await exec<{ contentRevision: number }>(
      tx,
      sql`
        select content_revision as "contentRevision"
        from catalog.destinations where id = ${entityId}::uuid for update
      `,
    );
  } else {
    locked = await exec<{ contentRevision: number }>(
      tx,
      sql`
        select content_revision as "contentRevision"
        from catalog.experiences where id = ${entityId}::uuid for update
      `,
    );
  }
  if (!locked[0]) {
    throw new Error(`${entity} not found: ${entityId}`);
  }
  return { contentRevision: Number(locked[0].contentRevision) };
}

async function lockProtectedFieldsAndRevisions(
  tx: ContentWriteTx,
  entity: CatalogContentEntity,
  entityId: string,
): Promise<void> {
  if (entity === 'place') {
    await tx.execute(sql`
      select id from catalog.protected_fields
      where place_id = ${entityId}::uuid and protected
      order by field_key asc for update
    `);
    await tx.execute(sql`
      select id from catalog.entity_revisions
      where place_id = ${entityId}::uuid
      order by id asc for update
    `);
  } else if (entity === 'destination') {
    await tx.execute(sql`
      select id from catalog.protected_fields
      where destination_id = ${entityId}::uuid and protected
      order by field_key asc for update
    `);
    await tx.execute(sql`
      select id from catalog.entity_revisions
      where destination_id = ${entityId}::uuid
      order by id asc for update
    `);
  } else {
    await tx.execute(sql`
      select id from catalog.protected_fields
      where experience_id = ${entityId}::uuid and protected
      order by field_key asc for update
    `);
    await tx.execute(sql`
      select id from catalog.entity_revisions
      where experience_id = ${entityId}::uuid
      order by id asc for update
    `);
  }
}

export async function lockEntityForContentWrite(
  tx: ContentWriteTx,
  entity: CatalogContentEntity,
  entityId: string,
): Promise<{ contentRevision: number }> {
  const row = await lockEntityRow(tx, entity, entityId);
  await lockProtectedFieldsAndRevisions(tx, entity, entityId);
  return row;
}

/**
 * Mark open proposals stale and advance content_revision (sole owner in Nest).
 * Call once per entity per content-write transaction (e.g. place + details together).
 */
export async function bumpContentRevisionAndStaleOpenRevisions(
  tx: ContentWriteTx,
  entity: CatalogContentEntity,
  entityId: string,
): Promise<number> {
  if (entity === 'place') {
    await tx.execute(sql`
      update catalog.entity_revisions
      set status = 'stale'
      where place_id = ${entityId}::uuid
        and status in ('draft', 'pending_review')
    `);
    const bumped = await exec<{ contentRevision: number }>(
      tx,
      sql`
        update catalog.places
        set content_revision = content_revision + 1
        where id = ${entityId}::uuid
        returning content_revision as "contentRevision"
      `,
    );
    return Number(bumped[0]?.contentRevision ?? 0);
  }
  if (entity === 'destination') {
    await tx.execute(sql`
      update catalog.entity_revisions
      set status = 'stale'
      where destination_id = ${entityId}::uuid
        and status in ('draft', 'pending_review')
    `);
    const bumped = await exec<{ contentRevision: number }>(
      tx,
      sql`
        update catalog.destinations
        set content_revision = content_revision + 1
        where id = ${entityId}::uuid
        returning content_revision as "contentRevision"
      `,
    );
    return Number(bumped[0]?.contentRevision ?? 0);
  }

  await tx.execute(sql`
    update catalog.entity_revisions
    set status = 'stale'
    where experience_id = ${entityId}::uuid
      and status in ('draft', 'pending_review')
  `);
  const bumped = await exec<{ contentRevision: number }>(
    tx,
    sql`
      update catalog.experiences
      set content_revision = content_revision + 1
      where id = ${entityId}::uuid
      returning content_revision as "contentRevision"
    `,
  );
  return Number(bumped[0]?.contentRevision ?? 0);
}

export async function runContentWriteTransaction<T>(
  db: DrizzleClient,
  fn: (tx: ContentWriteTx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await activateContentWriteHelper(tx);
    return fn(tx);
  });
}