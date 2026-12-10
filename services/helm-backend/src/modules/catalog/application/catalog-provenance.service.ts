import { Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { activityPublishReadiness } from '../domain/activity-publish-bar';
import {
  ADMIN_ONLY_TARGETS,
  assertTransition,
  isCreatableStatus,
  type LifecycleStatus,
} from '../domain/lifecycle';
import { CatalogRepository } from '../infrastructure/catalog.repository';
import {
  CatalogProvenanceRepository,
} from '../infrastructure/catalog-provenance.repository';
import type { CatalogContentEntity } from '../infrastructure/content-write.helper';

@Injectable()
export class CatalogProvenanceService {
  constructor(
    @Inject(CatalogProvenanceRepository) private readonly repo: CatalogProvenanceRepository,
    @Inject(CatalogRepository) private readonly catalogRepo: CatalogRepository,
  ) {}

  async createRevision(
    actor: AuthPrincipal,
    input: {
      entity: CatalogContentEntity;
      entityId: string;
      proposedFields: Record<string, unknown>;
    },
  ) {
    this.assertStaff(actor);
    return this.repo.createRevision({
      ...input,
      actorId: actor.userId,
    });
  }

  async listRevisions(
    actor: AuthPrincipal,
    input: {
      entity: CatalogContentEntity;
      entityId: string;
      limit?: number;
      offset?: number;
    },
  ) {
    this.assertStaff(actor);
    return this.repo.listRevisions(input);
  }

  async submitRevision(actor: AuthPrincipal, revisionId: string) {
    this.assertStaff(actor);
    return this.repo.submitRevision(revisionId, actor.userId);
  }

  async rejectRevision(actor: AuthPrincipal, revisionId: string, rejectionReason: string) {
    this.assertAdmin(actor);
    if (!rejectionReason?.trim()) {
      throw AppException.validation('rejectionReason is required');
    }
    return this.repo.rejectRevision(revisionId, actor.userId, rejectionReason.trim());
  }

  async approveRevision(
    actor: AuthPrincipal,
    revisionId: string,
    options?: { failOnProtected?: boolean },
  ) {
    this.assertAdmin(actor);
    return this.repo.approveRevision(revisionId, actor.userId, options);
  }

  async attachFieldEvidence(
    actor: AuthPrincipal,
    input: {
      revisionId: string;
      fieldKey: string;
      classification: string;
      extractionMethod: string;
      sourceId?: string;
      approvedReference?: string;
    },
  ) {
    this.assertStaff(actor);
    if (!input.sourceId && !input.approvedReference?.trim()) {
      throw AppException.validation('sourceId or approvedReference is required');
    }
    return this.repo.attachFieldEvidence({
      ...input,
      actorId: actor.userId,
    });
  }

  async protectField(
    actor: AuthPrincipal,
    input: { entity: CatalogContentEntity; entityId: string; fieldKey: string },
  ) {
    this.assertAdmin(actor);
    return this.repo.protectField({
      ...input,
      actorId: actor.userId,
    });
  }

  async releaseField(
    actor: AuthPrincipal,
    input: {
      entity: CatalogContentEntity;
      entityId: string;
      fieldKey: string;
      releaseReason: string;
    },
  ) {
    this.assertAdmin(actor);
    if (!input.releaseReason?.trim()) {
      throw AppException.validation('releaseReason is required');
    }
    return this.repo.releaseField({
      ...input,
      releaseReason: input.releaseReason.trim(),
      actorId: actor.userId,
    });
  }

  async createExperience(
    actor: AuthPrincipal,
    venuePlaceId: string,
    input: {
      slug: string;
      nameEn: string;
      nameAr: string;
      offeringPlaceId?: string | null;
    },
  ) {
    this.assertStaff(actor);
    return this.repo.createExperience({
      venuePlaceId,
      ...input,
    });
  }

  async listExperiences(actor: AuthPrincipal, venuePlaceId: string) {
    this.assertStaff(actor);
    return this.repo.listExperiencesForVenue(venuePlaceId);
  }

  async getExperience(actor: AuthPrincipal, id: string) {
    this.assertStaff(actor);
    const row = await this.repo.getExperience(id);
    if (!row) throw AppException.notFound('Experience not found');
    return row;
  }

  async transitionExperience(
    actor: AuthPrincipal,
    id: string,
    to: LifecycleStatus,
    rejectionReason?: string,
  ) {
    this.assertStaff(actor);
    const current = await this.repo.getExperience(id);
    if (!current) throw AppException.notFound('Experience not found');
    const from = current.lifecycleStatus as LifecycleStatus;
    try {
      assertTransition(from, to);
    } catch (err) {
      throw AppException.validation(err instanceof Error ? err.message : 'Invalid transition');
    }
    if (ADMIN_ONLY_TARGETS.includes(to)) {
      this.assertAdmin(actor);
    }
    if (!this.isAdmin(actor) && !isCreatableStatus(to) && to !== 'pending_verification') {
      throw AppException.forbidden('Operators cannot perform this lifecycle action');
    }
    if (to === 'rejected' && !rejectionReason?.trim()) {
      throw AppException.validation('rejectionReason is required when rejecting');
    }

    if (to === 'published') {
      const snapshot = await this.catalogRepo.getActivityPublishSnapshot(id);
      if (!snapshot) throw AppException.notFound('Experience venue not found');
      const readiness = activityPublishReadiness(snapshot);
      if (!readiness.ok) {
        throw AppException.validation(
          `Activity publish bar failed: ${readiness.reasons.join(', ')}`,
        );
      }
    }

    const updated = await this.repo.transitionExperience({
      id,
      from,
      to,
      actorId: actor.userId,
      rejectionReason,
    });
    if (!updated) {
      throw AppException.conflict(
        `Experience lifecycle changed concurrently (expected ${from})`,
      );
    }
    return updated;
  }

  private assertStaff(actor: AuthPrincipal) {
    const staff = ['operator', 'administrator', 'super-administrator'] as const;
    if (actor.rolesSource !== 'database' || !actor.roles.some((r) => staff.includes(r as never))) {
      throw AppException.forbidden('Staff authorization required');
    }
  }

  private assertAdmin(actor: AuthPrincipal) {
    if (!this.isAdmin(actor)) {
      throw AppException.forbidden('Administrator authorization required');
    }
  }

  private isAdmin(actor: AuthPrincipal) {
    return (
      actor.rolesSource === 'database' &&
      (actor.roles.includes('administrator') || actor.roles.includes('super-administrator'))
    );
  }
}