import '../../config/traveler_error_copy.dart';
import '../trip_gen/bali_demo_catalog.dart';
import '../trip_gen/overnight_stops.dart';
import '../trip_gen/route_intent.dart';
import '../trip_gen/suggested_route.dart';
import '../trip_gen/trip_answers.dart';
import '../trip_gen/trip_demo_pricing.dart';
import '../trip_gen/trip_planner.dart';
import '../trip_gen/trip_preview_draft.dart';
import 'money_budget.dart';
import 'money_takes_you_option.dart';

/// Destinations / routes that can produce a complete demo-priced itinerary today.
const moneyTakesYouPricedCandidateIds = <MoneyTakesYouCandidateId>{
  MoneyTakesYouCandidateId.ubudSingleStay,
  MoneyTakesYouCandidateId.ubudUluwatuSplit,
};

/// Human-readable coverage notes for product / PR reporting.
const moneyTakesYouCatalogCoverageNotes = <String>[
  'Ubud: full local estimate + server quote + simulated checkout.',
  'Ubud → Uluwatu split: priced when uluwatu-alila-villas has a demo rate '
      '(and preferably published lodging on staging).',
  'Canggu / Seminyak: day visits only — no standalone overnight + checkout.',
  'Istanbul: published catalog + package preview, but no server draft quote '
      'rates — cannot verify a complete priced option for Money Takes You v1.',
];

/// Generate up to three comparable trips from questionnaire answers.
///
/// Pure Dart — no Flutter. A future AI planner can reuse the same inputs and
/// return [MoneyTakesYouOption] values.
MoneyTakesYouGenerationResult generateMoneyTakesYouOptions(
  TripAnswers rawAnswers, {
  Set<String> publishedSlugs = const {},
  int maxOptions = 3,
}) {
  try {
    final synced = syncGroupBudgetFromEntry(normalizeTripAnswers(rawAnswers));
    final validation = validateTripAnswers(synced, now: DateTime.now());
    if (!validation.isValid) {
      return MoneyTakesYouGenerationResult(
        options: const [],
        errorMessage: validation.budgetError ??
            validation.nightsError ??
            validation.travelersError ??
            validation.interestsError ??
            validation.datesError ??
            'Trip details are incomplete.',
      );
    }
    if (synced.budgetEgp == null || synced.nights == null) {
      return const MoneyTakesYouGenerationResult(
        options: [],
        errorMessage: 'Enter a budget and nights to compare trips.',
      );
    }

    final candidates = <MoneyTakesYouOption>[];
    final single = _buildUbudSingleStay(synced, publishedSlugs: publishedSlugs);
    if (single != null) candidates.add(single);

    final split = _buildUbudUluwatuSplit(synced, publishedSlugs: publishedSlugs);
    if (split != null) candidates.add(split);

    final partitioned = _partitionMatchesAndAlternatives(
      candidates,
      synced,
      maxOptions: maxOptions,
    );
    return MoneyTakesYouGenerationResult(
      options: partitioned.matches,
      alternatives: partitioned.alternatives,
    );
  } catch (error) {
    return MoneyTakesYouGenerationResult(
      options: const [],
      alternatives: const [],
      errorMessage: travelerTripOptionsGenerateFailureDetail,
    );
  }
}

