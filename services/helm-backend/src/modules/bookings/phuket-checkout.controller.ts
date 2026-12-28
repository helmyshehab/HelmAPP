import { TravelerTripPricingInterceptor } from '../../common/http/traveler-trip-pricing.interceptor';
import { UseInterceptors } from '@nestjs/common';
import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, Post, Query } from '@nestjs/common';
import { Public } from '../../common/auth/public.decorator';
import { z } from 'zod';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { AppException } from '../../common/errors/app.exception';
import { ZodValidationPipe } from '../../common/http/zod-validation.pipe';
import type { AuthPrincipal } from '../../infrastructure/ports/auth.port';
import { PhuketCheckoutService } from './phuket-checkout.service';

function requireUser(user: AuthPrincipal | undefined): AuthPrincipal {
  if (!user) throw AppException.unauthorized();
  return user;
}

const prepareBody = z
  .object({
    draftId: z.string().uuid().optional(),
    previewToken: z.string().min(16).max(128).optional(),
    expectedPlanVersion: z.number().int().min(1).optional(),
    clientRequestKey: z.string().min(8).max(128),
    title: z.string().min(1).max(200).optional(),
  })
  .strict()
  .refine((v) => Boolean(v.draftId || v.previewToken), {
    message: 'draftId or previewToken is required',
  });

const payOfferBody = z
  .object({
    offerToken: z.string().min(16).max(128),
    offerFingerprint: z.string().min(16).max(128),
    clientRequestKey: z.string().min(8).max(128),
    simulateFailure: z.boolean().optional(),
    acknowledgeLivePayment: z.boolean().optional(),
  })
  .strict();

const payBalanceBody = z
  .object({
    clientRequestKey: z.string().min(8).max(128),
    simulateFailure: z.boolean().optional(),
  })
  .strict();

@Controller('planner/checkout')
@UseInterceptors(TravelerTripPricingInterceptor)
export class PhuketCheckoutController {
  constructor(
    @Inject(PhuketCheckoutService) private readonly checkout: PhuketCheckoutService,
  ) {}

  @Post('prepare')
  @HttpCode(HttpStatus.OK)
  prepare(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Body(new ZodValidationPipe(prepareBody)) body: z.infer<typeof prepareBody>,
  ) {
    return this.checkout.prepareOffer(requireUser(user), body);
  }

  @Post('pay')
  @HttpCode(HttpStatus.OK)
  pay(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Body(new ZodValidationPipe(payOfferBody)) body: z.infer<typeof payOfferBody>,
  ) {
    return this.checkout.payOffer(requireUser(user), body);
  }

  @Post('bookings/:id/pay-balance')
  @HttpCode(HttpStatus.OK)
  payBalance(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(payBalanceBody)) body: z.infer<typeof payBalanceBody>,
  ) {
    return this.checkout.payBalance(requireUser(user), id, body);
  }

  @Get('bookings/:id')
  getBooking(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id') id: string,
  ) {
    return this.checkout.getBookingPaymentView(requireUser(user).userId, id);
  }

  @Post('bookings/:id/payment-status')
  @HttpCode(HttpStatus.OK)
  paymentStatus(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id') id: string,
  ) {
    return this.checkout.getBookingPaymentView(requireUser(user).userId, id);
  }

  /** Paymob processed callback. HMAC is required. This is the settlement path. */
  @Public()
  @Post('paymob/callback')
  @HttpCode(HttpStatus.OK)
  paymobCallback(
    @Query('hmac') hmac: string | undefined,
    @Body() body: unknown,
  ) {
    return this.checkout.applyProcessedCallback(body, hmac ?? '');
  }

  /** Browser return is informational only and never marks a payment successful. */
  @Public()
  @Get('paymob/return')
  paymobReturn() {
    return { status: 'pending', paymentUpdated: false };
  }
}
