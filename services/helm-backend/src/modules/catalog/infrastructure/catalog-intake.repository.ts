import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import {
  DRIZZLE,
  type DrizzleClient,
} from '../../../infrastructure/adapters/drizzle/drizzle.client';
import { AppException } from '../../../common/errors/app.exception';

export type IntakeApplyTx = Parameters<Parameters<DrizzleClient['transaction']>[0]>[0];

type Tx = IntakeApplyTx | {
  execute: (query: unknown) => Promise<unknown>;
};

async function exec<T extends Record<string, unknown>>(
  db: DrizzleClient | Tx,
  query: unknown,
): Promise<T[]> {
  const rows = await db.execute(query as never);
  return rows as unknown as T[];
}

export type IntakeRowInsert = {
  rowNumber: number;
  externalKey: string;
  externalKeyGenerated: boolean;
  inventoryName: string;
  originalInput: Record<string, unknown>;
  decision: string;
  matchPlaceId?: string | null;
  matchDestinationId?: string | null;
  matchCandidates: unknown[];
  reviewIssues: unknown[];
  resolved: Record<string, unknown>;
};

@Injectable()
export class CatalogIntakeRepository {
  constructor(@Optional() @Inject(DRIZZLE) private readonly db?: DrizzleClient | null) {}

  private requireDb(): DrizzleClient {
    if (!this.db) {
      throw new Error('Catalog database is not configured (DATABASE_URL)');
    }
    return this.db;
  }

  async insertImportRun(input: {
    actorUserId: string;
    dryRun: boolean;
    status: string;
    sourceLabel?: string | null;
    summary: Record<string, unknown>;
    errorReport: unknown[];
    intakeFormat?: string | null;
    sourceFilename?: string | null;
    contentSha256?: string | null;
    parentImportRunId?: string | null;
  }) {
    const db = this.requireDb();
    const rows = await exec<{ id: string; createdAt: Date }>(
      db,
      sql`
        insert into catalog.import_runs (
          actor_user_id, dry_run, status, source_label, summary, error_report,
          intake_format, source_filename, content_sha256, parent_import_run_id
        ) values (
          ${input.actorUserId}::uuid,
          ${input.dryRun},
          ${input.status},
          ${input.sourceLabel ?? null},
          ${JSON.stringify(input.summary)}::jsonb,
          ${JSON.stringify(input.errorReport)}::jsonb,
          ${input.intakeFormat ?? null},
          ${input.sourceFilename ?? null},
          ${input.contentSha256 ?? null},
          ${input.parentImportRunId ?? null}::uuid
        )
        returning id, created_at as "createdAt"
      `,
    );
    return rows[0];
  }

  async insertBatch(input: {
    importRunId: string;
    format: 'csv' | 'xlsx';
    sourceFilename?: string | null;
    contentSha256: string;
    originalBytes?: Buffer | null;
    sheetNames: string[];
    boundsSummary: Record<string, unknown>;
  }) {
    const db = this.requireDb();
    const bytes = input.originalBytes ?? null;
    const byteLength = bytes ? bytes.length : 0;
    const rows = await exec<{ id: string }>(
      db,
      sql`
        insert into catalog.import_intake_batches (
          import_run_id, format, source_filename, content_sha256,
          original_bytes, original_byte_length, sheet_names, bounds_summary
        ) values (
          ${input.importRunId}::uuid,
          ${input.format},
          ${input.sourceFilename ?? null},
          ${input.contentSha256},
          ${bytes},
          ${byteLength},
          coalesce(
            (
              select array_agg(x order by ord)
              from jsonb_array_elements_text(${JSON.stringify(input.sheetNames)}::jsonb)
                with ordinality as t(x, ord)
            ),
            '{}'::text[]
          ),
          ${JSON.stringify(input.boundsSummary)}::jsonb
        )
        returning id
      `,
    );
    return rows[0];
  }

