import { previewThailandExpansion, priceThailandExpansionDemo, thailandExpansionRequest } from '../domain/thailand-expansion-preview';
import { buildThailandExpansionItinerary } from '../application/thailand-expansion-itinerary';
import { ThailandExpansionLiveService } from '../application/thailand-expansion-live.service';
import { PlannerRepository } from '../infrastructure/planner.repository';
import { TravelerTripPricingInterceptor } from '../../../common/http/traveler-trip-pricing.interceptor';
import { UseInterceptors } from '@nestjs/common';
import type { EstimateResult } from '../../pricing/domain/estimate-types';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../../../common/auth/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { PlannerDraftsService } from '../application/planner-drafts.service';
import { HotelLiveQuotesService } from '../application/hotel-live-quotes.service';
import { PhuketLiveQuotePilotService } from '../application/phuket-live-quote-pilot.service';
import { LiveItinerarySearchOrchestrator } from '../application/live-itinerary-search.orchestrator';
import { PlannerGenerateService } from '../application/planner-generate.service';
import { PlannerCuratedItineraryService } from '../application/planner-curated-itinerary.service';
import { PlannerPersonalizeService } from '../application/planner-personalize.service';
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
    destination: z.enum(['phuket', 'bangkok', 'chiang-mai', 'help_me_choose']),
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
    departureAirportCode: z
      .string()
      .trim()
      .length(3)
      .regex(/^[A-Za-z]{3}$/)
      .transform((v) => v.toUpperCase())
      .optional(),
    clientRequestKey: z.string().min(8).max(128).optional(),
    thailandComboChoice: z.enum(['base', 'flight_upgrade', 'hotel_upgrade', 'activity_add']).optional(),
    segments: z
      .array(
        z
          .object({
            destination: z.enum(['bangkok', 'phuket']),
            nights: z.number().int().min(1).max(14),
            stayAreaSlug: z.string().min(1).max(64).optional(),
          })
          .strict(),
      )
      .min(2)
      .max(2)
      .optional(),
  })
  .strict();

const savePreviewBody = z
  .object({
    clientRequestKey: z.string().min(8).max(128).optional(),
    title: z.string().min(1).max(120).optional(),
  })
  .strict();

const expectedVersionBody = z
  .object({
    expectedPlanVersion: z.number().int().min(1),
  })
  .strict();

const replaceStayBody = expectedVersionBody
  .extend({
    unitId: z.string().uuid(),
    offerId: z.string().uuid().optional(),
  })
  .strict();

const replaceExperienceBody = expectedVersionBody
  .extend({
    experienceId: z.string().uuid(),
    offerId: z.string().uuid(),
    replaceExperienceId: z.string().uuid().optional(),
  })
  .strict();

const removeExperienceBody = expectedVersionBody
  .extend({
    experienceId: z.string().uuid(),
  })
  .strict();

const regenerateDayBody = expectedVersionBody
  .extend({
    dayNumber: z.number().int().min(1).max(15),
  })
  .strict();

const acceptRefreshBody = expectedVersionBody
  .extend({
    previewToken: z.string().min(32).max(128),
  })
  .strict();

const curatedCustomizeBody = z
  .object({
    replaceStopId: z.string().min(1).max(128),
    alternativeId: z.string().min(1).max(128),
  })
  .strict();

function requireUser(user: AuthPrincipal | undefined): AuthPrincipal {
  if (!user?.userId) {
    throw AppException.unauthorized();
  }
  return user;
}

@Controller('planner')
@UseInterceptors(TravelerTripPricingInterceptor)
export class PlannerController {
  constructor(
    @Inject(PlannerGenerateService) private readonly planner: PlannerGenerateService,
    @Inject(PlannerPersonalizeService)
    private readonly personalizeService: PlannerPersonalizeService,
    @Inject(PlannerCuratedItineraryService)
    private readonly curatedItineraries: PlannerCuratedItineraryService,
    @Inject(PlannerDraftsService) private readonly drafts: PlannerDraftsService,
    @Inject(HotelLiveQuotesService) private readonly hotelQuotes: HotelLiveQuotesService,
    @Inject(PhuketLiveQuotePilotService) private readonly liveQuotePilot: PhuketLiveQuotePilotService,
    @Inject(LiveItinerarySearchOrchestrator)
    private readonly liveSearch: LiveItinerarySearchOrchestrator,
    @Inject(PlannerRepository) private readonly plannerRepository: PlannerRepository,
    @Inject(APP_ENV) private readonly env: AppEnv,
    @Inject(ThailandExpansionLiveService) private readonly thailandLive: ThailandExpansionLiveService,
  ) {}

