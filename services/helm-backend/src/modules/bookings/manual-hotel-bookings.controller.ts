import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Roles } from '../../common/auth/roles.decorator';
import { AppException } from '../../common/errors/app.exception';
import { TravelerTripPricingInterceptor } from '../../common/http/traveler-trip-pricing.interceptor';
import { ZodValidationPipe } from '../../common/http/zod-validation.pipe';
import type { AuthPrincipal } from '../../infrastructure/ports/auth.port';
import { BookingDocumentUploadInterceptor } from './booking-document-upload.interceptor';
import {
  cancelManualStayBody,
  recordManualReservationBody,
  type CancelManualStay,
  type RecordManualReservation,
} from './domain/manual-stay-reservation';
import { ManualHotelBookingsService } from './manual-hotel-bookings.service';

const uuidParam = new ZodValidationPipe(z.string().uuid());
const acceptBody = z.object({ version: z.string().regex(/^[0-9a-f]{64}$/) }).strict();

/** Operations records stays it booked with the hotel outside HELM and confirms them. No supplier call or payment. */
@Controller('admin/hotel-bookings')
export class ManualHotelBookingsAdminController {
  constructor(@Inject(ManualHotelBookingsService) private readonly bookings: ManualHotelBookingsService) {}

  @Get()
  @Roles('operator', 'administrator', 'super-administrator')
  queue(@CurrentUser() actor: AuthPrincipal) {
    return this.bookings.queue(actor);
  }

  @Get(':serviceId')
  @Roles('operator', 'administrator', 'super-administrator')
  detail(@CurrentUser() actor: AuthPrincipal, @Param('serviceId', uuidParam) serviceId: string) {
    return this.bookings.detail(actor, serviceId);
  }

  @Put(':serviceId/reservation')
  @Roles('operator', 'administrator', 'super-administrator')
  record(
    @CurrentUser() actor: AuthPrincipal,
    @Param('serviceId', uuidParam) serviceId: string,
    @Body(new ZodValidationPipe(recordManualReservationBody)) body: RecordManualReservation,
  ) {
    return this.bookings.record(actor, serviceId, body);
  }

  @Post(':serviceId/voucher')
  @HttpCode(200)
  @Roles('operator', 'administrator', 'super-administrator')
  @UseInterceptors(BookingDocumentUploadInterceptor())
  uploadVoucher(
    @CurrentUser() actor: AuthPrincipal,
    @Param('serviceId', uuidParam) serviceId: string,
    @UploadedFile() file: { buffer: Buffer; mimetype: string; originalname: string; size: number } | undefined,
  ) {
    if (!file) throw AppException.validation('A PDF voucher file is required');
    return this.bookings.uploadVoucher(actor, serviceId, file);
  }

  @Post(':serviceId/confirm')
  @HttpCode(200)
  @Roles('operator', 'administrator', 'super-administrator')
  confirm(@CurrentUser() actor: AuthPrincipal, @Param('serviceId', uuidParam) serviceId: string) {
    return this.bookings.confirm(actor, serviceId);
  }

  @Post(':serviceId/cancel')
  @HttpCode(200)
  @Roles('operator', 'administrator', 'super-administrator')
  cancel(
    @CurrentUser() actor: AuthPrincipal,
    @Param('serviceId', uuidParam) serviceId: string,
    @Body(new ZodValidationPipe(cancelManualStayBody)) body: CancelManualStay,
  ) {
    return this.bookings.cancel(actor, serviceId, body);
  }
}

/** The traveler reviews and accepts hotel terms that differ from what they accepted at checkout. */
@Controller('trips/demo-bookings')
@UseInterceptors(TravelerTripPricingInterceptor)
export class ManualHotelChangeController {
  constructor(@Inject(ManualHotelBookingsService) private readonly bookings: ManualHotelBookingsService) {}

  @Get(':id/services/:serviceId/hotel-change')
  change(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id', uuidParam) id: string,
    @Param('serviceId', uuidParam) serviceId: string,
  ) {
    if (!user) throw AppException.unauthorized();
    return this.bookings.travelerChange(user.userId, id, serviceId);
  }

  @Post(':id/services/:serviceId/hotel-change/accept')
  @HttpCode(200)
  accept(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id', uuidParam) id: string,
    @Param('serviceId', uuidParam) serviceId: string,
    @Body(new ZodValidationPipe(acceptBody)) body: z.infer<typeof acceptBody>,
  ) {
    if (!user) throw AppException.unauthorized();
    return this.bookings.acceptTravelerChange(user.userId, id, serviceId, body.version);
  }
}
