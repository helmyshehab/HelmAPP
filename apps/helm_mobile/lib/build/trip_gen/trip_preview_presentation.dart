import 'package:flutter/material.dart';

import 'trip_answers.dart';

/// Stable preview sections. Visibility comes from [TripPreviewCapabilities].
enum TripPreviewSectionId { itinerary, flights, stays, details, tripMode }

/// What the shared shell may show. Adapters set these from real plan data.
class TripPreviewCapabilities {
  const TripPreviewCapabilities({
    required this.showBudget,
    required this.showFlights,
    required this.showStays,
    required this.showTripMode,
    required this.showEstimateFooter,
  });

  final bool showBudget;
  final bool showFlights;
  final bool showStays;
  final bool showTripMode;

  /// Demo estimate disclaimer and checkout chrome. Absent when no estimate exists.
  final bool showEstimateFooter;

  List<TripPreviewSectionId> get sections => visibleTripPreviewSections(this);
}

/// Canonical section order. Omitted sections are those whose capability is off.
List<TripPreviewSectionId> visibleTripPreviewSections(
  TripPreviewCapabilities capabilities,
) {
  return [
    TripPreviewSectionId.itinerary,
    if (capabilities.showFlights) TripPreviewSectionId.flights,
    if (capabilities.showStays) TripPreviewSectionId.stays,
    TripPreviewSectionId.details,
    if (capabilities.showTripMode) TripPreviewSectionId.tripMode,
  ];
}

String tripPreviewSectionLabel(TripPreviewSectionId id) {
  switch (id) {
    case TripPreviewSectionId.itinerary:
      return 'Itinerary';
    case TripPreviewSectionId.flights:
      return 'Flights';
    case TripPreviewSectionId.stays:
      return 'Stays';
    case TripPreviewSectionId.details:
      return 'Details';
    case TripPreviewSectionId.tripMode:
      return 'Trip Mode';
  }
}

/// Days heading subtitle shared by every destination adapter.
String tripPreviewDaysSubtitle(String? interestsLabel) {
  if (interestsLabel == null || interestsLabel.isEmpty) {
    return 'At your own pace.';
  }
  return 'A little ${interestsLabel.toLowerCase()}, at your own pace.';
}

/// One published day used to explain a traveler benefit, not to restate the route.
class CatalogDayFit {
  const CatalogDayFit({
    required this.dayNumber,
    required this.openTime,
    required this.moveDay,
    this.placeName,
    this.category,
  });

  final int dayNumber;
  final String? placeName;
  final String? category;
  final bool openTime;
  final bool moveDay;
}

const _foodCategories = {'dining', 'restaurant', 'cafe'};
const _nightlifeCategories = {'nightlife', 'bar'};
const _adventureCategories = {'activity'};
const _attractionCategories = {'attraction'};

/// Benefits that connect the traveler's interests or pace to selected places.
///
/// A reason must name a preference the plan actually honored. Route order,
/// night counts, and move days are itinerary facts and are not reasons.
/// Returns an empty list when nothing meaningful can be claimed.
List<String> catalogJourneyFitReasons({
  required Set<TripInterest> interests,
  required TripPace pace,
  required List<CatalogDayFit> days,
  String? coverageBenefit,
}) {
  final reasons = <String>[];

  void addReason(String reason) {
    final trimmed = reason.trim();
    if (trimmed.isEmpty || reasons.length >= 3 || reasons.contains(trimmed)) {
      return;
    }
    reasons.add(trimmed);
  }

  if (coverageBenefit != null) addReason(coverageBenefit);

  for (final interest in interests) {
    final categories = catalogCategoriesForInterest(interest, interests);
    if (categories.isEmpty) continue;
    final matches = <String>[];
    for (final day in days) {
      final name = day.placeName?.trim();
      final category = day.category;
      if (day.moveDay || name == null || name.isEmpty || category == null) {
        continue;
      }
      if (!categories.contains(category) || matches.contains(name)) continue;
      matches.add(name);
    }
    if (matches.isEmpty) continue;
    final example = matches.length == 1
        ? matches.first
        : '${matches.first} and ${matches[1]}';
    addReason('${interestLabel(interest)} shows up in stops like $example.');
  }

  if (pace == TripPace.relaxed) {
    for (final day in days) {
      if (day.moveDay || !day.openTime) continue;
      addReason('Relaxed pace keeps space open on Day ${day.dayNumber}.');
      break;
    }
  }

  return List.unmodifiable(reasons);
}

