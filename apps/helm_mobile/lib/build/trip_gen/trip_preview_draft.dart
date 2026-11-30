import 'package:helm_api_client/helm_api_client.dart';

import '../money_takes_you/money_budget.dart';
import 'istanbul_demo_catalog.dart';
import 'overnight_stops.dart';
import 'route_intent.dart';
import 'trip_answers.dart';
import 'trip_demo_pricing.dart';
import 'trip_planner.dart';
import 'ubud_demo_catalog.dart';

List<TripPreviewDay> demoBookingDays(
  TripPreviewPlan plan,
  Set<String> includedActivitySlugs,
) =>
    [
      for (final day in plan.days)
        TripPreviewDay(
          dayNumber: day.dayNumber,
          title: day.title,
          stops: [
            for (final stop in day.stops)
              if (!isPricedDemoActivity(stop.place) ||
                  includedActivitySlugs.contains(stop.place.slug))
                stop,
          ],
        ),
    ];

/// Legacy Ubud marker stored in `TripDraft.constraints` / package content.
const ubudTripPreviewConstraintKind = 'ubud_trip_preview';

/// Shared destination-aware marker for new packages (e.g. Istanbul).
const tripPreviewConstraintKind = 'trip_preview';

const ubudTripPreviewConstraintVersion = 1;
const tripPreviewConstraintVersion = 1;

/// Serializable private-draft payload for an edited trip preview.
class TripPreviewDraftSnapshot {
  const TripPreviewDraftSnapshot({
    required this.answers,
    required this.flightId,
    required this.hotelSlug,
    required this.includedActivitySlugs,
    required this.dayStopSlugs,
    this.overnightStops = const [],
    this.placeNames = const {},
    this.constraintKind = ubudTripPreviewConstraintKind,
  });

  final TripAnswers answers;
  final String flightId;
  final String hotelSlug;
  final Set<String> includedActivitySlugs;

  /// Per-day stop order (catalog slugs) for reopen fidelity.
  final List<List<String>> dayStopSlugs;

  /// Optional ordered overnight lodging segments. Empty = single [hotelSlug].
  final List<OvernightStop> overnightStops;
  final Map<String, String> placeNames;

  /// Preserved on save: legacy Ubud drafts keep [ubudTripPreviewConstraintKind].
  final String constraintKind;

  bool get isMultiOvernight => isMultiOvernightTrip(overnightStops);

  /// Demo quote/checkout for Ubud single-stop or two-stop Bali splits when
  /// every lodging slug has a demo rate (including Uluwatu).
  bool get supportsDemoQuote {
    if (constraintKind != ubudTripPreviewConstraintKind) return false;
    if (answers.destination != TripDestinationChoice.ubud &&
        answers.destination != TripDestinationChoice.surprise) {
      return false;
    }
    if (overnightStops.length > 2) return false;
    if (overnightStops.isEmpty) {
      return demoLodgingRateEgpPerNight(hotelSlug) != null;
    }
    return overnightStops.every(
      (stop) => demoLodgingRateEgpPerNight(stop.lodgingSlug) != null,
    );
  }

