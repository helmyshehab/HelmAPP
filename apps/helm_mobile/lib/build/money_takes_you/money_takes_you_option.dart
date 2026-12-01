import '../trip_gen/overnight_stops.dart';
import '../trip_gen/trip_answers.dart';
import '../trip_gen/trip_demo_pricing.dart';
import '../trip_gen/trip_planner.dart';

/// Stable candidate id for deterministic ranking and tests.
enum MoneyTakesYouCandidateId {
  /// Single overnight base in Ubud.
  ubudSingleStay,

  /// Ubud → Uluwatu split stay (six nights typical).
  ubudUluwatuSplit,
}

/// Pricing verification for a generated option.
enum MoneyTakesYouPricingStatus {
  /// Every covered category has a demo price; total is within / comparable to budget.
  verifiedWithinBudget,

  /// Fully priced but known covered costs exceed the budget / firm cap.
  verifiedOverBudget,

  /// At least one required covered component has no supported price.
  unverifiedMissingPrice,
}

/// One comparable trip option returned by [generateMoneyTakesYouOptions].
///
/// Kept free of Flutter UI so a future AI planner can return the same shape.
class MoneyTakesYouOption {
  const MoneyTakesYouOption({
    required this.id,
    required this.routeLabel,
    required this.destinationLabel,
    required this.fitReason,
    required this.plan,
    required this.answers,
    required this.flightId,
    required this.hotelSlug,
    required this.includedActivitySlugs,
    required this.overnightStops,
    required this.estimate,
    required this.pricingStatus,
    this.unpricedComponentLabel,
    this.rankScore = 0,
  });

  final MoneyTakesYouCandidateId id;

  /// Short route / destination title for comparison cards.
  final String routeLabel;
  final String destinationLabel;

  /// One short reason this option fits the traveler’s preferences.
  final String fitReason;

  final TripPreviewPlan plan;

  /// Answers with destination / route fields committed for Trip Preview.
  final TripAnswers answers;

  final String flightId;
  final String hotelSlug;
  final Set<String> includedActivitySlugs;
  final List<OvernightStop> overnightStops;

  final TripDemoEstimate estimate;
  final MoneyTakesYouPricingStatus pricingStatus;

  /// Human label for the first unpriced covered component, when applicable.
  final String? unpricedComponentLabel;

  /// Higher is better; used only for deterministic ordering.
  final int rankScore;

  bool get isVerifiedWithinBudget =>
      pricingStatus == MoneyTakesYouPricingStatus.verifiedWithinBudget;

  /// Amount staff/travelers can treat as the verified EGP total.
  ///
  /// When pricing is unverified, excludes unpriced categories from the figure
  /// shown as “verified” (uses covered known amounts only).
  int get displayTotalEgp => estimate.comparisonTotalEgp;
}

/// Result of a Money Takes You generation pass.
class MoneyTakesYouGenerationResult {
  const MoneyTakesYouGenerationResult({
    required this.options,
    this.alternatives = const [],
    this.errorMessage,
  });

  /// Budget matches only — verified within the traveler's budget.
  ///
  /// Never includes [MoneyTakesYouPricingStatus.verifiedOverBudget].
  final List<MoneyTakesYouOption> options;

  /// Over-budget (or unverified) candidates shown only when [options] is empty.
  ///
  /// Clearly separated in UI — never presented as budget matches.
  final List<MoneyTakesYouOption> alternatives;

  /// Non-null when generation failed before producing options.
  final String? errorMessage;

  bool get isEmpty => options.isEmpty && alternatives.isEmpty;

  bool get hasBudgetMatches => options.isNotEmpty;
}
