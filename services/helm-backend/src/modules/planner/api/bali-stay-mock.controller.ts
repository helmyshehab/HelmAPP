import { Body, Controller, HttpCode, HttpStatus, Inject, Post, UseInterceptors } from '@nestjs/common';
import { CurrentUser } from '../../../common/auth/current-user.decorator';
import { Roles } from '../../../common/auth/roles.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { TravelerTripPricingInterceptor } from '../../../common/http/traveler-trip-pricing.interceptor';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { BaliStayMockService } from '../application/bali-stay-mock.service';
import { baliStayMockRequest, travelerBaliStayQuote, type BaliStayMockRequest } from '../domain/bali-stay-mock';

@Controller('planner/bali')
@UseInterceptors(TravelerTripPricingInterceptor)
export class BaliStayMockController {
  constructor(@Inject(BaliStayMockService) private readonly bali: BaliStayMockService) {}

  @Post('stay-quote')
  @HttpCode(HttpStatus.OK)
  async quote(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Body(new ZodValidationPipe(baliStayMockRequest)) body: BaliStayMockRequest,
  ) {
    if (!user?.userId) throw AppException.unauthorized();
    return travelerBaliStayQuote(await this.bali.quote(body));
  }
}

/** Staff view of the same quote, with each stay and transfer cost line. */
@Controller('admin/planner/bali')
export class BaliStayMockAdminController {
  constructor(@Inject(BaliStayMockService) private readonly bali: BaliStayMockService) {}

  @Post('stay-quote')
  @HttpCode(HttpStatus.OK)
  @Roles('operator', 'administrator', 'super-administrator')
  quote(@Body(new ZodValidationPipe(baliStayMockRequest)) body: BaliStayMockRequest) {
    return this.bali.quote(body);
  }
}
