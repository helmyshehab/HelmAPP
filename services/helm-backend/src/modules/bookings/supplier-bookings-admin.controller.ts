import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Roles } from '../../common/auth/roles.decorator';
import { ZodValidationPipe } from '../../common/http/zod-validation.pipe';
import type { AuthPrincipal } from '../../infrastructure/ports/auth.port';
import { SupplierBookingsService } from './supplier-bookings.service';

const uuidParam = new ZodValidationPipe(z.string().uuid());
const requestBody = z.object({
  serviceId: z.string().uuid(),
  quoteSha256: z.string().regex(/^[0-9a-f]{64}$/),
}).strict();
const cancelBody = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
const listQuery = z.object({ bookingId: z.string().uuid() }).strict();

/** Staff book paid exact-unit stays with their supplier; administrators cancel them. Mock supplier only. */
@Controller('admin/supplier-bookings')
export class SupplierBookingsAdminController {
  constructor(@Inject(SupplierBookingsService) private readonly bookings: SupplierBookingsService) {}

  @Get()
  @Roles('operator', 'administrator', 'super-administrator')
  list(
    @CurrentUser() actor: AuthPrincipal,
    @Query(new ZodValidationPipe(listQuery)) query: z.infer<typeof listQuery>,
  ) {
    return this.bookings.list(actor, query.bookingId);
  }

  @Post()
  @HttpCode(200)
  @Roles('operator', 'administrator', 'super-administrator')
  request(
    @CurrentUser() actor: AuthPrincipal,
    @Body(new ZodValidationPipe(requestBody)) body: z.infer<typeof requestBody>,
  ) {
    return this.bookings.request(actor, body);
  }

  @Post(':supplierBookingId/submit')
  @HttpCode(200)
  @Roles('operator', 'administrator', 'super-administrator')
  submit(@CurrentUser() actor: AuthPrincipal, @Param('supplierBookingId', uuidParam) id: string) {
    return this.bookings.submit(actor, id);
  }

  @Post(':supplierBookingId/cancel')
  @HttpCode(200)
  @Roles('administrator', 'super-administrator')
  cancel(
    @CurrentUser() actor: AuthPrincipal,
    @Param('supplierBookingId', uuidParam) id: string,
    @Body(new ZodValidationPipe(cancelBody)) body: z.infer<typeof cancelBody>,
  ) {
    return this.bookings.cancel(actor, id, body.reason);
  }
}