MoneyTakesYouOption? _buildUbudSingleStay(
  TripAnswers base, {
  required Set<String> publishedSlugs,
}) {
  final answers = syncGroupBudgetFromEntry(
    base.copyWith(
      destination: TripDestinationChoice.ubud,
      destinationGroupId: 'bali',
      originatingAreaSlug: 'ubud',
      routeIntent: TripRouteIntent.stayOne,
      selectedAreaSlugs: const ['ubud'],
    ),
  );
  final plan = planDemoTrip(answers);
  if (!plan.isFeasible) return null;

  final hotelSlug = plan.staySuggestion.slug;
  final flight = demoFlightOptions.first;
  final activities = _pricedActivitySlugsFromPlan(plan);
  final estimate = _estimateFor(
    answers: answers,
    flight: flight,
    hotelSlug: hotelSlug,
    activitySlugs: activities,
    overnightStops: const [],
  );
  final pricing = _pricingStatus(answers, estimate);
  final fit = _fitReason(plan, routeHint: 'one base in Ubud');

  return MoneyTakesYouOption(
    id: MoneyTakesYouCandidateId.ubudSingleStay,
    routeLabel: 'Ubud stay',
    destinationLabel: 'Ubud, Bali',
    fitReason: fit,
    plan: plan,
    answers: answers,
    flightId: flight.id,
    hotelSlug: hotelSlug,
    includedActivitySlugs: activities,
    overnightStops: const [],
    estimate: estimate,
    pricingStatus: pricing.status,
    unpricedComponentLabel: pricing.unpricedLabel,
    rankScore: _score(answers, estimate, pricing.status, varietyBoost: 0),
  );
}

MoneyTakesYouOption? _buildUbudUluwatuSplit(
  TripAnswers base, {
  required Set<String> publishedSlugs,
}) {
  final nights = base.nights!;
  if (nights < 4) return null;

  // Prefer published Uluwatu lodging; fall back to demo slug when catalog is thin.
  final uluwatuSlug = 'uluwatu-alila-villas';
  final uluwatuRate = demoLodgingRateEgpPerNight(uluwatuSlug);
  if (uluwatuRate == null) return null;

  final answers = syncGroupBudgetFromEntry(
    base.copyWith(
      destination: TripDestinationChoice.ubud,
      destinationGroupId: 'bali',
      originatingAreaSlug: 'ubud',
      routeIntent: TripRouteIntent.chooseAreas,
      selectedAreaSlugs: const ['ubud', 'uluwatu'],
    ),
  );

  var plan = planDemoTrip(answers);
  if (!plan.isFeasible) return null;

  final proposal = buildSuggestedRoute(
    answers: answers,
    publishedSlugs: {
      ...publishedSlugs,
      plan.staySuggestion.slug,
      uluwatuSlug,
      ...baliExtraDemoPlaces.map((p) => p.slug),
    },
    preferSplit: true,
    secondAreaLabel: 'Uluwatu',
    secondLodgingSlug: uluwatuSlug,
  );
  if (proposal.isBlocked) return null;

  var overnight = proposal.overnightStops.isNotEmpty
      ? proposal.overnightStops
      : const <OvernightStop>[];
  if (!overnightStopsAreValid(
    overnight,
    nights: nights,
    hotelSlug: plan.staySuggestion.slug,
  )) {
    overnight = _fallbackSplitStops(
      nights: nights,
      ubudSlug: plan.staySuggestion.slug,
      uluwatuSlug: uluwatuSlug,
    );
  }
  if (!overnightStopsAreValid(
    overnight,
    nights: nights,
    hotelSlug: plan.staySuggestion.slug,
  )) {
    return null;
  }

  plan = applySuggestedDayVisitsToPlan(plan, proposal.dayVisits);
  plan = applyOvernightLabelsToPlan(plan, overnight);

  final flight = demoFlightOptions.first;
  final activities = _pricedActivitySlugsFromPlan(plan);
  final estimate = _estimateFor(
    answers: answers,
    flight: flight,
    hotelSlug: overnight.first.lodgingSlug,
    activitySlugs: activities,
    overnightStops: overnight,
  );
  final pricing = _pricingStatus(answers, estimate);
  final fit = _fitReason(plan, routeHint: 'Ubud then Uluwatu');

  return MoneyTakesYouOption(
    id: MoneyTakesYouCandidateId.ubudUluwatuSplit,
    routeLabel: 'Ubud → Uluwatu',
    destinationLabel: 'Bali split stay',
    fitReason: fit,
    plan: plan,
    answers: answers,
    flightId: flight.id,
    hotelSlug: overnight.first.lodgingSlug,
    includedActivitySlugs: activities,
    overnightStops: overnight,
    estimate: estimate,
    pricingStatus: pricing.status,
    unpricedComponentLabel: pricing.unpricedLabel,
    rankScore: _score(answers, estimate, pricing.status, varietyBoost: 12),
  );
}

