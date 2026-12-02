import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../../../common/auth/current-user.decorator';
import { Roles } from '../../../common/auth/roles.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { LIFECYCLE_STATUSES } from '../domain/lifecycle';
import { CatalogProvenanceService } from '../application/catalog-provenance.service';

const entityQuery = z.object({
  entity: z.enum(['place', 'destination', 'experience']),
  entityId: z.string().uuid(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

const createRevisionBody = z.object({
  entity: z.enum(['place', 'destination', 'experience']),
  entityId: z.string().uuid(),
  proposedFields: z.record(z.unknown()),
});

const rejectBody = z.object({
  rejectionReason: z.string().min(1).max(1000),
});

const approveBody = z
  .object({
    failOnProtected: z.boolean().optional(),
  })
  .optional();

const evidenceBody = z.object({
  fieldKey: z.string().min(1).max(120),
  classification: z.enum([
    'reported_fact',
    'verified_fact',
    'administrator_value',
    'ai_editorial',
    'modelled_estimate',
  ]),
  extractionMethod: z.string().min(1).max(200),
  sourceId: z.string().uuid().optional(),
  approvedReference: z.string().min(1).max(500).optional(),
});

const protectBody = z.object({
  entity: z.enum(['place', 'destination', 'experience']),
  entityId: z.string().uuid(),
  fieldKey: z.string().min(1).max(120),
});

const releaseBody = protectBody.extend({
  releaseReason: z.string().min(1).max(500),
});

const createExperienceBody = z.object({
  slug: z.string().min(1).max(120),
  nameEn: z.string().min(1).max(200),
  nameAr: z.string().min(1).max(200),
  offeringPlaceId: z.string().uuid().nullable().optional(),
});

const transitionBody = z.object({
  to: z.enum(LIFECYCLE_STATUSES),
  rejectionReason: z.string().min(1).max(1000).optional(),
});

@Controller('admin/catalog')
export class CatalogProvenanceController {
  constructor(@Inject(CatalogProvenanceService) private readonly provenance: CatalogProvenanceService) {}

  @Post('revisions')
  @Roles('operator', 'administrator', 'super-administrator')
  createRevision(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodValidationPipe(createRevisionBody)) body: z.infer<typeof createRevisionBody>,
  ) {
    return this.provenance.createRevision(user, body);
  }

  @Get('revisions')
  @Roles('operator', 'administrator', 'super-administrator')
  listRevisions(
    @CurrentUser() user: AuthPrincipal,
    @Query(new ZodValidationPipe(entityQuery)) query: z.infer<typeof entityQuery>,
  ) {
    return this.provenance.listRevisions(user, query);
  }

  @Post('revisions/:id/submit')
  @HttpCode(HttpStatus.OK)
  @Roles('operator', 'administrator', 'super-administrator')
  submitRevision(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    return this.provenance.submitRevision(user, id);
  }

  @Post('revisions/:id/reject')
  @HttpCode(HttpStatus.OK)
  @Roles('administrator', 'super-administrator')
  rejectRevision(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(rejectBody)) body: z.infer<typeof rejectBody>,
  ) {
    return this.provenance.rejectRevision(user, id, body.rejectionReason);
  }

  @Post('revisions/:id/approve')
  @HttpCode(HttpStatus.OK)
  @Roles('administrator', 'super-administrator')
  approveRevision(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(approveBody)) body: z.infer<typeof approveBody>,
  ) {
    return this.provenance.approveRevision(user, id, body ?? undefined);
  }

  @Post('revisions/:id/evidence')
  @Roles('operator', 'administrator', 'super-administrator')
  attachEvidence(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') revisionId: string,
    @Body(new ZodValidationPipe(evidenceBody)) body: z.infer<typeof evidenceBody>,
  ) {
    return this.provenance.attachFieldEvidence(user, { revisionId, ...body });
  }

  @Post('protected-fields/protect')
  @Roles('administrator', 'super-administrator')
  protectField(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodValidationPipe(protectBody)) body: z.infer<typeof protectBody>,
  ) {
    return this.provenance.protectField(user, body);
  }

  @Post('protected-fields/release')
  @Roles('administrator', 'super-administrator')
  releaseField(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodValidationPipe(releaseBody)) body: z.infer<typeof releaseBody>,
  ) {
    return this.provenance.releaseField(user, body);
  }

  @Post('places/:venuePlaceId/experiences')
  @Roles('operator', 'administrator', 'super-administrator')
  createExperience(
    @CurrentUser() user: AuthPrincipal,
    @Param('venuePlaceId') venuePlaceId: string,
    @Body(new ZodValidationPipe(createExperienceBody)) body: z.infer<typeof createExperienceBody>,
  ) {
    return this.provenance.createExperience(user, venuePlaceId, body);
  }

  @Get('places/:venuePlaceId/experiences')
  @Roles('operator', 'administrator', 'super-administrator')
  listExperiences(@CurrentUser() user: AuthPrincipal, @Param('venuePlaceId') venuePlaceId: string) {
    return this.provenance.listExperiences(user, venuePlaceId);
  }

  @Get('experiences/:id')
  @Roles('operator', 'administrator', 'super-administrator')
  getExperience(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    return this.provenance.getExperience(user, id);
  }

  @Post('experiences/:id/transition')
  @Roles('operator', 'administrator', 'super-administrator')
  transitionExperience(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(transitionBody)) body: z.infer<typeof transitionBody>,
  ) {
    return this.provenance.transitionExperience(user, id, body.to, body.rejectionReason);
  }
}