  Map<String, dynamic> toConstraints() {
    final amenities = answers.amenities.toList()..sort();
    final included = includedActivitySlugs.toList()..sort();
    final interestNames = answers.resolvedInterests.map((e) => e.name).toList()
      ..sort();
    final budgetCats =
        answers.budgetCategories.map((e) => e.name).toList()..sort();
    final mustSee = answers.mustSeePlaces.toList()..sort();
    final transport = answers.transportPreferences.toList()..sort();
    return {
      'kind': constraintKind,
      'version': constraintKind == tripPreviewConstraintKind
          ? tripPreviewConstraintVersion
          : ubudTripPreviewConstraintVersion,
      'answers': {
        'budgetEgp': answers.budgetEgp,
        if (answers.budgetEnteredEgp != null)
          'budgetEnteredEgp': answers.budgetEnteredEgp,
        'budgetEntryMode': answers.budgetEntryMode.name,
        'destination': answers.destination.name,
        'travelerCount': answers.travelerCount,
        'lifestyle': answers.resolvedLifestyle.name,
        'nights': answers.nights,
        'amenities': amenities,
        if (answers.departureCity != null &&
            answers.departureCity!.trim().isNotEmpty)
          'departureCity': answers.departureCity!.trim(),
        if (answers.departureCityId != null &&
            answers.departureCityId!.trim().isNotEmpty)
          'departureCityId': answers.departureCityId!.trim(),
        'dateMode': answers.dateMode.name,
        if (answers.exactStartDate != null)
          'exactStartDate': answers.exactStartDate!.toIso8601String(),
        if (answers.exactEndDate != null)
          'exactEndDate': answers.exactEndDate!.toIso8601String(),
        if (answers.flexibleStartDate != null)
          'flexibleStartDate': answers.flexibleStartDate!.toIso8601String(),
        if (answers.flexibleEndDate != null)
          'flexibleEndDate': answers.flexibleEndDate!.toIso8601String(),
        if (answers.preferredMonth != null)
          'preferredMonth': answers.preferredMonth,
        if (answers.arrivalTimeMinutes != null)
          'arrivalTimeMinutes': answers.arrivalTimeMinutes,
        if (answers.departureTimeMinutes != null)
          'departureTimeMinutes': answers.departureTimeMinutes,
        'adultCount': answers.resolvedAdultCount,
        'childCount': answers.childCount,
        'childAges': answers.childAges,
        'budgetKind': answers.budgetKind.name,
        'budgetCategories': budgetCats,
        'interests': interestNames,
        'pace': answers.pace.name,
        'nothingSpecific': answers.nothingSpecific,
        'mustSeePlaces': mustSee,
        'fixedReservations': answers.reservationItems.isNotEmpty
            ? answers.reservationItems.map((e) => e.displayLabel).join('; ')
            : answers.fixedReservations,
        'reservationItems': [
          for (final item in answers.reservationItems) item.toJson(),
        ],
        'dietaryNeeds': answers.dietaryNeeds,
        'accessibilityNeeds': answers.accessibilityNeeds,
        if (answers.maxDriveTimeHours != null)
          'maxDriveTimeHours': answers.maxDriveTimeHours,
        'transportPreferences': transport,
        if (answers.destinationGroupId != null &&
            answers.destinationGroupId!.trim().isNotEmpty)
          'destinationGroupId': answers.destinationGroupId!.trim(),
        if (answers.originatingAreaSlug != null &&
            answers.originatingAreaSlug!.trim().isNotEmpty)
          'originatingAreaSlug': answers.originatingAreaSlug!.trim(),
        if (answers.routeIntent != null)
          'routeIntent': answers.routeIntent!.name,
        if (answers.selectedAreaSlugs.isNotEmpty)
          'selectedAreaSlugs': answers.selectedAreaSlugs,
      },
      'selections': {
        'flightId': flightId,
        'hotelSlug': hotelSlug,
        'includedActivitySlugs': included,
        if (overnightStops.isNotEmpty)
          'overnightStops': [
            for (final stop in overnightStops) stop.toJson(),
          ],
      },
      if (placeNames.isNotEmpty) 'placeNames': placeNames,
      'itinerary': {
        'days': [
          for (var i = 0; i < dayStopSlugs.length; i++)
            {
              'dayNumber': i + 1,
              'stopSlugs': dayStopSlugs[i],
            },
        ],
      },
    };
  }

