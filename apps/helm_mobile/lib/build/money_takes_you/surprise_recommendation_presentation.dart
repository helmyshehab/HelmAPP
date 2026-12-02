import '../../discover/destination_list_item.dart';
import '../../widgets/helm_globe_canvas.dart';
import '../trip_gen/trip_demo_pricing.dart';
import 'money_takes_you_option.dart';

/// Presentation model for Surprise me globe + carousel cards.
///
/// Built from planner options + catalog destinations — independent of which
/// generator produced the [MoneyTakesYouOption] list.
class SurpriseRecommendationPresentation {
  const SurpriseRecommendationPresentation({
    required this.optionId,
    required this.option,
    required this.title,
    required this.destinationLabel,
    required this.summary,
    required this.overnightSlugs,
    required this.markerSlugs,
    required this.missingCoordinateSlugs,
    required this.focusSlug,
    required this.travelers,
    required this.displayTotalEgp,
    required this.pricingStatus,
    required this.isBudgetMatch,
    this.coverUrl,
    this.coverAlt,
    this.nights,
    this.amountOverBudgetEgp,
  });

  final String optionId;
  final MoneyTakesYouOption option;
  final String title;
  final String destinationLabel;
  final String summary;
  final String? coverUrl;
  final String? coverAlt;

  /// Ordered overnight / destination-area slugs for this option (catalog join).
  final List<String> overnightSlugs;

  /// Plottable overnight slugs (subset of [overnightSlugs] with catalog coords).
  final List<String> markerSlugs;

  /// Overnight slugs that could not be plotted (missing/invalid catalog coords).
  final List<String> missingCoordinateSlugs;
  final String focusSlug;
  final int? nights;
  final int travelers;
  final int displayTotalEgp;
  final MoneyTakesYouPricingStatus pricingStatus;

  /// True only for verified within-budget planner matches.
  final bool isBudgetMatch;

  /// Positive when known costs exceed the traveler budget.
  final int? amountOverBudgetEgp;

  bool get withinBudget =>
      pricingStatus == MoneyTakesYouPricingStatus.verifiedWithinBudget;

  bool get isOverBudget =>
      pricingStatus == MoneyTakesYouPricingStatus.verifiedOverBudget;

  bool get isIncompletePricing =>
      pricingStatus == MoneyTakesYouPricingStatus.unverifiedMissingPrice;

  bool get isSplitStay => overnightSlugs.length > 1;

  bool get hasMissingCoordinates => missingCoordinateSlugs.isNotEmpty;

  String get nightsLabel {
    final n = nights;
    if (n == null) return '';
    return '$n ${n == 1 ? 'night' : 'nights'}';
  }

  String get travelersLabel =>
      '$travelers ${travelers == 1 ? 'traveler' : 'travelers'}';

  String get durationLabel {
    final n = nightsLabel;
    if (n.isEmpty) return travelersLabel;
    return '$n · $travelersLabel';
  }

  String get metaLabel {
    final dest = destinationLabel.trim();
    if (dest.isEmpty) return durationLabel;
    return '$dest · $durationLabel';
  }

  String get priceLabel => formatGroupedDemoEgp(displayTotalEgp);

  String get budgetStatusLabel {
    switch (pricingStatus) {
      case MoneyTakesYouPricingStatus.verifiedWithinBudget:
        return 'Within budget';
      case MoneyTakesYouPricingStatus.verifiedOverBudget:
        return 'Beyond your current budget';
      case MoneyTakesYouPricingStatus.unverifiedMissingPrice:
        final missing = option.unpricedComponentLabel?.trim();
        if (missing != null && missing.isNotEmpty) {
          return 'Estimate incomplete · $missing';
        }
        return 'Estimate incomplete';
    }
  }

  String? get overBudgetDetailLabel {
    if (!isOverBudget) return null;
    final over = amountOverBudgetEgp;
    if (over == null || over <= 0) return null;
    return '${formatGroupedDemoEgp(over)} above your budget';
  }

  /// Human labels for overnight areas missing map pins (catalog names when known).
  List<String> missingCoordinateLabels(
    Map<String, DestinationListItem> destinationsBySlug,
  ) {
    final labels = <String>[];
    for (final slug in missingCoordinateSlugs) {
      final name = destinationsBySlug[slug]?.nameEn.trim();
      labels.add((name != null && name.isNotEmpty) ? name : slug);
    }
    return labels;
  }
}

/// Ordered destination-area slugs for an option (no lodging place inventing).
List<String> destinationSlugsForMoneyTakesYouOption(MoneyTakesYouOption option) {
  final ordered = <String>[];
  void add(String? raw) {
    final slug = raw?.trim().toLowerCase();
    if (slug == null || slug.isEmpty) return;
    if (!ordered.contains(slug)) ordered.add(slug);
  }

  add(option.answers.originatingAreaSlug);
  for (final slug in option.answers.selectedAreaSlugs) {
    add(slug);
  }
  add(option.plan.destinationSlug);
  return ordered;
}