Set<String> catalogCategoriesForInterest(
  TripInterest interest,
  Set<TripInterest> selected,
) {
  switch (interest) {
    case TripInterest.food:
      return _foodCategories;
    case TripInterest.nightlife:
      return _nightlifeCategories;
    case TripInterest.adventure:
      return _adventureCategories;
    case TripInterest.culture:
      return selected.contains(TripInterest.nature)
          ? const {}
          : _attractionCategories;
    case TripInterest.nature:
      return selected.contains(TripInterest.culture)
          ? const {}
          : _attractionCategories;
  }
}

/// Explains a help-me-choose base only when one area strictly covers an
/// interest better than every other candidate. Equal scores produce no claim.
String? catalogCoverageBenefit({
  required TripInterest interest,
  required String areaLabel,
  required int winningScore,
  required int runnerUpScore,
  required int candidateCount,
}) {
  if (candidateCount < 2 || winningScore <= 0) return null;
  if (winningScore <= runnerUpScore) return null;
  final label = areaLabel.trim();
  if (label.isEmpty) return null;
  return '${interestLabel(interest)} is better represented in $label, '
      'so the route starts there.';
}

class TripPreviewBudgetView {
  const TripPreviewBudgetView({
    required this.totalEgpLabel,
    required this.differenceLabel,
    required this.overBudget,
    required this.onOpenBreakdown,
  });

  final String totalEgpLabel;
  final String differenceLabel;
  final bool overBudget;
  final VoidCallback onOpenBreakdown;
}

class TripPreviewFooterView {
  const TripPreviewFooterView({
    required this.showCheckout,
    required this.continuing,
    required this.onContinue,
    this.restriction,
    this.restrictionKey,
    this.quoteError,
    this.continueLabel,
    this.continuingLabel,
    this.estimateNote,
  });

  final bool showCheckout;
  final bool continuing;
  final VoidCallback? onContinue;
  final String? restriction;
  final Key? restrictionKey;
  final String? quoteError;
  final String? continueLabel;
  final String? continuingLabel;
  /// Replaces the demo-estimate line when this quote is a HELM charge.
  final String? estimateNote;
}

class TripPreviewStopActionView {
  const TripPreviewStopActionView({
    required this.key,
    required this.label,
    required this.onSelected,
    this.enabled = true,
  });

  final Key key;
  final String label;
  final VoidCallback? onSelected;
  final bool enabled;
}

class TripPreviewStopView {
  const TripPreviewStopView({
    required this.slug,
    required this.name,
    required this.categoryLabel,
    required this.description,
    required this.roleLabel,
    required this.showTime,
    required this.isLast,
    required this.removed,
    required this.showMenu,
    this.imageUrl,
    this.imageAlt,
    this.priceLabel,
    this.showDetails = false,
    this.detailArea,
    this.detailBody,
    this.actions = const [],
  });

  final String slug;
  final String name;
  final String categoryLabel;
  final String description;
  final String? imageUrl;
  final String? imageAlt;
  final String roleLabel;
  final bool showTime;
  final bool isLast;
  final bool removed;
  final String? priceLabel;
  final bool showDetails;
  final String? detailArea;
  final String? detailBody;
  final bool showMenu;
  final List<TripPreviewStopActionView> actions;
}

class TripPreviewDayView {
  const TripPreviewDayView({
    required this.dayNumber,
    required this.title,
    required this.subtitle,
    required this.expanded,
    required this.onToggle,
    required this.stops,
    this.dateLabel,
    this.note,
    this.openLabel,
    this.editor,
    this.foodText,
  });

  final int dayNumber;
  final String title;
  final String subtitle;
  final String? dateLabel;
  final String? note;
  final bool expanded;
  final VoidCallback onToggle;
  final List<TripPreviewStopView> stops;

  /// Shown when [stops] is empty. Move days omit it and use [note].
  final String? openLabel;
  final Widget? editor;

  /// Null hides the food row. Demo suggestions are supplied by the adapter.
  final String? foodText;
}

class TripPreviewFlightChoiceView {
  const TripPreviewFlightChoiceView({
    required this.optionId,
    required this.selected,
    required this.onTap,
    required this.title,
    required this.priceLabel,
    required this.basisLabel,
    required this.statusLabel,
  });

  final String optionId;
  final bool selected;
  final VoidCallback? onTap;
  final String title;
  final String priceLabel;
  final String basisLabel;
  final String statusLabel;
}