List<OvernightStop> _fallbackSplitStops({
  required int nights,
  required String ubudSlug,
  required String uluwatuSlug,
}) {
  final firstNights = nights ~/ 2;
  final secondFrom = firstNights + 1;
  return [
    OvernightStop(
      id: 'seg-ubud',
      lodgingSlug: ubudSlug,
      fromNight: 1,
      toNight: firstNights,
      areaLabel: 'Ubud',
    ),
    OvernightStop(
      id: 'seg-uluwatu',
      lodgingSlug: uluwatuSlug,
      fromNight: secondFrom,
      toNight: nights,
      areaLabel: 'Uluwatu',
    ),
  ];
}

Set<String> _pricedActivitySlugsFromPlan(TripPreviewPlan plan) {
  final slugs = <String>{};
  for (final day in plan.days) {
    for (final stop in day.stops) {
      if (isPricedDemoActivity(stop.place)) {
        slugs.add(stop.place.slug);
      }
    }
  }
  return slugs;
}

TripDemoEstimate _estimateFor({
  required TripAnswers answers,
  required DemoFlightOption flight,
  required String hotelSlug,
  required Set<String> activitySlugs,
  required List<OvernightStop> overnightStops,
}) {
  final travelers = answers.resolvedTravelerCount.clamp(1, 20);
  final nights = answers.nights!;
  final budget = answers.budgetEgp!;
  final activityRates = <int>[
    for (final slug in activitySlugs) demoActivityRateForSlug(slug) ?? 0,
  ];

  int? lodgingOverride;
  if (overnightStops.isNotEmpty) {
    var lodging = 0;
    for (final stop in overnightStops) {
      final rate = demoLodgingRateEgpPerNight(stop.lodgingSlug);
      if (rate == null) {
        lodgingOverride = null;
        lodging = -1;
        break;
      }
      lodging += rate * stop.nightCount;
    }
    if (lodging >= 0) lodgingOverride = lodging;
  }

  final hotelTier =
      demoHotelBySlug(hotelSlug)?.tier ?? DemoHotelTier.base;

  final includeTransfer =
      answers.budgetCategories.contains(TripBudgetCategory.localTransport) ||
          answers.budgetCategories.contains(TripBudgetCategory.flights);

  return calculateTripDemoEstimate(
    travelerCount: travelers,
    nights: nights,
    budgetEgp: budget,
    flight: flight,
    hotelTier: hotelTier,
    selectedActivityRatesPerTraveler: activityRates,
    airportTransfersTotalEgp:
        includeTransfer ? ubudDemoAirportTransferTotalEgp : null,
    lodgingTotalEgpOverride: lodgingOverride,
    coveredCategories: answers.budgetCategories,
    budgetKind: answers.budgetKind,
  );
}

({MoneyTakesYouPricingStatus status, String? unpricedLabel}) _pricingStatus(
  TripAnswers answers,
  TripDemoEstimate estimate,
) {
  if (estimate.hasUnpricedCoveredCategories) {
    final first = estimate.unpricedCoveredCategories.first;
    return (
      status: MoneyTakesYouPricingStatus.unverifiedMissingPrice,
      unpricedLabel: budgetCategoryLabel(first),
    );
  }
  // Stays covered but lodging override failed → treat as missing stay price.
  if (answers.budgetCategories.contains(TripBudgetCategory.stays) &&
      estimate.lodgingTotalEgp <= 0) {
    return (
      status: MoneyTakesYouPricingStatus.unverifiedMissingPrice,
      unpricedLabel: budgetCategoryLabel(TripBudgetCategory.stays),
    );
  }
  if (estimate.knownCostsExceedBudget &&
      answers.budgetKind == TripBudgetKind.firmCap) {
    return (
      status: MoneyTakesYouPricingStatus.verifiedOverBudget,
      unpricedLabel: null,
    );
  }
  if (estimate.knownCostsExceedBudget) {
    return (
      status: MoneyTakesYouPricingStatus.verifiedOverBudget,
      unpricedLabel: null,
    );
  }
  if (!estimate.canConfirmAgainstBudget) {
    final partial = estimate.partiallyEstimatedCoveredCategories.isNotEmpty
        ? estimate.partiallyEstimatedCoveredCategories.first
        : TripBudgetCategory.meals;
    return (
      status: MoneyTakesYouPricingStatus.unverifiedMissingPrice,
      unpricedLabel: budgetCategoryLabel(partial),
    );
  }
  return (
    status: MoneyTakesYouPricingStatus.verifiedWithinBudget,
    unpricedLabel: null,
  );
}

