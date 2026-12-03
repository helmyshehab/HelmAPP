import { Body, Controller, Get, Inject, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../../../common/auth/current-user.decorator';
import { Roles } from '../../../common/auth/roles.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { CatalogEnrichmentService } from '../application/catalog-enrichment.service';

const createPermissionBody = z
  .object({
    sourceId: z.string().uuid().optional(),
    sourceType: z
      .enum([
        'official_website',
        'hotel_website',
        'booking_platform',
        'maps_listing',
        'manual_research',
        'direct_confirmation',
        'partner_feed',
        'other',
      ])
      .optional(),
    sourceName: z.string().min(1).max(200).optional(),
    sourceUrl: z.string().url().max(2000).nullable().optional(),
    approvalReference: z.string().min(4).max(200),
    validUntil: z.string().datetime().nullable().optional(),
    retentionUntil: z.string().datetime(),
    attribution: z.string().max(500).nullable().optional(),
    allowRetrieve: z.boolean().optional(),
    allowRetain: z.boolean().optional(),
    allowModelProcessing: z.boolean().optional(),
    allowTravelerDisplay: z.boolean().optional(),
    notes: z.string().max(2000).nullable().optional(),
  })
  .strict();

const createExcerptBody = z
  .object({
    sourceId: z.string().uuid(),
    permissionId: z.string().uuid(),
    localEvidenceId: z.string().min(2).max(32).regex(/^[a-zA-Z0-9_-]+$/),
    excerptText: z.string().min(1).max(4000),
    fieldHints: z.array(z.string().min(1).max(80)).max(20).optional(),
    entityId: z.string().uuid().optional(),
  })
  .strict();

const startJobBody = z
  .object({
    intakeRowId: z.string().uuid(),
    excerptIds: z.array(z.string().uuid()).min(1).max(12),
  })
  .strict();

@Controller('admin/catalog/enrichment')
export class CatalogEnrichmentController {
  constructor(
    @Inject(CatalogEnrichmentService) private readonly enrichment: CatalogEnrichmentService,
  ) {}

  @Post('permissions')
  @Roles('operator', 'administrator', 'super-administrator')
  createPermission(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodValidationPipe(createPermissionBody)) body: z.infer<typeof createPermissionBody>,
  ) {
    return this.enrichment.createPermission(user, body);
  }

  @Get('permissions')
  @Roles('operator', 'administrator', 'super-administrator')
  listPermissions(@CurrentUser() user: AuthPrincipal) {
    return this.enrichment.listPermissions(user);
  }

  @Get('permissions/:id/excerpts')
  @Roles('operator', 'administrator', 'super-administrator')
  listExcerpts(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    return this.enrichment.listExcerpts(user, id);
  }

  @Post('permissions/:id/revoke')
  @Roles('administrator', 'super-administrator')
  revokePermission(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    return this.enrichment.revokePermission(user, id);
  }

  @Post('excerpts/purge-expired')
  @Roles('operator', 'administrator', 'super-administrator')
  purgeExpired(@CurrentUser() user: AuthPrincipal) {
    return this.enrichment.purgeExpiredExcerpts(user);
  }

  @Post('excerpts')
  @Roles('operator', 'administrator', 'super-administrator')
  createExcerpt(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodValidationPipe(createExcerptBody)) body: z.infer<typeof createExcerptBody>,
  ) {
    return this.enrichment.createExcerpt(user, body);
  }

  @Post('jobs')
  @Roles('operator', 'administrator', 'super-administrator')
  startJob(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodValidationPipe(startJobBody)) body: z.infer<typeof startJobBody>,
  ) {
    return this.enrichment.startFromIntakeRow(user, body);
  }

  @Get('jobs/:id')
  @Roles('operator', 'administrator', 'super-administrator')
  getJob(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    return this.enrichment.getJob(user, id);
  }

  @Post('jobs/:id/retry')
  @Roles('operator', 'administrator', 'super-administrator')
  retryJob(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    return this.enrichment.retryJob(user, id);
  }
}