  async insertRows(batchId: string, rows: IntakeRowInsert[], tx?: Tx) {
    const db = tx ?? this.requireDb();
    for (const row of rows) {
      await db.execute(sql`
        insert into catalog.import_intake_rows (
          batch_id, row_number, external_key, external_key_generated,
          inventory_name, original_input, decision,
          match_place_id, match_destination_id, match_candidates,
          review_issues, resolved
        ) values (
          ${batchId}::uuid,
          ${row.rowNumber},
          ${row.externalKey},
          ${row.externalKeyGenerated},
          ${row.inventoryName},
          ${JSON.stringify(row.originalInput)}::jsonb,
          ${row.decision},
          ${row.matchPlaceId ?? null}::uuid,
          ${row.matchDestinationId ?? null}::uuid,
          ${JSON.stringify(row.matchCandidates)}::jsonb,
          ${JSON.stringify(row.reviewIssues)}::jsonb,
          ${JSON.stringify(row.resolved)}::jsonb
        )
      `);
    }
  }

  /** Persist dry-run run + batch + rows in one transaction (no partial history). */
  async persistDryRunAtomic(input: {
    actorUserId: string;
    status: string;
    sourceLabel?: string | null;
    summary: Record<string, unknown>;
    errorReport: unknown[];
    intakeFormat: 'csv' | 'xlsx';
    sourceFilename?: string | null;
    contentSha256: string;
    originalBytes?: Buffer | null;
    sheetNames: string[];
    boundsSummary: Record<string, unknown>;
    rows: IntakeRowInsert[];
  }): Promise<{ importRunId: string; batchId: string }> {
    const db = this.requireDb();
    return db.transaction(async (tx) => {
      const runRows = await exec<{ id: string }>(
        tx,
        sql`
          insert into catalog.import_runs (
            actor_user_id, dry_run, status, source_label, summary, error_report,
            intake_format, source_filename, content_sha256
          ) values (
            ${input.actorUserId}::uuid,
            true,
            ${input.status},
            ${input.sourceLabel ?? null},
            ${JSON.stringify(input.summary)}::jsonb,
            ${JSON.stringify(input.errorReport)}::jsonb,
            ${input.intakeFormat},
            ${input.sourceFilename ?? null},
            ${input.contentSha256}
          )
          returning id
        `,
      );
      const importRunId = String(runRows[0]?.id);
      if (!importRunId) throw new Error('Failed to insert import run');

      const bytes = input.originalBytes ?? null;
      const byteLength = bytes ? bytes.length : 0;
      const batchRows = await exec<{ id: string }>(
        tx,
        sql`
          insert into catalog.import_intake_batches (
            import_run_id, format, source_filename, content_sha256,
            original_bytes, original_byte_length, sheet_names, bounds_summary
          ) values (
            ${importRunId}::uuid,
            ${input.intakeFormat},
            ${input.sourceFilename ?? null},
            ${input.contentSha256},
            ${bytes},
            ${byteLength},
            coalesce(
              (
                select array_agg(x order by ord)
                from jsonb_array_elements_text(${JSON.stringify(input.sheetNames)}::jsonb)
                  with ordinality as t(x, ord)
              ),
              '{}'::text[]
            ),
            ${JSON.stringify(input.boundsSummary)}::jsonb
          )
          returning id
        `,
      );
      const batchId = String(batchRows[0]?.id);
      if (!batchId) throw new Error('Failed to insert intake batch');
      await this.insertRows(batchId, input.rows, tx);
      return { importRunId, batchId };
    });
  }

