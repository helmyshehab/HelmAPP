import { Body, Controller, HttpCode, HttpStatus, Inject, Post } from '@nestjs/common';
import { z } from 'zod';
import { Roles } from '../../../common/auth/roles.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import { PlannerStayComparisonService } from '../application/planner-stay-comparison.service';
import { assertCalendarDate } from '../domain/normalize';

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .superRefine((value, ctx) => {
    try {
      assertCalendarDate(value, ctx.path.join('.') || 'date');
    } catch (error) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: error instanceof Error ? error.message : 'Invalid calendar date',
      });
    }
  });

const stayComparisonBody = z
  .object({
    destination: z.enum(['phuket', 'bangkok', 'chiang-mai']),
    checkIn: isoDate,
    checkOut: isoDate,
    adults: z.number().int().min(1).max(20),
    childrenAges: z.array(z.number().int().min(0).max(17)).max(19).optional(),
    placeId: z.string().uuid().optional(),
    requirePrivatePoolVilla: z.boolean().optional(),
    restrictions: z
      .object({
        accessibility: z.array(z.string().min(1).max(64)).max(20).optional(),
        minAgeYears: z.number().int().min(0).max(21).optional(),
        excludedPlaceIds: z.array(z.string().uuid()).max(50).optional(),
        excludedTags: z.array(z.string().min(1).max(64)).max(50).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((body) => body.checkOut > body.checkIn, {
    message: 'checkOut must be after checkIn',
    path: ['checkOut'],
  });

/** Staff preview: stay component prices are not shown to travelers. */
@Controller('admin/planner')
export class PlannerStayComparisonAdminController {
  constructor(
    @Inject(PlannerStayComparisonService) private readonly comparison: PlannerStayComparisonService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  @Post('stay-comparison')
  @HttpCode(HttpStatus.OK)
  @Roles('operator', 'administrator', 'super-administrator')
  compare(@Body(new ZodValidationPipe(stayComparisonBody)) body: z.infer<typeof stayComparisonBody>) {
    if (!this.env.PLANNER_DETERMINISTIC_ENABLED || this.env.PLANNER_STAY_COMPARISON_ENABLED !== 'true') {
      throw AppException.notFound('Stay comparison is not enabled');
    }
    return this.comparison.compare(body);
  }
}
