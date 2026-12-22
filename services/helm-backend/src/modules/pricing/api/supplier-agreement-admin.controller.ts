import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../../../common/auth/current-user.decorator';
import { Roles } from '../../../common/auth/roles.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { SupplierAgreementService } from '../application/supplier-agreement.service';
import { isoDateSchema } from '../domain/supplier-agreement-input';

const uuidParam = new ZodValidationPipe(z.string().uuid());
const supplierCode = z.string().trim().min(1).max(100);
const listQuery = z.object({ supplier: supplierCode }).strict();
const authorityQuery = z.object({ supplier: supplierCode, date: isoDateSchema }).strict();
const verifyBody = z.object({ retrievedOn: isoDateSchema.optional() }).strict();
const reasonBody = z.object({ reason: z.string().trim().min(1).max(500) }).strict();

/** Staff record supplier agreements; administrators verify, reject, or revoke them. */
@Controller('admin/supplier-agreements')
export class SupplierAgreementAdminController {
  constructor(@Inject(SupplierAgreementService) private readonly agreements: SupplierAgreementService) {}

  @Get()
  @Roles('operator', 'administrator', 'super-administrator')
  list(
    @CurrentUser() actor: AuthPrincipal,
    @Query(new ZodValidationPipe(listQuery)) query: z.infer<typeof listQuery>,
  ) {
    return this.agreements.list(actor, query.supplier);
  }

  @Get('authority')
  @Roles('operator', 'administrator', 'super-administrator')
  authority(
    @CurrentUser() actor: AuthPrincipal,
    @Query(new ZodValidationPipe(authorityQuery)) query: z.infer<typeof authorityQuery>,
  ) {
    return this.agreements.authorityFor(actor, query.supplier, query.date);
  }

  @Post()
  @Roles('operator', 'administrator', 'super-administrator')
  recordClaim(@CurrentUser() actor: AuthPrincipal, @Body() body: unknown) {
    return this.agreements.recordClaim(actor, body);
  }

  @Post(':agreementId/verify')
  @HttpCode(200)
  @Roles('administrator', 'super-administrator')
  verify(
    @CurrentUser() actor: AuthPrincipal,
    @Param('agreementId', uuidParam) agreementId: string,
    @Body(new ZodValidationPipe(verifyBody)) body: z.infer<typeof verifyBody>,
  ) {
    return this.agreements.verify(actor, agreementId, body);
  }

  @Post(':agreementId/reject')
  @HttpCode(200)
  @Roles('administrator', 'super-administrator')
  reject(
    @CurrentUser() actor: AuthPrincipal,
    @Param('agreementId', uuidParam) agreementId: string,
    @Body(new ZodValidationPipe(reasonBody)) body: z.infer<typeof reasonBody>,
  ) {
    return this.agreements.reject(actor, agreementId, body.reason);
  }

  @Post(':agreementId/revoke')
  @HttpCode(200)
  @Roles('administrator', 'super-administrator')
  revoke(
    @CurrentUser() actor: AuthPrincipal,
    @Param('agreementId', uuidParam) agreementId: string,
    @Body(new ZodValidationPipe(reasonBody)) body: z.infer<typeof reasonBody>,
  ) {
    return this.agreements.revoke(actor, agreementId, body.reason);
  }
}
