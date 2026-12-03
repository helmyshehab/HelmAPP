import { Inject, Injectable, Optional } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { AI_PORT, type AiPort } from '../../../infrastructure/ports/ai.port';
import {
  ENRICHMENT_ALL_ALLOWED_KEYS,
  ENRICHMENT_CONTRACT_VERSION,
  ENRICHMENT_MAX_EXCERPTS,
  ENRICHMENT_MAX_EXCERPT_CHARS,
  ENRICHMENT_PROVIDER_TIMEOUT_MS,
  buildEnrichmentFingerprint,
  buildEvidenceVersion,
  buildPermissionVersion,
  sanitizeUntrustedExcerpt,
  validateEnrichmentResult,
  type EnrichmentEvidenceItem,
} from '../domain/enrichment-contract';
import { CatalogEnrichmentRepository } from '../infrastructure/catalog-enrichment.repository';
import { CatalogProvenanceRepository } from '../infrastructure/catalog-provenance.repository';

const SUCCESSFUL_OUTCOMES = new Set(['created', 'revision_created', 'matched_unchanged']);

@Injectable()
export class CatalogEnrichmentService {
  constructor(
    @Inject(CatalogEnrichmentRepository) private readonly repo: CatalogEnrichmentRepository,
    @Inject(CatalogProvenanceRepository) private readonly provenance: CatalogProvenanceRepository,
    @Optional() @Inject(AI_PORT) private readonly ai?: AiPort,
  ) {}

  async createPermission(
    actor: AuthPrincipal,
    input: {
      sourceId?: string;
      sourceType?: string;
      sourceName?: string;
      sourceUrl?: string | null;
      approvalReference: string;
      validUntil?: string | null;
      retentionUntil: string;
      attribution?: string | null;
      allowRetrieve?: boolean;
      allowRetain?: boolean;
      allowModelProcessing?: boolean;
      allowTravelerDisplay?: boolean;
      notes?: string | null;
    },
  ) {
    this.assertStaff(actor);
    let sourceId = input.sourceId ?? null;
    if (!sourceId) {
      sourceId = await this.repo.ensureSource({
        sourceType: input.sourceType ?? 'manual_research',
        name: input.sourceName?.trim() || 'Staff-authorized enrichment source',
        url: input.sourceUrl ?? null,
      });
    }
    const retentionUntil = new Date(input.retentionUntil);
    if (Number.isNaN(retentionUntil.getTime())) {
      throw AppException.validation('retentionUntil must be a valid ISO timestamp');
    }
    const validUntil = input.validUntil ? new Date(input.validUntil) : null;
    if (input.validUntil && Number.isNaN(validUntil!.getTime())) {
      throw AppException.validation('validUntil must be a valid ISO timestamp');
    }
    const permission = await this.repo.createPermission({
      sourceId,
      approvalReference: input.approvalReference.trim(),
      reviewerId: actor.userId,
      validUntil,
      retentionUntil,
      attribution: input.attribution ?? null,
      allowRetrieve: Boolean(input.allowRetrieve),
      allowRetain: Boolean(input.allowRetain),
      allowModelProcessing: Boolean(input.allowModelProcessing),
      allowTravelerDisplay: Boolean(input.allowTravelerDisplay),
      notes: input.notes ?? null,
    });
    return { id: permission.id, sourceId, permissionVersion: permission.permissionVersion };
  }

  async revokePermission(actor: AuthPrincipal, permissionId: string) {
    this.assertAdmin(actor);
    return this.repo.revokePermission(permissionId, actor.userId);
  }

