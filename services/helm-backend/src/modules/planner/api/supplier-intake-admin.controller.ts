import { Body, Controller, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../../../common/auth/current-user.decorator';
import { Roles } from '../../../common/auth/roles.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { SupplierIntakeService } from '../application/supplier-intake.service';

const uuidParam = new ZodValidationPipe(z.string().uuid());
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const mappingsPreview = z.object({ mappings: z.unknown() }).strict();
const mappingsApply = z.object({ previewDigest: digest, mappings: z.unknown() }).strict();
const mappingReject = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
const quotePreview = z.object({ quote: z.unknown() }).strict();
const quoteApply = z.object({ previewDigest: digest, quote: z.unknown() }).strict();

/** Staff intake: preview, then explicitly apply, supplier mappings and single-stay exact-unit quotes. */
@Controller('admin/supplier-intake')
export class SupplierIntakeAdminController {
  constructor(@Inject(SupplierIntakeService) private readonly intake: SupplierIntakeService) {}

  @Post('mappings/preview')
  @HttpCode(200)
  @Roles('operator', 'administrator', 'super-administrator')
  previewMappings(
    @CurrentUser() actor: AuthPrincipal,
    @Body(new ZodValidationPipe(mappingsPreview)) body: z.infer<typeof mappingsPreview>,
  ) {
    return this.intake.previewMappings(actor, body.mappings);
  }

  @Post('mappings/apply')
  @HttpCode(200)
  @Roles('administrator', 'super-administrator')
  applyMappings(
    @CurrentUser() actor: AuthPrincipal,
    @Body(new ZodValidationPipe(mappingsApply)) body: z.infer<typeof mappingsApply>,
  ) {
    return this.intake.applyMappings(actor, body);
  }

  @Post('mappings/:mappingId/reject')
  @HttpCode(200)
  @Roles('administrator', 'super-administrator')
  rejectMapping(
    @CurrentUser() actor: AuthPrincipal,
    @Param('mappingId', uuidParam) mappingId: string,
    @Body(new ZodValidationPipe(mappingReject)) body: z.infer<typeof mappingReject>,
  ) {
    return this.intake.rejectMapping(actor, mappingId, body.reason);
  }

  @Post('quotes/preview')
  @HttpCode(200)
  @Roles('operator', 'administrator', 'super-administrator')
  previewQuote(
    @CurrentUser() actor: AuthPrincipal,
    @Body(new ZodValidationPipe(quotePreview)) body: z.infer<typeof quotePreview>,
  ) {
    return this.intake.previewQuote(actor, body.quote);
  }

  @Post('quotes/apply')
  @HttpCode(200)
  @Roles('operator', 'administrator', 'super-administrator')
  applyQuote(
    @CurrentUser() actor: AuthPrincipal,
    @Body(new ZodValidationPipe(quoteApply)) body: z.infer<typeof quoteApply>,
  ) {
    return this.intake.applyQuote(actor, body);
  }
}