  async getBatchById(batchId: string) {
    const db = this.requireDb();
    const rows = await exec<Record<string, unknown>>(
      db,
      sql`
        select
          b.id,
          b.import_run_id as "importRunId",
          b.format,
          b.source_filename as "sourceFilename",
          b.content_sha256 as "contentSha256",
          b.original_byte_length as "originalByteLength",
          b.sheet_names as "sheetNames",
          b.bounds_summary as "boundsSummary",
          b.apply_claimed_at as "applyClaimedAt",
          b.apply_claimed_by as "applyClaimedBy",
          b.apply_completed_at as "applyCompletedAt",
          b.apply_import_run_id as "applyImportRunId",
          b.created_at as "createdAt",
          r.dry_run as "dryRun",
          r.status as "runStatus",
          r.actor_user_id as "actorUserId",
          r.summary as "runSummary"
        from catalog.import_intake_batches b
        join catalog.import_runs r on r.id = b.import_run_id
        where b.id = ${batchId}::uuid
        limit 1
      `,
    );
    return rows[0] ?? null;
  }

  async getBatchByImportRunId(importRunId: string) {
    const db = this.requireDb();
    const rows = await exec<Record<string, unknown>>(
      db,
      sql`
        select id from catalog.import_intake_batches
        where import_run_id = ${importRunId}::uuid
        limit 1
      `,
    );
    return rows[0] ?? null;
  }

  async listRows(batchId: string) {
    const db = this.requireDb();
    return exec<Record<string, unknown>>(
      db,
      sql`
        select
          id,
          row_number as "rowNumber",
          external_key as "externalKey",
          external_key_generated as "externalKeyGenerated",
          inventory_name as "inventoryName",
          original_input as "originalInput",
          decision,
          match_place_id as "matchPlaceId",
          match_destination_id as "matchDestinationId",
          match_candidates as "matchCandidates",
          review_issues as "reviewIssues",
          resolved,
          staff_action as "staffAction",
          staff_resolution as "staffResolution",
          outcome,
          outcome_entity_type as "outcomeEntityType",
          outcome_entity_id as "outcomeEntityId",
          outcome_revision_id as "outcomeRevisionId",
          outcome_error as "outcomeError",
          outcome_at as "outcomeAt"
        from catalog.import_intake_rows
        where batch_id = ${batchId}::uuid
        order by row_number asc
      `,
    );
  }

  /**
   * Claim batch for apply. Recovers abandoned claims older than staleMinutes.
   * Returns an ownership token required for subsequent mutations.
   */
  async claimBatchForApply(
    batchId: string,
    actorUserId: string,
    staleMinutes = 5,
  ): Promise<{ token: string } | null> {
    const db = this.requireDb();
    const token = randomUUID();
    const rows = await exec<{ id: string; applyClaimToken: string }>(
      db,
      sql`
        update catalog.import_intake_batches
        set apply_claimed_at = now(),
            apply_claimed_by = ${actorUserId}::uuid,
            apply_claim_token = ${token}::uuid
        where id = ${batchId}::uuid
          and apply_completed_at is null
          and (
            apply_claimed_at is null
            or apply_claimed_at < now() - (${staleMinutes}::text || ' minutes')::interval
          )
        returning id, apply_claim_token as "applyClaimToken"
      `,
    );
    const claimed = rows[0];
    if (!claimed?.id) return null;
    return { token: String(claimed.applyClaimToken ?? token) };
  }

  /**
   * Lock the active claim, then run work in the same transaction.
   * Catalog writes and row outcome updates must happen inside `work`.
   */
  async withOwnedClaim<T>(
    batchId: string,
    claimToken: string,
    work: (tx: IntakeApplyTx) => Promise<T>,
  ): Promise<T> {
    const db = this.requireDb();
    return db.transaction(async (tx) => {
      const locked = await exec<{ id: string }>(
        tx,
        sql`
          select id
          from catalog.import_intake_batches
          where id = ${batchId}::uuid
            and apply_claim_token = ${claimToken}::uuid
            and apply_completed_at is null
          for update
        `,
      );
      if (!locked[0]?.id) {
        throw AppException.conflict('Apply claim is no longer owned by this request');
      }
      return work(tx);
    });
  }

