import { Body, Controller, HttpCode, HttpStatus, Inject, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../../../common/auth/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { PlannerGenerateService } from '../application/planner-generate.service';
import { assertCalendarDate } from '../domain/normalize';

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .superRefine((value, ctx) => {
    try {
      assertCalendarDate(value, ctx.path.join('.') || 'date');
    } catch (error) {
      const detail =
        error instanceof AppException
          ? error.detail ?? error.message
          : error instanceof Error
            ? error.message
            : 'Invalid calendar date';
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: detail });
    }
  });

const plannerGenerateBody = z
  .object({
    destination: z.enum(['phuket', 'help_me_choose']),
    dateMode: z.enum(['exact', 'flexible_month', 'flexible_range']),
    checkIn: isoDate.optional(),
    checkOut: isoDate.optional(),
    nights: z.number().int().min(1).max(14).optional(),
    preferredMonth: z.number().int().min(1).max(12).optional(),
    preferredYear: z.number().int().min(2024).max(2100).optional(),
    flexibleFrom: isoDate.optional(),
    flexibleTo: isoDate.optional(),
    adults: z.number().int().min(1).max(20),
    childrenAges: z.array(z.number().int().min(0).max(17)).max(19).optional(),
    requireWholeUnit: z.boolean().optional(),
    occupancyCode: z.string().min(1).max(16).optional(),
    budgetAmountMinor: z.number().int().min(0).optional(),
    budgetCurrency: z.string().min(3).max(3).optional(),
    budgetKind: z.enum(['target', 'hard_cap']).optional(),
    budgetInclusions: z
      .array(z.enum(['stays', 'activities', 'flights', 'transfers', 'meals', 'other']))
      .min(1)
      .optional(),
    interests: z
      .array(z.enum(['culture', 'adventure', 'food', 'nature', 'nightlife']))
      .max(5)
      .optional(),
    pace: z.enum(['relaxed', 'balanced', 'packed']).optional(),
    restrictions: z
      .object({
        dietary: z.array(z.string().min(1).max(64)).max(20).optional(),
        accessibility: z.array(z.string().min(1).max(64)).max(20).optional(),
        minAgeYears: z.number().int().min(0).max(21).optional(),
        safety: z.array(z.string().min(1).max(64)).max(20).optional(),
        excludedPlaceIds: z.array(z.string().uuid()).max(50).optional(),
        excludedExperienceIds: z.array(z.string().uuid()).max(50).optional(),
        excludedTags: z.array(z.string().min(1).max(64)).max(50).optional(),
      })
      .strict()
      .optional(),
    marketCode: z.string().min(2).max(32).optional(),
    displayCurrency: z.string().min(3).max(3).optional(),
    asOfDate: isoDate.optional(),
  })
  .strict();

function requireUser(user: AuthPrincipal | undefined): AuthPrincipal {
  if (!user?.userId) {
    throw AppException.unauthorized();
  }
  return user;
}

@Controller('planner')
export class PlannerController {
  constructor(
    @Inject(PlannerGenerateService) private readonly planner: PlannerGenerateService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  @Post('generate')
  @HttpCode(HttpStatus.OK)
  generate(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Body(new ZodValidationPipe(plannerGenerateBody))
    body: z.infer<typeof plannerGenerateBody>,
  ) {
    requireUser(user);
    if (!this.env.PLANNER_DETERMINISTIC_ENABLED) {
      throw AppException.notFound('Deterministic planner is not enabled');
    }
    return this.planner.generate(body);
  }
}