  @Get('curated-itineraries/:destinationSlug')
  @HttpCode(HttpStatus.OK)
  listCuratedItineraries(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('destinationSlug') destinationSlug: string,
  ) {
    requireUser(user);
    if (!this.env.PLANNER_DETERMINISTIC_ENABLED) {
      throw AppException.notFound('Deterministic planner is not enabled');
    }
    return this.curatedItineraries.list(destinationSlug);
  }

  @Get('curated-itineraries/:destinationSlug/:slug')
  @HttpCode(HttpStatus.OK)
  getCuratedItinerary(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('destinationSlug') destinationSlug: string,
    @Param('slug') slug: string,
  ) {
    requireUser(user);
    if (!this.env.PLANNER_DETERMINISTIC_ENABLED) {
      throw AppException.notFound('Deterministic planner is not enabled');
    }
    return this.curatedItineraries.getBySlug(destinationSlug, slug);
  }

  @Post('curated-itineraries/:destinationSlug/:slug/customize')
  @HttpCode(HttpStatus.OK)
  customizeCuratedItinerary(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('destinationSlug') destinationSlug: string,
    @Param('slug') slug: string,
    @Body(new ZodValidationPipe(curatedCustomizeBody))
    body: z.infer<typeof curatedCustomizeBody>,
  ) {
    requireUser(user);
    if (!this.env.PLANNER_DETERMINISTIC_ENABLED) {
      throw AppException.notFound('Deterministic planner is not enabled');
    }
    return this.curatedItineraries.customize({
      destinationSlug,
      slug,
      replaceStopId: body.replaceStopId,
      alternativeId: body.alternativeId,
    });
  }

  @Get('live-search/:sessionId')
  @HttpCode(HttpStatus.OK)
  async getLiveSearch(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('sessionId') sessionId: string,
  ) {
    const principal = requireUser(user);
    if (!this.env.PLANNER_DETERMINISTIC_ENABLED ||
        this.env.PLANNER_LIVE_ITINERARY_ENABLED !== 'true') {
      throw AppException.notFound('Live itinerary search is not enabled');
    }
    if (!/^[0-9a-f-]{36}$/i.test(sessionId)) {
      throw AppException.validation('Invalid live search session id');
    }
    const session = await this.liveSearch.getSession(sessionId, principal.userId);
    if (!session) throw AppException.notFound('Live search session not found');
    return {
      liveSearch: {
        sessionId: session.id,
        status: session.status,
        datesChecked: session.datesChecked,
        datesPending: session.datesPending,
        comparisonVisible: session.comparisonVisible,
      },
      selectionReason: session.selectionReason,
      alternateOptions: session.alternateOptions,
      primarySelectedCheckIn: session.primaryPlan?.selectedCheckIn ?? null,
      primaryTotalMinor:
        (session.primaryPlan?.estimate as { totals?: { groupTotalMinor?: number } } | null)
          ?.totals?.groupTotalMinor ?? null,
    };
  }

  @Post('live-search/:sessionId/select')
  @HttpCode(HttpStatus.OK)
  async selectLiveSearchAlternate(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('sessionId') sessionId: string,
    @Body(new ZodValidationPipe(z.object({
      selectionKey: z.string().min(1).max(512),
      clientRequestKey: z.string().min(8).max(128).optional(),
    }).strict()))
    body: { selectionKey: string; clientRequestKey?: string },
  ) {
    const principal = requireUser(user);
    if (!this.env.PLANNER_DETERMINISTIC_ENABLED ||
        this.env.PLANNER_LIVE_ITINERARY_ENABLED !== 'true') {
      throw AppException.notFound('Live itinerary search is not enabled');
    }
    if (!/^[0-9a-f-]{36}$/i.test(sessionId)) {
      throw AppException.validation('Invalid live search session id');
    }
    const selected = await this.planner.selectLiveSearchAlternate({
      sessionId,
      userId: principal.userId,
      selectionKey: body.selectionKey,
      principal,
      clientRequestKey: body.clientRequestKey,
    });
    return {
      plan: selected.plan,
      requiresAcceptance: selected.requiresAcceptance,
      previousSelectedCheckIn: selected.previousSelectedCheckIn,
      previousTotalMinor: selected.previousTotalMinor,
      priceDifferenceMinor: selected.priceDifferenceMinor,
      refreshed: selected.refreshed,
    };
  }