  async completeBatchApply(
    batchId: string,
    applyImportRunId: string,
    claimToken: string,
    tx?: Tx,
  ) {
    const db = tx ?? this.requireDb();
    const rows = await exec<{ id: string }>(
      db,
      sql`
        update catalog.import_intake_batches
        set apply_completed_at = now(),
            apply_import_run_id = ${applyImportRunId}::uuid,
            apply_claimed_at = null,
            apply_claimed_by = null,
            apply_claim_token = null
        where id = ${batchId}::uuid
          and apply_claim_token = ${claimToken}::uuid
        returning id
      `,
    );
    if (!rows[0]?.id) {
      throw AppException.conflict('Apply claim is no longer owned by this request');
    }
  }

  async finalizePartialApply(
    batchId: string,
    applyImportRunId: string,
    claimToken: string,
    tx?: Tx,
  ) {
    const db = tx ?? this.requireDb();
    const rows = await exec<{ id: string }>(
      db,
      sql`
        update catalog.import_intake_batches
        set apply_import_run_id = ${applyImportRunId}::uuid,
            apply_claimed_at = null,
            apply_claimed_by = null,
            apply_claim_token = null
        where id = ${batchId}::uuid
          and apply_completed_at is null
          and apply_claim_token = ${claimToken}::uuid
        returning id
      `,
    );
    if (!rows[0]?.id) {
      throw AppException.conflict('Apply claim is no longer owned by this request');
    }
  }

  /**
   * Verify claim ownership, write the apply import_run history, then finalize
   * or complete the batch — all in one transaction.
   */
  async finalizeApplyHistoryOwned(input: {
    batchId: string;
    claimToken: string;
    complete: boolean;
    actorUserId: string;
    status: string;
    sourceLabel?: string | null;
    summary: Record<string, unknown>;
    errorReport: unknown[];
    intakeFormat?: string | null;
    sourceFilename?: string | null;
    contentSha256?: string | null;
    parentImportRunId?: string | null;
  }): Promise<{ applyRunId: string }> {
    return this.withOwnedClaim(input.batchId, input.claimToken, async (tx) => {
      const runRows = await exec<{ id: string }>(
        tx,
        sql`
          insert into catalog.import_runs (
            actor_user_id, dry_run, status, source_label, summary, error_report,
            intake_format, source_filename, content_sha256, parent_import_run_id
          ) values (
            ${input.actorUserId}::uuid,
            false,
            ${input.status},
            ${input.sourceLabel ?? null},
            ${JSON.stringify(input.summary)}::jsonb,
            ${JSON.stringify(input.errorReport)}::jsonb,
            ${input.intakeFormat ?? null},
            ${input.sourceFilename ?? null},
            ${input.contentSha256 ?? null},
            ${input.parentImportRunId ?? null}::uuid
          )
          returning id
        `,
      );
      const applyRunId = String(runRows[0]?.id ?? '');
      if (!applyRunId) {
        throw AppException.validation('Failed to record intake apply run');
      }
      if (input.complete) {
        await this.completeBatchApply(input.batchId, applyRunId, input.claimToken, tx);
      } else {
        await this.finalizePartialApply(input.batchId, applyRunId, input.claimToken, tx);
      }
      return { applyRunId };
    });
  }

  /** Clear completion marker so blocked/failed rows can be retried. */
  async reopenBatchForRetry(batchId: string) {
    const db = this.requireDb();
    await db.execute(sql`
      update catalog.import_intake_batches
      set apply_completed_at = null,
          apply_claimed_at = null,
          apply_claimed_by = null,
          apply_claim_token = null
      where id = ${batchId}::uuid
        and apply_completed_at is not null
        and exists (
          select 1
          from catalog.import_intake_rows r
          where r.batch_id = ${batchId}::uuid
            and (
              r.outcome is null
              or r.outcome in ('failed', 'blocked')
            )
        )
    `);
  }

