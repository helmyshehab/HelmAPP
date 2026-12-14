import { Body, Controller, Inject, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../../../common/auth/current-user.decorator';
import { Roles } from '../../../common/auth/roles.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { ThailandExpansionLiveService } from '../application/thailand-expansion-live.service';

const confirmation = z.object({
  serviceKey: z.string().min(1).max(150),
  serviceDate: z.string().date(),
  totalMinor: z.number().int().positive().max(2147483647),
  currency: z.enum(['EGP', 'USD', 'THB']),
  sourceRef: z.string().trim().min(1).max(500),
  expiresAt: z.string().datetime({ offset: true }),
}).strict();

@Controller('admin/planner/thailand/supplier-quotes')
export class ThailandExpansionSupplierQuotesController {
  constructor(@Inject(ThailandExpansionLiveService) private readonly live: ThailandExpansionLiveService) {}

  @Post()
  @Roles('operator', 'administrator', 'super-administrator')
  confirm(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Body(new ZodValidationPipe(confirmation)) body: z.infer<typeof confirmation>,
  ) {
    if (!user) throw AppException.unauthorized();
    return this.live.recordSupplierQuote(user.userId, body);
  }
}