  static TripPreviewDraftSnapshot fromPlan({
    required TripPreviewPlan plan,
    required String flightId,
    required String hotelSlug,
    required Set<String> includedActivitySlugs,
    List<OvernightStop> overnightStops = const [],
    String? constraintKind,
  }) {
    final kind = constraintKind ??
        (plan.destinationSlug == 'istanbul'
            ? tripPreviewConstraintKind
            : ubudTripPreviewConstraintKind);
    final nights = plan.answers.nights ?? plan.days.length;
    final stops = overnightStops.isNotEmpty &&
            overnightStopsAreValid(
              overnightStops,
              nights: nights,
              hotelSlug: hotelSlug,
            )
        ? List<OvernightStop>.unmodifiable(overnightStops)
        : const <OvernightStop>[];
    return TripPreviewDraftSnapshot(
      answers: plan.answers,
      flightId: flightId,
      hotelSlug: hotelSlug,
      includedActivitySlugs: {...includedActivitySlugs},
      dayStopSlugs: [
        for (final day in plan.days)
          [for (final stop in day.stops) stop.place.slug],
      ],
      overnightStops: stops,
      constraintKind: kind,
    );
  }
}

bool isUbudTripPreviewDraft(TripDraft draft) {
  return tryParseUbudTripPreviewDraft(draft.constraints) != null;
}

bool isTripPreviewDraft(TripDraft draft) {
  return tryParseTripPreviewDraft(draft.constraints) != null;
}

