import { Body, Controller, Get, Inject, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../../../common/auth/current-user.decorator';
import { Roles } from '../../../common/auth/roles.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { AccommodationCandidateReviewService } from '../application/accommodation-candidate-review.service';

const link = z.object({
  placeId: z.string().uuid(),
  market: z.enum(['eg', 'us']),
  note: z.string().trim().min(12).max(1000),
}).strict();

@Controller('admin/catalog/accommodation-candidates')
export class AccommodationCandidateReviewController {
  constructor(@Inject(AccommodationCandidateReviewService) private readonly review: AccommodationCandidateReviewService) {}

  @Get()
  @Roles('operator', 'administrator', 'super-administrator')
  list() { return this.review.list(); }

  @Post(':helmId/provider-link')
  @Roles('administrator', 'super-administrator')
  linkPublished(
    @CurrentUser() actor: AuthPrincipal,
    @Param('helmId') helmId: string,
    @Body(new ZodValidationPipe(link)) body: z.infer<typeof link>,
  ) {
    return this.review.linkPublished({ ...body, helmId, actorId: actor.userId });
  }
}