  @Post('live-quote-pilot')
  @HttpCode(HttpStatus.OK)
  async observeLiveQuotePilot(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Body(new ZodValidationPipe(z.object({
      origin: z.string().regex(/^[A-Z]{3}$/),
      checkIn: isoDate,
      checkOut: isoDate,
      placeId: z.string().uuid(),
      adults: z.literal(2),
    }).strict()))
    body: { origin: string; checkIn: string; checkOut: string; placeId: string; adults: 2 },
  ) {
    requireUser(user);
    return this.liveQuotePilot.observe(body);
  }

  @Post('selected-hotel-quote')
  @HttpCode(HttpStatus.OK)
  async selectedHotelQuote(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Body(new ZodValidationPipe(z.object({
      placeId: z.string().uuid(), checkIn: isoDate, checkOut: isoDate,
      adults: z.literal(2), children: z.literal(0),
    }).strict()))
    body: { placeId: string; checkIn: string; checkOut: string; adults: 2; children: 0 },
  ) {
    requireUser(user);
    if (!this.env.PLANNER_DETERMINISTIC_ENABLED ||
        this.env.HOTEL_LIVE_QUOTES_ENABLED !== 'true' ||
        this.env.HOTEL_TRAVELER_QUOTES_ENABLED !== 'true') {
      throw AppException.notFound('Traveler hotel quotes are not enabled');
    }
    const result = await this.hotelQuotes.search({
      mode: 'fixed', checkIn: body.checkIn, checkOut: body.checkOut,
    }, body.placeId, { adults: body.adults, children: body.children });
    if (result.status === 'not_configured') {
      throw AppException.conflict('Hotel quotes are not configured');
    }
    if (result.status === 'unsupported_party') {
      throw AppException.validation('Hotel quotes support 2 adults and 0 children only');
    }
    const best = result.cheapestChecked;
    return {
      placeId: body.placeId,
      checkIn: best?.checkIn ?? body.checkIn,
      checkOut: best?.checkOut ?? body.checkOut,
      currency: result.currency,
      totalMinor: best?.totalMinor ?? null,
      hotelName: best?.hotelName ?? null,
      supplierConfirmationRequired: true as const,
      datesChecked: result.datesChecked,
      possibleCheckInDates: result.possibleCheckInDates,
      rangeCoverage: result.rangeCoverage,
      selectionReason: result.selectionReason,
      status: result.status,
    };
  }

  @Post('generate')
  @HttpCode(HttpStatus.OK)
  generate(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Body(new ZodValidationPipe(plannerGenerateBody))
    body: z.infer<typeof plannerGenerateBody>,
  ) {
    const principal = requireUser(user);
    if (!this.env.PLANNER_DETERMINISTIC_ENABLED) {
      throw AppException.notFound('Deterministic planner is not enabled');
    }
    const { clientRequestKey, ...request } = body;
    return this.planner.generate(request, {}, { principal, clientRequestKey });
  }

  @Post('thailand/route-preview')
  @HttpCode(HttpStatus.OK)
  async thailandRoutePreview(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Body(new ZodValidationPipe(thailandExpansionRequest))
    body: z.infer<typeof thailandExpansionRequest>,
  ) {
    const principal = requireUser(user);
    if (this.env.PLANNER_THAILAND_EXPANSION_PREVIEW_ENABLED !== 'true') {
      throw AppException.notFound('Thailand expansion preview is disabled');
    }
    if (body.mockPricing && this.env.NODE_ENV === 'production') {
      throw AppException.notFound('Thailand mock pricing is available in test environments only');
    }
    if (body.mockPricing && body.segments.length === 3 && this.env.PLANNER_THAILAND_EXPANSION_LIVE_QUOTES_ENABLED === 'true') {
      return this.thailandLive.preview(principal.userId, body);
    }
    const plan = previewThailandExpansion(body, await this.plannerRepository.listThailandStagedTransferEstimates());
    if (!body.mockPricing) return plan;
    const phuket = plan.stays.find(({ city }) => city === 'phuket');
    const tourPrices = body.mockPricing.rankedActivities && phuket
      ? await this.plannerRepository.listRankedThailandTourPrices(phuket.checkIn, phuket.checkOut) : undefined;
    const priced = priceThailandExpansionDemo(plan, body.adults, body.mockPricing, tourPrices);
    const itinerary = await buildThailandExpansionItinerary(priced, body, this.plannerRepository, this.env);
    const { airportTransfers, lines: _lines, ...demo } = priced;
    return { ...demo, itinerary, airportTransfers: airportTransfers.map(({ road: _road, ...transfer }) => transfer) };
  }