  /** Release claim only when the caller still owns the token. */
  async releaseBatchClaim(batchId: string, claimToken: string): Promise<boolean> {
    const db = this.requireDb();
    const rows = await exec<{ id: string }>(
      db,
      sql`
        update catalog.import_intake_batches
        set apply_claimed_at = null,
            apply_claimed_by = null,
            apply_claim_token = null
        where id = ${batchId}::uuid
          and apply_completed_at is null
          and apply_claim_token = ${claimToken}::uuid
        returning id
      `,
    );
    return Boolean(rows[0]?.id);
  }

  async findRevisionByIdempotencyKey(idempotencyKey: string) {
    const db = this.requireDb();
    const rows = await exec<{
      id: string;
      proposedFields: Record<string, unknown>;
      status: string;
    }>(
      db,
      sql`
        select
          id,
          proposed_fields as "proposedFields",
          status::text as status
        from catalog.entity_revisions
        where idempotency_key = ${idempotencyKey}
        limit 1
      `,
    );
    return rows[0] ?? null;
  }

  async updateRowStaffResolution(
    rowId: string,
    batchId: string,
    claimToken: string,
    input: {
      staffAction: string;
      staffResolution: Record<string, unknown>;
    },
    tx?: Tx,
  ) {
    const db = tx ?? this.requireDb();
    const rows = await exec<{ id: string }>(
      db,
      sql`
        update catalog.import_intake_rows r
        set staff_action = ${input.staffAction},
            staff_resolution = ${JSON.stringify(input.staffResolution)}::jsonb
        from catalog.import_intake_batches b
        where r.id = ${rowId}::uuid
          and r.batch_id = b.id
          and b.id = ${batchId}::uuid
          and b.apply_claim_token = ${claimToken}::uuid
          and b.apply_completed_at is null
        returning r.id
      `,
    );
    if (!rows[0]?.id) {
      throw AppException.conflict('Apply claim is no longer owned by this request');
    }
  }

  async updateRowOutcome(
    rowId: string,
    batchId: string,
    claimToken: string,
    input: {
      outcome: string;
      outcomeEntityType?: string | null;
      outcomeEntityId?: string | null;
      outcomeRevisionId?: string | null;
      outcomeError?: string | null;
    },
    tx?: Tx,
  ) {
    const db = tx ?? this.requireDb();
    const rows = await exec<{ id: string }>(
      db,
      sql`
        update catalog.import_intake_rows r
        set outcome = ${input.outcome},
            outcome_entity_type = ${input.outcomeEntityType ?? null},
            outcome_entity_id = ${input.outcomeEntityId ?? null}::uuid,
            outcome_revision_id = ${input.outcomeRevisionId ?? null}::uuid,
            outcome_error = ${input.outcomeError ?? null},
            outcome_at = now()
        from catalog.import_intake_batches b
        where r.id = ${rowId}::uuid
          and r.batch_id = b.id
          and b.id = ${batchId}::uuid
          and b.apply_claim_token = ${claimToken}::uuid
          and b.apply_completed_at is null
        returning r.id
      `,
    );
    if (!rows[0]?.id) {
      throw AppException.conflict('Apply claim is no longer owned by this request');
    }
  }

  async findCountryByCodeOrName(raw: string) {
    const db = this.requireDb();
    const trimmed = raw.trim();
    if (!trimmed) return [] as { code: string; nameEn: string }[];
    if (/^[A-Za-z]{2}$/.test(trimmed)) {
      return exec<{ code: string; nameEn: string }>(
        db,
        sql`
          select code, name_en as "nameEn"
          from geo.countries
          where upper(code) = ${trimmed.toUpperCase()}
            and is_active
          limit 5
        `,
      );
    }
    return exec<{ code: string; nameEn: string }>(
      db,
      sql`
        select code, name_en as "nameEn"
        from geo.countries
        where is_active
          and (
            lower(name_en) = ${trimmed.toLowerCase()}
            or lower(coalesce(name_ar, '')) = ${trimmed.toLowerCase()}
          )
        limit 5
      `,
    );
  }

