/// Pure suggested-route builder for early multi-stop Bali planning.
library;

import '../../discover/destination_group.dart';
import 'bali_demo_catalog.dart';
import 'istanbul_demo_catalog.dart';
import 'overnight_stops.dart';
import 'route_intent.dart';
import 'trip_answers.dart';
import 'trip_demo_pricing.dart';
import 'trip_planner.dart';
import 'ubud_demo_catalog.dart';

/// Day visit suggested for the route (never creates an overnight row).
class SuggestedDayVisit {
  const SuggestedDayVisit({
    required this.areaLabel,
    required this.placeSlug,
    required this.placeNameEn,
    required this.kind,
  });

  final String areaLabel;
  final String placeSlug;
  final String placeNameEn;

  /// `stay` for overnight bases, `dayVisit` for Visit for the day.
  final String kind;
}

/// Editable route proposal shown before Trip Preview.
class SuggestedRouteProposal {
  const SuggestedRouteProposal({
    required this.splitStay,
    required this.overnightStops,
    required this.dayVisits,
    required this.explanation,
    required this.canSplit,
    this.sparseCoverageNote,
    this.adjustmentNote,
    this.blockedReason,
  });

  final bool splitStay;
  final List<OvernightStop> overnightStops;
  final List<SuggestedDayVisit> dayVisits;
  final String explanation;
  final bool canSplit;
  final String? sparseCoverageNote;
  final String? adjustmentNote;

  /// When set, Trip Preview must not open — traveler should change areas.
  final String? blockedReason;

  bool get isBlocked =>
      blockedReason != null && blockedReason!.trim().isNotEmpty;

  int get baseCount =>
      overnightStops.isEmpty ? 1 : overnightStops.length;
}

/// Recommend a split only when the trip is long enough for two meaningful stays.
bool recommendsSplitByDefault(int nights) => nights >= 4;

List<SuggestedDayVisit> _suggestedDayVisits({
  required Set<String> publishedSlugs,
  required Set<TripInterest> interests,
  required bool includeInterAreaDayVisits,
  Set<String> allowedAreaLabels = const {},
}) {
  if (!includeInterAreaDayVisits) return const [];
  final visits = <SuggestedDayVisit>[];
  final allowed = {
    for (final label in allowedAreaLabels) label.trim().toLowerCase(),
  };
  void maybeAdd(UbudDemoPlace place, String area) {
    if (allowed.isNotEmpty && !allowed.contains(area.trim().toLowerCase())) {
      return;
    }
    if (!publishedSlugs.contains(place.slug)) return;
    if (place.category == 'accommodation') return;
    visits.add(
      SuggestedDayVisit(
        areaLabel: area,
        placeSlug: place.slug,
        placeNameEn: place.nameEn,
        kind: 'dayVisit',
      ),
    );
  }

  for (final place in baliExtraDemoPlaces) {
    if (place.category == 'accommodation') continue;
    final area = place.area?.trim();
    if (area == null || area.isEmpty) continue;
    // Prefer nature/food affinities for beach day visits when those interests
    // are selected; otherwise still offer when published.
    final prefersNatureOrFood = interests.contains(TripInterest.nature) ||
        interests.contains(TripInterest.food) ||
        interests.contains(TripInterest.nightlife) ||
        interests.contains(TripInterest.culture);
    if (!prefersNatureOrFood && interests.isNotEmpty) continue;
    maybeAdd(place, area);
  }
  return visits;
}

