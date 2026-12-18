import { Body, Controller, Get, Inject, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../../../common/auth/current-user.decorator';
import { Roles } from '../../../common/auth/roles.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { ManualPriceOverrideService } from '../../pricing/application/manual-price-override.service';
import {
  manualOverrideApprovalSchema,
  manualOverrideReleaseSchema,
} from '../../pricing/domain/unit-rate-input';
import { AccommodationUnitEvidenceService } from '../application/accommodation-unit-evidence.service';
import {
  linkUnitEvidenceSchema,
  recordUnitEvidenceSchema,
} from '../domain/accommodation-unit-evidence';

const uuidParam = new ZodValidationPipe(z.string().uuid());

@Controller('admin/catalog/accommodation-units')
export class AccommodationUnitAdminController {
  constructor(
    @Inject(AccommodationUnitEvidenceService) private readonly evidence: AccommodationUnitEvidenceService,
    @Inject(ManualPriceOverrideService) private readonly overrides: ManualPriceOverrideService,
  ) {}

  @Get(':unitId/evidence')
  @Roles('operator', 'administrator', 'super-administrator')
  getEvidence(
    @CurrentUser() actor: AuthPrincipal,
    @Param('unitId', uuidParam) unitId: string,
  ) {
    return this.evidence.getUnitEvidence(actor, unitId);
  }

  @Post(':unitId/evidence')
  @Roles('operator', 'administrator', 'super-administrator')
  recordEvidence(
    @CurrentUser() actor: AuthPrincipal,
    @Param('unitId', uuidParam) unitId: string,
    @Body(new ZodValidationPipe(recordUnitEvidenceSchema)) body: z.infer<typeof recordUnitEvidenceSchema>,
  ) {
    return this.evidence.recordEvidence(actor, unitId, body);
  }

  @Put(':unitId/evidence-links')
  @Roles('administrator', 'super-administrator')
  linkEvidence(
    @CurrentUser() actor: AuthPrincipal,
    @Param('unitId', uuidParam) unitId: string,
    @Body(new ZodValidationPipe(linkUnitEvidenceSchema)) body: z.infer<typeof linkUnitEvidenceSchema>,
  ) {
    return this.evidence.linkEvidence(actor, unitId, body);
  }

  @Get(':unitId/manual-prices')
  @Roles('operator', 'administrator', 'super-administrator')
  listManualPrices(
    @CurrentUser() actor: AuthPrincipal,
    @Param('unitId', uuidParam) unitId: string,
  ) {
    return this.overrides.list(actor, unitId);
  }

  @Post(':unitId/offers/:offerId/manual-prices')
  @Roles('administrator', 'super-administrator')
  approveManualPrice(
    @CurrentUser() actor: AuthPrincipal,
    @Param('unitId', uuidParam) unitId: string,
    @Param('offerId', uuidParam) offerId: string,
    @Body(new ZodValidationPipe(manualOverrideApprovalSchema)) body: z.infer<typeof manualOverrideApprovalSchema>,
  ) {
    return this.overrides.approve(actor, unitId, offerId, body);
  }

  @Post(':unitId/offers/:offerId/manual-prices/:rateVersionId/release')
  @Roles('administrator', 'super-administrator')
  releaseManualPrice(
    @CurrentUser() actor: AuthPrincipal,
    @Param('unitId', uuidParam) unitId: string,
    @Param('offerId', uuidParam) offerId: string,
    @Param('rateVersionId', uuidParam) rateVersionId: string,
    @Body(new ZodValidationPipe(manualOverrideReleaseSchema)) body: z.infer<typeof manualOverrideReleaseSchema>,
  ) {
    return this.overrides.release(actor, unitId, offerId, rateVersionId, body.reason);
  }
}
