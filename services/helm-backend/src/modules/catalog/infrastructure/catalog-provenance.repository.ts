import { Inject, Injectable, Optional } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DRIZZLE, type DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import { AppException } from '../../../common/errors/app.exception';
import type { LifecycleStatus } from '../domain/lifecycle';
import {
  activateContentWriteHelper,
  bumpContentRevisionAndStaleOpenRevisions,
  lockDestinationParentHierarchy,
  lockEntityForContentWrite,
  type CatalogContentEntity,
  type ContentWriteTx,
} from './content-write.helper';

type RevisionRow = {
  id: string;
  placeId: string | null;
  destinationId: string | null;
  experienceId: string | null;
  revisionNo: number;
  baseContentRevision: number;
  status: string;
  proposedFields: Record<string, unknown>;
  createdBy: string;
  appliedContentRevision: number | null;
  appliedResult: Record<string, unknown> | null;
};

type ExperienceRow = {
  id: string;
  venuePlaceId: string;
  offeringPlaceId: string | null;
  slug: string;
  nameEn: string;
  nameAr: string;
  lifecycleStatus: string;
  contentRevision: number;
  createdAt: unknown;
  updatedAt: unknown;
};

function rowsOf<T extends Record<string, unknown>>(result: unknown): T[] {
  return result as T[];
}

/** Drizzle database or an open transaction — both expose execute(). */
type SqlExecutor = {
  execute: (query: ReturnType<typeof sql>) => Promise<unknown>;
};

async function exec<T extends Record<string, unknown>>(
  tx: SqlExecutor,
  query: ReturnType<typeof sql>,
): Promise<T[]> {
  return rowsOf<T>(await tx.execute(query));
}

function revisionEntityKind(row: RevisionRow): CatalogContentEntity {
  if (row.placeId) return 'place';
  if (row.destinationId) return 'destination';
  return 'experience';
}

function revisionEntityId(row: RevisionRow): string {
  return String(row.placeId ?? row.destinationId ?? row.experienceId);
}

const PLACE_FIELD_COLUMNS: Record<string, string> = {
  'place.name_en': 'name_en',
  'place.name_ar': 'name_ar',
  'place.subcategory': 'subcategory',
  'place.short_description_en': 'short_description_en',
  'place.short_description_ar': 'short_description_ar',
  'place.description_en': 'description_en',
  'place.description_ar': 'description_ar',
  'place.latitude': 'latitude',
  'place.longitude': 'longitude',
  'place.address_text': 'address_text',
  'place.website_url': 'website_url',
  'place.contact_phone': 'contact_phone',
  'place.contact_email': 'contact_email',
  'place.price_level': 'price_level',
  'place.is_featured': 'is_featured',
};

const DESTINATION_FIELD_COLUMNS: Record<string, string> = {
  'destination.name_en': 'name_en',
  'destination.name_ar': 'name_ar',
  'destination.short_description_en': 'short_description_en',
  'destination.short_description_ar': 'short_description_ar',
  'destination.description_en': 'description_en',
  'destination.description_ar': 'description_ar',
  'destination.parent_id': 'parent_id',
  'destination.city_id': 'city_id',
  'destination.is_featured': 'is_featured',
  'destination.timezone': 'timezone',
};

@Injectable()
export class CatalogProvenanceRepository {
  constructor(@Optional() @Inject(DRIZZLE) private readonly db?: DrizzleClient) {}

  private requireDb(): DrizzleClient {
    if (!this.db) {
      throw AppException.validation('Catalog database is not configured (DATABASE_URL)');
    }
    return this.db;
  }