/// Dual-read: shared [tripPreviewConstraintKind] or legacy [ubudTripPreviewConstraintKind].
TripPreviewDraftSnapshot? tryParseTripPreviewDraft(
  Map<String, dynamic> constraints,
) {
  final kind = constraints['kind'];
  if (kind != ubudTripPreviewConstraintKind &&
      kind != tripPreviewConstraintKind) {
    return null;
  }
  final version = constraints['version'];
  if (version is! int || version < 1) return null;

  final answersRaw = constraints['answers'];
  if (answersRaw is! Map) return null;
  final answersMap = Map<String, dynamic>.from(answersRaw);

  final budget = answersMap['budgetEgp'];
  final travelers = answersMap['travelerCount'];
  final nights = answersMap['nights'];
  if (budget is! int || travelers is! int || nights is! int) return null;

  final destination = _parseDestination(answersMap['destination']);
  final lifestyle = _parseLifestyle(answersMap['lifestyle']);
  if (destination == null || lifestyle == null) return null;

  // Legacy snapshots belong to the Bali demo planner.
  if (kind == ubudTripPreviewConstraintKind &&
      (destination == TripDestinationChoice.istanbul ||
          destination == TripDestinationChoice.thailand)) {
    return null;
  }

  final amenitiesRaw = answersMap['amenities'];
  final amenities = <String>{};
  if (amenitiesRaw is List) {
    for (final item in amenitiesRaw) {
      if (item is String && tripAmenityOptions.contains(item)) {
        amenities.add(item);
      }
    }
  }

  final interests = _parseInterests(answersMap['interests'], lifestyle);
  final pace = _parsePace(answersMap['pace']) ?? TripPace.balanced;
  final budgetKind =
      _parseBudgetKind(answersMap['budgetKind']) ?? TripBudgetKind.target;
  final budgetCategories = _parseBudgetCategories(answersMap['budgetCategories']);
  final dateMode =
      _parseDateMode(answersMap['dateMode']) ?? TripDateMode.nightsOnly;
  final adultCount = answersMap['adultCount'];
  final childCount = answersMap['childCount'];
  final childAges = <int>[];
  final agesRaw = answersMap['childAges'];
  if (agesRaw is List) {
    for (final age in agesRaw) {
      if (age is int) childAges.add(age);
    }
  }
  final mustSee = <String>{};
  final mustSeeRaw = answersMap['mustSeePlaces'];
  if (mustSeeRaw is List) {
    for (final item in mustSeeRaw) {
      if (item is String && item.isNotEmpty) mustSee.add(item);
    }
  }
  final transport = <String>{};
  final transportRaw = answersMap['transportPreferences'];
  if (transportRaw is List) {
    for (final item in transportRaw) {
      if (item is String && tripTransportPreferenceOptions.contains(item)) {
        transport.add(item);
      }
    }
  }
  final fixedReservations = answersMap['fixedReservations'] is String
      ? answersMap['fixedReservations'] as String
      : '';
  final reservationItems = <TripFixedReservation>[];
  final reservationRaw = answersMap['reservationItems'];
  if (reservationRaw is List) {
    for (final item in reservationRaw) {
      final parsed = TripFixedReservation.fromJson(item);
      if (parsed != null) reservationItems.add(parsed);
    }
  }
  final dietaryNeeds = answersMap['dietaryNeeds'] is String
      ? answersMap['dietaryNeeds'] as String
      : '';
  final accessibilityNeeds = answersMap['accessibilityNeeds'] is String
      ? answersMap['accessibilityNeeds'] as String
      : '';
  final maxDriveTimeHours = answersMap['maxDriveTimeHours'] is int
      ? answersMap['maxDriveTimeHours'] as int
      : null;
  final nothingSpecificRaw = answersMap['nothingSpecific'];
  final nothingSpecific = nothingSpecificRaw is bool
      ? nothingSpecificRaw
      : mustSee.isEmpty &&
          fixedReservations.trim().isEmpty &&
          reservationItems.isEmpty &&
          dietaryNeeds.trim().isEmpty &&
          accessibilityNeeds.trim().isEmpty &&
          maxDriveTimeHours == null;
  final departureCity = answersMap['departureCity'];
  final departureCityId = answersMap['departureCityId'];
  final budgetEnteredRaw = answersMap['budgetEnteredEgp'];
  final budgetEntered =
      budgetEnteredRaw is int ? budgetEnteredRaw : null;
  final budgetEntryMode = _parseBudgetEntryMode(answersMap['budgetEntryMode']);

  final answers = normalizeTripAnswers(
    TripAnswers(
      budgetEgp: budget,
      budgetEnteredEgp: budgetEntered,
      budgetEntryMode: budgetEntryMode,
      destination: destination,
      travelerCount: travelers,
      lifestyle: lifestyle,
      nights: nights,
      amenities: amenities,
      departureCity: departureCity is String ? departureCity : null,
      departureCityId:
          departureCityId is String ? departureCityId : null,
      dateMode: dateMode,
      exactStartDate: _parseDate(answersMap['exactStartDate']),
      exactEndDate: _parseDate(answersMap['exactEndDate']),
      flexibleStartDate: _parseDate(answersMap['flexibleStartDate']),
      flexibleEndDate: _parseDate(answersMap['flexibleEndDate']),
      preferredMonth: answersMap['preferredMonth'] is int
          ? answersMap['preferredMonth'] as int
          : null,
      arrivalTimeMinutes: answersMap['arrivalTimeMinutes'] is int
          ? answersMap['arrivalTimeMinutes'] as int
          : null,
      departureTimeMinutes: answersMap['departureTimeMinutes'] is int
          ? answersMap['departureTimeMinutes'] as int
          : null,
      adultCount: adultCount is int ? adultCount : travelers,
      childCount: childCount is int ? childCount : 0,
      childAges: childAges,
      budgetKind: budgetKind,
      budgetCategories: budgetCategories,
      interests: interests,
      pace: pace,
      nothingSpecific: nothingSpecific,
      mustSeePlaces: mustSee,
      fixedReservations: fixedReservations,
      reservationItems: reservationItems,
      dietaryNeeds: dietaryNeeds,
      accessibilityNeeds: accessibilityNeeds,
      maxDriveTimeHours: maxDriveTimeHours,
      transportPreferences: transport,
      destinationGroupId: answersMap['destinationGroupId'] is String
          ? (answersMap['destinationGroupId'] as String).trim()
          : null,
      originatingAreaSlug: answersMap['originatingAreaSlug'] is String
          ? (answersMap['originatingAreaSlug'] as String).trim()
          : null,
      routeIntent: tryParseTripRouteIntent(answersMap['routeIntent']),
      selectedAreaSlugs: () {
        final raw = answersMap['selectedAreaSlugs'];
        if (raw is! List) return const <String>[];
        return [
          for (final item in raw)
            if (item is String && item.trim().isNotEmpty) item.trim(),
        ];
      }(),
    ),
  );
  if (!validateTripAnswers(answers).isValid) return null;

  final selectionsRaw = constraints['selections'];
  if (selectionsRaw is! Map) return null;
  final selections = Map<String, dynamic>.from(selectionsRaw);
  final flightId = selections['flightId'];
  final hotelSlug = selections['hotelSlug'];
  if (flightId is! String || flightId.isEmpty) return null;
  if (hotelSlug is! String || hotelSlug.isEmpty) return null;

  final includedRaw = selections['includedActivitySlugs'];
  final included = <String>{};
  if (includedRaw is List) {
    for (final item in includedRaw) {
      if (item is String && item.isNotEmpty) included.add(item);
    }
  }

  final overnightStops = parseOvernightStops(
    selections['overnightStops'],
    nights: nights,
    hotelSlug: hotelSlug,
  );

  final dayStopSlugs = <List<String>>[];
  final itineraryRaw = constraints['itinerary'];
  if (itineraryRaw is Map) {
    final daysRaw = itineraryRaw['days'];
    if (daysRaw is List) {
      for (final dayRaw in daysRaw) {
        if (dayRaw is! Map) continue;
        final stopSlugsRaw = dayRaw['stopSlugs'];
        final stops = <String>[];
        if (stopSlugsRaw is List) {
          for (final slug in stopSlugsRaw) {
            if (slug is String && slug.isNotEmpty) stops.add(slug);
          }
        }
        dayStopSlugs.add(List.unmodifiable(stops));
      }
    }
  }

  if (dayStopSlugs.isEmpty &&
      (destination == TripDestinationChoice.ubud ||
          destination == TripDestinationChoice.surprise)) {
    final planned = planDemoTrip(answers);
    for (final day in planned.days) {
      dayStopSlugs.add([
        for (final stop in day.stops) stop.place.slug,
      ]);
    }
  }

  if (dayStopSlugs.isEmpty) return null;

  final rawNames = constraints['placeNames'];
  return TripPreviewDraftSnapshot(
    answers: answers,
    placeNames: {
      if (rawNames is Map)
        for (final entry in rawNames.entries)
          if (entry.key is String && entry.value is String)
            entry.key as String: entry.value as String,
    },
    flightId: flightId,
    hotelSlug: hotelSlug,
    includedActivitySlugs: included,
    dayStopSlugs: List.unmodifiable(dayStopSlugs),
    overnightStops: overnightStops,
    constraintKind: kind as String,
  );
}