class TripPreviewFlightsView {
  const TripPreviewFlightsView({
    required this.basisNote,
    required this.choices,
  });

  final String basisNote;
  final List<TripPreviewFlightChoiceView> choices;
}

class TripPreviewStayGroupView {
  const TripPreviewStayGroupView({
    required this.imageKey,
    required this.semanticLabel,
    required this.placeholderIcon,
    this.title,
    this.imageUrl,
    this.summaryLine,
    this.summaryKey,
    this.choices = const [],
  });

  final Key imageKey;
  final String? imageUrl;
  final String semanticLabel;
  final IconData placeholderIcon;
  final String? title;
  final String? summaryLine;
  final Key? summaryKey;
  final List<Widget> choices;
}

class TripPreviewStaysView {
  const TripPreviewStaysView({
    required this.groups,
    this.intro,
    this.moveDayLine,
    this.moveDayKey,
    this.choices = const [],
    this.addStay,
  });

  /// When non-empty, the overnight-base layout is used.
  final List<TripPreviewStayGroupView> groups;
  final String? intro;
  final String? moveDayLine;
  final Key? moveDayKey;

  /// Priced hotel choices when [groups] is empty.
  final List<Widget> choices;
  final Widget? addStay;
}

class TripPreviewPreferenceView {
  const TripPreviewPreferenceView({
    required this.icon,
    required this.label,
    required this.value,
    required this.showDivider,
  });

  final IconData icon;
  final String label;
  final String value;
  final bool showDivider;
}

class TripPreviewDetailsView {
  const TripPreviewDetailsView({
    required this.preferences,
    required this.showPreferenceEdit,
    required this.onEditPreferences,
    required this.showEditAnswers,
    required this.onEditAnswers,
    required this.showBackToExplore,
    required this.onBackToExplore,
    this.surpriseText,
    this.uncertainties = const [],
    this.catalogNote,
    this.priceBreakdown,
    this.coverage,
    this.requestStatusLabel,
  });

  final String? surpriseText;
  final List<TripPreviewPreferenceView> preferences;
  final bool showPreferenceEdit;
  final VoidCallback? onEditPreferences;
  final List<String> uncertainties;
  final String? catalogNote;
  final Widget? priceBreakdown;
  final Widget? coverage;
  final String? requestStatusLabel;
  final bool showEditAnswers;
  final VoidCallback? onEditAnswers;
  final bool showBackToExplore;
  final VoidCallback? onBackToExplore;
}

/// Normalized feasible preview. The shell renders this without knowing a destination.
class TripPreviewPresentation {
  const TripPreviewPresentation({
    required this.capabilities,
    required this.activeSection,
    required this.onSelectSection,
    required this.onBack,
    required this.onBookmark,
    required this.saving,
    required this.saved,
    required this.dirty,
    required this.destinationName,
    required this.nightsLabel,
    required this.travelersLabel,
    required this.paceText,
    required this.onEditPace,
    required this.daysHeading,
    required this.daysSubtitle,
    required this.days,
    required this.stays,
    required this.details,
    required this.onOpenTripMode,
    this.budget,
    this.footer,
    this.interestsLabel,
    this.heroImageUrl,
    this.heroImageAlt,
    this.routeAdjustmentNote,
    this.sparseCoverageNote,
    this.onAdjustRoute,
    this.fitReasons = const [],
    this.flights,
  });

  final TripPreviewCapabilities capabilities;
  final int activeSection;
  final ValueChanged<int> onSelectSection;
  final VoidCallback onBack;
  final VoidCallback? onBookmark;
  final bool saving;
  final bool saved;
  final bool dirty;
  final TripPreviewBudgetView? budget;
  final TripPreviewFooterView? footer;
  final String destinationName;
  final String nightsLabel;
  final String travelersLabel;
  final String paceText;
  final String? interestsLabel;
  final VoidCallback? onEditPace;
  final String? heroImageUrl;
  final String? heroImageAlt;
  final String? routeAdjustmentNote;
  final String? sparseCoverageNote;
  final VoidCallback? onAdjustRoute;
  final List<String> fitReasons;
  final String daysHeading;
  final String daysSubtitle;
  final List<TripPreviewDayView> days;
  final TripPreviewFlightsView? flights;
  final TripPreviewStaysView stays;
  final TripPreviewDetailsView details;
  final VoidCallback? onOpenTripMode;
}