  async createRevision(input: {
    entity: CatalogContentEntity;
    entityId: string;
    proposedFields: Record<string, unknown>;
    actorId: string;
    /** Durable replay key (e.g. intake row propose_revision). */
    idempotencyKey?: string | null;
    /** Join an outer claim-owned apply transaction when provided. */
    tx?: ContentWriteTx;
  }) {
    // Idempotency lookup uses the same executor as writes (tx when present).
    const lookup: SqlExecutor = input.tx ?? this.requireDb();
    if (input.idempotencyKey) {
      const existing = await exec<{
        id: string;
        revisionNo: number;
        baseContentRevision: number;
        status: string;
        proposedFields: Record<string, unknown>;
      }>(
        lookup,
        sql`
          select
            id,
            revision_no as "revisionNo",
            base_content_revision as "baseContentRevision",
            status::text as status,
            proposed_fields as "proposedFields"
          from catalog.entity_revisions
          where idempotency_key = ${input.idempotencyKey}
          limit 1
        `,
      );
      if (existing[0]?.id) {
        return {
          id: String(existing[0].id),
          revisionNo: Number(existing[0].revisionNo),
          baseContentRevision: Number(existing[0].baseContentRevision),
          status: String(existing[0].status),
          proposedFields: existing[0].proposedFields ?? input.proposedFields,
        };
      }
    }

    const run = async (tx: ContentWriteTx) => {
      await activateContentWriteHelper(tx);
      const { contentRevision } = await lockEntityForContentWrite(tx, input.entity, input.entityId);

      if (input.idempotencyKey) {
        const raced = await exec<{
          id: string;
          revisionNo: number;
          baseContentRevision: number;
          status: string;
          proposedFields: Record<string, unknown>;
        }>(
          tx,
          sql`
            select
              id,
              revision_no as "revisionNo",
              base_content_revision as "baseContentRevision",
              status::text as status,
              proposed_fields as "proposedFields"
            from catalog.entity_revisions
            where idempotency_key = ${input.idempotencyKey}
            limit 1
          `,
        );
        if (raced[0]?.id) {
          return {
            id: String(raced[0].id),
            revisionNo: Number(raced[0].revisionNo),
            baseContentRevision: Number(raced[0].baseContentRevision),
            status: String(raced[0].status),
            proposedFields: raced[0].proposedFields ?? input.proposedFields,
          };
        }
      }

      const maxNo = await exec<{ n: number }>(
        tx,
        input.entity === 'place'
          ? sql`
              select coalesce(max(revision_no), 0)::int as n
              from catalog.entity_revisions where place_id = ${input.entityId}::uuid
            `
          : input.entity === 'destination'
            ? sql`
                select coalesce(max(revision_no), 0)::int as n
                from catalog.entity_revisions where destination_id = ${input.entityId}::uuid
              `
            : sql`
                select coalesce(max(revision_no), 0)::int as n
                from catalog.entity_revisions where experience_id = ${input.entityId}::uuid
              `,
      );
      const revisionNo = Number(maxNo[0]?.n ?? 0) + 1;

      // Bind SQL NULL explicitly — some drivers coerce JS null to '' which
      // violates entity_revisions_idempotency_key_len (empty string is not NULL).
      const idempotencySql =
        input.idempotencyKey && input.idempotencyKey.trim().length >= 8
          ? sql`${input.idempotencyKey.trim()}`
          : sql`null`;

      const inserted =
        input.entity === 'place'
          ? await exec<{ id: string }>(
              tx,
              sql`
                insert into catalog.entity_revisions (
                  place_id, revision_no, base_content_revision, status,
                  proposed_fields, created_by, idempotency_key
                ) values (
                  ${input.entityId}::uuid,
                  ${revisionNo},
                  ${contentRevision},
                  'draft',
                  ${JSON.stringify(input.proposedFields)}::jsonb,
                  ${input.actorId}::uuid,
                  ${idempotencySql}
                )
                returning id
              `,
            )
          : input.entity === 'destination'
            ? await exec<{ id: string }>(
                tx,
                sql`
                  insert into catalog.entity_revisions (
                    destination_id, revision_no, base_content_revision, status,
                    proposed_fields, created_by, idempotency_key
                  ) values (
                    ${input.entityId}::uuid,
                    ${revisionNo},
                    ${contentRevision},
                    'draft',
                    ${JSON.stringify(input.proposedFields)}::jsonb,
                    ${input.actorId}::uuid,
                    ${idempotencySql}
                  )
                  returning id
                `,
              )
            : await exec<{ id: string }>(
                tx,
                sql`
                  insert into catalog.entity_revisions (
                    experience_id, revision_no, base_content_revision, status,
                    proposed_fields, created_by, idempotency_key
                  ) values (
                    ${input.entityId}::uuid,
                    ${revisionNo},
                    ${contentRevision},
                    'draft',
                    ${JSON.stringify(input.proposedFields)}::jsonb,
                    ${input.actorId}::uuid,
                    ${idempotencySql}
                  )
                  returning id
                `,
              );
      const id = inserted[0]?.id;
      if (!id) throw AppException.validation('Failed to create revision');
      return {
        id: String(id),
        revisionNo,
        baseContentRevision: contentRevision,
        status: 'draft',
        proposedFields: input.proposedFields,
      };
    };

    if (input.tx) {
      return run(input.tx);
    }
    return this.requireDb().transaction(async (tx) => run(tx));
  }

  async listRevisions(input: {
    entity: CatalogContentEntity;
    entityId: string;
    limit?: number;
    offset?: number;
  }) {
    const db = this.requireDb();
    const limit = Math.min(Math.max(input.limit ?? 20, 1), 100);
    const offset = Math.max(input.offset ?? 0, 0);
    const filter =
      input.entity === 'place'
        ? sql`place_id = ${input.entityId}::uuid`
        : input.entity === 'destination'
          ? sql`destination_id = ${input.entityId}::uuid`
          : sql`experience_id = ${input.entityId}::uuid`;

    const rows = await db.execute(sql`
      select
        id, place_id as "placeId", destination_id as "destinationId",
        experience_id as "experienceId",
        revision_no as "revisionNo", base_content_revision as "baseContentRevision",
        status::text as status,
        proposed_fields as "proposedFields",
        created_by as "createdBy", created_at as "createdAt",
        reviewed_by as "reviewedBy", reviewed_at as "reviewedAt",
        rejection_reason as "rejectionReason",
        applied_content_revision as "appliedContentRevision",
        applied_result as "appliedResult"
      from catalog.entity_revisions
      where ${filter}
      order by revision_no desc
      limit ${limit} offset ${offset}
    `);
    return rows as unknown as Record<string, unknown>[];
  }