/// Backward-compatible alias — dual-reads both kinds.
TripPreviewDraftSnapshot? tryParseUbudTripPreviewDraft(
  Map<String, dynamic> constraints,
) =>
    tryParseTripPreviewDraft(constraints);

String tripPreviewDraftTitle(TripAnswers answers) {
  final nights = answers.nights;
  final place = switch (answers.destination) {
    TripDestinationChoice.istanbul => 'Istanbul',
    TripDestinationChoice.thailand => 'Thailand',
    TripDestinationChoice.ubud || TripDestinationChoice.surprise => 'Ubud',
  };
  if (nights == null) return '$place trip preview';
  return '$place trip · $nights night${nights == 1 ? '' : 's'}';
}

String ubudTripPreviewDraftTitle(TripAnswers answers) =>
    tripPreviewDraftTitle(answers);

/// Rebuild a preview plan from a saved snapshot (answers + stored day order).
TripPreviewPlan planFromUbudTripPreviewDraft(
    TripPreviewDraftSnapshot snapshot) {
  return planFromTripPreviewDraft(snapshot);
}

TripPreviewPlan planFromTripPreviewDraft(TripPreviewDraftSnapshot snapshot) {
  if (snapshot.answers.destination == TripDestinationChoice.istanbul) {
    return _planFromIstanbulSnapshot(snapshot);
  }

  if (snapshot.answers.destination == TripDestinationChoice.thailand) {
    return _planFromThailandSnapshot(snapshot);
  }

  final planned = planDemoTrip(snapshot.answers);
  if (snapshot.dayStopSlugs.isEmpty) {
    return applyOvernightLabelsToPlan(planned, snapshot.overnightStops);
  }

  final roleBySlug = <String, String>{};
  final noteByDay = <int, String?>{};
  for (final day in planned.days) {
    noteByDay[day.dayNumber] = day.note;
    for (final stop in day.stops) {
      roleBySlug.putIfAbsent(stop.place.slug, () => stop.roleLabel);
    }
  }

  final overnight = snapshot.overnightStops;
  final rebuiltDays = <TripPreviewDay>[];
  for (var i = 0; i < snapshot.dayStopSlugs.length; i++) {
    final stops = <TripPreviewStop>[];
    for (final slug in snapshot.dayStopSlugs[i]) {
      final place = demoPlaceBySlug(slug);
      if (place == null) continue;
      stops.add(
        TripPreviewStop(
          place: place,
          roleLabel: roleBySlug[slug] ?? TripPreviewStop.unscheduledRole,
        ),
      );
    }
    final dayNumber = i + 1;
    rebuiltDays.add(
      TripPreviewDay(
        dayNumber: dayNumber,
        title: overnight.isEmpty
            ? 'Day $dayNumber'
            : overnightDayTitle(
                dayNumber: dayNumber,
                overnightStops: overnight,
              ),
        stops: List.unmodifiable(stops),
        note: _mergeDayNotes(
          overnightMoveDayNote(
            dayNumber: dayNumber,
            overnightStops: overnight,
          ),
          noteByDay[dayNumber],
        ),
      ),
    );
  }

  return planned.withDays(rebuiltDays);
}

