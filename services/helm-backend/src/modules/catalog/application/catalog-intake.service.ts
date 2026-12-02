import { Inject, Injectable, Optional } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { DRIZZLE, type DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';
import { AuditService } from '../../audit/audit.service';
import {
  INTAKE_MAX_FILENAME_CHARS,
  INTAKE_MAX_UPLOAD_BYTES,
  INTAKE_MAX_URLS_PER_ROW,
} from '../domain/intake-bounds';
import { parseInventoryCsv, parseSourcesCsv } from '../domain/intake-csv';
import { generateIntakeExternalKey, sha256Hex } from '../domain/intake-keys';
import {
  isHttpUrl,
  normalizeMatchText,
  parseDecimalAmount,
  parsePipeUrls,
  pickInventoryField,
  pickSourceField,
  slugifyInventoryName,
  type IntakeReviewIssue,
  type RawInventoryRow,
  type RawSourceRow,
} from '../domain/intake-normalize';
import {
  defaultSubcategory,
  resolvePlaceCategory,
  resolveSourceType,
} from '../domain/intake-taxonomy';
import { buildIntakeXlsxTemplate, parseWorkbookBuffer } from '../domain/intake-xlsx';
import { resolveImportRunStatus } from '../domain/import-run-status';
import { CatalogImportWriter } from '../infrastructure/catalog-import.writer';
import {
  CatalogIntakeRepository,
  type IntakeRowInsert,
} from '../infrastructure/catalog-intake.repository';
import { CatalogProvenanceRepository } from '../infrastructure/catalog-provenance.repository';

export type IntakeRowResolution = {
  rowNumber: number;
  action: 'create' | 'skip' | 'leave_matched' | 'propose_revision';
  nameAr?: string;
  category?: string;
  destinationSlug?: string;
  matchPlaceId?: string;
  proposedFields?: Record<string, unknown>;
};

type EvaluatedRow = IntakeRowInsert & {
  sourcesForImport: Array<{
    sourceType:
      | 'official_website'
      | 'hotel_website'
      | 'booking_platform'
      | 'maps_listing'
      | 'manual_research'
      | 'direct_confirmation'
      | 'partner_feed'
      | 'other';
    name: string;
    url?: string;
    notes?: string;
  }>;
};

@Injectable()
export class CatalogIntakeService {
  /**
   * Test-only hook: fires immediately before a claim-locked catalog create
   * or provenance proposal (after decisioning, before the owned transaction).
   */
  beforeClaimLockedCatalogWrite?: (ctx: {
    batchId: string;
    rowId: string;
    claimToken: string;
  }) => Promise<void>;

  constructor(
    @Inject(CatalogIntakeRepository) private readonly intakeRepo: CatalogIntakeRepository,
    @Inject(CatalogProvenanceRepository)
    private readonly provenanceRepo: CatalogProvenanceRepository,
    @Inject(AuditService) private readonly audit: AuditService,
    @Optional() @Inject(DRIZZLE) private readonly db?: DrizzleClient | null,
  ) {}

  private importWriter(): CatalogImportWriter {
    if (!this.db) {
      throw AppException.validation('Catalog database is not configured (DATABASE_URL)');
    }
    return new CatalogImportWriter(this.db);
  }

  getCsvTemplate(): { filename: string; contentType: string; body: Buffer } {
    const csv = [
      'inventory_name,country,city_or_destination,inventory_type,category,official_url,booking_url,airbnb_url,klook_url,getyourguide_url,google_maps_url,additional_source_urls,admin_notes,recommendation_priority,reference_price,currency,external_key',
      '"Sample Patong Beach Hotel",TH,Phuket,accommodation,accommodation,https://example.com/hotel,,,,,,,"Synthetic template row — replace before apply",3,2500.00,THB,intake:phuket:sample-patong-hotel',
      '',
      '# Optional companion Sources CSV (separate file):',
      '# external_key,source_url,source_type,permission_reference,notes',
      '# intake:phuket:sample-patong-hotel,https://example.com/hotel,official_website,staff-authorized-template,Identity reference only',
    ].join('\n');
    return {
      filename: 'helm-catalog-intake-inventory.example.csv',
      contentType: 'text/csv; charset=utf-8',
      body: Buffer.from(`\uFEFF${csv}`, 'utf8'),
    };
  }

  async getXlsxTemplate(): Promise<{ filename: string; contentType: string; body: Buffer }> {
    const body = await buildIntakeXlsxTemplate();
    return {
      filename: 'helm-catalog-intake-template.xlsx',
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      body,
    };
  }

  async dryRun(
    actor: AuthPrincipal,
    input: {
      file: { buffer: Buffer; mimetype?: string; originalname?: string };
      sourcesFile?: { buffer: Buffer; mimetype?: string; originalname?: string } | null;
      sourceLabel?: string;
    },
  ) {
    this.assertStaff(actor);
    const parsed = await this.parseUpload(input.file, input.sourcesFile ?? null);
    const evaluated = await this.evaluateRows(parsed.inventory, parsed.sources, parsed.contentSha256);

    const decisionCounts = {
      readyToCreate: 0,
      matched: 0,
      skipped: 0,
      conflicting: 0,
      requiresReview: 0,
    };
    for (const row of evaluated) {
      if (row.decision === 'ready_to_create') decisionCounts.readyToCreate += 1;
      else if (row.decision === 'matched') decisionCounts.matched += 1;
      else if (row.decision === 'skipped') decisionCounts.skipped += 1;
      else if (row.decision === 'conflicting') decisionCounts.conflicting += 1;
      else decisionCounts.requiresReview += 1;
    }

    const errors = [
      ...parsed.headerIssues.map((i) => ({ path: i.field ?? 'headers', message: i.message })),
      ...evaluated
        .filter((r) => r.decision === 'conflicting')
        .map((r) => ({
          path: `inventory.row.${r.rowNumber}`,
          message: (r.reviewIssues as IntakeReviewIssue[])
            .map((i) => i.message)
            .join('; '),
        })),
    ];

    const status = resolveImportRunStatus({
      dryRun: true,
      errorCount: errors.length + decisionCounts.requiresReview,
      created: 0,
      updated: 0,
    });

    const summary = {
      kind: 'spreadsheet_intake',
      format: parsed.format,
      rowsInPayload: evaluated.length,
      sourceRowsInPayload: parsed.sources.length,
      decisionCounts,
      headerIssueCount: parsed.headerIssues.length,
      sheetNames: parsed.sheetNames,
      bounds: parsed.bounds,
    };

    const persisted = await this.intakeRepo.persistDryRunAtomic({
      actorUserId: actor.userId,
      status,
      sourceLabel: input.sourceLabel ?? input.file.originalname ?? 'spreadsheet-intake',
      summary,
      errorReport: errors,
      intakeFormat: parsed.format,
      sourceFilename: (input.file.originalname ?? '').slice(0, INTAKE_MAX_FILENAME_CHARS),
      contentSha256: parsed.contentSha256,
      originalBytes: parsed.originalBytes,
      sheetNames: parsed.sheetNames,
      boundsSummary: parsed.bounds,
      rows: evaluated.map(({ sourcesForImport: _s, ...row }) => row),
    });

    await this.audit.record({
      actorUserId: actor.userId,
      action: 'catalog.intake.dry_run',
      entityType: 'import_run',
      entityId: persisted.importRunId,
      after: { batchId: persisted.batchId, ...summary, status },
    });

    return {
      dryRun: true as const,
      importRunId: persisted.importRunId,
      batchId: persisted.batchId,
      status,
      ...summary,
      rows: evaluated.map((row) => ({
        rowNumber: row.rowNumber,
        inventoryName: row.inventoryName,
        externalKey: row.externalKey,
        externalKeyGenerated: row.externalKeyGenerated,
        decision: row.decision,
        matchPlaceId: row.matchPlaceId ?? null,
        matchDestinationId: row.matchDestinationId ?? null,
        matchCandidates: row.matchCandidates,
        reviewIssues: row.reviewIssues,
        resolved: row.resolved,
        originalInput: row.originalInput,
      })),
      errors,
    };
  }

  async getBatch(actor: AuthPrincipal, batchId: string) {
    this.assertStaff(actor);
    const batch = await this.intakeRepo.getBatchById(batchId);
    if (!batch) throw AppException.notFound('Intake batch not found');
    const rows = await this.intakeRepo.listRows(batchId);
    return {
      batch: {
        id: String(batch.id),
        importRunId: String(batch.importRunId),
        format: String(batch.format),
        sourceFilename: batch.sourceFilename == null ? null : String(batch.sourceFilename),
        contentSha256: String(batch.contentSha256),
        originalByteLength: Number(batch.originalByteLength ?? 0),
        sheetNames: Array.isArray(batch.sheetNames) ? batch.sheetNames : [],
        boundsSummary: batch.boundsSummary ?? {},
        dryRun: Boolean(batch.dryRun),
        runStatus: String(batch.runStatus),
        applyClaimedAt: batch.applyClaimedAt
          ? new Date(batch.applyClaimedAt as Date).toISOString()
          : null,
        applyCompletedAt: batch.applyCompletedAt
          ? new Date(batch.applyCompletedAt as Date).toISOString()
          : null,
        createdAt:
          batch.createdAt instanceof Date
            ? batch.createdAt.toISOString()
            : String(batch.createdAt),
      },
      rows: rows.map((row) => this.mapRow(row)),
    };
  }

  async apply(
    actor: AuthPrincipal,
    batchId: string,
    input: { rowResolutions?: IntakeRowResolution[]; sourceLabel?: string },
  ) {
    this.assertAdmin(actor);
    const batch = await this.intakeRepo.getBatchById(batchId);
    if (!batch) throw AppException.notFound('Intake batch not found');

    const existingRows = await this.intakeRepo.listRows(batchId);
    const retryableLeft = existingRows.some((r) => {
      const o = r.outcome == null ? null : String(r.outcome);
      return o == null || o === 'failed' || o === 'blocked';
    });

    // Fully successful batch: replay the actual apply run.
    if (batch.applyCompletedAt && !retryableLeft) {
      const applyRunId = batch.applyImportRunId
        ? String(batch.applyImportRunId)
        : String(batch.importRunId);
      return this.buildApplyResponse(batchId, applyRunId, existingRows, true, {
        parentImportRunId: String(batch.importRunId),
      });
    }

    // Legacy / interrupted finalization: reopen so failed/blocked rows stay retryable.
    if (batch.applyCompletedAt && retryableLeft) {
      await this.intakeRepo.reopenBatchForRetry(batchId);
    }

    const claimed = await this.intakeRepo.claimBatchForApply(batchId, actor.userId);
    if (!claimed) {
      throw AppException.conflict(
        'Intake batch apply already in progress or completed by another request',
      );
    }
    const claimToken = claimed.token;

    try {
      const rows = await this.intakeRepo.listRows(batchId);
      const resolutionByRow = new Map(
        (input.rowResolutions ?? []).map((r) => [r.rowNumber, r]),
      );
      const writer = this.importWriter();

      const recordOwned = async (
        rowId: string,
        staff: { staffAction: string; staffResolution: Record<string, unknown> } | null,
        outcome: {
          outcome: string;
          outcomeEntityType?: string | null;
          outcomeEntityId?: string | null;
          outcomeRevisionId?: string | null;
          outcomeError?: string | null;
        },
      ) => {
        await this.intakeRepo.withOwnedClaim(batchId, claimToken, async (tx) => {
          if (staff) {
            await this.intakeRepo.updateRowStaffResolution(
              rowId,
              batchId,
              claimToken,
              staff,
              tx,
            );
          }
          await this.intakeRepo.updateRowOutcome(rowId, batchId, claimToken, outcome, tx);
        });
      };

      for (const row of rows) {
        const rowId = String(row.id);
        const rowNumber = Number(row.rowNumber);
        const existingOutcome = row.outcome == null ? null : String(row.outcome);
        if (
          existingOutcome === 'created' ||
          existingOutcome === 'matched_unchanged' ||
          existingOutcome === 'skipped' ||
          existingOutcome === 'revision_created'
        ) {
          continue;
        }

        const resolution = resolutionByRow.get(rowNumber);
        const decision = String(row.decision);
        const resolved = (row.resolved ?? {}) as Record<string, unknown>;
        const externalKey = String(row.externalKey);
        const inventoryName = String(row.inventoryName);
        const priorRevisionId =
          row.outcomeRevisionId == null ? null : String(row.outcomeRevisionId);
        const revisionIdempotencyKey = `intake:${rowId}:propose_revision`;

        try {
          const byKey = await this.intakeRepo.findPlaceByExternalKey(externalKey);
          const mapping = await this.intakeRepo.findApprovedIdentityMapping(externalKey);
          const action = resolution?.action;

          if (action === 'skip' || (!action && decision === 'skipped')) {
            await recordOwned(
              rowId,
              { staffAction: 'skip', staffResolution: resolution ?? {} },
              { outcome: 'skipped' },
            );
            continue;
          }

          // Conflicts before match/create — staff must resolve explicitly.
          // (`skip` already returned above.)
          if (
            decision === 'conflicting' &&
            action !== 'leave_matched' &&
            action !== 'propose_revision'
          ) {
            await recordOwned(rowId, null, {
              outcome: 'blocked',
              outcomeError:
                'Conflicting row cannot be applied without staff leave_matched, propose_revision, or skip',
            });
            continue;
          }

          if (action === 'leave_matched' || action === 'propose_revision') {
            const authorized = this.authorizeStaffMatchPlaceId({
              selectedPlaceId: resolution?.matchPlaceId ?? null,
              matchCandidates: row.matchCandidates,
              rowMatchPlaceId: row.matchPlaceId == null ? null : String(row.matchPlaceId),
              byKeyId: byKey?.id ?? null,
              mappingPlaceId: mapping?.placeId ?? null,
              requireExplicitSelection: true,
            });
            if (!authorized.placeId) {
              await recordOwned(rowId, null, {
                outcome: 'blocked',
                outcomeError:
                  authorized.reason ??
                  `${action} requires a reviewed candidate or current exact-key/approved mapping`,
              });
              continue;
            }
            const placeId = authorized.placeId;

            if (action === 'propose_revision') {
              const proposed =
                resolution?.proposedFields && Object.keys(resolution.proposedFields).length > 0
                  ? resolution.proposedFields
                  : {
                      ...(resolution?.nameAr
                        ? { 'place.name_ar': resolution.nameAr }
                        : {}),
                      ...(resolved.websiteUrl
                        ? { 'place.website_url': resolved.websiteUrl }
                        : {}),
                    };
              if (Object.keys(proposed).length === 0 && !priorRevisionId) {
                await recordOwned(rowId, null, {
                  outcome: 'failed',
                  outcomeError: 'propose_revision requires proposedFields or resolvable updates',
                });
                continue;
              }

              const byKeyRevision = await this.intakeRepo.findRevisionByIdempotencyKey(
                revisionIdempotencyKey,
              );
              if (byKeyRevision?.id || priorRevisionId) {
                const revisionId = byKeyRevision?.id
                  ? String(byKeyRevision.id)
                  : priorRevisionId!;
                await recordOwned(
                  rowId,
                  { staffAction: 'propose_revision', staffResolution: resolution ?? {} },
                  {
                    outcome: 'revision_created',
                    outcomeEntityType: 'place',
                    outcomeEntityId: placeId,
                    outcomeRevisionId: revisionId,
                  },
                );
                continue;
              }

              await this.beforeClaimLockedCatalogWrite?.({
                batchId,
                rowId,
                claimToken,
              });
              await this.intakeRepo.withOwnedClaim(batchId, claimToken, async (tx) => {
                const revision = await this.provenanceRepo.createRevision({
                  entity: 'place',
                  entityId: placeId,
                  proposedFields: proposed,
                  actorId: actor.userId,
                  idempotencyKey: revisionIdempotencyKey,
                  tx,
                });
                await this.intakeRepo.updateRowStaffResolution(
                  rowId,
                  batchId,
                  claimToken,
                  {
                    staffAction: 'propose_revision',
                    staffResolution: resolution ?? {},
                  },
                  tx,
                );
                await this.intakeRepo.updateRowOutcome(
                  rowId,
                  batchId,
                  claimToken,
                  {
                    outcome: 'revision_created',
                    outcomeEntityType: 'place',
                    outcomeEntityId: placeId,
                    outcomeRevisionId: revision?.id ? String(revision.id) : null,
                  },
                  tx,
                );
              });
              continue;
            }

            await recordOwned(
              rowId,
              { staffAction: 'leave_matched', staffResolution: resolution ?? {} },
              {
                outcome: 'matched_unchanged',
                outcomeEntityType: 'place',
                outcomeEntityId: placeId,
              },
            );
            continue;
          }

          // Default matched identity (exact key / approved mapping): leave alone.
          if (
            (decision === 'matched' || byKey || mapping?.placeId) &&
            action !== 'create'
          ) {
            const authorized = this.authorizeStaffMatchPlaceId({
              selectedPlaceId: resolution?.matchPlaceId ?? null,
              matchCandidates: row.matchCandidates,
              rowMatchPlaceId: row.matchPlaceId == null ? null : String(row.matchPlaceId),
              byKeyId: byKey?.id ?? null,
              mappingPlaceId: mapping?.placeId ?? null,
              requireExplicitSelection: false,
            });
            if (!authorized.placeId) {
              await recordOwned(rowId, null, {
                outcome: 'blocked',
                outcomeError:
                  authorized.reason ??
                  'Matched row no longer has a current exact-key or approved mapping identity',
              });
              continue;
            }
            await recordOwned(
              rowId,
              { staffAction: 'leave_matched', staffResolution: resolution ?? {} },
              {
                outcome: 'matched_unchanged',
                outcomeEntityType: 'place',
                outcomeEntityId: authorized.placeId,
              },
            );
            continue;
          }

          // Create path (explicit create or ready/review with resolutions).
          if (action && action !== 'create') {
            await recordOwned(rowId, null, {
              outcome: 'blocked',
              outcomeError: `Unsupported staff action for create path: ${action}`,
            });
            continue;
          }

          const nameAr = resolution?.nameAr?.trim() || String(resolved.nameAr ?? '').trim();
          const category =
            resolution?.category?.trim() ||
            (typeof resolved.category === 'string' ? resolved.category : '');
          const destinationSlug =
            resolution?.destinationSlug?.trim() ||
            (typeof resolved.destinationSlug === 'string' ? resolved.destinationSlug : '');

          if (!nameAr || !category || !destinationSlug) {
            await recordOwned(rowId, null, {
              outcome: 'blocked',
              outcomeError:
                'Create requires resolved nameAr, category, and destinationSlug (provide via rowResolutions; do not invent)',
            });
            continue;
          }

          if (byKey) {
            await recordOwned(
              rowId,
              { staffAction: 'create', staffResolution: resolution ?? {} },
              {
                outcome: 'created',
                outcomeEntityType: 'place',
                outcomeEntityId: byKey.id,
              },
            );
            continue;
          }

          const dest = await writer.findDestinationBySlug(destinationSlug);
          if (!dest) {
            await recordOwned(rowId, null, {
              outcome: 'failed',
              outcomeError: `Unknown destination slug: ${destinationSlug}`,
            });
            continue;
          }

          const sources = Array.isArray(resolved.sources)
            ? (resolved.sources as EvaluatedRow['sourcesForImport'])
            : [];
          const websiteUrl =
            typeof resolved.websiteUrl === 'string' ? resolved.websiteUrl : undefined;
          const referencePriceEvidence = resolved.referencePriceEvidence ?? null;

          await this.beforeClaimLockedCatalogWrite?.({
            batchId,
            rowId,
            claimToken,
          });
          await this.intakeRepo.withOwnedClaim(batchId, claimToken, async (tx) => {
            const result = await writer.importPlace(
              {
                externalKey,
                destinationSlug,
                category: category as never,
                subcategory: defaultSubcategory(category as never),
                slug: `${slugifyInventoryName(inventoryName)}-${externalKey.slice(-8)}`.slice(
                  0,
                  120,
                ),
                nameEn: inventoryName,
                nameAr,
                websiteUrl,
                updateIfExists: false,
                sources: sources.map((s) => ({
                  sourceType: s.sourceType,
                  name: s.name,
                  url: s.url,
                  notes: s.notes,
                })),
              },
              String(dest.id),
              tx,
            );
            await this.intakeRepo.updateRowStaffResolution(
              rowId,
              batchId,
              claimToken,
              {
                staffAction: 'create',
                staffResolution: {
                  ...(resolution ?? {}),
                  referencePriceEvidence,
                },
              },
              tx,
            );
            await this.intakeRepo.updateRowOutcome(
              rowId,
              batchId,
              claimToken,
              {
                outcome: result.action === 'created' ? 'created' : 'matched_unchanged',
                outcomeEntityType: 'place',
                outcomeEntityId: result.id,
              },
              tx,
            );
          });
        } catch (err) {
          // Lost-claim conflicts must bubble so the caller does not finalize as owner.
          if (err instanceof AppException && err.code === 'CONFLICT') throw err;
          try {
            await recordOwned(rowId, null, {
              outcome: 'failed',
              outcomeError: err instanceof Error ? err.message : String(err),
            });
          } catch (outcomeErr) {
            if (outcomeErr instanceof AppException && outcomeErr.code === 'CONFLICT') {
              throw outcomeErr;
            }
            throw err;
          }
        }
      }

      const finalRows = await this.intakeRepo.listRows(batchId);
      const applySummary = this.summarizeOutcomes(finalRows);
      const stillRetryable = finalRows.some((r) => {
        const o = r.outcome == null ? null : String(r.outcome);
        return o == null || o === 'failed' || o === 'blocked';
      });

      const status = resolveImportRunStatus({
        dryRun: false,
        errorCount: applySummary.failed + applySummary.blocked,
        created: applySummary.created,
        updated: applySummary.revisionCreated,
      });

      const { applyRunId } = await this.intakeRepo.finalizeApplyHistoryOwned({
        batchId,
        claimToken,
        complete: !stillRetryable,
        actorUserId: actor.userId,
        status,
        sourceLabel: input.sourceLabel ?? String(batch.sourceFilename ?? 'spreadsheet-intake-apply'),
        summary: {
          kind: 'spreadsheet_intake_apply',
          batchId,
          complete: !stillRetryable,
          ...applySummary,
        },
        errorReport: finalRows
          .filter((r) => r.outcome === 'failed' || r.outcome === 'blocked')
          .map((r) => ({
            path: `inventory.row.${r.rowNumber}`,
            message: String(r.outcomeError ?? r.outcome),
          })),
        intakeFormat: String(batch.format),
        sourceFilename: batch.sourceFilename == null ? null : String(batch.sourceFilename),
        contentSha256: String(batch.contentSha256),
        parentImportRunId: String(batch.importRunId),
      });

      await this.audit.record({
        actorUserId: actor.userId,
        action: 'catalog.intake.apply',
        entityType: 'import_run',
        entityId: applyRunId,
        after: { batchId, status, complete: !stillRetryable, ...applySummary },
      });

      return {
        dryRun: false as const,
        batchId,
        importRunId: applyRunId,
        parentImportRunId: String(batch.importRunId),
        status,
        replay: false,
        complete: !stillRetryable,
        ...applySummary,
        rows: finalRows.map((row) => this.mapRow(row)),
      };
    } catch (err) {
      await this.intakeRepo.releaseBatchClaim(batchId, claimToken);
      throw err;
    }
  }

  /**
   * Staff matchPlaceId must be a reviewed preview candidate or the current
   * exact external_key / approved mapping identity (revalidated at apply time).
   */
  private authorizeStaffMatchPlaceId(input: {
    selectedPlaceId: string | null;
    matchCandidates: unknown;
    rowMatchPlaceId: string | null;
    byKeyId: string | null;
    mappingPlaceId: string | null;
    requireExplicitSelection: boolean;
  }): { placeId: string | null; reason?: string } {
    const candidateIds = new Set<string>();
    if (Array.isArray(input.matchCandidates)) {
      for (const c of input.matchCandidates) {
        if (!c || typeof c !== 'object') continue;
        const placeId = (c as { placeId?: unknown }).placeId;
        if (typeof placeId === 'string' && placeId) candidateIds.add(placeId);
      }
    }

    const authorized = new Set<string>();
    if (input.byKeyId) authorized.add(input.byKeyId);
    if (input.mappingPlaceId) authorized.add(input.mappingPlaceId);
    for (const id of candidateIds) authorized.add(id);

    if (input.selectedPlaceId) {
      if (input.byKeyId && input.selectedPlaceId !== input.byKeyId) {
        return {
          placeId: null,
          reason:
            'matchPlaceId conflicts with the place that currently owns this external_key',
        };
      }
      if (!authorized.has(input.selectedPlaceId)) {
        return {
          placeId: null,
          reason:
            'matchPlaceId must be a reviewed candidate or the current exact-key/approved mapping',
        };
      }
      return { placeId: input.selectedPlaceId };
    }

    if (input.requireExplicitSelection) {
      // leave_matched / propose_revision without an explicit ID may use current exact identity only.
      if (input.byKeyId) return { placeId: input.byKeyId };
      if (input.mappingPlaceId) return { placeId: input.mappingPlaceId };
      if (input.rowMatchPlaceId && authorized.has(input.rowMatchPlaceId)) {
        return { placeId: input.rowMatchPlaceId };
      }
      return {
        placeId: null,
        reason:
          'Staff match action requires matchPlaceId when no current exact-key or approved mapping exists',
      };
    }

    if (input.byKeyId) return { placeId: input.byKeyId };
    if (input.mappingPlaceId) return { placeId: input.mappingPlaceId };
    return {
      placeId: null,
      reason: 'No current exact-key or approved mapping identity to leave matched',
    };
  }

  private buildApplyResponse(
    batchId: string,
    importRunId: string,
    rows: Record<string, unknown>[],
    replay: boolean,
    extra?: { parentImportRunId?: string },
  ) {
    const summary = this.summarizeOutcomes(rows);
    const status = resolveImportRunStatus({
      dryRun: false,
      errorCount: summary.failed + summary.blocked,
      created: summary.created,
      updated: summary.revisionCreated,
    });
    return {
      dryRun: false as const,
      batchId,
      importRunId,
      parentImportRunId: extra?.parentImportRunId,
      status,
      replay,
      complete: summary.failed === 0 && summary.blocked === 0,
      ...summary,
      rows: rows.map((row) => this.mapRow(row)),
    };
  }

  private summarizeOutcomes(rows: Record<string, unknown>[]) {
    const counts = {
      created: 0,
      skipped: 0,
      matchedUnchanged: 0,
      revisionCreated: 0,
      failed: 0,
      blocked: 0,
    };
    for (const row of rows) {
      const outcome = row.outcome == null ? null : String(row.outcome);
      if (outcome === 'created') counts.created += 1;
      else if (outcome === 'skipped') counts.skipped += 1;
      else if (outcome === 'matched_unchanged') counts.matchedUnchanged += 1;
      else if (outcome === 'revision_created') counts.revisionCreated += 1;
      else if (outcome === 'failed') counts.failed += 1;
      else if (outcome === 'blocked') counts.blocked += 1;
    }
    return counts;
  }

  private mapRow(row: Record<string, unknown>) {
    return {
      id: String(row.id),
      rowNumber: Number(row.rowNumber),
      externalKey: String(row.externalKey),
      externalKeyGenerated: Boolean(row.externalKeyGenerated),
      inventoryName: String(row.inventoryName),
      originalInput: row.originalInput ?? {},
      decision: String(row.decision),
      matchPlaceId: row.matchPlaceId == null ? null : String(row.matchPlaceId),
      matchDestinationId:
        row.matchDestinationId == null ? null : String(row.matchDestinationId),
      matchCandidates: row.matchCandidates ?? [],
      reviewIssues: row.reviewIssues ?? [],
      resolved: row.resolved ?? {},
      staffAction: row.staffAction == null ? null : String(row.staffAction),
      staffResolution: row.staffResolution ?? {},
      outcome: row.outcome == null ? null : String(row.outcome),
      outcomeEntityType:
        row.outcomeEntityType == null ? null : String(row.outcomeEntityType),
      outcomeEntityId: row.outcomeEntityId == null ? null : String(row.outcomeEntityId),
      outcomeRevisionId:
        row.outcomeRevisionId == null ? null : String(row.outcomeRevisionId),
      outcomeError: row.outcomeError == null ? null : String(row.outcomeError),
      outcomeAt:
        row.outcomeAt == null
          ? null
          : row.outcomeAt instanceof Date
            ? row.outcomeAt.toISOString()
            : String(row.outcomeAt),
    };
  }

  private async parseUpload(
    file: { buffer: Buffer; mimetype?: string; originalname?: string },
    sourcesFile: { buffer: Buffer; mimetype?: string; originalname?: string } | null,
  ) {
    if (!file?.buffer?.length) {
      throw AppException.validation('Upload file is required');
    }
    if (file.buffer.length > INTAKE_MAX_UPLOAD_BYTES) {
      throw AppException.validation(
        `Upload exceeds maximum size of ${INTAKE_MAX_UPLOAD_BYTES} bytes`,
      );
    }

    const name = (file.originalname ?? '').toLowerCase();
    const mime = (file.mimetype ?? '').toLowerCase();
    const contentSha256 = sha256Hex(file.buffer);

    let format: 'csv' | 'xlsx';
    let inventory: RawInventoryRow[] = [];
    let sources: RawSourceRow[] = [];
    let headerIssues: IntakeReviewIssue[] = [];
    let sheetNames: string[] = [];
    let bounds: Record<string, unknown> = {
      uploadBytes: file.buffer.length,
    };

    const isCsv =
      name.endsWith('.csv') ||
      mime.includes('csv') ||
      mime === 'text/plain';
    const isXlsx =
      name.endsWith('.xlsx') ||
      mime.includes('spreadsheetml') ||
      mime.includes('excel');

    if (name.endsWith('.xls') || mime.includes('ms-excel')) {
      throw AppException.validation(
        'Unsupported file type .xls / macros. Use UTF-8 CSV or .xlsx',
      );
    }

    if (isCsv && !isXlsx) {
      format = 'csv';
      const parsed = parseInventoryCsv(file.buffer.toString('utf8'));
      inventory = parsed.inventory;
      headerIssues = parsed.headerIssues;
      sheetNames = ['Inventory'];
      if (sourcesFile?.buffer?.length) {
        if (sourcesFile.buffer.length > INTAKE_MAX_UPLOAD_BYTES) {
          throw AppException.validation('Sources companion CSV exceeds size bound');
        }
        const src = parseSourcesCsv(sourcesFile.buffer.toString('utf8'));
        sources = src.sources;
        headerIssues.push(...src.headerIssues);
        sheetNames.push('Sources');
      }
      bounds = {
        ...bounds,
        inventoryRows: inventory.length,
        sourceRows: sources.length,
      };
    } else if (isXlsx) {
      format = 'xlsx';
      try {
        const parsed = await parseWorkbookBuffer(file.buffer);
        inventory = parsed.inventory;
        sources = parsed.sources;
        headerIssues = parsed.headerIssues;
        sheetNames = parsed.sheetNames;
        bounds = {
          ...bounds,
          expandedBytesEstimate: parsed.expandedBytesEstimate,
          inventoryRows: inventory.length,
          sourceRows: sources.length,
          sheetCount: parsed.sheetNames.length,
        };
      } catch (err) {
        throw AppException.validation(err instanceof Error ? err.message : String(err));
      }
      if (sourcesFile?.buffer?.length) {
        const src = parseSourcesCsv(sourcesFile.buffer.toString('utf8'));
        sources = [...sources, ...src.sources];
        headerIssues.push(...src.headerIssues);
      }
    } else {
      throw AppException.validation(
        'Unsupported file type. Upload a UTF-8 CSV or .xlsx workbook',
      );
    }

    // Fatal unknown required headers
    const missingRequired = headerIssues.filter((i) => i.code === 'missing_header');
    if (missingRequired.length) {
      throw AppException.validation(
        missingRequired.map((i) => i.message).join('; '),
      );
    }

    return {
      format,
      inventory,
      sources,
      headerIssues,
      sheetNames,
      bounds,
      contentSha256,
      originalBytes: file.buffer,
    };
  }

  private async evaluateRows(
    inventory: RawInventoryRow[],
    sources: RawSourceRow[],
    contentSha256: string,
  ): Promise<EvaluatedRow[]> {
    const sourcesByKey = new Map<string, RawSourceRow[]>();
    const unknownSourceKeys: string[] = [];
    for (const src of sources) {
      const key = pickSourceField(src.values, 'external_key');
      if (!key) {
        unknownSourceKeys.push(`sources.row.${src.rowNumber}: missing external_key`);
        continue;
      }
      const list = sourcesByKey.get(key) ?? [];
      list.push(src);
      sourcesByKey.set(key, list);
    }

    const inventoryKeys = new Set(
      inventory
        .map((r) => pickInventoryField(r.values, 'external_key'))
        .filter(Boolean),
    );
    for (const key of sourcesByKey.keys()) {
      if (!inventoryKeys.has(key)) {
        // May still join to generated keys later; flag for review when no inventory key match.
        unknownSourceKeys.push(key);
      }
    }

    const seenKeys = new Map<string, number>();
    const out: EvaluatedRow[] = [];

    for (const raw of inventory) {
      const issues: IntakeReviewIssue[] = [];
      const inventoryName = pickInventoryField(raw.values, 'inventory_name');
      const countryRaw = pickInventoryField(raw.values, 'country');
      const cityOrDestination = pickInventoryField(raw.values, 'city_or_destination');
      const inventoryType = pickInventoryField(raw.values, 'inventory_type');
      const categoryRaw = pickInventoryField(raw.values, 'category');
      const externalKeyRaw = pickInventoryField(raw.values, 'external_key');
      const nameArOptional = pickInventoryField(raw.values, 'name_ar');
      const adminNotes = pickInventoryField(raw.values, 'admin_notes');
      const recommendationPriority = pickInventoryField(
        raw.values,
        'recommendation_priority',
      );
      const referencePriceRaw = pickInventoryField(raw.values, 'reference_price');
      const currencyRaw = pickInventoryField(raw.values, 'currency');

      if (!inventoryName || !countryRaw || !cityOrDestination) {
        issues.push({
          code: 'missing_required_identifiers',
          message:
            'inventory_name, country, and city_or_destination are required to submit a row for review',
        });
      }

      const urlFields = [
        ['official_url', 'official_website'],
        ['booking_url', 'booking_platform'],
        ['airbnb_url', 'booking_platform'],
        ['klook_url', 'booking_platform'],
        ['getyourguide_url', 'booking_platform'],
        ['google_maps_url', 'maps_listing'],
      ] as const;

      const collectedUrls: EvaluatedRow['sourcesForImport'] = [];
      let urlCount = 0;
      for (const [field, sourceType] of urlFields) {
        const url = pickInventoryField(raw.values, field);
        if (!url) continue;
        urlCount += 1;
        if (!isHttpUrl(url)) {
          issues.push({
            code: 'invalid_url',
            field,
            message: `Invalid URL in ${field}`,
          });
          continue;
        }
        collectedUrls.push({
          sourceType,
          name: field,
          url,
          notes: 'Staff-provided intake reference (not fetched)',
        });
      }
      for (const extra of parsePipeUrls(
        pickInventoryField(raw.values, 'additional_source_urls'),
      )) {
        urlCount += 1;
        if (urlCount > INTAKE_MAX_URLS_PER_ROW) {
          issues.push({
            code: 'too_many_urls',
            field: 'additional_source_urls',
            message: `Row exceeds URL bound (${INTAKE_MAX_URLS_PER_ROW})`,
          });
          break;
        }
        if (!isHttpUrl(extra)) {
          issues.push({
            code: 'invalid_url',
            field: 'additional_source_urls',
            message: `Invalid URL in additional_source_urls: ${extra}`,
          });
          continue;
        }
        collectedUrls.push({
          sourceType: 'other',
          name: 'additional_source',
          url: extra,
          notes: 'Staff-provided intake reference (not fetched)',
        });
      }

      const priceParsed = parseDecimalAmount(referencePriceRaw);
      if (priceParsed.issue) issues.push(priceParsed.issue);
      let currency: string | null = null;
      if (priceParsed.amount != null) {
        if (!currencyRaw) {
          issues.push({
            code: 'currency_required',
            field: 'currency',
            message: 'currency is required when reference_price is present',
          });
        } else if (!/^[A-Za-z]{3}$/.test(currencyRaw)) {
          issues.push({
            code: 'invalid_currency',
            field: 'currency',
            message: `currency must be a 3-letter code: ${currencyRaw}`,
          });
        } else if (!(await this.intakeRepo.currencyExists(currencyRaw))) {
          issues.push({
            code: 'unknown_currency',
            field: 'currency',
            message: `Unknown or inactive currency: ${currencyRaw.toUpperCase()}`,
          });
        } else {
          currency = currencyRaw.toUpperCase();
        }
      } else if (currencyRaw) {
        issues.push({
          code: 'currency_without_price',
          field: 'currency',
          message: 'currency provided without reference_price',
        });
      }

      const categoryResolved = resolvePlaceCategory({
        category: categoryRaw,
        inventoryType,
      });
      issues.push(...categoryResolved.issues);

      let countryCode: string | null = null;
      const countries = inventoryName
        ? await this.intakeRepo.findCountryByCodeOrName(countryRaw)
        : [];
      if (!countryRaw) {
        // already flagged
      } else if (countries.length === 1) {
        countryCode = countries[0]!.code;
      } else if (countries.length === 0) {
        issues.push({
          code: 'unknown_country',
          field: 'country',
          message: `Country not found in geography: ${countryRaw}`,
        });
      } else {
        issues.push({
          code: 'ambiguous_country',
          field: 'country',
          message: `Ambiguous country '${countryRaw}' matches: ${countries
            .map((c) => c.code)
            .join(', ')}`,
        });
      }

      let destinationSlug: string | null = null;
      let destinationId: string | null = null;
      let citySlug: string | null = null;
      if (countryCode && cityOrDestination) {
        const geo = await this.intakeRepo.findCitiesAndDestinations({
          countryCode,
          cityOrDestination,
        });
        if (geo.destinations.length === 1) {
          destinationSlug = geo.destinations[0]!.slug;
          destinationId = geo.destinations[0]!.id;
        } else if (geo.destinations.length > 1) {
          issues.push({
            code: 'ambiguous_destination',
            field: 'city_or_destination',
            message: `Ambiguous destination matches: ${geo.destinations
              .map((d) => d.slug)
              .join(', ')}`,
          });
        }
        if (geo.cities.length === 1) {
          citySlug = geo.cities[0]!.slug;
        } else if (geo.cities.length > 1) {
          issues.push({
            code: 'ambiguous_city',
            field: 'city_or_destination',
            message: `Ambiguous city matches: ${geo.cities.map((c) => c.slug).join(', ')}`,
          });
        }
        if (!destinationSlug && geo.destinations.length === 0 && geo.cities.length === 0) {
          issues.push({
            code: 'unknown_city_or_destination',
            field: 'city_or_destination',
            message: `No city or destination resolved for '${cityOrDestination}' in ${countryCode}`,
          });
        } else if (!destinationSlug && geo.cities.length === 1 && geo.destinations.length === 0) {
          issues.push({
            code: 'missing_destination',
            field: 'city_or_destination',
            message: `City '${citySlug}' resolved but no catalog destination — staff must resolve destinationSlug before create`,
          });
        }
      }

      if (!nameArOptional) {
        issues.push({
          code: 'missing_name_ar',
          field: 'name_ar',
          message:
            'Arabic name is required for catalog create and is not on the workbook contract — provide via apply rowResolutions (do not invent)',
        });
      }

      let externalKey = externalKeyRaw;
      let externalKeyGenerated = false;
      if (!externalKey && inventoryName && countryRaw && cityOrDestination) {
        externalKey = generateIntakeExternalKey({
          inventoryName,
          countryRaw,
          cityOrDestination,
          rowNumber: raw.rowNumber,
          contentSha256,
        });
        externalKeyGenerated = true;
      } else if (!externalKey) {
        issues.push({
          code: 'missing_external_key',
          field: 'external_key',
          message: 'external_key could not be generated without required identifiers',
        });
      }

      if (externalKey) {
        const prev = seenKeys.get(externalKey);
        if (prev != null) {
          issues.push({
            code: 'duplicate_external_key',
            field: 'external_key',
            message: `Duplicate external_key '${externalKey}' also used on row ${prev}`,
          });
        } else {
          seenKeys.set(externalKey, raw.rowNumber);
        }
      }

      const companion = externalKey ? sourcesByKey.get(externalKey) ?? [] : [];
      if (externalKeyRaw && sourcesByKey.has(externalKeyRaw)) {
        sourcesByKey.delete(externalKeyRaw);
      }
      for (const src of companion) {
        const url = pickSourceField(src.values, 'source_url');
        if (!url || !isHttpUrl(url)) {
          issues.push({
            code: 'invalid_source_url',
            message: `Sources row ${src.rowNumber} has invalid source_url`,
          });
          continue;
        }
        const typed = resolveSourceType(pickSourceField(src.values, 'source_type'));
        if (typed.issue) issues.push(typed.issue);
        collectedUrls.push({
          sourceType: typed.sourceType,
          name: pickSourceField(src.values, 'permission_reference') || 'sources-sheet',
          url,
          notes: [
            pickSourceField(src.values, 'notes'),
            pickSourceField(src.values, 'permission_reference')
              ? `permission:${pickSourceField(src.values, 'permission_reference')}`
              : '',
            'Staff-provided intake reference (not fetched)',
          ]
            .filter(Boolean)
            .join(' | '),
        });
      }

      // Identity match
      let decision:
        | 'ready_to_create'
        | 'matched'
        | 'skipped'
        | 'conflicting'
        | 'requires_review' = 'requires_review';
      let matchPlaceId: string | null = null;
      let matchDestinationId: string | null = null;
      const matchCandidates: Array<Record<string, unknown>> = [];

      if (externalKey) {
        const placeHit = await this.intakeRepo.findPlaceByExternalKey(externalKey);
        const destHit = await this.intakeRepo.findDestinationByExternalKey(externalKey);
        const mapping = await this.intakeRepo.findApprovedIdentityMapping(externalKey);
        if (placeHit && mapping?.placeId && mapping.placeId !== placeHit.id) {
          decision = 'conflicting';
          issues.push({
            code: 'identity_conflict',
            message: 'external_key matches place and a different approved mapping',
          });
        } else if (placeHit) {
          decision = 'matched';
          matchPlaceId = placeHit.id;
        } else if (mapping?.placeId) {
          decision = 'matched';
          matchPlaceId = mapping.placeId;
        } else if (destHit || mapping?.destinationId) {
          decision = 'conflicting';
          matchDestinationId = destHit?.id ?? mapping?.destinationId ?? null;
          issues.push({
            code: 'destination_key_on_inventory_row',
            message:
              'external_key maps to a destination; inventory rows create places — staff must resolve',
          });
        } else if (countryCode && inventoryName) {
          const suggestions = await this.intakeRepo.suggestPlaceMatches({
            countryCode,
            destinationId,
            normalizedName: normalizeMatchText(inventoryName),
          });
          for (const s of suggestions) {
            matchCandidates.push({
              placeId: s.id,
              nameEn: s.nameEn,
              slug: s.slug,
              externalKey: s.externalKey,
              reason: 'normalized_name_geography',
            });
          }
          if (suggestions.length > 1) {
            decision = 'requires_review';
            issues.push({
              code: 'ambiguous_name_match',
              message: `Multiple name/geography matches require staff review (${suggestions.length})`,
            });
          } else if (suggestions.length === 1) {
            decision = 'requires_review';
            matchPlaceId = suggestions[0]!.id;
            issues.push({
              code: 'suggested_name_match',
              message: `Suggested match '${suggestions[0]!.nameEn}' — confirm leave_matched, propose_revision, or create with distinct key`,
            });
          }
        }
      }

      const blocking = issues.some((i) =>
        [
          'missing_required_identifiers',
          'unknown_country',
          'ambiguous_country',
          'unknown_city_or_destination',
          'ambiguous_destination',
          'ambiguous_city',
          'missing_destination',
          'missing_category',
          'unknown_category',
          'ambiguous_category',
          'missing_name_ar',
          'currency_required',
          'invalid_currency',
          'unknown_currency',
          'invalid_reference_price',
          'duplicate_external_key',
          'identity_conflict',
          'destination_key_on_inventory_row',
        ].includes(i.code),
      );

      if (decision === 'matched') {
        // keep matched
      } else if (decision === 'conflicting') {
        // keep
      } else if (
        !blocking &&
        categoryResolved.category &&
        destinationSlug &&
        nameArOptional &&
        externalKey &&
        matchCandidates.length === 0
      ) {
        decision = 'ready_to_create';
      } else {
        decision = decision === 'requires_review' ? 'requires_review' : 'requires_review';
      }

      const official = pickInventoryField(raw.values, 'official_url');
      out.push({
        rowNumber: raw.rowNumber,
        externalKey: externalKey || `missing:${raw.rowNumber}`,
        externalKeyGenerated,
        inventoryName: inventoryName || `(missing row ${raw.rowNumber})`,
        originalInput: { ...raw.values, _rowNumber: raw.rowNumber },
        decision,
        matchPlaceId,
        matchDestinationId,
        matchCandidates,
        reviewIssues: issues,
        resolved: {
          countryCode,
          citySlug,
          destinationSlug,
          destinationId,
          category: categoryResolved.category,
          nameAr: nameArOptional || null,
          websiteUrl: official && isHttpUrl(official) ? official : null,
          adminNotes: adminNotes || null,
          recommendationPriority: recommendationPriority || null,
          referencePriceEvidence:
            priceParsed.amount != null && currency
              ? {
                  amount: priceParsed.amount,
                  currency,
                  note: 'Staff-provided intake evidence only — does not create or change offers, rates, or estimates',
                }
              : null,
          sources: collectedUrls,
        },
        sourcesForImport: collectedUrls,
      });
    }

    // Preserve every original row and mark all duplicate external_key peers as conflicting
    // so dry-run preview reports the conflict without relying on a DB unique constraint.
    const keyToRows = new Map<string, EvaluatedRow[]>();
    for (const row of out) {
      if (!row.externalKey || row.externalKey.startsWith('missing:')) continue;
      const list = keyToRows.get(row.externalKey) ?? [];
      list.push(row);
      keyToRows.set(row.externalKey, list);
    }
    for (const [key, peers] of keyToRows) {
      if (peers.length < 2) continue;
      const peerRows = peers.map((p) => p.rowNumber).sort((a, b) => a - b);
      for (const row of peers) {
        row.decision = 'conflicting';
        const others = peerRows.filter((n) => n !== row.rowNumber).join(', ');
        const issues = row.reviewIssues as IntakeReviewIssue[];
        const existing = issues.find((i) => i.code === 'duplicate_external_key');
        if (!existing) {
          issues.push({
            code: 'duplicate_external_key',
            field: 'external_key',
            message: `Duplicate external_key '${key}' also used on row ${others}`,
          });
        } else {
          existing.message = `Duplicate external_key '${key}' also used on row ${others}`;
        }
        row.reviewIssues = issues;
      }
    }

    // Surface source keys that never joined inventory external keys
    for (const orphan of unknownSourceKeys) {
      if (inventoryKeys.has(orphan)) continue;
      // Annotate first row if present
      if (out[0]) {
        (out[0].reviewIssues as IntakeReviewIssue[]).push({
          code: 'orphan_source_key',
          message: `Sources key '${orphan}' did not join an inventory external_key`,
        });
      }
    }

    return out;
  }

  private assertStaff(actor: AuthPrincipal) {
    const staff = ['operator', 'administrator', 'super-administrator'] as const;
    if (
      actor.rolesSource !== 'database' ||
      !actor.roles.some((r) => staff.includes(r as never))
    ) {
      throw AppException.forbidden('Staff authorization required');
    }
  }

  private assertAdmin(actor: AuthPrincipal) {
    if (
      actor.rolesSource !== 'database' ||
      !(
        actor.roles.includes('administrator') ||
        actor.roles.includes('super-administrator')
      )
    ) {
      throw AppException.forbidden('Administrator authorization required');
    }
  }
}
