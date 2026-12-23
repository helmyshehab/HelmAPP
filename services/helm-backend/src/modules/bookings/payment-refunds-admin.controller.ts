import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Roles } from '../../common/auth/roles.decorator';
import { ZodValidationPipe } from '../../common/http/zod-validation.pipe';
import type { AuthPrincipal } from '../../infrastructure/ports/auth.port';
import { PaymentRefundsService } from './payment-refunds.service';

const uuidParam = new ZodValidationPipe(z.string().uuid());
const requestBody = z.object({
  bookingId: z.string().uuid(),
  paymentIntentId: z.string().uuid(),
  amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  reason: z.string().trim().min(1).max(500),
  clientRequestKey: z.string().regex(/^\S{8,200}$/),
}).strict();
const listQuery = z.object({ bookingId: z.string().uuid() }).strict();

/** Administrators refund travelers; staff can read the refund ledger. Mock payments only. */
@Controller('admin/refunds')
export class PaymentRefundsAdminController {
  constructor(@Inject(PaymentRefundsService) private readonly refunds: PaymentRefundsService) {}

  @Get()
  @Roles('operator', 'administrator', 'super-administrator')
  list(
    @CurrentUser() actor: AuthPrincipal,
    @Query(new ZodValidationPipe(listQuery)) query: z.infer<typeof listQuery>,
  ) {
    return this.refunds.list(actor, query.bookingId);
  }

  @Post()
  @HttpCode(200)
  @Roles('administrator', 'super-administrator')
  request(
    @CurrentUser() actor: AuthPrincipal,
    @Body(new ZodValidationPipe(requestBody)) body: z.infer<typeof requestBody>,
  ) {
    return this.refunds.request(actor, body);
  }

  @Post(':refundId/retry')
  @HttpCode(200)
  @Roles('administrator', 'super-administrator')
  retry(@CurrentUser() actor: AuthPrincipal, @Param('refundId', uuidParam) id: string) {
    return this.refunds.retry(actor, id);
  }
}