/// Relabels day titles/notes for [overnight] without changing stop order.
TripPreviewPlan applyOvernightLabelsToPlan(
  TripPreviewPlan plan,
  List<OvernightStop> overnight,
) {
  if (overnight.isEmpty) return plan;
  return plan.withDays([
    for (final day in plan.days)
      TripPreviewDay(
        dayNumber: day.dayNumber,
        title: overnightDayTitle(
          dayNumber: day.dayNumber,
          overnightStops: overnight,
        ),
        stops: day.stops,
        note: _mergeDayNotes(
          overnightMoveDayNote(
            dayNumber: day.dayNumber,
            overnightStops: overnight,
          ),
          day.note,
        ),
      ),
  ]);
}

String? _mergeDayNotes(String? first, String? second) {
  final parts = <String>[
    if (first != null && first.isNotEmpty) first,
    if (second != null && second.isNotEmpty) second,
  ];
  if (parts.isEmpty) return null;
  return parts.join(' ');
}

TripPreviewPlan _planFromThailandSnapshot(TripPreviewDraftSnapshot snapshot) {
  UbudDemoPlace place(String slug, String category) => UbudDemoPlace(
        slug: slug,
        externalKey: slug,
        nameEn: snapshot.placeNames[slug] ?? slug,
        category: category,
        shortDescriptionEn: '',
      );
  return applyOvernightLabelsToPlan(
    TripPreviewPlan(
      destinationName: 'Thailand',
      destinationSlug: 'thailand',
      surpriseResolvedToUbud: false,
      answers: snapshot.answers,
      staySuggestion: place(snapshot.hotelSlug, 'accommodation'),
      days: [
        for (var i = 0; i < snapshot.dayStopSlugs.length; i++)
          TripPreviewDay(
            dayNumber: i + 1,
            title: 'Day ${i + 1}',
            stops: [
              for (final slug in snapshot.dayStopSlugs[i])
                TripPreviewStop(
                  place: place(slug, 'activity'),
                  roleLabel: TripPreviewStop.unscheduledRole,
                ),
            ],
          ),
      ],
      requestedPreferences: const [],
    ),
    snapshot.overnightStops,
  );
}