/// Resolve split preference + day-visit area filter from upfront route intent.
({
  bool wantSplit,
  Set<String> dayVisitAreaLabels,
  String? adjustmentNote,
}) _routeIntentPlan({
  required TripAnswers answers,
  required int nights,
  required bool canSplit,
  bool? preferSplitOverride,
  String? existingAdjustment,
}) {
  final intent = answers.routeIntent;
  final selected = [
    for (final slug in answers.selectedAreaSlugs)
      if (slug.trim().isNotEmpty) slug.trim().toLowerCase(),
  ];

  if (intent == null) {
    return (
      wantSplit: preferSplitOverride ?? recommendsSplitByDefault(nights),
      dayVisitAreaLabels: const <String>{},
      adjustmentNote: existingAdjustment,
    );
  }

  switch (intent) {
    case TripRouteIntent.stayOne:
      final staySlug = selected.isNotEmpty
          ? selected.first
          : (answers.originatingAreaSlug?.trim().toLowerCase() ?? '');
      final notes = <String>[];
      if (existingAdjustment != null && existingAdjustment.trim().isNotEmpty) {
        notes.add(existingAdjustment.trim());
      }
      if (staySlug == 'canggu' || staySlug == 'seminyak') {
        final label = baliAreaLabelForSlug(staySlug);
        notes.add(
          '$label overnight lodging is not offered yet, so we cannot build '
          'a $label-only stay. Choose an overnight area (Ubud or Uluwatu), '
          'or pick “Choose my areas” to include $label as a day visit.',
        );
      }
      return (
        wantSplit: preferSplitOverride ?? false,
        dayVisitAreaLabels: const <String>{},
        adjustmentNote: notes.isEmpty ? null : notes.join(' '),
      );
    case TripRouteIntent.helpMeChoose:
      return (
        wantSplit: preferSplitOverride ?? recommendsSplitByDefault(nights),
        dayVisitAreaLabels: const <String>{},
        adjustmentNote: existingAdjustment,
      );
    case TripRouteIntent.chooseAreas:
      final wantsUluwatu = selected.contains('uluwatu');
      final wantsUbud = selected.contains('ubud') || selected.isEmpty;
      final dayOnly = <String>{
        for (final slug in selected)
          if (slug == 'canggu')
            'Canggu'
          else if (slug == 'seminyak')
            'Seminyak'
          else if (slug == 'uluwatu' && !canSplit)
            'Uluwatu',
      };
      final notes = <String>[];
      if (existingAdjustment != null && existingAdjustment.trim().isNotEmpty) {
        notes.add(existingAdjustment.trim());
      }
      for (final slug in selected) {
        if (slug == 'canggu' || slug == 'seminyak') {
          notes.add(
            '${slug[0].toUpperCase()}${slug.substring(1)} can be a day '
            'visit in v1 — overnight lodging there is not offered yet.',
          );
        }
        if (slug == 'uluwatu' && !canSplit) {
          notes.add(
            'Uluwatu overnight needs published lodging. Keeping a single '
            'base for now — adjust when coverage is live.',
          );
        }
      }
      final shouldSplit = preferSplitOverride ??
          (wantsUluwatu && wantsUbud && canSplit && nights >= 2);
      return (
        wantSplit: shouldSplit,
        dayVisitAreaLabels: dayOnly,
        adjustmentNote: notes.isEmpty ? null : notes.join(' '),
      );
  }
}

/// Resolve the traveler's requested primary overnight area for Bali.
String? requestedBaliPrimaryAreaSlug(TripAnswers answers) {
  final selected = [
    for (final slug in answers.selectedAreaSlugs)
      if (slug.trim().isNotEmpty) slug.trim().toLowerCase(),
  ];
  final origin = answers.originatingAreaSlug?.trim().toLowerCase() ?? '';
  switch (answers.routeIntent) {
    case TripRouteIntent.stayOne:
      if (selected.isNotEmpty) return selected.first;
      if (origin.isNotEmpty) return origin;
      return 'ubud';
    case TripRouteIntent.chooseAreas:
      if (selected.length == 1) return selected.first;
      if (selected.contains('ubud')) return 'ubud';
      if (selected.isNotEmpty) return selected.first;
      return origin.isNotEmpty ? origin : 'ubud';
    case TripRouteIntent.helpMeChoose:
    case null:
      return origin.isNotEmpty ? origin : 'ubud';
  }
}