String _fitReason(TripPreviewPlan plan, {required String routeHint}) {
  final reasons = tripFitReasons(plan);
  if (reasons.isNotEmpty) {
    return '${reasons.first} Includes $routeHint.';
  }
  final interests = plan.answers.resolvedInterests
      .map((i) => i.name)
      .take(2)
      .join(' & ');
  if (interests.isNotEmpty) {
    return 'Matches your $interests focus with $routeHint.';
  }
  return 'Built from your trip details with $routeHint.';
}

int _score(
  TripAnswers answers,
  TripDemoEstimate estimate,
  MoneyTakesYouPricingStatus status, {
  required int varietyBoost,
}) {
  var score = varietyBoost;
  switch (status) {
    case MoneyTakesYouPricingStatus.verifiedWithinBudget:
      score += 1000;
      break;
    case MoneyTakesYouPricingStatus.verifiedOverBudget:
      score += 200;
      break;
    case MoneyTakesYouPricingStatus.unverifiedMissingPrice:
      score += 50;
      break;
  }
  // Prefer options that use more of the budget without going over.
  final headroom = answers.budgetEgp! - estimate.comparisonTotalEgp;
  if (headroom >= 0) {
    score += 100 - (headroom ~/ 1000).clamp(0, 80);
  } else {
    score -= (headroom.abs() ~/ 1000).clamp(0, 80);
  }
  // Interest / pace already baked into the plan; reward feasible plans.
  if (estimate.canConfirmAgainstBudget) score += 40;
  return score;
}

int _compareOptionRank(MoneyTakesYouOption a, MoneyTakesYouOption b) {
  final byScore = b.rankScore.compareTo(a.rankScore);
  if (byScore != 0) return byScore;
  return a.id.name.compareTo(b.id.name);
}

/// Splits candidates into budget matches vs clearly separated alternatives.
///
/// Over-budget options are never returned in [matches]. When nothing fits the
/// budget, over-budget (target budgets) and unverified candidates may appear in
/// [alternatives] for an honest empty-state recovery path.
({
  List<MoneyTakesYouOption> matches,
  List<MoneyTakesYouOption> alternatives,
}) _partitionMatchesAndAlternatives(
  List<MoneyTakesYouOption> candidates,
  TripAnswers answers, {
  required int maxOptions,
}) {
  final sorted = [...candidates]..sort(_compareOptionRank);

  final within = sorted
      .where(
        (o) =>
            o.pricingStatus == MoneyTakesYouPricingStatus.verifiedWithinBudget,
      )
      .take(maxOptions)
      .toList(growable: false);

  if (within.isNotEmpty) {
    return (matches: within, alternatives: const []);
  }

  final alternatives = <MoneyTakesYouOption>[];
  for (final option in sorted) {
    if (alternatives.length >= maxOptions) break;
    switch (option.pricingStatus) {
      case MoneyTakesYouPricingStatus.verifiedOverBudget:
        // Firm caps cannot offer over-budget trips even as alternatives.
        if (answers.budgetKind == TripBudgetKind.firmCap) continue;
        alternatives.add(option);
      case MoneyTakesYouPricingStatus.unverifiedMissingPrice:
        alternatives.add(option);
      case MoneyTakesYouPricingStatus.verifiedWithinBudget:
        break;
    }
  }

  return (
    matches: const [],
    alternatives: List.unmodifiable(alternatives),
  );
}