TripPreviewPlan _planFromIstanbulSnapshot(TripPreviewDraftSnapshot snapshot) {
  final stay = istanbulPlaceBySlug(snapshot.hotelSlug) ??
      istanbulPlaceBySlug('istanbul-ajia-hotel')!;
  final rebuiltDays = <TripPreviewDay>[];
  for (var i = 0; i < snapshot.dayStopSlugs.length; i++) {
    final stops = <TripPreviewStop>[];
    for (final slug in snapshot.dayStopSlugs[i]) {
      final place = istanbulPlaceBySlug(slug);
      if (place == null) continue;
      stops.add(
        TripPreviewStop(
          place: place,
          roleLabel: TripPreviewStop.unscheduledRole,
        ),
      );
    }
    rebuiltDays.add(
      TripPreviewDay(
        dayNumber: i + 1,
        title: 'Day ${i + 1}',
        stops: List.unmodifiable(stops),
      ),
    );
  }

  return TripPreviewPlan(
    destinationName: 'Istanbul',
    destinationSlug: 'istanbul',
    surpriseResolvedToUbud: false,
    answers: snapshot.answers,
    staySuggestion: stay,
    days: List.unmodifiable(rebuiltDays),
    requestedPreferences: [
      'Total budget: ${snapshot.answers.budgetEgp} EGP (matching not verified yet)',
      'Travelers: ${snapshot.answers.travelerCount} (group size noted for planning)',
      'Demo quote and checkout are available for Ubud only right now.',
    ],
    uncertainties: const [
      'Istanbul packages use a stored itinerary; preference ranking is not '
          're-planned in this demo.',
    ],
  );
}

TripDestinationChoice? _parseDestination(Object? raw) {
  if (raw is! String) return null;
  for (final value in TripDestinationChoice.values) {
    if (value.name == raw) return value;
  }
  return null;
}

TripLifestyle? _parseLifestyle(Object? raw) {
  if (raw is! String) return null;
  for (final value in TripLifestyle.values) {
    if (value.name == raw) return value;
  }
  return null;
}

Set<TripInterest> _parseInterests(Object? raw, TripLifestyle lifestyle) {
  final interests = <TripInterest>{};
  if (raw is List) {
    for (final item in raw) {
      if (item is! String) continue;
      for (final value in TripInterest.values) {
        if (value.name == item) interests.add(value);
      }
    }
  }
  if (interests.isEmpty) {
    interests.add(interestFromLifestyle(lifestyle));
  }
  return interests.take(3).toSet();
}

TripPace? _parsePace(Object? raw) {
  if (raw is! String) return null;
  for (final value in TripPace.values) {
    if (value.name == raw) return value;
  }
  return null;
}

TripBudgetKind? _parseBudgetKind(Object? raw) {
  if (raw is! String) return null;
  for (final value in TripBudgetKind.values) {
    if (value.name == raw) return value;
  }
  return null;
}

MoneyBudgetEntryMode _parseBudgetEntryMode(Object? raw) {
  if (raw is String) {
    for (final value in MoneyBudgetEntryMode.values) {
      if (value.name == raw) return value;
    }
  }
  return MoneyBudgetEntryMode.groupTotal;
}

Set<TripBudgetCategory> _parseBudgetCategories(Object? raw) {
  final categories = <TripBudgetCategory>{};
  if (raw is List) {
    for (final item in raw) {
      if (item is! String) continue;
      for (final value in TripBudgetCategory.values) {
        if (value.name == item) categories.add(value);
      }
    }
  }
  if (categories.isEmpty) {
    return {
      TripBudgetCategory.flights,
      TripBudgetCategory.stays,
      TripBudgetCategory.activities,
    };
  }
  return categories;
}

TripDateMode? _parseDateMode(Object? raw) {
  if (raw is! String) return null;
  for (final value in TripDateMode.values) {
    if (value.name == raw) return value;
  }
  return null;
}

DateTime? _parseDate(Object? raw) {
  if (raw is! String || raw.isEmpty) return null;
  return DateTime.tryParse(raw);
}