  async createExcerpt(
    actor: AuthPrincipal,
    input: {
      sourceId: string;
      permissionId: string;
      localEvidenceId: string;
      excerptText: string;
      fieldHints?: string[];
      entityId?: string;
    },
  ) {
    this.assertStaff(actor);
    await this.repo.purgeExpiredExcerpts();
    const text = input.excerptText?.trim() ?? '';
    if (!text || text.length > ENRICHMENT_MAX_EXCERPT_CHARS) {
      throw AppException.validation(
        `excerptText must be 1..${ENRICHMENT_MAX_EXCERPT_CHARS} characters`,
      );
    }
    const localId = input.localEvidenceId.trim();
    if (!/^[a-zA-Z0-9_-]{2,32}$/.test(localId)) {
      throw AppException.validation('localEvidenceId must be 2..32 [A-Za-z0-9_-]');
    }

    const permission = await this.repo.getPermission(input.permissionId);
    if (!permission) throw AppException.notFound('Source permission not found');
    if (permission.sourceId && permission.sourceId !== input.sourceId) {
      throw AppException.validation('permissionId is not associated with sourceId');
    }
    const usable = this.repo.isPermissionUsableForModel({
      allowModelProcessing: permission.allowModelProcessing,
      allowRetain: permission.allowRetain,
      revokedAt: permission.revokedAt,
      validFrom: permission.validFrom,
      validUntil: permission.validUntil,
      retentionUntil: permission.retentionUntil,
      purgedAt: null,
      excerptText: 'pending',
    });
    if (!usable.ok) {
      throw AppException.validation(`Permission not usable for excerpts: ${usable.reason}`);
    }

    return this.repo.createExcerpt({
      sourceId: input.sourceId,
      permissionId: input.permissionId,
      localEvidenceId: localId,
      excerptText: sanitizeUntrustedExcerpt(text),
      fieldHints: (input.fieldHints ?? []).slice(0, 20),
      retentionUntil: new Date(String(permission.retentionUntil)),
      createdBy: actor.userId,
      entityType: input.entityId ? 'place' : null,
      entityId: input.entityId ?? null,
    });
  }

  async listPermissions(actor: AuthPrincipal, limit?: number) {
    this.assertStaff(actor);
    await this.repo.purgeExpiredExcerpts();
    return { items: await this.repo.listPermissions(limit) };
  }

  async listExcerpts(actor: AuthPrincipal, permissionId: string) {
    this.assertStaff(actor);
    return { items: await this.repo.listExcerptsForPermission(permissionId) };
  }

  async purgeExpiredExcerpts(actor: AuthPrincipal) {
    this.assertStaff(actor);
    const purged = await this.repo.purgeExpiredExcerpts();
    return { purged };
  }

  /** Start enrichment from a successfully applied intake row. */
  async startFromIntakeRow(
    actor: AuthPrincipal,
    input: { intakeRowId: string; excerptIds: string[] },
  ) {
    this.assertStaff(actor);
    if (!this.ai?.enrichCatalog) {
      throw AppException.validation('AI enrichment adapter is not configured');
    }
    if (!input.excerptIds?.length || input.excerptIds.length > ENRICHMENT_MAX_EXCERPTS) {
      throw AppException.validation(
        `excerptIds must contain 1..${ENRICHMENT_MAX_EXCERPTS} staff-supplied excerpts`,
      );
    }

    const row = await this.repo.getIntakeRow(input.intakeRowId);
    if (!row) throw AppException.notFound('Intake row not found');

    // Only successful apply outcomes with a canonical place entity may start enrichment.
    if (!SUCCESSFUL_OUTCOMES.has(String(row.outcome))) {
      throw AppException.validation(
        `Intake row outcome '${row.outcome ?? 'null'}' cannot start enrichment (requires successful apply)`,
      );
    }
    if (row.outcomeEntityType !== 'place' || !row.outcomeEntityId) {
      throw AppException.validation(
        'Intake row has no resolved canonical place entity',
      );
    }
    // Reject client-supplied entity IDs by never accepting entityId from the request.

    const place = await this.repo.getPlaceSnapshot(row.outcomeEntityId);
    if (!place) throw AppException.notFound('Canonical place not found');

    await this.repo.purgeExpiredExcerpts();

    const excerpts = await this.repo.loadUsableExcerpts(input.excerptIds);
    if (excerpts.length !== input.excerptIds.length) {
      throw AppException.validation('One or more excerptIds were not found');
    }

    const localIds = excerpts.map((e) => String(e.localEvidenceId));
    if (new Set(localIds).size !== localIds.length) {
      throw AppException.validation('Excerpt localEvidenceId values must be unique in a job');
    }

    const permissionProblems: string[] = [];
    for (const ex of excerpts) {
      if (ex.entityId && String(ex.entityId) !== place.id) {
        permissionProblems.push(`${ex.localEvidenceId}:entity_mismatch`);
        continue;
      }
      const check = this.repo.isPermissionUsableForModel(ex);
      if (!check.ok) {
        permissionProblems.push(`${ex.localEvidenceId}:${check.reason}`);
      }
    }
    if (permissionProblems.length) {
      return {
        status: 'needs_review' as const,
        reviewState: 'missing_or_withdrawn_permission',
        message:
          'Source permission missing, expired, revoked, or not approved for model processing',
        problems: permissionProblems,
        job: null,
      };
    }

    const evidenceVersion = buildEvidenceVersion(
      excerpts.map((e) => ({
        id: String(e.id),
        excerptSha256: String(e.excerptSha256),
        localEvidenceId: String(e.localEvidenceId),
      })),
    );
    const permissionVersion = buildPermissionVersion(
      excerpts.map((e) => ({
        id: String(e.permissionId),
        permissionVersion: Number(e.permissionVersion),
      })),
    );
    const fingerprint = buildEnrichmentFingerprint({
      intakeRowId: row.id,
      entityId: place.id,
      baseContentRevision: Number(place.contentRevision),
      evidenceVersion,
      permissionVersion,
      contractVersion: ENRICHMENT_CONTRACT_VERSION,
    });

    const priorRevisionId = row.outcomeRevisionId ?? null;

    // Reuse the same job row for identical fingerprints (including failed) so
    // retries keep the attempt budget instead of inserting a fresh job.
    let job = await this.repo.findJobByFingerprint(fingerprint);
    if (!job) {
      job = await this.repo.insertJob({
        intakeRowId: row.id,
        entityId: place.id,
        baseContentRevision: Number(place.contentRevision),
        fingerprint,
        contractVersion: ENRICHMENT_CONTRACT_VERSION,
        evidenceVersion,
        permissionVersion,
        priorRevisionId,
        excerptIds: input.excerptIds,
        createdBy: actor.userId,
      });
    }

    if (job.status === 'succeeded' || job.status === 'needs_review') {
      return this.buildJobReviewResponse(job, place);
    }
    if (job.status === 'failed' && job.attemptCount >= job.maxAttempts) {
      throw AppException.conflict('Enrichment job exhausted max attempts');
    }

    return this.runClaimedJob(actor, job.id);
  }