  async getRevision(revisionId: string): Promise<RevisionRow | null> {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        id, place_id as "placeId", destination_id as "destinationId",
        experience_id as "experienceId",
        revision_no as "revisionNo", base_content_revision as "baseContentRevision",
        status::text as status,
        proposed_fields as "proposedFields",
        created_by as "createdBy",
        applied_content_revision as "appliedContentRevision",
        applied_result as "appliedResult"
      from catalog.entity_revisions
      where id = ${revisionId}::uuid
      limit 1
    `);
    const row = (rows as unknown as RevisionRow[])[0];
    return row ?? null;
  }

  async submitRevision(revisionId: string, _actorId: string) {
    const db = this.requireDb();
    const head = await this.getRevision(revisionId);
    if (!head) throw AppException.notFound('Revision not found');
    if (head.status !== 'draft') {
      throw AppException.conflict(`Revision is ${head.status}, expected draft`);
    }
    const entity = revisionEntityKind(head);
    const entityId = revisionEntityId(head);

    await db.transaction(async (tx) => {
      // Lock order: entity first, then revision rows.
      await lockEntityForContentWrite(tx, entity, entityId);
      const locked = await exec<RevisionRow>(
        tx,
        sql`
          select
            id, place_id as "placeId", destination_id as "destinationId",
            experience_id as "experienceId",
            revision_no as "revisionNo", base_content_revision as "baseContentRevision",
            status::text as status,
            proposed_fields as "proposedFields",
            created_by as "createdBy",
            applied_content_revision as "appliedContentRevision",
            applied_result as "appliedResult"
          from catalog.entity_revisions
          where id = ${revisionId}::uuid
          for update
        `,
      );
      if (!locked[0]) throw AppException.notFound('Revision not found');
      if (locked[0].status !== 'draft') {
        throw AppException.conflict(`Revision is ${locked[0].status}, expected draft`);
      }
      await this.assertEvidenceCitations(
        tx,
        revisionId,
        entity,
        entityId,
        (locked[0].proposedFields ?? {}) as Record<string, unknown>,
      );
      const updated = await exec<{ id: string }>(
        tx,
        sql`
          update catalog.entity_revisions
          set status = 'pending_review'
          where id = ${revisionId}::uuid and status = 'draft'
          returning id
        `,
      );
      if (!updated[0]) throw AppException.conflict('Revision submit failed');
    });
    return this.getRevision(revisionId);
  }

  async rejectRevision(revisionId: string, actorId: string, rejectionReason: string) {
    const db = this.requireDb();
    const head = await this.getRevision(revisionId);
    if (!head) throw AppException.notFound('Revision not found');
    const entity = revisionEntityKind(head);
    const entityId = revisionEntityId(head);

    await db.transaction(async (tx) => {
      await lockEntityForContentWrite(tx, entity, entityId);
      // Re-check status under the entity lock so reject cannot overwrite an approval
      // that committed between the pre-read and this transaction.
      const locked = await exec<{ status: string }>(
        tx,
        sql`
          select status::text as status
          from catalog.entity_revisions
          where id = ${revisionId}::uuid
          for update
        `,
      );
      if (!locked[0]) throw AppException.notFound('Revision not found');
      if (locked[0].status !== 'pending_review') {
        throw AppException.conflict(
          `Revision is ${locked[0].status}, expected pending_review`,
        );
      }
      const updated = await exec<{ id: string }>(
        tx,
        sql`
          update catalog.entity_revisions
          set status = 'rejected',
              reviewed_by = ${actorId}::uuid,
              reviewed_at = now(),
              rejection_reason = ${rejectionReason}
          where id = ${revisionId}::uuid
            and status = 'pending_review'
          returning id
        `,
      );
      if (!updated[0]) {
        throw AppException.conflict('Revision reject failed; status changed concurrently');
      }
    });
    return this.getRevision(revisionId);
  }

  async approveRevision(
    revisionId: string,
    actorId: string,
    options?: { failOnProtected?: boolean },
  ) {
    const failOnProtected = options?.failOnProtected !== false;
    const db = this.requireDb();

    type ApproveOutcome =
      | { kind: 'idempotent'; revision: RevisionRow; appliedResult: Record<string, unknown> }
      | { kind: 'stale'; base: number; current: number }
      | {
          kind: 'applied';
          revision: RevisionRow | null;
          appliedResult: Record<string, unknown>;
        };

    const outcome = await db.transaction(async (tx): Promise<ApproveOutcome> => {
      await activateContentWriteHelper(tx);

      // Resolve parent without locking revision first (lock order: entity → dependents).
      const head = await exec<RevisionRow>(
        tx,
        sql`
          select
            id,
            place_id as "placeId",
            destination_id as "destinationId",
            experience_id as "experienceId",
            revision_no as "revisionNo",
            base_content_revision as "baseContentRevision",
            status,
            proposed_fields as "proposedFields",
            created_by as "createdBy",
            applied_content_revision as "appliedContentRevision",
            applied_result as "appliedResult"
          from catalog.entity_revisions
          where id = ${revisionId}::uuid
        `,
      );
      if (!head[0]) throw AppException.notFound('Revision not found');

      if (head[0].status === 'approved' && head[0].appliedResult) {
        return {
          kind: 'idempotent',
          revision: head[0],
          appliedResult: head[0].appliedResult,
        };
      }

      const entity = revisionEntityKind(head[0]);
      const entityId = revisionEntityId(head[0]);
      // Match destination PATCH lock order: hierarchy advisory lock before row lock
      // whenever approval may write parent_id (avoids deadlock with concurrent PATCH).
      const headProposed = (head[0].proposedFields ?? {}) as Record<string, unknown>;
      if (entity === 'destination' && 'destination.parent_id' in headProposed) {
        await lockDestinationParentHierarchy(tx);
      }
      const { contentRevision } = await lockEntityForContentWrite(tx, entity, entityId);

      const revRows = await exec<RevisionRow>(
        tx,
        sql`
          select
            id,
            place_id as "placeId",
            destination_id as "destinationId",
            experience_id as "experienceId",
            revision_no as "revisionNo",
            base_content_revision as "baseContentRevision",
            status,
            proposed_fields as "proposedFields",
            created_by as "createdBy",
            applied_content_revision as "appliedContentRevision",
            applied_result as "appliedResult"
          from catalog.entity_revisions
          where id = ${revisionId}::uuid
          for update
        `,
      );
      const rev = revRows[0];
      if (!rev) throw AppException.notFound('Revision not found');

      if (rev.status === 'approved' && rev.appliedResult) {
        return { kind: 'idempotent', revision: rev, appliedResult: rev.appliedResult };
      }
      if (rev.status !== 'pending_review') {
        throw AppException.conflict(`Revision is ${rev.status}, expected pending_review`);
      }

      if (rev.baseContentRevision !== contentRevision) {
        await tx.execute(sql`
          update catalog.entity_revisions
          set status = 'stale'
          where id = ${revisionId}::uuid
        `);
        return {
          kind: 'stale',
          base: rev.baseContentRevision,
          current: contentRevision,
        };
      }

      const proposedFields = (rev.proposedFields ?? {}) as Record<string, unknown>;
      const proposedKeys = Object.keys(proposedFields);
      if (proposedKeys.length === 0) {
        throw AppException.validation('Revision has no proposed fields');
      }

      await this.assertEvidenceCitations(tx, revisionId, entity, entityId, proposedFields);
      await this.assertEnrichmentSourceRightsForApproval(
        tx,
        revisionId,
        entity,
        entityId,
        proposedFields,
      );

      const skippedProtectedFieldKeys: string[] = [];
      for (const key of proposedKeys) {
        const protectedHit = await exec<{ fieldKey: string }>(
          tx,
          entity === 'place'
            ? sql`
                select field_key as "fieldKey" from catalog.protected_fields
                where place_id = ${entityId}::uuid and protected and field_key = ${key}
                limit 1
              `
            : entity === 'destination'
              ? sql`
                  select field_key as "fieldKey" from catalog.protected_fields
                  where destination_id = ${entityId}::uuid and protected and field_key = ${key}
                  limit 1
                `
              : sql`
                  select field_key as "fieldKey" from catalog.protected_fields
                  where experience_id = ${entityId}::uuid and protected and field_key = ${key}
                  limit 1
                `,
        );
        if (protectedHit[0]) skippedProtectedFieldKeys.push(key);
      }

      if (failOnProtected && skippedProtectedFieldKeys.length > 0) {
        throw AppException.conflict(
          `Protected fields block approval: ${skippedProtectedFieldKeys.join(', ')}`,
        );
      }

      const applyFields: Record<string, unknown> = {};
      for (const key of proposedKeys) {
        if (!skippedProtectedFieldKeys.includes(key)) applyFields[key] = proposedFields[key];
      }

      if (entity === 'place') {
        await tx.execute(sql`
          update catalog.entity_revisions
          set status = 'superseded'
          where place_id = ${entityId}::uuid
            and status in ('draft', 'pending_review')
            and id is distinct from ${revisionId}::uuid
        `);
      } else if (entity === 'destination') {
        await tx.execute(sql`
          update catalog.entity_revisions
          set status = 'superseded'
          where destination_id = ${entityId}::uuid
            and status in ('draft', 'pending_review')
            and id is distinct from ${revisionId}::uuid
        `);
      } else {
        await tx.execute(sql`
          update catalog.entity_revisions
          set status = 'superseded'
          where experience_id = ${entityId}::uuid
            and status in ('draft', 'pending_review')
            and id is distinct from ${revisionId}::uuid
        `);
      }

      await this.applyProposedFields(tx, entity, entityId, applyFields);
      const appliedContentRevision = await bumpContentRevisionAndStaleOpenRevisions(
        tx,
        entity,
        entityId,
      );

      const appliedResult = {
        appliedKeys: Object.keys(applyFields),
        skippedProtectedFieldKeys,
        appliedContentRevision,
        fields: applyFields,
      };

      await tx.execute(sql`
        update catalog.entity_revisions
        set status = 'approved',
            reviewed_by = ${actorId}::uuid,
            reviewed_at = now(),
            applied_content_revision = ${appliedContentRevision},
            applied_result = ${JSON.stringify(appliedResult)}::jsonb
        where id = ${revisionId}::uuid
      `);

      return {
        kind: 'applied',
        revision: null,
        appliedResult,
      };
    });

    if (outcome.kind === 'stale') {
      throw AppException.conflict(
        `Revision base content revision ${outcome.base} is stale (entity at ${outcome.current})`,
      );
    }
    if (outcome.kind === 'idempotent') {
      return {
        revision: outcome.revision,
        appliedResult: outcome.appliedResult,
        idempotent: true,
      };
    }

    const refreshed = await this.getRevision(revisionId);
    return {
      revision: refreshed,
      appliedResult: outcome.appliedResult,
      idempotent: false,
    };
  }

  /**
   * For enrichment-originated revisions, recheck cited source permissions under
   * row locks (serialized against revocation). Public-bound fields require
   * allow_traveler_display. Excerpt entity binding must match the revision.
   */
  private async assertEnrichmentSourceRightsForApproval(
    tx: ContentWriteTx,
    revisionId: string,
    entity: CatalogContentEntity,
    entityId: string,
    proposedFields: Record<string, unknown>,
  ): Promise<void> {
    const jobs = await exec<{
      id: string;
      entityId: string;
      permissionId: string;
      permissionVersion: number;
      excerptEntityId: string | null;
      allowTravelerDisplay: boolean;
      allowRetain: boolean;
      revokedAt: unknown;
      validFrom: unknown;
      validUntil: unknown;
      retentionUntil: unknown;
      currentPermissionVersion: number;
    }>(
      tx,
      sql`
        select
          j.id,
          j.entity_id as "entityId",
          je.permission_id as "permissionId",
          je.permission_version as "permissionVersion",
          e.entity_id as "excerptEntityId",
          p.allow_traveler_display as "allowTravelerDisplay",
          p.allow_retain as "allowRetain",
          p.revoked_at as "revokedAt",
          p.valid_from as "validFrom",
          p.valid_until as "validUntil",
          p.retention_until as "retentionUntil",
          p.permission_version as "currentPermissionVersion"
        from catalog.enrichment_jobs j
        join catalog.enrichment_job_excerpts je on je.job_id = j.id
        join catalog.enrichment_excerpts e on e.id = je.excerpt_id
        join catalog.source_permission_records p on p.id = je.permission_id
        where j.outcome_revision_id = ${revisionId}::uuid
        order by p.id asc
        for update of p
      `,
    );
    if (jobs.length === 0) {
      // Not an enrichment revision (manual provenance) — no enrichment rights gate.
      return;
    }

    const publicKeys = new Set([
      'place.name_en',
      'place.subcategory',
      'place.short_description_en',
      'place.short_description_ar',
      'place.description_en',
      'place.description_ar',
      'place.address_text',
      'place.website_url',
      'place.contact_phone',
      'place.contact_email',
      'place.price_level',
      'place.latitude',
      'place.longitude',
    ]);
    const proposesPublic = Object.keys(proposedFields).some((k) => publicKeys.has(k));

    for (const row of jobs) {
      if (entity !== 'place' || String(row.entityId) !== entityId) {
        throw AppException.conflict(
          'Enrichment job entity does not match revision entity',
        );
      }
      if (!row.excerptEntityId || String(row.excerptEntityId) !== entityId) {
        throw AppException.conflict(
          'Cited excerpt must be bound to the revision catalog entity',
        );
      }
      if (row.revokedAt) {
        throw AppException.conflict('Source permission was revoked; approval blocked');
      }
      if (!row.allowRetain) {
        throw AppException.conflict('Source retention right withdrawn; approval blocked');
      }
      const now = Date.now();
      if (row.validFrom && new Date(String(row.validFrom)).getTime() > now) {
        throw AppException.conflict('Source permission not yet valid; approval blocked');
      }
      if (row.validUntil && new Date(String(row.validUntil)).getTime() <= now) {
        throw AppException.conflict('Source permission expired; approval blocked');
      }
      if (row.retentionUntil && new Date(String(row.retentionUntil)).getTime() <= now) {
        throw AppException.conflict('Source retention elapsed; approval blocked');
      }
      if (Number(row.currentPermissionVersion) !== Number(row.permissionVersion)) {
        throw AppException.conflict(
          'Source permission version changed since enrichment; approval blocked',
        );
      }
      if (proposesPublic && !row.allowTravelerDisplay) {
        throw AppException.conflict(
          'Source lacks traveler display rights for public catalog fields; approval blocked',
        );
      }
    }
  }

  /** Validate proposed_fields evidenceIds against field_evidence rows (same revision/entity/field). */
  private async assertEvidenceCitations(
    tx: ContentWriteTx,
    revisionId: string,
    entity: CatalogContentEntity,
    entityId: string,
    proposedFields: Record<string, unknown>,
  ): Promise<void> {
    for (const [fieldKey, raw] of Object.entries(proposedFields)) {
      const evidenceIds = Array.isArray((raw as { evidenceIds?: unknown })?.evidenceIds)
        ? ((raw as { evidenceIds: unknown[] }).evidenceIds as unknown[])
        : [];
      for (const evidenceId of evidenceIds) {
        if (typeof evidenceId !== 'string') {
          throw AppException.validation(`Invalid evidence id for ${fieldKey}`);
        }
        const rows = await exec<{
          fieldKey: string;
          placeId: string | null;
          destinationId: string | null;
          experienceId: string | null;
          revisionId: string;
        }>(
          tx,
          sql`
            select
              field_key as "fieldKey",
              place_id as "placeId",
              destination_id as "destinationId",
              experience_id as "experienceId",
              revision_id as "revisionId"
            from catalog.field_evidence
            where id = ${evidenceId}::uuid
          `,
        );
        const ev = rows[0];
        if (!ev) {
          throw AppException.validation(`Unknown evidence id ${evidenceId}`);
        }
        if (ev.revisionId !== revisionId) {
          throw AppException.validation(
            `Evidence ${evidenceId} does not belong to this revision`,
          );
        }
        if (ev.fieldKey !== fieldKey) {
          throw AppException.validation(
            `Evidence ${evidenceId} field ${ev.fieldKey} does not match proposed field ${fieldKey}`,
          );
        }
        const evEntityId = String(ev.placeId ?? ev.destinationId ?? ev.experienceId);
        const evEntity: CatalogContentEntity = ev.placeId
          ? 'place'
          : ev.destinationId
            ? 'destination'
            : 'experience';
        if (evEntity !== entity || evEntityId !== entityId) {
          throw AppException.validation(
            `Evidence ${evidenceId} entity does not match revision entity`,
          );
        }
      }
    }
  }

  private unwrapProposedValue(raw: unknown): unknown {
    if (raw && typeof raw === 'object' && 'value' in (raw as Record<string, unknown>)) {
      return (raw as { value: unknown }).value;
    }
    return raw;
  }

  private async applyProposedFields(
    tx: ContentWriteTx,
    entity: CatalogContentEntity,
    entityId: string,
    proposed: Record<string, unknown>,
  ): Promise<void> {
    const map = entity === 'place' ? PLACE_FIELD_COLUMNS : DESTINATION_FIELD_COLUMNS;
    if (entity === 'experience') {
      for (const [key, raw] of Object.entries(proposed)) {
        const value = this.unwrapProposedValue(raw);
        if (key === 'experience.name_en') {
          await tx.execute(sql`
            update catalog.experiences set name_en = ${String(value)} where id = ${entityId}::uuid
          `);
        } else if (key === 'experience.name_ar') {
          await tx.execute(sql`
            update catalog.experiences set name_ar = ${String(value)} where id = ${entityId}::uuid
          `);
        } else if (key === 'experience.slug') {
          await tx.execute(sql`
            update catalog.experiences set slug = ${String(value)} where id = ${entityId}::uuid
          `);
        }
      }
      return;
    }

    for (const [fieldKey, raw] of Object.entries(proposed)) {
      if (!map[fieldKey]) {
        throw AppException.validation(`Unsupported proposed field ${fieldKey}`);
      }
      const value = this.unwrapProposedValue(raw);
      if (entity === 'place') {
        await this.applyPlaceField(tx, entityId, fieldKey, value);
      } else {
        await this.applyDestinationField(tx, entityId, fieldKey, value);
      }
    }
  }

  private async applyPlaceField(
    tx: ContentWriteTx,
    placeId: string,
    fieldKey: string,
    value: unknown,
  ): Promise<void> {
    const v = value as string | number | boolean | null;
    if (fieldKey === 'place.name_en') {
      await tx.execute(sql`update catalog.places set name_en = ${String(v)} where id = ${placeId}::uuid`);
    } else if (fieldKey === 'place.name_ar') {
      await tx.execute(sql`update catalog.places set name_ar = ${String(v)} where id = ${placeId}::uuid`);
    } else if (fieldKey === 'place.subcategory') {
      await tx.execute(sql`update catalog.places set subcategory = ${String(v)} where id = ${placeId}::uuid`);
    } else if (fieldKey === 'place.short_description_en') {
      await tx.execute(
        sql`update catalog.places set short_description_en = ${v as string | null} where id = ${placeId}::uuid`,
      );
    } else if (fieldKey === 'place.short_description_ar') {
      await tx.execute(
        sql`update catalog.places set short_description_ar = ${v as string | null} where id = ${placeId}::uuid`,
      );
    } else if (fieldKey === 'place.description_en') {
      await tx.execute(
        sql`update catalog.places set description_en = ${v as string | null} where id = ${placeId}::uuid`,
      );
    } else if (fieldKey === 'place.description_ar') {
      await tx.execute(
        sql`update catalog.places set description_ar = ${v as string | null} where id = ${placeId}::uuid`,
      );
    } else if (fieldKey === 'place.latitude') {
      await tx.execute(sql`update catalog.places set latitude = ${v as number | null} where id = ${placeId}::uuid`);
    } else if (fieldKey === 'place.longitude') {
      await tx.execute(sql`update catalog.places set longitude = ${v as number | null} where id = ${placeId}::uuid`);
    } else if (fieldKey === 'place.address_text') {
      await tx.execute(
        sql`update catalog.places set address_text = ${v as string | null} where id = ${placeId}::uuid`,
      );
    } else if (fieldKey === 'place.website_url') {
      await tx.execute(
        sql`update catalog.places set website_url = ${v as string | null} where id = ${placeId}::uuid`,
      );
    } else if (fieldKey === 'place.contact_phone') {
      await tx.execute(
        sql`update catalog.places set contact_phone = ${v as string | null} where id = ${placeId}::uuid`,
      );
    } else if (fieldKey === 'place.contact_email') {
      await tx.execute(
        sql`update catalog.places set contact_email = ${v as string | null} where id = ${placeId}::uuid`,
      );
    } else if (fieldKey === 'place.price_level') {
      await tx.execute(sql`update catalog.places set price_level = ${v as number | null} where id = ${placeId}::uuid`);
    } else if (fieldKey === 'place.is_featured') {
      await tx.execute(sql`update catalog.places set is_featured = ${Boolean(v)} where id = ${placeId}::uuid`);
    }
  }

  private async applyDestinationField(
    tx: ContentWriteTx,
    destinationId: string,
    fieldKey: string,
    value: unknown,
  ): Promise<void> {
    const v = value as string | number | boolean | null;
    if (fieldKey === 'destination.name_en') {
      await tx.execute(
        sql`update catalog.destinations set name_en = ${String(v)} where id = ${destinationId}::uuid`,
      );
    } else if (fieldKey === 'destination.name_ar') {
      await tx.execute(
        sql`update catalog.destinations set name_ar = ${String(v)} where id = ${destinationId}::uuid`,
      );
    } else if (fieldKey === 'destination.short_description_en') {
      await tx.execute(
        sql`update catalog.destinations set short_description_en = ${v as string | null} where id = ${destinationId}::uuid`,
      );
    } else if (fieldKey === 'destination.short_description_ar') {
      await tx.execute(
        sql`update catalog.destinations set short_description_ar = ${v as string | null} where id = ${destinationId}::uuid`,
      );
    } else if (fieldKey === 'destination.description_en') {
      await tx.execute(
        sql`update catalog.destinations set description_en = ${v as string | null} where id = ${destinationId}::uuid`,
      );
    } else if (fieldKey === 'destination.description_ar') {
      await tx.execute(
        sql`update catalog.destinations set description_ar = ${v as string | null} where id = ${destinationId}::uuid`,
      );
    } else if (fieldKey === 'destination.parent_id') {
      await tx.execute(
        sql`update catalog.destinations set parent_id = ${v as string | null}::uuid where id = ${destinationId}::uuid`,
      );
    } else if (fieldKey === 'destination.city_id') {
      await tx.execute(
        sql`update catalog.destinations set city_id = ${v as string | null}::uuid where id = ${destinationId}::uuid`,
      );
    } else if (fieldKey === 'destination.is_featured') {
      await tx.execute(
        sql`update catalog.destinations set is_featured = ${Boolean(v)} where id = ${destinationId}::uuid`,
      );
    } else if (fieldKey === 'destination.timezone') {
      await tx.execute(
        sql`update catalog.destinations set timezone = ${v as string | null} where id = ${destinationId}::uuid`,
      );
    }
  }

  private async getRevisionForUpdate(tx: ContentWriteTx, revisionId: string): Promise<RevisionRow | null> {
    const rows = await exec<RevisionRow>(
      tx,
      sql`
        select
          id, place_id as "placeId", destination_id as "destinationId",
          experience_id as "experienceId",
          revision_no as "revisionNo", base_content_revision as "baseContentRevision",
          status::text as status,
          proposed_fields as "proposedFields",
          created_by as "createdBy",
          applied_content_revision as "appliedContentRevision",
          applied_result as "appliedResult"
        from catalog.entity_revisions
        where id = ${revisionId}::uuid
        for update
      `,
    );
    return rows[0] ?? null;
  }

  async attachFieldEvidence(input: {
    revisionId: string;
    fieldKey: string;
    classification: string;
    extractionMethod: string;
    sourceId?: string;
    approvedReference?: string;
    actorId: string;
  }) {
    const db = this.requireDb();
    const rev = await this.getRevision(input.revisionId);
    if (!rev) throw AppException.notFound('Revision not found');

    const entity = revisionEntityKind(rev);
    const entityId = revisionEntityId(rev);
    if (!(input.fieldKey in (rev.proposedFields ?? {}))) {
      throw AppException.validation('Field evidence does not match revision proposed_fields');
    }

    return db.transaction(async (tx) => {
      await activateContentWriteHelper(tx);
      await lockEntityForContentWrite(tx, entity, entityId);

      const lockedRev = await exec<{
        status: string;
        proposedFields: Record<string, unknown>;
      }>(
        tx,
        sql`
          select status::text as status, proposed_fields as "proposedFields"
          from catalog.entity_revisions
          where id = ${input.revisionId}::uuid
          for update
        `,
      );
      if (!lockedRev[0]) throw AppException.notFound('Revision not found');
      if (!['draft', 'pending_review'].includes(lockedRev[0].status)) {
        throw AppException.conflict(
          `Cannot attach evidence to revision in status ${lockedRev[0].status}`,
        );
      }
      if (!(input.fieldKey in (lockedRev[0].proposedFields ?? {}))) {
        throw AppException.validation('Field evidence does not match revision proposed_fields');
      }

      const inserted =
        entity === 'place'
          ? await exec<{ id: string }>(
              tx,
              sql`
                insert into catalog.field_evidence (
                  place_id, revision_id, field_key, source_id, approved_reference,
                  classification, extraction_method, verified_by
                ) values (
                  ${entityId}::uuid,
                  ${input.revisionId}::uuid,
                  ${input.fieldKey},
                  ${input.sourceId ?? null}::uuid,
                  ${input.approvedReference ?? null},
                  ${input.classification}::catalog.field_evidence_classification,
                  ${input.extractionMethod},
                  ${input.actorId}::uuid
                )
                returning id
              `,
            )
          : entity === 'destination'
            ? await exec<{ id: string }>(
                tx,
                sql`
                  insert into catalog.field_evidence (
                    destination_id, revision_id, field_key, source_id, approved_reference,
                    classification, extraction_method, verified_by
                  ) values (
                    ${entityId}::uuid,
                    ${input.revisionId}::uuid,
                    ${input.fieldKey},
                    ${input.sourceId ?? null}::uuid,
                    ${input.approvedReference ?? null},
                    ${input.classification}::catalog.field_evidence_classification,
                    ${input.extractionMethod},
                    ${input.actorId}::uuid
                  )
                  returning id
                `,
              )
            : await exec<{ id: string }>(
                tx,
                sql`
                  insert into catalog.field_evidence (
                    experience_id, revision_id, field_key, source_id, approved_reference,
                    classification, extraction_method, verified_by
                  ) values (
                    ${entityId}::uuid,
                    ${input.revisionId}::uuid,
                    ${input.fieldKey},
                    ${input.sourceId ?? null}::uuid,
                    ${input.approvedReference ?? null},
                    ${input.classification}::catalog.field_evidence_classification,
                    ${input.extractionMethod},
                    ${input.actorId}::uuid
                  )
                  returning id
                `,
              );
      const evidenceId = String(inserted[0]?.id);
      if (!evidenceId) throw AppException.validation('Failed to attach field evidence');

      // Cite the evidence on the proposed field so submit/approve can validate binding.
      const proposed = { ...(lockedRev[0].proposedFields ?? {}) };
      const raw = proposed[input.fieldKey];
      const entry: Record<string, unknown> =
        raw && typeof raw === 'object' && !Array.isArray(raw)
          ? { ...(raw as Record<string, unknown>) }
          : { value: raw };
      const existingIds = Array.isArray(entry.evidenceIds)
        ? (entry.evidenceIds as unknown[]).filter((id): id is string => typeof id === 'string')
        : [];
      entry.evidenceIds = [...existingIds, evidenceId];
      proposed[input.fieldKey] = entry;

      await tx.execute(sql`
        update catalog.entity_revisions
        set proposed_fields = ${JSON.stringify(proposed)}::jsonb
        where id = ${input.revisionId}::uuid
      `);

      return {
        id: evidenceId,
        revisionId: input.revisionId,
        fieldKey: input.fieldKey,
        classification: input.classification,
        extractionMethod: input.extractionMethod,
        sourceId: input.sourceId ?? null,
        approvedReference: input.approvedReference ?? null,
      };
    });
  }

  async protectField(input: {
    entity: CatalogContentEntity;
    entityId: string;
    fieldKey: string;
    actorId: string;
  }) {
    const db = this.requireDb();
    return db.transaction(async (tx) => {
      await activateContentWriteHelper(tx);
      await lockEntityForContentWrite(tx, input.entity, input.entityId);

      if (input.entity === 'place') {
        await tx.execute(sql`
          insert into catalog.protected_fields (
            place_id, field_key, protected, protected_by
          ) values (
            ${input.entityId}::uuid, ${input.fieldKey}, true, ${input.actorId}::uuid
          )
          on conflict do nothing
        `);
      } else if (input.entity === 'destination') {
        await tx.execute(sql`
          insert into catalog.protected_fields (
            destination_id, field_key, protected, protected_by
          ) values (
            ${input.entityId}::uuid, ${input.fieldKey}, true, ${input.actorId}::uuid
          )
          on conflict do nothing
        `);
      } else {
        await tx.execute(sql`
          insert into catalog.protected_fields (
            experience_id, field_key, protected, protected_by
          ) values (
            ${input.entityId}::uuid, ${input.fieldKey}, true, ${input.actorId}::uuid
          )
          on conflict do nothing
        `);
      }
      return { fieldKey: input.fieldKey, protected: true };
    });
  }

  async releaseField(input: {
    entity: CatalogContentEntity;
    entityId: string;
    fieldKey: string;
    actorId: string;
    releaseReason: string;
  }) {
    const db = this.requireDb();
    return db.transaction(async (tx) => {
      await activateContentWriteHelper(tx);
      await lockEntityForContentWrite(tx, input.entity, input.entityId);

      await tx.execute(sql`
        update catalog.protected_fields
        set protected = false,
            release_reason = ${input.releaseReason},
            released_by = ${input.actorId}::uuid,
            released_at = now()
        where field_key = ${input.fieldKey}
          and protected = true
          and ${input.entity === 'place' ? sql`place_id = ${input.entityId}::uuid` : input.entity === 'destination' ? sql`destination_id = ${input.entityId}::uuid` : sql`experience_id = ${input.entityId}::uuid`}
      `);
      return { fieldKey: input.fieldKey, protected: false };
    });
  }

  async createExperience(input: {
    venuePlaceId: string;
    slug: string;
    nameEn: string;
    nameAr: string;
    offeringPlaceId?: string | null;
  }) {
    const db = this.requireDb();
    return runWithContentWrite(db, async (tx) => {
      // Shared locking protocol with place destination moves: lock linked places
      // in stable id order before inserting the experience row.
      const placeIds = [
        ...new Set(
          [input.venuePlaceId, input.offeringPlaceId].filter(
            (id): id is string => typeof id === 'string' && id.length > 0,
          ),
        ),
      ].sort();
      for (const placeId of placeIds) {
        const locked = await exec<{ id: string }>(
          tx,
          sql`select id from catalog.places where id = ${placeId}::uuid for update`,
        );
        if (!locked[0]) {
          throw AppException.notFound(`Place not found: ${placeId}`);
        }
      }

      // RETURNING in-tx: avoid a post-insert getExperience on another connection
      // (FORCE RLS / uncommitted draft would otherwise yield null).
      const inserted = await exec<ExperienceRow>(
        tx,
        sql`
          insert into catalog.experiences (
            venue_place_id, offering_place_id, slug, name_en, name_ar, lifecycle_status
          ) values (
            ${input.venuePlaceId}::uuid,
            ${input.offeringPlaceId ?? null}::uuid,
            ${input.slug},
            ${input.nameEn},
            ${input.nameAr},
            'draft'
          )
          returning
            id,
            venue_place_id as "venuePlaceId",
            offering_place_id as "offeringPlaceId",
            slug,
            name_en as "nameEn",
            name_ar as "nameAr",
            lifecycle_status as "lifecycleStatus",
            content_revision as "contentRevision",
            created_at as "createdAt",
            updated_at as "updatedAt"
        `,
      );
      const row = inserted[0];
      if (!row?.id) throw AppException.validation('Failed to create experience');
      return row;
    });
  }

  async listExperiencesForVenue(venuePlaceId: string) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        id, venue_place_id as "venuePlaceId", offering_place_id as "offeringPlaceId",
        slug, name_en as "nameEn", name_ar as "nameAr",
        lifecycle_status as "lifecycleStatus",
        content_revision as "contentRevision",
        created_at as "createdAt", updated_at as "updatedAt"
      from catalog.experiences
      where venue_place_id = ${venuePlaceId}::uuid
      order by slug asc
    `);
    return rows as unknown as ExperienceRow[];
  }

  async getExperience(id: string) {
    const db = this.requireDb();
    const rows = await db.execute(sql`
      select
        id, venue_place_id as "venuePlaceId", offering_place_id as "offeringPlaceId",
        slug, name_en as "nameEn", name_ar as "nameAr",
        lifecycle_status as "lifecycleStatus",
        content_revision as "contentRevision",
        created_at as "createdAt", updated_at as "updatedAt"
      from catalog.experiences
      where id = ${id}::uuid
      limit 1
    `);
    return (rows as unknown as ExperienceRow[])[0] ?? null;
  }

  async transitionExperience(input: {
    id: string;
    from: LifecycleStatus;
    to: LifecycleStatus;
    actorId: string;
    rejectionReason?: string;
  }) {
    const db = this.requireDb();
    return db.transaction(async (tx) => {
      const locked = await exec<{ lifecycleStatus: string }>(
        tx,
        sql`
          select lifecycle_status as "lifecycleStatus"
          from catalog.experiences
          where id = ${input.id}::uuid
          for update
        `,
      );
      if (!locked[0]) return null;
      if (locked[0].lifecycleStatus !== input.from) return null;

      // RETURNING in-tx (same pattern as createExperience / transitionPlace).
      const updated = await exec<ExperienceRow>(
        tx,
        sql`
          update catalog.experiences set
            lifecycle_status = ${input.to}::catalog.lifecycle_status,
            verified_by = case when ${input.to} = 'verified' then ${input.actorId}::uuid else verified_by end,
            verified_at = case when ${input.to} = 'verified' then now() else verified_at end,
            approved_by = case when ${input.to} = 'approved' then ${input.actorId}::uuid else approved_by end,
            approved_at = case when ${input.to} = 'approved' then now() else approved_at end,
            rejected_by = case when ${input.to} = 'rejected' then ${input.actorId}::uuid else rejected_by end,
            rejected_at = case when ${input.to} = 'rejected' then now() else rejected_at end,
            rejection_reason = case
              when ${input.to} = 'rejected' then ${input.rejectionReason ?? null}
              else rejection_reason
            end,
            archived_at = case when ${input.to} = 'archived' then now() else archived_at end,
            published_at = case
              when ${input.to} = 'published' then coalesce(published_at, now())
              else published_at
            end
          where id = ${input.id}::uuid
            and lifecycle_status = ${input.from}::catalog.lifecycle_status
          returning
            id,
            venue_place_id as "venuePlaceId",
            offering_place_id as "offeringPlaceId",
            slug,
            name_en as "nameEn",
            name_ar as "nameAr",
            lifecycle_status as "lifecycleStatus",
            content_revision as "contentRevision",
            created_at as "createdAt",
            updated_at as "updatedAt"
        `,
      );
      return updated[0] ?? null;
    });
  }
}

async function runWithContentWrite<T>(
  db: DrizzleClient,
  fn: (tx: ContentWriteTx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await activateContentWriteHelper(tx);
    return fn(tx);
  });
}