String? _publishedLodgingForArea({
  required String areaSlug,
  required Set<String> publishedSlugs,
  String? preferredLodgingSlug,
}) {
  final preferred = (preferredLodgingSlug ?? '').trim();
  final label = baliAreaLabelForSlug(areaSlug).toLowerCase();
  if (areaSlug == 'ubud') {
    for (final hotel in [
      if (preferred.isNotEmpty) preferred,
      'ubud-village-hotel',
      'ubud-capella-ubud',
      ...demoHotelOptions.map((h) => h.slug),
    ]) {
      if (publishedSlugs.isEmpty || publishedSlugs.contains(hotel)) {
        return hotel;
      }
    }
    return preferred.isNotEmpty ? preferred : 'ubud-village-hotel';
  }

  for (final place in baliExtraDemoPlaces) {
    if (place.category != 'accommodation') continue;
    final area = place.area?.trim().toLowerCase() ?? '';
    if (area != label) continue;
    if (preferred.isNotEmpty &&
        preferred == place.slug &&
        (publishedSlugs.isEmpty || publishedSlugs.contains(place.slug))) {
      return place.slug;
    }
  }
  for (final place in baliExtraDemoPlaces) {
    if (place.category != 'accommodation') continue;
    final area = place.area?.trim().toLowerCase() ?? '';
    if (area != label) continue;
    if (publishedSlugs.isEmpty || publishedSlugs.contains(place.slug)) {
      return place.slug;
    }
  }
  return null;
}

String _explanation({
  required bool split,
  required Set<TripInterest> interests,
  required bool canSplit,
  String primaryAreaLabel = baliPrimaryOvernightAreaLabel,
}) {
  final interestText = interests.isEmpty
      ? 'your preferences'
      : interests.map(interestLabel).join(', ');
  if (split) {
    return 'Based on $interestText and published lodging in $primaryAreaLabel '
        'and a second overnight area, a split stay keeps the trip paced '
        'across two bases.';
  }
  if (!canSplit) {
    return 'Based on $interestText, stay in $primaryAreaLabel for the full '
        'trip. A second overnight area needs published lodging before we can '
        'suggest a split.';
  }
  return 'Based on $interestText, one base in $primaryAreaLabel keeps '
      'transfers simple. You can still split the stay if you prefer two areas.';
}

