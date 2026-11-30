/// Demo-only price estimate for the local Ubud trip preview.
///
/// Amounts are integer EGP and are separate from catalog facts — not live
/// inventory, booking rates, or verified amenity pricing.
library;

import 'trip_answers.dart';
import 'ubud_demo_catalog.dart';

/// Example flight options (rate is EGP per traveler for the whole trip).
class DemoFlightOption {
  const DemoFlightOption({
    required this.id,
    required this.label,
    required this.rateEgpPerTraveler,
    this.includesDomesticFlights = false,
  });

  final String id;
  final String label;
  final int rateEgpPerTraveler;
  final bool includesDomesticFlights;
}

const demoFlightOptions = <DemoFlightOption>[
  DemoFlightOption(
    id: 'economy-example',
    label: 'Example economy round-trip',
    rateEgpPerTraveler: 18500,
  ),
  DemoFlightOption(
    id: 'flexible-example',
    label: 'Example flexible round-trip',
    rateEgpPerTraveler: 26500,
    includesDomesticFlights: true,
  ),
];

/// Demo-only airport transfer group total. Mirrors the server Ubud test fixture;
/// not production pricing.
const ubudDemoAirportTransferTotalEgp = 1500;

DemoFlightOption? demoFlightById(String id) {
  for (final option in demoFlightOptions) {
    if (option.id == id) return option;
  }
  return null;
}

enum DemoHotelTier { base, upgrade }

/// Curated lodging choices — identities from `ubud-curated-v1`.
class DemoHotelOption {
  const DemoHotelOption({
    required this.slug,
    required this.tier,
  });

  final String slug;
  final DemoHotelTier tier;
}

/// Demo lodging rate per night for the whole group (not per traveler).
const demoHotelBaseRateEgpPerNight = 4500;
const demoHotelUpgradeRateEgpPerNight = 9800;

/// Demo fixture rate for Uluwatu split-stay — mirrors server `ubud-demo-v3`.
const demoUluwatuAlilaRateEgpPerNight = 12000;

int demoHotelRateEgpPerNight(DemoHotelTier tier) {
  switch (tier) {
    case DemoHotelTier.base:
      return demoHotelBaseRateEgpPerNight;
    case DemoHotelTier.upgrade:
      return demoHotelUpgradeRateEgpPerNight;
  }
}

/// Per-night demo lodging rate when the slug is priced for checkout.
int? demoLodgingRateEgpPerNight(String lodgingSlug) {
  final slug = lodgingSlug.trim().toLowerCase();
  if (slug == 'uluwatu-alila-villas') return demoUluwatuAlilaRateEgpPerNight;
  final hotel = demoHotelBySlug(slug);
  if (hotel == null) return null;
  // Istanbul local estimate is not used for server demo quotes.
  if (slug.startsWith('istanbul-')) return null;
  return demoHotelRateEgpPerNight(hotel.tier);
}

/// Upgrade premium for the full stay: (upgrade − base) × nights.
int demoHotelUpgradeCostForStay(int nights) {
  return (demoHotelUpgradeRateEgpPerNight - demoHotelBaseRateEgpPerNight) *
      nights;
}

const demoHotelOptions = <DemoHotelOption>[
  DemoHotelOption(slug: 'ubud-swasti-eco-cottages', tier: DemoHotelTier.base),
  DemoHotelOption(slug: 'ubud-village-hotel', tier: DemoHotelTier.base),
  DemoHotelOption(slug: 'ubud-adiwana-jembawan', tier: DemoHotelTier.base),
  DemoHotelOption(slug: 'ubud-komaneka-bisma', tier: DemoHotelTier.upgrade),
  DemoHotelOption(slug: 'ubud-alila-ubud', tier: DemoHotelTier.upgrade),
  DemoHotelOption(slug: 'ubud-capella-ubud', tier: DemoHotelTier.upgrade),
  // Istanbul local estimate only — server demo quote remains Ubud-only.
  DemoHotelOption(slug: 'istanbul-ajia-hotel', tier: DemoHotelTier.base),
];

DemoHotelOption? demoHotelBySlug(String slug) {
  for (final option in demoHotelOptions) {
    if (option.slug == slug) return option;
  }
  return null;
}

List<DemoHotelOption> demoHotelsInTier(DemoHotelTier tier) {
  return demoHotelOptions.where((h) => h.tier == tier).toList(growable: false);
}

/// Per-traveler demo rates for priced itinerary activities / attractions.
const demoActivityRateEgpPerTraveler = <String, int>{
  'ubud-mount-batur-sunrise-trek': 2200,
  'ubud-atv-quad-bike-adventure': 1800,
  'ubud-ayung-river-rafting': 1500,
  'ubud-balinese-cooking-class': 1200,
  'ubud-sacred-monkey-forest': 350,
  'ubud-campuhan-ridge-walk': 0,
  'ubud-tirta-empul': 400,
  // Istanbul local estimate only — not used for server quotes.
  'hagia-sophia-exterior': 0,
  'istanbul-grand-bazaar': 0,
  'istanbul-galata-tower': 250,
};

bool isPricedDemoActivity(UbudDemoPlace place) =>
    demoActivityRateEgpPerTraveler.containsKey(place.slug);

int? demoActivityRateForSlug(String slug) =>
    demoActivityRateEgpPerTraveler[slug];

/// Budget categories the demo estimate can price completely.
const fullyPricedDemoBudgetCategories = <TripBudgetCategory>{
  TripBudgetCategory.flights,
  TripBudgetCategory.stays,
  TripBudgetCategory.activities,
};

/// Kept for callers that only need “has any demo price signal.”
const pricedDemoBudgetCategories = <TripBudgetCategory>{
  ...fullyPricedDemoBudgetCategories,
  TripBudgetCategory.localTransport,
};

