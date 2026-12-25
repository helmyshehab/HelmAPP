import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Roles } from '../../common/auth/roles.decorator';
import { AppException } from '../../common/errors/app.exception';
import { TravelerTripPricingInterceptor } from '../../common/http/traveler-trip-pricing.interceptor';
import { ZodValidationPipe } from '../../common/http/zod-validation.pipe';
import type { AuthPrincipal } from '../../infrastructure/ports/auth.port';
import {
  acceptStaffStayQuoteBody,
  issueStaffStayQuoteBody,
  reviseStaffStayQuoteBody,
  type IssueStaffStayQuote,
  type ReviseStaffStayQuote,
} from './domain/staff-stay-quote';
import { StaffStayQuotesService } from './staff-stay-quotes.service';
import { UseInterceptors } from '@nestjs/common';

const uuidParam = new ZodValidationPipe(z.string().uuid());
const listQuery = z.object({ placeId: z.string().uuid().optional() }).strict();

/** Authorized staff issue and revise property-level quotes. Internal cost and notes stay staff-only. */
@Controller('admin/hotel-quotes')
export class StaffStayQuotesAdminController {
  constructor(@Inject(StaffStayQuotesService) private readonly quotes: StaffStayQuotesService) {}

  @Get()
  @Roles('operator', 'administrator', 'super-administrator')
  list(
    @CurrentUser() actor: AuthPrincipal,
    @Query(new ZodValidationPipe(listQuery)) query: z.infer<typeof listQuery>,
  ) {
    return this.quotes.listForStaff(actor, query.placeId);
  }

  @Post()
  @Roles('operator', 'administrator', 'super-administrator')
  issue(
    @CurrentUser() actor: AuthPrincipal,
    @Body(new ZodValidationPipe(issueStaffStayQuoteBody)) body: IssueStaffStayQuote,
  ) {
    return this.quotes.issue(actor, body);
  }

  @Get(':id')
  @Roles('operator', 'administrator', 'super-administrator')
  detail(@CurrentUser() actor: AuthPrincipal, @Param('id', uuidParam) id: string) {
    return this.quotes.getForStaff(actor, id);
  }

  @Patch(':id')
  @Roles('operator', 'administrator', 'super-administrator')
  revise(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', uuidParam) id: string,
    @Body(new ZodValidationPipe(reviseStaffStayQuoteBody)) body: ReviseStaffStayQuote,
  ) {
    return this.quotes.revise(actor, id, body);
  }
}

/** The assigned traveler reviews and accepts the current unexpired quote. */
@Controller('trips/hotel-quotes')
@UseInterceptors(TravelerTripPricingInterceptor)
export class StaffStayQuotesTravelerController {
  constructor(@Inject(StaffStayQuotesService) private readonly quotes: StaffStayQuotesService) {}

  @Get()
  list(@CurrentUser() user: AuthPrincipal | undefined) {
    if (!user) throw AppException.unauthorized();
    return this.quotes.listForTraveler(user.userId);
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthPrincipal | undefined, @Param('id', uuidParam) id: string) {
    if (!user) throw AppException.unauthorized();
    return this.quotes.getForTraveler(user.userId, id);
  }

  @Post(':id/accept')
  @HttpCode(200)
  accept(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id', uuidParam) id: string,
    @Body(new ZodValidationPipe(acceptStaffStayQuoteBody)) body: z.infer<typeof acceptStaffStayQuoteBody>,
  ) {
    if (!user) throw AppException.unauthorized();
    return this.quotes.accept(user.userId, id, body.revision);
  }
}
