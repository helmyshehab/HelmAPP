import { TravelerTripPricingInterceptor } from '../../common/http/traveler-trip-pricing.interceptor';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Roles } from '../../common/auth/roles.decorator';
import { AppException } from '../../common/errors/app.exception';
import { ZodValidationPipe } from '../../common/http/zod-validation.pipe';
import type { AuthPrincipal } from '../../infrastructure/ports/auth.port';
import { BookingDocumentUploadInterceptor } from './booking-document-upload.interceptor';
import {
  demoBookingServiceStatuses,
} from './demo-booking-service-details';
import { DemoTripBookingsService } from './demo-trip-bookings.service';
import { recordThailandStayCancellationBody, recordThailandStayReplacementBody, ThailandStayCancellationService } from './thailand-stay-cancellation.service';

const checkoutBody = z.object({
  draftId: z.string().uuid(),
  quoteId: z.string().uuid(),
}).strict();

const updateServiceBody = z.object({
  status: z.enum(demoBookingServiceStatuses),
  details: z.record(z.string(), z.unknown()).optional(),
  attentionNote: z.string().max(2000).nullable().optional(),
}).strict();

const uuidParam = z.string().uuid();

@Controller('trips/demo-bookings')
@UseInterceptors(TravelerTripPricingInterceptor)
export class DemoTripBookingsController {
  constructor(@Inject(DemoTripBookingsService) private readonly bookings: DemoTripBookingsService) {}

  @Get()
  list(@CurrentUser() user: AuthPrincipal | undefined) {
    if (!user) throw AppException.unauthorized();
    return this.bookings.list(user.userId);
  }

  @Get(':id')
  get(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id') id: string,
  ) {
    if (!user) throw AppException.unauthorized();
    if (!uuidParam.safeParse(id).success) {
      throw AppException.validation('A booking UUID is required');
    }
    return this.bookings.getForOwner(user.userId, id);
  }

  @Post()
  checkout(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Body(new ZodValidationPipe(checkoutBody)) body: z.infer<typeof checkoutBody>,
  ) {
    if (!user) throw AppException.unauthorized();
    return this.bookings.checkout(user.userId, body.draftId, body.quoteId);
  }

  @Get(':id/services/:serviceId/document')
  document(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id') id: string,
    @Param('serviceId') serviceId: string,
  ) {
    if (!user) throw AppException.unauthorized();
    if (!uuidParam.safeParse(id).success || !uuidParam.safeParse(serviceId).success) {
      throw AppException.validation('A booking UUID and service UUID are required');
    }
    return this.bookings.createDocumentDownloadUrl({
      bookingId: id,
      serviceId,
      userId: user.userId,
      asStaff: false,
    });
  }
}

@Controller('admin/trips/demo-bookings')
export class DemoTripBookingStaffController {
  constructor(
    @Inject(DemoTripBookingsService) private readonly bookings: DemoTripBookingsService,
    @Inject(ThailandStayCancellationService) private readonly thailandCancellations: ThailandStayCancellationService,
  ) {}

  @Get()
  @Roles('operator', 'administrator', 'super-administrator')
  list(
    @Query(new ZodValidationPipe(z.object({ id: z.string().uuid().optional() })))
    query: { id?: string },
  ) {
    return this.bookings.listForStaff(query.id);
  }

  @Patch(':id/services/:serviceId')
  @Roles('operator', 'administrator', 'super-administrator')
  updateService(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id') id: string,
    @Param('serviceId') serviceId: string,
    @Body(new ZodValidationPipe(updateServiceBody)) body: z.infer<typeof updateServiceBody>,
  ) {
    if (!user) throw AppException.unauthorized();
    if (!uuidParam.safeParse(id).success || !uuidParam.safeParse(serviceId).success) {
      throw AppException.validation('A booking UUID and service UUID are required');
    }
    return this.bookings.updateService(id, serviceId, user.userId, body);
  }

  @Post(':id/services/:serviceId/cancel')
  @HttpCode(200)
  @Roles('administrator', 'super-administrator')
  recordStayCancellation(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id', new ZodValidationPipe(uuidParam)) id: string,
    @Param('serviceId', new ZodValidationPipe(uuidParam)) serviceId: string,
    @Body(new ZodValidationPipe(recordThailandStayCancellationBody))
    body: z.infer<typeof recordThailandStayCancellationBody>,
  ) {
    if (!user) throw AppException.unauthorized();
    return this.thailandCancellations.record(user, id, serviceId, body);
  }

  @Post(':id/services/:serviceId/rebook')
  @HttpCode(200)
  @Roles('administrator', 'super-administrator')
  recordStayReplacement(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id', new ZodValidationPipe(uuidParam)) id: string,
    @Param('serviceId', new ZodValidationPipe(uuidParam)) serviceId: string,
    @Body(new ZodValidationPipe(recordThailandStayReplacementBody))
    body: z.infer<typeof recordThailandStayReplacementBody>,
  ) {
    if (!user) throw AppException.unauthorized();
    return this.thailandCancellations.rebook(user, id, serviceId, body);
  }

  @Post(':id/services/:serviceId/document')
  @Roles('operator', 'administrator', 'super-administrator')
  @UseInterceptors(BookingDocumentUploadInterceptor())
  uploadDocument(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id') id: string,
    @Param('serviceId') serviceId: string,
    @UploadedFile()
    file:
      | { buffer: Buffer; mimetype: string; originalname: string; size: number }
      | undefined,
  ) {
    if (!user) throw AppException.unauthorized();
    if (!uuidParam.safeParse(id).success || !uuidParam.safeParse(serviceId).success) {
      throw AppException.validation('A booking UUID and service UUID are required');
    }
    if (!file) throw AppException.validation('A document file is required');
    return this.bookings.uploadDocument(id, serviceId, user.userId, file);
  }

  @Get(':id/services/:serviceId/document')
  @Roles('operator', 'administrator', 'super-administrator')
  document(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id') id: string,
    @Param('serviceId') serviceId: string,
  ) {
    if (!user) throw AppException.unauthorized();
    if (!uuidParam.safeParse(id).success || !uuidParam.safeParse(serviceId).success) {
      throw AppException.validation('A booking UUID and service UUID are required');
    }
    return this.bookings.createDocumentDownloadUrl({
      bookingId: id,
      serviceId,
      userId: user.userId,
      asStaff: true,
    });
  }
}
