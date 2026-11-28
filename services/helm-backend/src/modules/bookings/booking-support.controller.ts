import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Roles } from '../../common/auth/roles.decorator';
import { AppException } from '../../common/errors/app.exception';
import { ZodValidationPipe } from '../../common/http/zod-validation.pipe';
import type { AuthPrincipal } from '../../infrastructure/ports/auth.port';
import { BookingSupportService } from './booking-support.service';

const uuidParam = z.string().uuid();

const postMessageBody = z.object({
  body: z.string().min(1).max(4000),
  clientRequestKey: z.string().min(8).max(128),
}).strict();

@Controller('support/threads')
export class BookingSupportController {
  constructor(
    @Inject(BookingSupportService) private readonly support: BookingSupportService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthPrincipal | undefined) {
    if (!user) throw AppException.unauthorized();
    return this.support.listForTraveler(user.userId);
  }

  @Get('by-booking/:bookingId')
  getByBooking(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('bookingId') bookingId: string,
  ) {
    if (!user) throw AppException.unauthorized();
    if (!uuidParam.safeParse(bookingId).success) {
      throw AppException.validation('A booking UUID is required');
    }
    return this.support.getByBookingForTraveler(user.userId, bookingId);
  }

  @Get(':threadId')
  get(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('threadId') threadId: string,
  ) {
    if (!user) throw AppException.unauthorized();
    if (!uuidParam.safeParse(threadId).success) {
      throw AppException.validation('A support thread UUID is required');
    }
    return this.support.getForTraveler(user.userId, threadId);
  }

  @Post('by-booking/:bookingId/messages')
  @HttpCode(200)
  postMessage(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('bookingId') bookingId: string,
    @Body(new ZodValidationPipe(postMessageBody)) body: z.infer<typeof postMessageBody>,
  ) {
    if (!user) throw AppException.unauthorized();
    if (!uuidParam.safeParse(bookingId).success) {
      throw AppException.validation('A booking UUID is required');
    }
    return this.support.postTravelerMessage({
      userId: user.userId,
      bookingId,
      body: body.body,
      clientRequestKey: body.clientRequestKey,
    });
  }
}

@Controller('admin/support/threads')
export class BookingSupportStaffController {
  constructor(
    @Inject(BookingSupportService) private readonly support: BookingSupportService,
  ) {}

  @Get()
  @Roles('operator', 'administrator', 'super-administrator')
  list() {
    return this.support.listForStaff();
  }

  @Get(':threadId')
  @Roles('operator', 'administrator', 'super-administrator')
  get(@Param('threadId') threadId: string) {
    if (!uuidParam.safeParse(threadId).success) {
      throw AppException.validation('A support thread UUID is required');
    }
    return this.support.getForStaff(threadId);
  }

  @Post(':threadId/messages')
  @HttpCode(200)
  @Roles('operator', 'administrator', 'super-administrator')
  postMessage(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('threadId') threadId: string,
    @Body(new ZodValidationPipe(postMessageBody)) body: z.infer<typeof postMessageBody>,
  ) {
    if (!user) throw AppException.unauthorized();
    if (!uuidParam.safeParse(threadId).success) {
      throw AppException.validation('A support thread UUID is required');
    }
    return this.support.postStaffMessage({
      staffUserId: user.userId,
      threadId,
      body: body.body,
      clientRequestKey: body.clientRequestKey,
    });
  }
}