  @Post('personalize')
  @HttpCode(HttpStatus.OK)
  async personalize(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Body(new ZodValidationPipe(plannerGenerateBody))
    body: z.infer<typeof plannerGenerateBody>,
  ) {
    const principal = requireUser(user);
    if (!this.env.PLANNER_PERSONALIZATION_ENABLED) {
      throw AppException.notFound('Personalized planner is not enabled');
    }
    if (!this.env.PLANNER_DETERMINISTIC_ENABLED) {
      throw AppException.notFound(
        'Personalized planner requires deterministic fallback to be enabled',
      );
    }
    const { clientRequestKey, ...request } = body;
    const result = await this.personalizeService.personalize(principal, request, { clientRequestKey });
    if (!result.estimate) return result;
    const estimate = result.estimate as unknown as EstimateResult;
    return {
      ...result,
      estimate: {
        calculationVersion: estimate.calculationVersion,
        displayCurrency: estimate.displayCurrency,
        totals: estimate.totals,
        completeness: estimate.completeness,
        availability: estimate.availability,
        quoteExpiresAt: estimate.quoteExpiresAt,
        hotels: result.estimate.hotels,
        lineItems: estimate.lineItems.map((line) => ({
          key: line.key,
          kind: line.kind,
          label: line.label,
          quantity: line.quantity,
          unitAmountMinor: line.unitAmountMinor,
          totalMinor: line.totalMinor,
          currency: line.currency,
        })),
      },
    };
  }

  @Post('previews/:token/save')
  @HttpCode(HttpStatus.OK)
  savePreview(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('token') token: string,
    @Body(new ZodValidationPipe(savePreviewBody)) body: z.infer<typeof savePreviewBody>,
  ) {
    const principal = requireUser(user);
    if (!token || token.length < 32) {
      throw AppException.validation('preview token is required');
    }
    return this.drafts.saveFromPreview(principal, {
      previewToken: token,
      clientRequestKey: body.clientRequestKey,
      title: body.title,
    });
  }

  @Get('drafts/:id')
  getDraft(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id') id: string,
  ) {
    const principal = requireUser(user);
    if (!z.string().uuid().safeParse(id).success) {
      throw AppException.validation('draft id must be a UUID');
    }
    return this.drafts.get(principal, id);
  }

  @Post('drafts/:id/replace-stay')
  @HttpCode(HttpStatus.OK)
  replaceStay(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(replaceStayBody)) body: z.infer<typeof replaceStayBody>,
  ) {
    const principal = requireUser(user);
    return this.drafts.replaceStay(principal, id, body);
  }

  @Post('drafts/:id/replace-experience')
  @HttpCode(HttpStatus.OK)
  replaceExperience(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(replaceExperienceBody))
    body: z.infer<typeof replaceExperienceBody>,
  ) {
    const principal = requireUser(user);
    return this.drafts.replaceExperience(principal, id, body);
  }

  @Post('drafts/:id/remove-experience')
  @HttpCode(HttpStatus.OK)
  removeExperience(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(removeExperienceBody))
    body: z.infer<typeof removeExperienceBody>,
  ) {
    const principal = requireUser(user);
    return this.drafts.removeExperience(principal, id, body);
  }

  @Post('drafts/:id/regenerate-day')
  @HttpCode(HttpStatus.OK)
  regenerateDay(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(regenerateDayBody)) body: z.infer<typeof regenerateDayBody>,
  ) {
    const principal = requireUser(user);
    return this.drafts.regenerateDay(principal, id, body);
  }

  @Post('drafts/:id/refresh-preview')
  @HttpCode(HttpStatus.OK)
  refreshPreview(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(expectedVersionBody)) body: z.infer<typeof expectedVersionBody>,
  ) {
    const principal = requireUser(user);
    if (!z.string().uuid().safeParse(id).success) {
      throw AppException.validation('draft id must be a UUID');
    }
    return this.drafts.previewRefresh(principal, id, body);
  }

  @Post('drafts/:id/accept-refresh')
  @HttpCode(HttpStatus.OK)
  acceptRefresh(
    @CurrentUser() user: AuthPrincipal | undefined,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(acceptRefreshBody)) body: z.infer<typeof acceptRefreshBody>,
  ) {
    const principal = requireUser(user);
    if (!z.string().uuid().safeParse(id).success) {
      throw AppException.validation('draft id must be a UUID');
    }
    return this.drafts.acceptRefresh(principal, id, body);
  }
}