/// Adapt planner options + catalog destinations into globe/carousel models.
List<SurpriseRecommendationPresentation> adaptSurpriseRecommendations({
  required List<MoneyTakesYouOption> options,
  required Map<String, DestinationListItem> destinationsBySlug,
  bool isBudgetMatch = true,
}) {
  final presentations = <SurpriseRecommendationPresentation>[];
  for (final option in options) {
    final slugs = destinationSlugsForMoneyTakesYouOption(option);
    if (slugs.isEmpty) continue;

    DestinationListItem? primary;
    DestinationListItem? withCover;
    for (final slug in slugs) {
      final item = destinationsBySlug[slug];
      if (item == null) continue;
      primary ??= item;
      final cover = item.coverImageUrl?.trim();
      if (cover != null && cover.isNotEmpty) {
        withCover ??= item;
      }
    }
    primary = withCover ?? primary;

    final summary = () {
      final fromCatalog = primary?.availableSummary?.trim();
      if (fromCatalog != null && fromCatalog.isNotEmpty) return fromCatalog;
      return option.fitReason;
    }();

    final plottableMarkerSlugs = <String>[
      for (final slug in slugs)
        if (destinationsBySlug[slug]?.hasPlottableCoordinates == true) slug,
    ];
    final missingCoordinateSlugs = <String>[
      for (final slug in slugs)
        if (destinationsBySlug[slug]?.hasPlottableCoordinates != true) slug,
    ];
    final focusSlug = plottableMarkerSlugs.isNotEmpty
        ? plottableMarkerSlugs.first
        : slugs.first;

    final over = option.estimate.amountOverBudgetEgp;

    presentations.add(
      SurpriseRecommendationPresentation(
        optionId: option.id.name,
        option: option,
        title: option.routeLabel,
        destinationLabel: option.destinationLabel,
        summary: summary,
        coverUrl: primary?.coverImageUrl,
        coverAlt: primary?.availableCoverAlt ?? primary?.nameEn,
        overnightSlugs: List.unmodifiable(slugs),
        markerSlugs: List.unmodifiable(plottableMarkerSlugs),
        missingCoordinateSlugs: List.unmodifiable(missingCoordinateSlugs),
        focusSlug: focusSlug,
        nights: option.answers.nights,
        travelers: option.answers.resolvedTravelerCount,
        displayTotalEgp: option.displayTotalEgp,
        pricingStatus: option.pricingStatus,
        isBudgetMatch: isBudgetMatch &&
            option.pricingStatus ==
                MoneyTakesYouPricingStatus.verifiedWithinBudget,
        amountOverBudgetEgp: over > 0 ? over : null,
      ),
    );
  }
  return presentations;
}

/// Globe markers for every plottable destination referenced by presentations.
List<HelmGlobeMarkerData> surpriseGlobeMarkers({
  required List<SurpriseRecommendationPresentation> presentations,
  required Map<String, DestinationListItem> destinationsBySlug,
}) {
  final seen = <String>{};
  final markers = <HelmGlobeMarkerData>[];
  for (final presentation in presentations) {
    for (final slug in presentation.markerSlugs) {
      if (!seen.add(slug)) continue;
      final item = destinationsBySlug[slug];
      if (item == null || !item.hasPlottableCoordinates) continue;
      markers.add(
        HelmGlobeMarkerData(
          id: slug,
          latitude: item.latitude!,
          longitude: item.longitude!,
          label: item.nameEn,
          data: item,
        ),
      );
    }
  }
  return markers;
}

/// Consecutive overnight arcs for a selected split-stay (plottable pairs only).
List<HelmGlobeArcData> surpriseConnectionArcsForPresentation(
  SurpriseRecommendationPresentation presentation,
) {
  final plottable = presentation.markerSlugs;
  if (plottable.length < 2) return const [];
  final arcs = <HelmGlobeArcData>[];
  for (var i = 0; i < plottable.length - 1; i++) {
    arcs.add(
      HelmGlobeArcData(
        startId: plottable[i],
        endId: plottable[i + 1],
      ),
    );
  }
  return arcs;
}

/// True when two plottable markers are near enough to need staggered labels/zoom.
bool surpriseMarkersAreNearby(
  List<HelmGlobeMarkerData> markers, {
  double maxSeparationDegrees = HelmGlobeCanvas.nearbySeparationDegrees,
}) {
  if (markers.length < 2) return false;
  for (var i = 0; i < markers.length; i++) {
    for (var j = i + 1; j < markers.length; j++) {
      final dLat = (markers[i].latitude - markers[j].latitude).abs();
      var dLon = (markers[i].longitude - markers[j].longitude).abs();
      while (dLon > 180) {
        dLon = 360 - dLon;
      }
      final sep = (dLat * dLat + dLon * dLon);
      if (sep <= maxSeparationDegrees * maxSeparationDegrees) return true;
    }
  }
  return false;
}

/// First presentation that includes [slug] among its overnight / plottable markers.
SurpriseRecommendationPresentation? presentationForMarkerSlug({
  required List<SurpriseRecommendationPresentation> presentations,
  required String slug,
}) {
  final normalized = slug.trim().toLowerCase();
  for (final presentation in presentations) {
    if (presentation.markerSlugs.contains(normalized) ||
        presentation.overnightSlugs.contains(normalized) ||
        presentation.focusSlug == normalized) {
      return presentation;
    }
  }
  return null;
}