  async getJob(actor: AuthPrincipal, jobId: string) {
    this.assertStaff(actor);
    const job = await this.repo.getJob(jobId);
    if (!job) throw AppException.notFound('Enrichment job not found');
    const place = await this.repo.getPlaceSnapshot(job.entityId);
    if (!place) throw AppException.notFound('Canonical place not found');
    return this.buildJobReviewResponse(job, place);
  }

  async retryJob(actor: AuthPrincipal, jobId: string) {
    this.assertStaff(actor);
    const job = await this.repo.getJob(jobId);
    if (!job) throw AppException.notFound('Enrichment job not found');
    if (job.status === 'succeeded') {
      return this.getJob(actor, jobId);
    }
    if (job.attemptCount >= job.maxAttempts && job.status === 'failed') {
      throw AppException.conflict('Enrichment job exhausted max attempts');
    }
    return this.runClaimedJob(actor, jobId);
  }

  private async runClaimedJob(actor: AuthPrincipal, jobId: string) {
    if (!this.ai?.enrichCatalog) {
      throw AppException.validation('AI enrichment adapter is not configured');
    }

    const claim = await this.repo.claimJob(jobId, actor.userId);
    if (!claim) {
      const current = await this.repo.getJob(jobId);
      if (current && (current.status === 'succeeded' || current.status === 'running')) {
        const place = await this.repo.getPlaceSnapshot(current.entityId);
        if (!place) throw AppException.notFound('Canonical place not found');
        return this.buildJobReviewResponse(current, place);
      }
      throw AppException.conflict('Unable to claim enrichment job (busy or exhausted)');
    }

    const job = await this.repo.getJob(jobId);
    if (!job) throw AppException.notFound('Enrichment job not found');

    try {
      const place = await this.repo.getPlaceSnapshot(job.entityId);
      if (!place) {
        throw AppException.notFound('Canonical place not found');
      }

      // Recheck row identity before provider work
      const row = await this.repo.getIntakeRow(job.intakeRowId);
      if (
        !row ||
        row.outcomeEntityId !== job.entityId ||
        !SUCCESSFUL_OUTCOMES.has(String(row.outcome))
      ) {
        await this.repo.markJobFailedOwned({
          jobId,
          claimToken: claim.token,
          errorCode: 'identity_unresolved',
          errorMessage: 'Intake row no longer resolves to the job entity',
        });
        const failed = await this.repo.getJob(jobId);
        return this.buildJobReviewResponse(failed!, place);
      }

      const excerpts = await this.repo.loadUsableExcerpts(job.excerptIds ?? []);
      const permissionProblems: string[] = [];
      for (const ex of excerpts) {
        const check = this.repo.isPermissionUsableForModel(ex);
        if (!check.ok) permissionProblems.push(`${ex.localEvidenceId}:${check.reason}`);
      }
      if (permissionProblems.length || excerpts.length === 0) {
        await this.repo.markNeedsReviewOwned({
          jobId,
          claimToken: claim.token,
          resultSummary: {
            reviewState: 'missing_or_withdrawn_permission',
            problems: permissionProblems,
            mockLatencyMs: 0,
            providerSpendUsd: 0,
          },
          errorCode: 'permission_denied',
          errorMessage: 'Missing or withdrawn source permission for model processing',
        });
        const needs = await this.repo.getJob(jobId);
        return this.buildJobReviewResponse(needs!, place);
      }

      const protectedKeys = await this.repo.listProtectedFieldKeys(place.id);
      const evidence: EnrichmentEvidenceItem[] = excerpts.map((e) => ({
        localId: String(e.localEvidenceId),
        text: sanitizeUntrustedExcerpt(String(e.excerptText ?? '')),
        fieldHints: Array.isArray(e.fieldHints) ? e.fieldHints.map(String) : [],
      }));

      // Provider work OUTSIDE DB transactions, with a hard timeout.
      const aiResult = await Promise.race([
        this.ai.enrichCatalog({
          contractVersion: ENRICHMENT_CONTRACT_VERSION,
          entity: {
            type: 'place',
            id: place.id,
            category: place.category,
            nameEn: place.nameEn,
          },
          allowedFieldKeys: [...ENRICHMENT_ALL_ALLOWED_KEYS],
          evidence,
        }),
        new Promise<never>((_, reject) => {
          setTimeout(
            () => reject(new Error('enrichment_provider_timeout')),
            ENRICHMENT_PROVIDER_TIMEOUT_MS,
          );
        }),
      ]);

      const validated = validateEnrichmentResult({
        raw: aiResult.result,
        entityId: place.id,
        allowedFieldKeys: ENRICHMENT_ALL_ALLOWED_KEYS,
        evidence,
        protectedFieldKeys: protectedKeys,
      });
      if (validated.rejectedReason) {
        await this.repo.markNeedsReviewOwned({
          jobId,
          claimToken: claim.token,
          resultSummary: {
            reviewState: 'unsupported_contract_or_binding',
            rejectedReason: validated.rejectedReason,
            mockLatencyMs: aiResult.latencyMs,
            providerSpendUsd: aiResult.providerSpendUsd,
            provider: aiResult.provider,
          },
          errorCode: validated.rejectedReason,
          errorMessage: `Enrichment output rejected: ${validated.rejectedReason}`,
        });
        const needs = await this.repo.getJob(jobId);
        return this.buildJobReviewResponse(needs!, place);
      }

      // Merge editorial into proposed place fields when not already proposed
      const catalogProposed: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(validated.proposedFields)) {
        catalogProposed[key] = {
          value: entry.value,
          evidenceIds: [], // filled with UUIDs on attach
          localEvidenceIds: entry.evidenceIds,
          confidence: entry.confidence,
        };
      }
      for (const [key, entry] of Object.entries(validated.editorialSuggestions)) {
        if (catalogProposed[key]) continue;
        if (protectedKeys.includes(key)) continue;
        catalogProposed[key] = {
          value: entry.value,
          evidenceIds: [],
          localEvidenceIds: entry.evidenceIds,
          confidence: undefined,
          editorial: true,
        };
      }

      const resultSummary = {
        contractVersion: ENRICHMENT_CONTRACT_VERSION,
        mock: true,
        mockLatencyMs: aiResult.latencyMs,
        providerSpendUsd: aiResult.providerSpendUsd,
        provider: aiResult.provider,
        currentValues: {
          nameEn: place.nameEn,
          nameAr: place.nameAr,
          shortDescriptionEn: place.shortDescriptionEn,
          shortDescriptionAr: place.shortDescriptionAr,
          descriptionEn: place.descriptionEn,
          descriptionAr: place.descriptionAr,
          websiteUrl: place.websiteUrl,
          addressText: place.addressText,
          lifecycleStatus: place.lifecycleStatus,
          contentRevision: place.contentRevision,
        },
        proposedFields: validated.proposedFields,
        editorialSuggestions: validated.editorialSuggestions,
        reviewContext: validated.reviewContext,
        conflicts: validated.conflicts,
        missingFacts: validated.missingFacts,
        unresolvedFields: validated.unresolvedFields,
        protectedFieldsSkipped: validated.protectedFieldsSkipped,
        priorRevisionId: job.priorRevisionId,
      };

      if (Object.keys(catalogProposed).length === 0) {
        await this.repo.markNeedsReviewOwned({
          jobId,
          claimToken: claim.token,
          resultSummary: {
            ...resultSummary,
            reviewState: 'no_supported_proposals',
          },
          errorCode: 'no_supported_proposals',
          errorMessage: 'No evidence-backed catalog fields could be proposed',
        });
        const needs = await this.repo.getJob(jobId);
        return this.buildJobReviewResponse(needs!, place);
      }

      const localToExcerpt = new Map(
        excerpts.map((e) => [
          String(e.localEvidenceId),
          {
            excerptId: String(e.id),
            sourceId: String(e.sourceId),
            permissionId: String(e.permissionId),
            // Prefer the job-captured permission version when present; fall back
            // to the live permission version loaded with the excerpt.
            permissionVersion: Number(e.permissionVersion),
            approvalReference: String(e.approvalReference),
          },
        ] as const),
      );

      const evidenceAttachments: Array<{
        fieldKey: string;
        sourceId: string;
        classification: string;
        extractionMethod: string;
        approvedReference?: string;
        excerptId: string;
        localEvidenceId: string;
        permissionId: string;
        permissionVersion: number;
      }> = [];
      for (const [fieldKey, raw] of Object.entries(catalogProposed)) {
        const localIds = Array.isArray((raw as { localEvidenceIds?: string[] }).localEvidenceIds)
          ? ((raw as { localEvidenceIds: string[] }).localEvidenceIds)
          : [];
        const isEditorial = Boolean((raw as { editorial?: boolean }).editorial);
        for (const localId of localIds) {
          const cited = localToExcerpt.get(localId);
          if (!cited) {
            throw AppException.conflict(
              `Missing excerpt link for enrichment field citation ${fieldKey}/${localId}`,
            );
          }
          evidenceAttachments.push({
            fieldKey,
            sourceId: cited.sourceId,
            classification: isEditorial ? 'ai_editorial' : 'reported_fact',
            extractionMethod: 'ai_enrichment_mock',
            approvedReference: cited.approvalReference,
            excerptId: cited.excerptId,
            localEvidenceId: localId,
            permissionId: cited.permissionId,
            permissionVersion: cited.permissionVersion,
          });
        }
      }

      // Strip localEvidenceIds before persisting proposed_fields
      const proposedForRevision: Record<string, unknown> = {};
      for (const [key, raw] of Object.entries(catalogProposed)) {
        const entry = raw as Record<string, unknown>;
        proposedForRevision[key] = {
          value: entry.value,
          evidenceIds: [],
          ...(entry.confidence !== undefined ? { confidence: entry.confidence } : {}),
          ...(entry.editorial ? { editorial: true } : {}),
        };
      }

      const expectedBase = Number(job.baseContentRevision);

      try {
        const { job: finalized } = await this.repo.finalizeSuccessOwned({
          jobId,
          claimToken: claim.token,
          entityId: place.id,
          expectedBaseContentRevision: expectedBase,
          intakeRowId: job.intakeRowId,
          excerptIds: job.excerptIds ?? [],
          proposedFields: proposedForRevision,
          evidenceAttachments,
          resultSummary: {
            ...resultSummary,
            reviewState: 'draft_revision_ready',
          },
          actorId: actor.userId,
        });
        return this.buildJobReviewResponse(finalized, place);
      } catch (err) {
        // Atomic rollback already happened; mark retryable failure if claim still owned
        const message = err instanceof Error ? err.message : 'finalize_failed';
        const code =
          err instanceof AppException && /content_revision|identity|Permission/i.test(message)
            ? 'stale_or_permission'
            : 'finalize_failed';
        await this.repo.markJobFailedOwned({
          jobId,
          claimToken: claim.token,
          errorCode: code,
          errorMessage: message.slice(0, 500),
          resultSummary: {
            ...resultSummary,
            reviewState: 'finalize_rolled_back',
          },
        });
        const failed = await this.repo.getJob(jobId);
        return this.buildJobReviewResponse(failed!, place);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'enrichment_failed';
      await this.repo.markJobFailedOwned({
        jobId,
        claimToken: claim.token,
        errorCode: 'provider_or_validation_error',
        errorMessage: message.slice(0, 500),
      });
      const failed = await this.repo.getJob(jobId);
      const place = await this.repo.getPlaceSnapshot(failed!.entityId);
      return this.buildJobReviewResponse(failed!, place!);
    }
  }