class TripDemoEstimate {
  const TripDemoEstimate({
    required this.flightTotalEgp,
    required this.lodgingTotalEgp,
    required this.activitiesTotalEgp,
    this.airportTransfersTotalEgp,
    required this.totalEgp,
    required this.budgetEgp,
    this.coveredTotalEgp,
    this.coveredCategories = const {},
    this.unpricedCoveredCategories = const {},
    this.partiallyEstimatedCoveredCategories = const {},
    this.budgetKind = TripBudgetKind.target,
  });

  final int flightTotalEgp;
  final int lodgingTotalEgp;
  final int activitiesTotalEgp;
  final int? airportTransfersTotalEgp;
  final int totalEgp;
  final int budgetEgp;

  /// Sum of known demo amounts for categories the traveler marked as covered.
  /// Includes the airport-transfer example when local transport is covered.
  final int? coveredTotalEgp;
  final Set<TripBudgetCategory> coveredCategories;

  /// Covered categories with no demo price at all (e.g. meals).
  final Set<TripBudgetCategory> unpricedCoveredCategories;

  /// Covered categories with only a partial demo price (e.g. local transport
  /// beyond the known airport-transfer example).
  final Set<TripBudgetCategory> partiallyEstimatedCoveredCategories;
  final TripBudgetKind budgetKind;

  int get comparisonTotalEgp => coveredTotalEgp ?? totalEgp;

  /// Positive when known covered costs exceed the questionnaire budget.
  int get amountOverBudgetEgp => comparisonTotalEgp - budgetEgp;

  bool get hasUnpricedCoveredCategories => unpricedCoveredCategories.isNotEmpty;

  bool get hasPartiallyEstimatedCoveredCategories =>
      partiallyEstimatedCoveredCategories.isNotEmpty;

  /// True only when every covered category is fully priced in this demo.
  bool get canConfirmAgainstBudget =>
      !hasUnpricedCoveredCategories && !hasPartiallyEstimatedCoveredCategories;

  /// Known covered costs already exceed the budget/cap.
  bool get knownCostsExceedBudget => amountOverBudgetEgp > 0;

  bool get isOverBudget => knownCostsExceedBudget;
  bool get isUnderBudget => canConfirmAgainstBudget && amountOverBudgetEgp < 0;
  bool get isOnBudget => canConfirmAgainstBudget && amountOverBudgetEgp == 0;
}

/// Plain Dart estimate:
/// Flight and activities are per traveler, lodging is per night, and airport
/// transfers are a group total when a rate is available.
TripDemoEstimate calculateTripDemoEstimate({
  required int travelerCount,
  required int nights,
  required int budgetEgp,
  required DemoFlightOption flight,
  required DemoHotelTier hotelTier,
  required Iterable<int> selectedActivityRatesPerTraveler,
  int? airportTransfersTotalEgp,
  /// When set (e.g. split stays), replaces hotelTier × nights lodging total.
  int? lodgingTotalEgpOverride,
  Set<TripBudgetCategory> coveredCategories = const {
    TripBudgetCategory.flights,
    TripBudgetCategory.stays,
    TripBudgetCategory.activities,
  },
  TripBudgetKind budgetKind = TripBudgetKind.target,
}) {
  final flightTotal = flight.rateEgpPerTraveler * travelerCount;
  final lodgingTotal = lodgingTotalEgpOverride ??
      (demoHotelRateEgpPerNight(hotelTier) * nights);
  var activitiesTotal = 0;
  for (final rate in selectedActivityRatesPerTraveler) {
    activitiesTotal += rate * travelerCount;
  }
  final transferTotal = airportTransfersTotalEgp ?? 0;
  final total = flightTotal + lodgingTotal + activitiesTotal + transferTotal;

  final unpriced = coveredCategories
      .where((c) =>
          c != TripBudgetCategory.localTransport &&
          !fullyPricedDemoBudgetCategories.contains(c))
      .toSet();
  final partial = <TripBudgetCategory>{
    if (coveredCategories.contains(TripBudgetCategory.localTransport))
      TripBudgetCategory.localTransport,
  };

  var covered = 0;
  if (coveredCategories.contains(TripBudgetCategory.flights)) {
    covered += flightTotal;
  }
  if (coveredCategories.contains(TripBudgetCategory.stays)) {
    covered += lodgingTotal;
  }
  if (coveredCategories.contains(TripBudgetCategory.activities)) {
    covered += activitiesTotal;
  }
  // Local transport: keep the known airport-transfer example in the subtotal
  // while remaining in-destination rides stay unpriced.
  if (coveredCategories.contains(TripBudgetCategory.localTransport) &&
      airportTransfersTotalEgp != null) {
    covered += airportTransfersTotalEgp;
  }

  return TripDemoEstimate(
    flightTotalEgp: flightTotal,
    lodgingTotalEgp: lodgingTotal,
    activitiesTotalEgp: activitiesTotal,
    airportTransfersTotalEgp: airportTransfersTotalEgp,
    totalEgp: total,
    budgetEgp: budgetEgp,
    coveredTotalEgp: covered,
    coveredCategories: coveredCategories,
    unpricedCoveredCategories: unpriced,
    partiallyEstimatedCoveredCategories: partial,
    budgetKind: budgetKind,
  );
}

String formatDemoEgp(int amount) => '$amount EGP';

/// Display-only grouping for the preview summary and footer.
/// Estimate math and [formatDemoEgp] stay unchanged.
String formatGroupedDemoEgp(int amount) {
  final negative = amount < 0;
  final digits = amount.abs().toString();
  final grouped = StringBuffer();
  for (var i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 == 0) grouped.write(',');
    grouped.write(digits[i]);
  }
  return '${negative ? '-' : ''}$grouped EGP';
}