/// Build the initial recommended route for [answers].
///
/// Split stays require a published secondary lodging slug. Day visits require
/// published place slugs. Max two overnight bases.
SuggestedRouteProposal buildSuggestedRoute({
  required TripAnswers answers,
  required Set<String> publishedSlugs,
  String? primaryLodgingSlug,
  bool? preferSplit,
  int? firstNightCount,
  String? secondAreaLabel,
  String? secondLodgingSlug,
  String? adjustmentNote,
}) {
  final nights = answers.nights ?? 0;
  final interests = answers.resolvedInterests;
  final preferredPrimary = (primaryLodgingSlug ?? '').trim();
  final requestedPrimarySlug =
      requestedBaliPrimaryAreaSlug(answers) ?? 'ubud';

  var primaryAreaSlug = requestedPrimarySlug;
  var primaryAreaLabel = baliAreaLabelForSlug(primaryAreaSlug);
  final notes = <String>[];
  if (adjustmentNote != null && adjustmentNote.trim().isNotEmpty) {
    notes.add(adjustmentNote.trim());
  }

  var lodgingSlug = _publishedLodgingForArea(
    areaSlug: primaryAreaSlug,
    publishedSlugs: publishedSlugs,
    preferredLodgingSlug: preferredPrimary.isEmpty ? null : preferredPrimary,
  );

  final stayOneBlocked = answers.routeIntent == TripRouteIntent.stayOne &&
      primaryAreaSlug != 'ubud' &&
      (lodgingSlug == null ||
          !baliOvernightCapableAreaSlugs.contains(primaryAreaSlug));
  if (stayOneBlocked) {
    final reason = !baliOvernightCapableAreaSlugs.contains(primaryAreaSlug)
        ? '$primaryAreaLabel overnight lodging is not offered yet. Choose '
            'Ubud or Uluwatu for a single-area stay, or use “Choose my areas” '
            'to include $primaryAreaLabel as a day visit.'
        : '$primaryAreaLabel overnight needs published lodging before we can '
            'build a $primaryAreaLabel-only stay. Change your area or try '
            'again when coverage is live.';
    return SuggestedRouteProposal(
      splitStay: false,
      overnightStops: const [],
      dayVisits: const [],
      explanation: reason,
      canSplit: false,
      blockedReason: reason,
      adjustmentNote: reason,
    );
  }

  // chooseAreas / helpMeChoose without a usable primary overnight base: keep
  // Ubud only when the traveler did not insist on a single unsupported area.
  if (lodgingSlug == null ||
      !baliOvernightCapableAreaSlugs.contains(primaryAreaSlug)) {
    if (primaryAreaSlug != 'ubud') {
      if (!baliOvernightCapableAreaSlugs.contains(primaryAreaSlug)) {
        // Day-visit notes come from _routeIntentPlan when areas were chosen.
      } else {
        notes.add(
          '$primaryAreaLabel overnight needs published lodging. Keeping '
          'Ubud as the overnight base for now — adjust when coverage is live.',
        );
      }
    }
    primaryAreaSlug = 'ubud';
    primaryAreaLabel = baliPrimaryOvernightAreaLabel;
    lodgingSlug = _publishedLodgingForArea(
      areaSlug: 'ubud',
      publishedSlugs: publishedSlugs,
      preferredLodgingSlug:
          preferredPrimary.isEmpty ? null : preferredPrimary,
    );
  }
  lodgingSlug ??= preferredPrimary.isNotEmpty
      ? preferredPrimary
      : 'ubud-village-hotel';

  final secondaryOptions = baliSecondaryOvernightStayOptions(
    excludeAreaLabel: primaryAreaLabel,
  )
      .where(
        (option) =>
            publishedSlugs.isEmpty ||
            publishedSlugs.contains(option.lodgingSlug),
      )
      .toList(growable: false);
  final canSplit = nights >= 2 && secondaryOptions.isNotEmpty;

  final intentPlan = _routeIntentPlan(
    answers: answers,
    nights: nights,
    canSplit: canSplit,
    preferSplitOverride: preferSplit,
    existingAdjustment: notes.isEmpty ? null : notes.join(' '),
  );
  final wantSplit = intentPlan.wantSplit;
  final resolvedAdjustment = intentPlan.adjustmentNote;

  String? sparse;
  if (!canSplit && nights >= 2) {
    sparse =
        'Split stay needs at least one published lodging outside '
        '$primaryAreaLabel. '
        'Showing a single-area route with the stays we can offer today.';
  } else if (interests.contains(TripInterest.nightlife) &&
      !publishedSlugs.contains('ubud-donna')) {
    sparse =
        'Nightlife has limited published venue coverage right now. '
        'Route suggestions use the places that are live in the catalog.';
  }

  final willSplit = wantSplit && canSplit;
  final includeDayVisits = willSplit ||
      intentPlan.dayVisitAreaLabels.isNotEmpty;
  final dayVisits = _suggestedDayVisits(
    publishedSlugs: publishedSlugs,
    interests: interests,
    // Inter-area day visits belong on multi-base routes or when the traveler
    // explicitly asked to include day-visit-only areas.
    includeInterAreaDayVisits: includeDayVisits,
    allowedAreaLabels: intentPlan.dayVisitAreaLabels,
  );

  if (!willSplit) {
    final single = <OvernightStop>[
      OvernightStop(
        id: 'seg-$primaryAreaSlug',
        lodgingSlug: lodgingSlug,
        fromNight: 1,
        toNight: nights < 1 ? 1 : nights,
        areaLabel: primaryAreaLabel,
      ),
    ];
    final stayVisits = <SuggestedDayVisit>[
      SuggestedDayVisit(
        areaLabel: primaryAreaLabel,
        placeSlug: lodgingSlug,
        placeNameEn: primaryAreaLabel,
        kind: 'stay',
      ),
      ...dayVisits,
    ];
    return SuggestedRouteProposal(
      splitStay: false,
      overnightStops: nights < 1 ? const [] : List.unmodifiable(single),
      dayVisits: stayVisits,
      explanation: _explanation(
        split: false,
        interests: interests,
        canSplit: canSplit,
        primaryAreaLabel: primaryAreaLabel,
      ),
      canSplit: canSplit,
      sparseCoverageNote: sparse,
      adjustmentNote: resolvedAdjustment,
    );
  }

  final chosen = () {
    if (secondLodgingSlug != null) {
      for (final option in secondaryOptions) {
        if (option.lodgingSlug == secondLodgingSlug) return option;
      }
    }
    if (secondAreaLabel != null) {
      for (final option in secondaryOptions) {
        if (option.areaLabel == secondAreaLabel) return option;
      }
    }
    return secondaryOptions.first;
  }();

  final firstNights =
      firstNightCount ?? defaultFirstStayNightCount(nights);
  final stops = splitTwoOvernightStays(
    nights: nights,
    firstLodgingSlug: lodgingSlug,
    firstAreaLabel: primaryAreaLabel,
    firstNightCount: firstNights,
    secondLodgingSlug: chosen.lodgingSlug,
    secondAreaLabel: chosen.areaLabel,
    firstId: 'seg-$primaryAreaSlug',
    secondId: 'seg-${chosen.areaLabel.toLowerCase()}',
  );

  final stayRows = <SuggestedDayVisit>[
    for (final stop in stops)
      SuggestedDayVisit(
        areaLabel: stop.areaLabel ?? 'Stay',
        placeSlug: stop.lodgingSlug,
        placeNameEn: stop.areaLabel ?? stop.lodgingSlug,
        kind: 'stay',
      ),
    ...dayVisits,
  ];

  return SuggestedRouteProposal(
    splitStay: stops.length > 1,
    overnightStops: stops,
    dayVisits: stayRows,
    explanation: _explanation(
      split: stops.length > 1,
      interests: interests,
      canSplit: canSplit,
      primaryAreaLabel: primaryAreaLabel,
    ),
    canSplit: canSplit,
    sparseCoverageNote: sparse,
    adjustmentNote: resolvedAdjustment,
  );
}