  private async buildJobReviewResponse(
    job: {
      id: string;
      intakeRowId: string;
      entityId: string;
      baseContentRevision: number;
      status: string;
      attemptCount: number;
      maxAttempts: number;
      resultSummary: Record<string, unknown>;
      errorCode: string | null;
      errorMessage: string | null;
      outcomeRevisionId: string | null;
      priorRevisionId: string | null;
      fingerprint: string;
      contractVersion: string;
    },
    place: {
      id: string;
      nameEn: string;
      nameAr: string;
      shortDescriptionEn: string | null;
      shortDescriptionAr: string | null;
      descriptionEn: string | null;
      descriptionAr: string | null;
      websiteUrl: string | null;
      addressText: string | null;
      contentRevision: number;
      lifecycleStatus: string;
    },
  ) {
    const revision = job.outcomeRevisionId
      ? await this.provenance.getRevision(job.outcomeRevisionId)
      : null;
    const priorRevision = job.priorRevisionId
      ? await this.provenance.getRevision(job.priorRevisionId)
      : null;
    const protectedFields = await this.repo.listProtectedFieldKeys(place.id);

    return {
      id: job.id,
      intakeRowId: job.intakeRowId,
      entityType: 'place' as const,
      entityId: job.entityId,
      status: job.status,
      attemptCount: job.attemptCount,
      maxAttempts: job.maxAttempts,
      fingerprint: job.fingerprint,
      contractVersion: job.contractVersion,
      baseContentRevision: job.baseContentRevision,
      currentContentRevision: place.contentRevision,
      errorCode: job.errorCode,
      errorMessage: job.errorMessage,
      outcomeRevisionId: job.outcomeRevisionId,
      priorRevisionId: job.priorRevisionId,
      priorRevision: priorRevision
        ? {
            id: priorRevision.id,
            status: priorRevision.status,
            proposedFields: priorRevision.proposedFields,
          }
        : null,
      outcomeRevision: revision
        ? {
            id: revision.id,
            status: revision.status,
            proposedFields: revision.proposedFields,
            baseContentRevision: revision.baseContentRevision,
          }
        : null,
      protectedFields,
      resultSummary: job.resultSummary ?? {},
      currentValues: {
        nameEn: place.nameEn,
        nameAr: place.nameAr,
        shortDescriptionEn: place.shortDescriptionEn,
        shortDescriptionAr: place.shortDescriptionAr,
        descriptionEn: place.descriptionEn,
        descriptionAr: place.descriptionAr,
        websiteUrl: place.websiteUrl,
        addressText: place.addressText,
        lifecycleStatus: place.lifecycleStatus,
        contentRevision: place.contentRevision,
      },
      // Staff may submit for review via existing provenance submit; admin approves/publishes.
      nextActions: {
        canSubmitForReview: revision?.status === 'draft',
        canRetry:
          job.status === 'failed' && job.attemptCount < job.maxAttempts,
        approvalVia: 'POST /v1/admin/catalog/revisions/{id}/approve',
        publishVia: 'POST /v1/admin/catalog/places/{id}/transition',
      },
    };
  }

  private assertStaff(actor: AuthPrincipal) {
    const staff = ['operator', 'administrator', 'super-administrator'] as const;
    if (actor.rolesSource !== 'database' || !actor.roles.some((r) => staff.includes(r as never))) {
      throw AppException.forbidden('Staff authorization required');
    }
  }

  private assertAdmin(actor: AuthPrincipal) {
    if (
      actor.rolesSource !== 'database' ||
      !actor.roles.some((r) => r === 'administrator' || r === 'super-administrator')
    ) {
      throw AppException.forbidden('Administrator authorization required');
    }
  }
}
