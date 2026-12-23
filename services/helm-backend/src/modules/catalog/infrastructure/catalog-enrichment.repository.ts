import { Inject, Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import { DRIZZLE, type DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import { AppException } from '../../../common/errors/app.exception';
import {
  ENRICHMENT_CLAIM_TTL_SECONDS,
  sha256Hex,
} from '../domain/enrichment-contract';
import {
  activateContentWriteHelper,
  lockEntityForContentWrite,
  type ContentWriteTx,
} from './content-write.helper';
import { CatalogProvenanceRepository } from './catalog-provenance.repository';

function rowsOf<T extends Record<string, unknown>>(result: unknown): T[] {
  return result as T[];
}

type SqlExecutor = {
  execute: (query: ReturnType<typeof sql>) => Promise<unknown>;
};

async function exec<T extends Record<string, unknown>>(
  tx: SqlExecutor,
  query: ReturnType<typeof sql>,
): Promise<T[]> {
  return rowsOf<T>(await tx.execute(query));
}

const JOB_FINGERPRINT_INDEX = 'uq_enrichment_jobs_fingerprint';

/** Drizzle wraps the driver error, so the SQLSTATE lives on `cause`. */
export function isJobFingerprintConflict(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 6 && current && typeof current === 'object'; depth += 1) {
    const fields = current as {
      code?: unknown;
      constraint_name?: unknown;
      constraint?: unknown;
      cause?: unknown;
    };
    if (fields.code === '23505') {
      return (fields.constraint_name ?? fields.constraint) === JOB_FINGERPRINT_INDEX;
    }
    current = fields.cause;
  }
  return false;
}

function textArray(values: string[] | undefined | null): SQL {
  const list = values ?? [];
  if (list.length === 0) return sql`'{}'::text[]`;
  return sql`ARRAY[${sql.join(
    list.map((v) => sql`${v}`),
    sql`,`,
  )}]::text[]`;
}

export type EnrichmentJobRow = {
  id: string;
  intakeRowId: string;
  entityType: string;
  entityId: string;
  baseContentRevision: number;
  fingerprint: string;
  contractVersion: string;
  evidenceVersion: string;
  permissionVersion: string;
  status: string;
  attemptCount: number;
  maxAttempts: number;
  claimToken: string | null;
  claimedAt: unknown;
  claimedBy: string | null;
  claimExpiresAt: unknown;
  startedAt: unknown;
  finishedAt: unknown;
  resultSummary: Record<string, unknown>;
  errorCode: string | null;
  errorMessage: string | null;
  outcomeRevisionId: string | null;
  priorRevisionId: string | null;
  excerptIds: string[];
  createdBy: string;
  createdAt: unknown;
};

@Injectable()
export class CatalogEnrichmentRepository {
  constructor(
    @Optional() @Inject(DRIZZLE) private readonly db?: DrizzleClient,
    @Optional()
    @Inject(CatalogProvenanceRepository)
    private readonly provenanceRepo?: CatalogProvenanceRepository,
  ) {}

  private requireDb(): DrizzleClient {
    if (!this.db) {
      throw AppException.validation('Catalog database is not configured (DATABASE_URL)');
    }
    return this.db;
  }

  private requireProvenance(): CatalogProvenanceRepository {
    if (!this.provenanceRepo) {
      throw AppException.validation('Provenance repository is not configured');
    }
    return this.provenanceRepo;
  }

  async getIntakeRow(rowId: string) {
    const db = this.requireDb();
    const rows = await exec<{
      id: string;
      batchId: string;
      decision: string;
      outcome: string | null;
      outcomeEntityType: string | null;
      outcomeEntityId: string | null;
      outcomeRevisionId: string | null;
      externalKey: string;
      inventoryName: string;
      resolved: Record<string, unknown>;
    }>(
      db,
      sql`
        select
          id,
          batch_id as "batchId",
          decision,
          outcome,
          outcome_entity_type as "outcomeEntityType",
          outcome_entity_id as "outcomeEntityId",
          outcome_revision_id as "outcomeRevisionId",
          external_key as "externalKey",
          inventory_name as "inventoryName",
          resolved
        from catalog.import_intake_rows
        where id = ${rowId}::uuid
        limit 1
      `,
    );
    return rows[0] ?? null;
  }

  async getPlaceSnapshot(placeId: string) {
    const db = this.requireDb();
    const rows = await exec<{
      id: string;
      nameEn: string;
      nameAr: string;
      category: string;
      subcategory: string | null;
      shortDescriptionEn: string | null;
      shortDescriptionAr: string | null;
      descriptionEn: string | null;
      descriptionAr: string | null;
      websiteUrl: string | null;
      addressText: string | null;
      contentRevision: number;
      lifecycleStatus: string;
    }>(
      db,
      sql`
        select
          id,
          name_en as "nameEn",
          name_ar as "nameAr",
          category::text as category,
          subcategory,
          short_description_en as "shortDescriptionEn",
          short_description_ar as "shortDescriptionAr",
          description_en as "descriptionEn",
          description_ar as "descriptionAr",
          website_url as "websiteUrl",
          address_text as "addressText",
          content_revision as "contentRevision",
          lifecycle_status::text as "lifecycleStatus"
        from catalog.places
        where id = ${placeId}::uuid
        limit 1
      `,
    );
    return rows[0] ?? null;
  }

  async listProtectedFieldKeys(placeId: string): Promise<string[]> {
    const db = this.requireDb();
    const rows = await exec<{ fieldKey: string }>(
      db,
      sql`
        select field_key as "fieldKey"
        from catalog.protected_fields
        where place_id = ${placeId}::uuid
          and protected = true
      `,
    );
    return rows.map((r) => String(r.fieldKey));
  }

  async createPermission(input: {
    sourceId?: string | null;
    approvalReference: string;
    reviewerId: string;
    validFrom?: Date;
    validUntil?: Date | null;
    retentionUntil: Date;
    attribution?: string | null;
    allowRetrieve: boolean;
    allowRetain: boolean;
    allowModelProcessing: boolean;
    allowTravelerDisplay: boolean;
    notes?: string | null;
  }) {
    const db = this.requireDb();
    const rows = await exec<{
      id: string;
      permissionVersion: number;
    }>(
      db,
      sql`
        insert into catalog.source_permission_records (
          source_id, approval_reference, reviewer_id,
          valid_from, valid_until, retention_until, attribution,
          allow_retrieve, allow_retain, allow_model_processing, allow_traveler_display,
          notes
        ) values (
          ${input.sourceId ?? null}::uuid,
          ${input.approvalReference},
          ${input.reviewerId}::uuid,
          ${(input.validFrom ?? new Date()).toISOString()}::timestamptz,
          ${input.validUntil ? input.validUntil.toISOString() : null}::timestamptz,
          ${input.retentionUntil.toISOString()}::timestamptz,
          ${input.attribution ?? null},
          ${input.allowRetrieve},
          ${input.allowRetain},
          ${input.allowModelProcessing},
          ${input.allowTravelerDisplay},
          ${input.notes ?? null}
        )
        returning id, permission_version as "permissionVersion"
      `,
    );
    const row = rows[0];
    if (!row?.id) throw AppException.validation('Failed to create source permission');
    return row;
  }

  async revokePermission(permissionId: string, actorId: string) {
    const db = this.requireDb();
    const rows = await exec<{ id: string }>(
      db,
      sql`
        update catalog.source_permission_records
        set revoked_at = now(),
            revoked_by = ${actorId}::uuid,
            allow_retrieve = false,
            allow_retain = false,
            allow_model_processing = false,
            allow_traveler_display = false,
            permission_version = permission_version + 1
        where id = ${permissionId}::uuid
          and revoked_at is null
        returning id
      `,
    );
    if (!rows[0]?.id) throw AppException.conflict('Permission already revoked or missing');
    return { id: String(rows[0].id) };
  }

  async getPermission(permissionId: string) {
    const db = this.requireDb();
    const rows = await exec<{
      id: string;
      sourceId: string | null;
      retentionUntil: unknown;
      allowRetain: boolean;
      allowModelProcessing: boolean;
      allowRetrieve: boolean;
      allowTravelerDisplay: boolean;
      revokedAt: unknown;
      validFrom: unknown;
      validUntil: unknown;
      permissionVersion: number;
      approvalReference: string;
    }>(
      db,
      sql`
        select
          id,
          source_id as "sourceId",
          retention_until as "retentionUntil",
          allow_retain as "allowRetain",
          allow_model_processing as "allowModelProcessing",
          allow_retrieve as "allowRetrieve",
          allow_traveler_display as "allowTravelerDisplay",
          revoked_at as "revokedAt",
          valid_from as "validFrom",
          valid_until as "validUntil",
          permission_version as "permissionVersion",
          approval_reference as "approvalReference"
        from catalog.source_permission_records
        where id = ${permissionId}::uuid
        limit 1
      `,
    );
    return rows[0] ?? null;
  }

  async createExcerpt(input: {
    sourceId: string;
    permissionId: string;
    localEvidenceId: string;
    excerptText: string;
    fieldHints: string[];
    retentionUntil: Date;
    createdBy: string;
    entityType?: 'place' | null;
    entityId?: string | null;
  }) {
    const db = this.requireDb();
    const excerptSha256 = sha256Hex(input.excerptText);
    const rows = await exec<{
      id: string;
      excerptSha256: string;
      localEvidenceId: string;
      permissionId: string;
      entityId: string | null;
    }>(
      db,
      sql`
        insert into catalog.enrichment_excerpts (
          source_id, permission_id, local_evidence_id,
          excerpt_text, excerpt_sha256, field_hints,
          retention_until, created_by, entity_type, entity_id
        ) values (
          ${input.sourceId}::uuid,
          ${input.permissionId}::uuid,
          ${input.localEvidenceId},
          ${input.excerptText},
          ${excerptSha256},
          ${textArray(input.fieldHints)},
          ${input.retentionUntil.toISOString()}::timestamptz,
          ${input.createdBy}::uuid,
          ${input.entityType ?? null},
          ${input.entityId ?? null}::uuid
        )
        returning
          id,
          excerpt_sha256 as "excerptSha256",
          local_evidence_id as "localEvidenceId",
          permission_id as "permissionId",
          entity_id as "entityId"
      `,
    );
    const row = rows[0];
    if (!row?.id) throw AppException.validation('Failed to create excerpt');
    return row;
  }

  async listPermissions(limit = 50) {
    const db = this.requireDb();
    return exec<{
      id: string;
      sourceId: string | null;
      approvalReference: string;
      permissionVersion: number;
      allowModelProcessing: boolean;
      allowTravelerDisplay: boolean;
      allowRetain: boolean;
      revokedAt: unknown;
      retentionUntil: unknown;
      attribution: string | null;
    }>(
      db,
      sql`
        select
          id,
          source_id as "sourceId",
          approval_reference as "approvalReference",
          permission_version as "permissionVersion",
          allow_model_processing as "allowModelProcessing",
          allow_traveler_display as "allowTravelerDisplay",
          allow_retain as "allowRetain",
          revoked_at as "revokedAt",
          retention_until as "retentionUntil",
          attribution
        from catalog.source_permission_records
        order by created_at desc
        limit ${Math.min(Math.max(limit, 1), 100)}
      `,
    );
  }

  async listExcerptsForPermission(permissionId: string) {
    const db = this.requireDb();
    return exec<{
      id: string;
      localEvidenceId: string;
      sourceId: string;
      permissionId: string;
      entityId: string | null;
      purgedAt: unknown;
      retentionUntil: unknown;
    }>(
      db,
      sql`
        select
          id,
          local_evidence_id as "localEvidenceId",
          source_id as "sourceId",
          permission_id as "permissionId",
          entity_id as "entityId",
          purged_at as "purgedAt",
          retention_until as "retentionUntil"
        from catalog.enrichment_excerpts
        where permission_id = ${permissionId}::uuid
        order by created_at desc
        limit 50
      `,
    );
  }

  async bindExcerptEntity(excerptId: string, entityId: string) {
    const db = this.requireDb();
    const rows = await exec<{ id: string }>(
      db,
      sql`
        update catalog.enrichment_excerpts
        set entity_type = 'place',
            entity_id = ${entityId}::uuid
        where id = ${excerptId}::uuid
          and (
            entity_id is null
            or entity_id = ${entityId}::uuid
          )
        returning id
      `,
    );
    if (!rows[0]?.id) {
      throw AppException.conflict('Excerpt is bound to a different catalog entity');
    }
  }

  async loadUsableExcerpts(excerptIds: string[]) {
    if (excerptIds.length === 0) return [];
    const db = this.requireDb();
    return exec<{
      id: string;
      sourceId: string;
      permissionId: string;
      localEvidenceId: string;
      excerptText: string | null;
      excerptSha256: string;
      fieldHints: string[];
      retentionUntil: unknown;
      purgedAt: unknown;
      permissionVersion: number;
      allowModelProcessing: boolean;
      allowRetain: boolean;
      revokedAt: unknown;
      validFrom: unknown;
      validUntil: unknown;
      approvalReference: string;
      entityId: string | null;
      allowTravelerDisplay: boolean;
    }>(
      db,
      sql`
        select
          e.id,
          e.source_id as "sourceId",
          e.permission_id as "permissionId",
          e.local_evidence_id as "localEvidenceId",
          e.excerpt_text as "excerptText",
          e.excerpt_sha256 as "excerptSha256",
          e.field_hints as "fieldHints",
          e.retention_until as "retentionUntil",
          e.purged_at as "purgedAt",
          e.entity_id as "entityId",
          p.permission_version as "permissionVersion",
          p.allow_model_processing as "allowModelProcessing",
          p.allow_retain as "allowRetain",
          p.allow_traveler_display as "allowTravelerDisplay",
          p.revoked_at as "revokedAt",
          p.valid_from as "validFrom",
          p.valid_until as "validUntil",
          p.approval_reference as "approvalReference"
        from catalog.enrichment_excerpts e
        join catalog.source_permission_records p on p.id = e.permission_id
        where e.id = any(${textArray(excerptIds)}::uuid[])
      `,
    );
  }

  /** Default-deny usability check for model processing. */
  isPermissionUsableForModel(row: {
    allowModelProcessing: boolean;
    allowRetain: boolean;
    revokedAt: unknown;
    validFrom: unknown;
    validUntil: unknown;
    retentionUntil: unknown;
    purgedAt: unknown;
    excerptText: string | null;
  }): { ok: true } | { ok: false; reason: string } {
    if (row.revokedAt) return { ok: false, reason: 'permission_revoked' };
    if (!row.allowModelProcessing) return { ok: false, reason: 'model_processing_denied' };
    if (!row.allowRetain) return { ok: false, reason: 'retain_denied' };
    if (row.purgedAt || !row.excerptText) return { ok: false, reason: 'excerpt_purged' };
    const now = Date.now();
    const validFrom = row.validFrom ? new Date(String(row.validFrom)).getTime() : 0;
    if (validFrom > now) return { ok: false, reason: 'permission_not_yet_valid' };
    if (row.validUntil && new Date(String(row.validUntil)).getTime() <= now) {
      return { ok: false, reason: 'permission_expired' };
    }
    if (row.retentionUntil && new Date(String(row.retentionUntil)).getTime() <= now) {
      return { ok: false, reason: 'retention_elapsed' };
    }
    return { ok: true };
  }

  async findJobByFingerprint(fingerprint: string) {
    const db = this.requireDb();
    const rows = await exec<EnrichmentJobRow>(
      db,
      sql`
        select
          id, intake_row_id as "intakeRowId", entity_type as "entityType",
          entity_id as "entityId", base_content_revision as "baseContentRevision",
          fingerprint, contract_version as "contractVersion",
          evidence_version as "evidenceVersion", permission_version as "permissionVersion",
          status::text as status, attempt_count as "attemptCount",
          max_attempts as "maxAttempts", claim_token as "claimToken",
          claimed_at as "claimedAt", claimed_by as "claimedBy",
          claim_expires_at as "claimExpiresAt", started_at as "startedAt",
          finished_at as "finishedAt", result_summary as "resultSummary",
          error_code as "errorCode", error_message as "errorMessage",
          outcome_revision_id as "outcomeRevisionId",
          prior_revision_id as "priorRevisionId",
          excerpt_ids as "excerptIds", created_by as "createdBy",
          created_at as "createdAt"
        from catalog.enrichment_jobs
        where fingerprint = ${fingerprint}
        limit 1
      `,
    );
    return rows[0] ?? null;
  }

  /** @deprecated use findJobByFingerprint — kept for callers expecting active-only semantics */
  async findActiveJobByFingerprint(fingerprint: string) {
    const job = await this.findJobByFingerprint(fingerprint);
    if (!job) return null;
    if (['queued', 'running', 'succeeded', 'needs_review'].includes(job.status)) {
      return job;
    }
    return null;
  }

  async insertJob(input: {
    intakeRowId: string;
    entityId: string;
    baseContentRevision: number;
    fingerprint: string;
    contractVersion: string;
    evidenceVersion: string;
    permissionVersion: string;
    priorRevisionId: string | null;
    excerptIds: string[];
    createdBy: string;
    maxAttempts?: number;
  }): Promise<EnrichmentJobRow> {
    const db = this.requireDb();
    try {
      return await db.transaction(async (tx) => {
        const rows = await exec<EnrichmentJobRow>(
          tx,
          sql`
            insert into catalog.enrichment_jobs (
              intake_row_id, entity_type, entity_id, base_content_revision,
              fingerprint, contract_version, evidence_version, permission_version,
              prior_revision_id, excerpt_ids, created_by, max_attempts, status
            ) values (
              ${input.intakeRowId}::uuid,
              'place',
              ${input.entityId}::uuid,
              ${input.baseContentRevision},
              ${input.fingerprint},
              ${input.contractVersion},
              ${input.evidenceVersion},
              ${input.permissionVersion},
              ${input.priorRevisionId}::uuid,
              ${textArray(input.excerptIds)}::uuid[],
              ${input.createdBy}::uuid,
              ${input.maxAttempts ?? 3},
              'queued'
            )
            returning
              id, intake_row_id as "intakeRowId", entity_type as "entityType",
              entity_id as "entityId", base_content_revision as "baseContentRevision",
              fingerprint, contract_version as "contractVersion",
              evidence_version as "evidenceVersion", permission_version as "permissionVersion",
              status::text as status, attempt_count as "attemptCount",
              max_attempts as "maxAttempts", claim_token as "claimToken",
              claimed_at as "claimedAt", claimed_by as "claimedBy",
              claim_expires_at as "claimExpiresAt", started_at as "startedAt",
              finished_at as "finishedAt", result_summary as "resultSummary",
              error_code as "errorCode", error_message as "errorMessage",
              outcome_revision_id as "outcomeRevisionId",
              prior_revision_id as "priorRevisionId",
              excerpt_ids as "excerptIds", created_by as "createdBy",
              created_at as "createdAt"
          `,
        );
        const job = rows[0];
        if (!job?.id) throw AppException.validation('Failed to create enrichment job');

        for (const excerptId of input.excerptIds) {
          const linked = await exec<{ id: string }>(
            tx,
            sql`
              insert into catalog.enrichment_job_excerpts (
                job_id, excerpt_id, local_evidence_id, permission_id, permission_version
              )
              select
                ${job.id}::uuid,
                e.id,
                e.local_evidence_id,
                e.permission_id,
                p.permission_version
              from catalog.enrichment_excerpts e
              join catalog.source_permission_records p on p.id = e.permission_id
              where e.id = ${excerptId}::uuid
                and (
                  e.entity_id is null
                  or e.entity_id = ${input.entityId}::uuid
                )
              returning excerpt_id as id
            `,
          );
          if (!linked[0]?.id) {
            throw AppException.conflict(
              'Excerpt missing or bound to a different catalog entity',
            );
          }
          await tx.execute(sql`
            update catalog.enrichment_excerpts
            set entity_type = 'place',
                entity_id = ${input.entityId}::uuid
            where id = ${excerptId}::uuid
              and (entity_id is null or entity_id = ${input.entityId}::uuid)
          `);
        }
        return job;
      });
    } catch (err) {
      if (isJobFingerprintConflict(err)) {
        const existing = await this.findJobByFingerprint(input.fingerprint);
        if (existing) return existing;
      }
      throw err;
    }
  }

  async getJob(jobId: string): Promise<EnrichmentJobRow | null> {
    const db = this.requireDb();
    const rows = await exec<EnrichmentJobRow>(
      db,
      sql`
        select
          id, intake_row_id as "intakeRowId", entity_type as "entityType",
          entity_id as "entityId", base_content_revision as "baseContentRevision",
          fingerprint, contract_version as "contractVersion",
          evidence_version as "evidenceVersion", permission_version as "permissionVersion",
          status::text as status, attempt_count as "attemptCount",
          max_attempts as "maxAttempts", claim_token as "claimToken",
          claimed_at as "claimedAt", claimed_by as "claimedBy",
          claim_expires_at as "claimExpiresAt", started_at as "startedAt",
          finished_at as "finishedAt", result_summary as "resultSummary",
          error_code as "errorCode", error_message as "errorMessage",
          outcome_revision_id as "outcomeRevisionId",
          prior_revision_id as "priorRevisionId",
          excerpt_ids as "excerptIds", created_by as "createdBy",
          created_at as "createdAt"
        from catalog.enrichment_jobs
        where id = ${jobId}::uuid
        limit 1
      `,
    );
    return rows[0] ?? null;
  }

  /**
   * Claim a job for execution. Expired running claims may be taken over.
   * Returns the claim token fencing this worker.
   */
  async claimJob(
    jobId: string,
    actorId: string,
    ttlSeconds = ENRICHMENT_CLAIM_TTL_SECONDS,
  ): Promise<{ token: string; attemptCount: number } | null> {
    const db = this.requireDb();
    const token = randomUUID();
    const rows = await exec<{ id: string; claimToken: string; attemptCount: number }>(
      db,
      sql`
        update catalog.enrichment_jobs
        set status = 'running',
            claim_token = ${token}::uuid,
            claimed_at = now(),
            claimed_by = ${actorId}::uuid,
            claim_expires_at = now() + (${ttlSeconds}::text || ' seconds')::interval,
            started_at = coalesce(started_at, now()),
            attempt_count = attempt_count + 1,
            error_code = null,
            error_message = null
        where id = ${jobId}::uuid
          and attempt_count < max_attempts
          and (
            status = 'queued'
            or status = 'failed'
            or (
              status = 'running'
              and claim_expires_at is not null
              and claim_expires_at < now()
            )
          )
        returning id, claim_token as "claimToken", attempt_count as "attemptCount"
      `,
    );
    const row = rows[0];
    if (!row?.id) return null;
    return { token: String(row.claimToken ?? token), attemptCount: Number(row.attemptCount) };
  }

  async markJobFailedOwned(input: {
    jobId: string;
    claimToken: string;
    errorCode: string;
    errorMessage: string;
    resultSummary?: Record<string, unknown>;
  }) {
    const db = this.requireDb();
    const rows = await exec<{ id: string; attemptCount: number; maxAttempts: number }>(
      db,
      sql`
        update catalog.enrichment_jobs
        set status = case
              when attempt_count >= max_attempts then 'failed'::catalog.enrichment_job_status
              else 'failed'::catalog.enrichment_job_status
            end,
            error_code = ${input.errorCode},
            error_message = ${input.errorMessage},
            result_summary = coalesce(${JSON.stringify(input.resultSummary ?? {})}::jsonb, result_summary),
            finished_at = now(),
            claim_token = null,
            claimed_at = null,
            claimed_by = null,
            claim_expires_at = null
        where id = ${input.jobId}::uuid
          and claim_token = ${input.claimToken}::uuid
          and status = 'running'
        returning id, attempt_count as "attemptCount", max_attempts as "maxAttempts"
      `,
    );
    return rows[0] ?? null;
  }

  async markNeedsReviewOwned(input: {
    jobId: string;
    claimToken: string;
    resultSummary: Record<string, unknown>;
    errorCode?: string;
    errorMessage?: string;
  }) {
    const db = this.requireDb();
    const rows = await exec<{ id: string }>(
      db,
      sql`
        update catalog.enrichment_jobs
        set status = 'needs_review',
            result_summary = ${JSON.stringify(input.resultSummary)}::jsonb,
            error_code = ${input.errorCode ?? null},
            error_message = ${input.errorMessage ?? null},
            finished_at = now(),
            claim_token = null,
            claimed_at = null,
            claimed_by = null,
            claim_expires_at = null
        where id = ${input.jobId}::uuid
          and claim_token = ${input.claimToken}::uuid
          and status = 'running'
        returning id
      `,
    );
    return rows[0] ?? null;
  }

  /**
   * Atomic finalize: recheck claim, identity, permissions, content_revision;
   * create draft revision + field evidence; mark job succeeded.
   */
  async finalizeSuccessOwned(input: {
    jobId: string;
    claimToken: string;
    entityId: string;
    expectedBaseContentRevision: number;
    intakeRowId: string;
    excerptIds: string[];
    proposedFields: Record<string, unknown>;
    evidenceAttachments: Array<{
      fieldKey: string;
      sourceId: string;
      classification: string;
      extractionMethod: string;
      approvedReference?: string;
      /** Exact job excerpt that supported this field citation. */
      excerptId: string;
      localEvidenceId: string;
      permissionId: string;
      /** Permission version snapped onto enrichment_job_excerpts. */
      permissionVersion: number;
    }>;
    resultSummary: Record<string, unknown>;
    actorId: string;
  }): Promise<{ revisionId: string; job: EnrichmentJobRow }> {
    const db = this.requireDb();
    const provenance = this.requireProvenance();

    return db.transaction(async (tx) => {
      // 1) Fence: claim ownership
      const lockedJob = await exec<{
        id: string;
        intakeRowId: string;
        entityId: string;
        baseContentRevision: number;
        status: string;
        priorRevisionId: string | null;
      }>(
        tx,
        sql`
          select
            id,
            intake_row_id as "intakeRowId",
            entity_id as "entityId",
            base_content_revision as "baseContentRevision",
            status::text as status,
            prior_revision_id as "priorRevisionId"
          from catalog.enrichment_jobs
          where id = ${input.jobId}::uuid
            and claim_token = ${input.claimToken}::uuid
            and status = 'running'
          for update
        `,
      );
      if (!lockedJob[0]?.id) {
        throw AppException.conflict('Enrichment claim is no longer owned by this worker');
      }

      // 2) Recheck row→entity identity
      const row = await exec<{
        outcome: string | null;
        outcomeEntityType: string | null;
        outcomeEntityId: string | null;
      }>(
        tx,
        sql`
          select
            outcome,
            outcome_entity_type as "outcomeEntityType",
            outcome_entity_id as "outcomeEntityId"
          from catalog.import_intake_rows
          where id = ${input.intakeRowId}::uuid
          for share
        `,
      );
      const intake = row[0];
      if (
        !intake ||
        intake.outcomeEntityType !== 'place' ||
        intake.outcomeEntityId !== input.entityId ||
        !['created', 'revision_created', 'matched_unchanged'].includes(String(intake.outcome))
      ) {
        throw AppException.conflict('Intake row identity no longer resolves to this entity');
      }

      // 3) Lock catalog entity first (shared order with approval/publication),
      // then permission rows in stable ID order to avoid deadlocks.
      await activateContentWriteHelper(tx);
      const { contentRevision } = await lockEntityForContentWrite(tx, 'place', input.entityId);
      if (contentRevision !== input.expectedBaseContentRevision) {
        throw AppException.conflict(
          `Place content_revision moved (${contentRevision} != ${input.expectedBaseContentRevision}); refusing stale enrichment`,
        );
      }

      // 4) Lock cited permissions (serialize against revocation), require entity
      // binding, and recheck the exact permission versions snapped on the job.
      const permissionRows = await exec<{
        excerptId: string;
        localEvidenceId: string;
        excerptEntityId: string | null;
        permissionId: string;
        allowModelProcessing: boolean;
        allowRetain: boolean;
        revokedAt: unknown;
        validFrom: unknown;
        validUntil: unknown;
        retentionUntil: unknown;
        purgedAt: unknown;
        excerptText: string | null;
        citedPermissionVersion: number;
        currentPermissionVersion: number;
      }>(
        tx,
        sql`
          select
            e.id as "excerptId",
            e.local_evidence_id as "localEvidenceId",
            e.entity_id as "excerptEntityId",
            je.permission_id as "permissionId",
            p.allow_model_processing as "allowModelProcessing",
            p.allow_retain as "allowRetain",
            p.revoked_at as "revokedAt",
            p.valid_from as "validFrom",
            p.valid_until as "validUntil",
            e.retention_until as "retentionUntil",
            e.purged_at as "purgedAt",
            e.excerpt_text as "excerptText",
            je.permission_version as "citedPermissionVersion",
            p.permission_version as "currentPermissionVersion"
          from catalog.enrichment_job_excerpts je
          join catalog.enrichment_excerpts e on e.id = je.excerpt_id
          join catalog.source_permission_records p on p.id = je.permission_id
          where je.job_id = ${input.jobId}::uuid
          order by p.id asc
          for update of p
        `,
      );
      if (permissionRows.length === 0) {
        throw AppException.conflict('Permission recheck failed before accept: no excerpts');
      }
      const lockedExcerptIds = new Set(permissionRows.map((r) => String(r.excerptId)));
      for (const excerptId of input.excerptIds) {
        if (!lockedExcerptIds.has(excerptId)) {
          throw AppException.conflict(
            'Permission recheck failed before accept: excerpt missing from job snapshot',
          );
        }
      }
      for (const ex of permissionRows) {
        if (!ex.excerptEntityId || String(ex.excerptEntityId) !== input.entityId) {
          throw AppException.conflict(
            'Permission recheck failed before accept: excerpt not bound to target entity',
          );
        }
        if (Number(ex.citedPermissionVersion) !== Number(ex.currentPermissionVersion)) {
          throw AppException.conflict(
            'Permission recheck failed before accept: permission version changed',
          );
        }
        const check = this.isPermissionUsableForModel(ex);
        if (!check.ok) {
          throw AppException.conflict(
            `Permission recheck failed before accept: ${check.reason}`,
          );
        }
      }

      // 5) Create draft revision with provenance idempotency
      const revision = await provenance.createRevision({
        entity: 'place',
        entityId: input.entityId,
        proposedFields: input.proposedFields,
        actorId: input.actorId,
        idempotencyKey: `enrich:${input.jobId}:draft`,
        tx: tx as ContentWriteTx,
      });

      // 6) Attach field evidence + durable excerpt/permission citation links
      // (updates proposed_fields.evidenceIds). Review-context-only excerpts are
      // never attached here.
      const jobExcerptSnapshot = new Map(
        permissionRows.map((r) => [
          String(r.excerptId),
          {
            localEvidenceId: String(r.localEvidenceId),
            permissionId: String(r.permissionId),
            permissionVersion: Number(r.citedPermissionVersion),
          },
        ]),
      );
      for (const att of input.evidenceAttachments) {
        const snap = jobExcerptSnapshot.get(att.excerptId);
        if (!snap) {
          throw AppException.conflict(
            `Field citation excerpt ${att.excerptId} is not on the enrichment job snapshot`,
          );
        }
        if (att.localEvidenceId !== snap.localEvidenceId) {
          throw AppException.conflict(
            'Field citation localEvidenceId does not match job excerpt snapshot',
          );
        }
        if (att.permissionId !== snap.permissionId) {
          throw AppException.conflict(
            'Field citation permission_id does not match job excerpt snapshot',
          );
        }
        if (Number(att.permissionVersion) !== snap.permissionVersion) {
          throw AppException.conflict(
            'Field citation permission_version does not match job excerpt snapshot',
          );
        }

        // Inline attach under same tx/lock — use SQL directly for atomicity
        const inserted = await exec<{ id: string }>(
          tx,
          sql`
            insert into catalog.field_evidence (
              place_id, revision_id, field_key, source_id, approved_reference,
              classification, extraction_method, verified_by
            ) values (
              ${input.entityId}::uuid,
              ${revision.id}::uuid,
              ${att.fieldKey},
              ${att.sourceId}::uuid,
              ${att.approvedReference ?? null},
              ${att.classification}::catalog.field_evidence_classification,
              ${att.extractionMethod},
              ${input.actorId}::uuid
            )
            returning id
          `,
        );
        const evidenceId = String(inserted[0]?.id ?? '');
        if (!evidenceId) {
          throw AppException.conflict('Failed to persist enrichment field evidence');
        }

        await tx.execute(sql`
          insert into catalog.enrichment_field_citations (
            field_evidence_id, job_id, excerpt_id, local_evidence_id,
            permission_id, permission_version
          ) values (
            ${evidenceId}::uuid,
            ${input.jobId}::uuid,
            ${att.excerptId}::uuid,
            ${att.localEvidenceId},
            ${att.permissionId}::uuid,
            ${att.permissionVersion}
          )
        `);

        const current = await exec<{ proposedFields: Record<string, unknown> }>(
          tx,
          sql`
            select proposed_fields as "proposedFields"
            from catalog.entity_revisions
            where id = ${revision.id}::uuid
            for update
          `,
        );
        const proposed = { ...(current[0]?.proposedFields ?? {}) };
        const raw = proposed[att.fieldKey];
        const entry: Record<string, unknown> =
          raw && typeof raw === 'object' && !Array.isArray(raw)
            ? { ...(raw as Record<string, unknown>) }
            : { value: raw };
        const existingIds = Array.isArray(entry.evidenceIds)
          ? (entry.evidenceIds as unknown[]).filter((id): id is string => typeof id === 'string')
          : [];
        entry.evidenceIds = [...existingIds, evidenceId];
        proposed[att.fieldKey] = entry;
        await tx.execute(sql`
          update catalog.entity_revisions
          set proposed_fields = ${JSON.stringify(proposed)}::jsonb
          where id = ${revision.id}::uuid
        `);
      }

      // 7) Finalize job
      const updated = await exec<EnrichmentJobRow>(
        tx,
        sql`
          update catalog.enrichment_jobs
          set status = 'succeeded',
              outcome_revision_id = ${revision.id}::uuid,
              result_summary = ${JSON.stringify(input.resultSummary)}::jsonb,
              finished_at = now(),
              claim_token = null,
              claimed_at = null,
              claimed_by = null,
              claim_expires_at = null,
              error_code = null,
              error_message = null
          where id = ${input.jobId}::uuid
            and claim_token = ${input.claimToken}::uuid
            and status = 'running'
          returning
            id, intake_row_id as "intakeRowId", entity_type as "entityType",
            entity_id as "entityId", base_content_revision as "baseContentRevision",
            fingerprint, contract_version as "contractVersion",
            evidence_version as "evidenceVersion", permission_version as "permissionVersion",
            status::text as status, attempt_count as "attemptCount",
            max_attempts as "maxAttempts", claim_token as "claimToken",
            claimed_at as "claimedAt", claimed_by as "claimedBy",
            claim_expires_at as "claimExpiresAt", started_at as "startedAt",
            finished_at as "finishedAt", result_summary as "resultSummary",
            error_code as "errorCode", error_message as "errorMessage",
            outcome_revision_id as "outcomeRevisionId",
            prior_revision_id as "priorRevisionId",
            excerpt_ids as "excerptIds", created_by as "createdBy",
            created_at as "createdAt"
        `,
      );
      if (!updated[0]?.id) {
        throw AppException.conflict('Failed to finalize enrichment job under claim');
      }
      return { revisionId: String(revision.id), job: updated[0] };
    });
  }

  async purgeExpiredExcerpts(): Promise<number> {
    const db = this.requireDb();
    const rows = await exec<{ id: string }>(
      db,
      sql`
        update catalog.enrichment_excerpts
        set excerpt_text = null,
            purged_at = now()
        where purged_at is null
          and retention_until < now()
        returning id
      `,
    );
    return rows.length;
  }

  async ensureSource(input: {
    sourceType: string;
    name: string;
    url?: string | null;
  }): Promise<string> {
    const db = this.requireDb();
    if (input.url) {
      const existing = await exec<{ id: string }>(
        db,
        sql`
          select id from catalog.sources
          where url = ${input.url}
          limit 1
        `,
      );
      if (existing[0]?.id) return String(existing[0].id);
    }
    const inserted = await exec<{ id: string }>(
      db,
      sql`
        insert into catalog.sources (source_type, name, url, notes)
        values (
          ${input.sourceType}::catalog.source_type,
          ${input.name},
          ${input.url ?? null},
          'enrichment-staff-supplied'
        )
        returning id
      `,
    );
    if (!inserted[0]?.id) throw AppException.validation('Failed to create source');
    return String(inserted[0].id);
  }
}