/// Inject published day-visit stops into the planned itinerary (no overnight rows).
TripPreviewPlan applySuggestedDayVisitsToPlan(
  TripPreviewPlan plan,
  List<SuggestedDayVisit> visits, {
  List<OvernightStop> overnightStops = const [],
}) {
  final dayVisits =
      visits.where((visit) => visit.kind == 'dayVisit').toList(growable: false);
  if (dayVisits.isEmpty || plan.days.isEmpty) return plan;

  final days = [
    for (final day in plan.days)
      TripPreviewDay(
        dayNumber: day.dayNumber,
        title: day.title,
        stops: [...day.stops],
        note: day.note,
      ),
  ];

  for (var i = 0; i < dayVisits.length; i++) {
    final visit = dayVisits[i];
    final place = demoPlaceBySlug(visit.placeSlug);
    if (place == null) continue;
    final targetDayNumber = () {
      if (overnightStops.length > 1) {
        final stop = overnightStops[i % overnightStops.length];
        // Prefer a mid-stay day that is not the move day when possible.
        final mid = stop.fromNight + (stop.nightCount ~/ 2);
        return mid.clamp(stop.fromNight, stop.toNight);
      }
      final fallback = 2 + i;
      return fallback.clamp(1, days.length);
    }();
    final index = days.indexWhere((day) => day.dayNumber == targetDayNumber);
    if (index < 0) continue;
    final day = days[index];
    if (day.stops.any((stop) => stop.place.slug == place.slug)) continue;
    days[index] = TripPreviewDay(
      dayNumber: day.dayNumber,
      title: day.title,
      stops: List.unmodifiable([
        ...day.stops,
        TripPreviewStop(place: place, roleLabel: 'Afternoon'),
      ]),
      note: day.note,
    );
  }

  return plan.withDays(days);
}

/// Rebalance overnight stops after a nights change while preserving areas.
SuggestedRouteProposal rebalanceSuggestedRoute({
  required TripAnswers answers,
  required Set<String> publishedSlugs,
  required List<OvernightStop> previousStops,
}) {
  final nights = answers.nights ?? 0;
  if (previousStops.length < 2 || nights < 2) {
    return buildSuggestedRoute(
      answers: answers,
      publishedSlugs: publishedSlugs,
      preferSplit: false,
      adjustmentNote: previousStops.length > 1
          ? 'Your split stay needed a trip of at least two nights, so we '
              'switched to a single base.'
          : null,
    );
  }
  final first = previousStops.first;
  final second = previousStops[1];
  var firstNights = first.nightCount;
  if (firstNights >= nights) {
    firstNights = defaultFirstStayNightCount(nights);
  }
  if (firstNights < 1) firstNights = 1;
  if (firstNights >= nights) firstNights = nights - 1;
  return buildSuggestedRoute(
    answers: answers,
    publishedSlugs: publishedSlugs,
    primaryLodgingSlug: first.lodgingSlug,
    preferSplit: true,
    firstNightCount: firstNights,
    secondAreaLabel: second.areaLabel,
    secondLodgingSlug: second.lodgingSlug,
    adjustmentNote:
        'We kept your areas and rebalanced nights to match the new trip length.',
  );
}