  async findCitiesAndDestinations(input: {
    countryCode: string;
    cityOrDestination: string;
  }) {
    const db = this.requireDb();
    const q = input.cityOrDestination.trim();
    const cities = await exec<{
      id: string;
      slug: string;
      nameEn: string;
    }>(
      db,
      sql`
        select id, slug, name_en as "nameEn"
        from geo.cities
        where country_code = ${input.countryCode}
          and is_active
          and (
            lower(slug) = ${q.toLowerCase()}
            or lower(name_en) = ${q.toLowerCase()}
            or lower(coalesce(name_ar, '')) = ${q.toLowerCase()}
          )
        limit 10
      `,
    );
    const destinations = await exec<{
      id: string;
      slug: string;
      nameEn: string;
      externalKey: string | null;
    }>(
      db,
      sql`
        select
          id,
          slug,
          name_en as "nameEn",
          external_key as "externalKey"
        from catalog.destinations
        where country_code = ${input.countryCode}
          and (
            lower(slug) = ${q.toLowerCase()}
            or lower(name_en) = ${q.toLowerCase()}
            or lower(name_ar) = ${q.toLowerCase()}
          )
        limit 10
      `,
    );
    return { cities, destinations };
  }

  async findPlaceByExternalKey(externalKey: string) {
    const db = this.requireDb();
    const rows = await exec<{
      id: string;
      nameEn: string;
      destinationId: string;
      externalKey: string;
    }>(
      db,
      sql`
        select
          id,
          name_en as "nameEn",
          destination_id as "destinationId",
          external_key as "externalKey"
        from catalog.places
        where external_key = ${externalKey}
        limit 1
      `,
    );
    return rows[0] ?? null;
  }

  async findDestinationByExternalKey(externalKey: string) {
    const db = this.requireDb();
    const rows = await exec<{
      id: string;
      slug: string;
      nameEn: string;
      externalKey: string;
    }>(
      db,
      sql`
        select
          id,
          slug,
          name_en as "nameEn",
          external_key as "externalKey"
        from catalog.destinations
        where external_key = ${externalKey}
        limit 1
      `,
    );
    return rows[0] ?? null;
  }

  async findApprovedIdentityMapping(mappingKey: string) {
    const db = this.requireDb();
    const rows = await exec<{
      placeId: string | null;
      destinationId: string | null;
    }>(
      db,
      sql`
        select
          place_id as "placeId",
          destination_id as "destinationId"
        from catalog.intake_identity_mappings
        where mapping_key = ${mappingKey}
          and approved = true
        limit 1
      `,
    );
    return rows[0] ?? null;
  }

  async suggestPlaceMatches(input: {
    countryCode: string;
    destinationId?: string | null;
    normalizedName: string;
    limit?: number;
  }) {
    const db = this.requireDb();
    const limit = input.limit ?? 5;
    return exec<{
      id: string;
      nameEn: string;
      slug: string;
      externalKey: string | null;
      destinationId: string;
    }>(
      db,
      sql`
        select
          p.id,
          p.name_en as "nameEn",
          p.slug,
          p.external_key as "externalKey",
          p.destination_id as "destinationId"
        from catalog.places p
        join catalog.destinations d on d.id = p.destination_id
        where d.country_code = ${input.countryCode}
          and (
            ${input.destinationId ?? null}::uuid is null
            or p.destination_id = ${input.destinationId ?? null}::uuid
          )
          and (
            lower(p.name_en) = ${input.normalizedName}
            or lower(p.name_ar) = ${input.normalizedName}
            or lower(p.slug) = ${input.normalizedName.replace(/\s+/g, '-')}
          )
        order by p.updated_at desc
        limit ${limit}
      `,
    );
  }

  async currencyExists(code: string): Promise<boolean> {
    const db = this.requireDb();
    const rows = await exec<{ code: string }>(
      db,
      sql`
        select code from pricing.currencies
        where code = ${code.toUpperCase()}
          and is_active
        limit 1
      `,
    );
    return Boolean(rows[0]);
  }
}
