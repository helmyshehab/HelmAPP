import 'departure_airport.dart';
import 'route_intent.dart';
import 'trip_answers.dart';

/// Restores Build questionnaire answers from a saved Phuket planner draft
/// (`getPlannerDraft` content or nested `constraints.phuket`).
///
/// Planner answers use API field names (`adults`, `childrenAges`, `hard_cap`)
/// rather than the full [TripAnswers] snapshot shape.
TripAnswers tripAnswersFromPlannerDraftContent(
  Map<String, dynamic> content, {
  TripAnswers base = const TripAnswers(
    destination: TripDestinationChoice.thailand,
  ),
}) {
  final answersRaw = content['answers'];
  final answers = answersRaw is Map
      ? Map<String, dynamic>.from(answersRaw)
      : const <String, dynamic>{};

  final adults = _positiveInt(answers['adults']) ??
      _positiveInt(answers['adultCount']) ??
      base.adultCount;
  final childAges = _intList(answers['childrenAges'] ?? answers['childAges']);
  final childCount = childAges.isNotEmpty
      ? childAges.length
      : (_positiveInt(answers['childCount']) ?? base.childCount);
  final travelerCount = adults == null
      ? base.travelerCount
      : adults + childCount;

  final nights = _positiveInt(content['nights']) ??
      _positiveInt(answers['nights']) ??
      base.nights;

  final checkIn = _parseIsoDate(
        content['selectedCheckIn'] ?? answers['selectedCheckIn'],
      ) ??
      base.exactStartDate;
  final checkOut = _parseIsoDate(
        content['selectedCheckOut'] ?? answers['selectedCheckOut'],
      ) ??
      base.exactEndDate;
  final hasExactDates = checkIn != null && checkOut != null;

  final interests = _parsePlannerInterests(answers['interests']);
  final pace = _parsePlannerPace(answers['pace']) ?? base.pace;
  final budgetKind =
      _parsePlannerBudgetKind(answers['budgetKind']) ?? base.budgetKind;
  final budgetCategories = _parsePlannerBudgetInclusions(
        answers['budgetInclusions'],
      ) ??
      base.budgetCategories;
  final budgetMinor = _positiveInt(answers['budgetAmountMinor']);
  final budgetEgp = budgetMinor != null ? budgetMinor ~/ 100 : base.budgetEgp;

  final savedAirport =
      normalizeDepartureAirportCode(answers['departureAirportCode']);
  final matchesBaseOrigin = savedAirport ==
      resolveDepartureAirportCode(
        departureCity: base.departureCity,
        departureCityId: base.departureCityId,
      );
  final restoredCity = switch (savedAirport) {
    'CAI' => 'Cairo',
    'AUH' => 'Abu Dhabi',
    _ => savedAirport,
  };

  final areas = _areasFromSchedule(content['schedule']);
  final selectedAreas = areas.isNotEmpty
      ? areas
      : (base.selectedAreaSlugs.isNotEmpty
          ? base.selectedAreaSlugs
          : const <String>['phuket']);
  final hasBothCities =
      selectedAreas.contains('bangkok') && selectedAreas.contains('phuket');
  final originating = hasBothCities
      ? 'bangkok'
      : (selectedAreas.isNotEmpty
          ? selectedAreas.first
          : (base.originatingAreaSlug ?? 'phuket'));
  final restoredInterests = interests.isEmpty ? base.interests : interests;

  return base.copyWith(
    destination: TripDestinationChoice.thailand,
    originatingAreaSlug: originating,
    selectedAreaSlugs: selectedAreas,
    routeIntent: base.routeIntent ??
        (hasBothCities ? TripRouteIntent.chooseAreas : null),
    adultCount: adults,
    childCount: childCount,
    childAges: childAges,
    travelerCount: travelerCount,
    nights: nights,
    interests: restoredInterests,
    lifestyle: restoredInterests.isEmpty
        ? base.lifestyle
        : lifestyleFromInterest(restoredInterests.first),
    pace: pace,
    budgetKind: budgetKind,
    budgetCategories: budgetCategories,
    budgetEgp: budgetEgp,
    savedDepartureAirportCode: savedAirport,
    departureCity: matchesBaseOrigin ? null : restoredCity,
    clearDepartureCityId: savedAirport != null && !matchesBaseOrigin,
    dateMode: hasExactDates ? TripDateMode.exactDates : base.dateMode,
    exactStartDate: checkIn,
    exactEndDate: checkOut,
  );
}

/// City shown on itinerary day headers for a saved planner schedule.
String plannerDayCityLabel(
  int dayNumber,
  List<Map<String, dynamic>> schedule,
) {
  String? fromStop(Map<String, dynamic> stop) {
    final area = stop['areaSlug']?.toString().trim().toLowerCase();
    final fromArea = _cityForAreaSlug(area);
    if (fromArea != null) return fromArea;
    final label = stop['label']?.toString().toLowerCase() ?? '';
    if (label.contains('sukhumvit') ||
        label.contains('bangkok') ||
        label.contains('silom') ||
        RegExp(r'\bbkk\b').hasMatch(label)) {
      return 'Bangkok';
    }
    if (label.contains('patong') ||
        label.contains('phuket') ||
        label.contains('kata') ||
        RegExp(r'\bhkt\b').hasMatch(label)) {
      return 'Phuket';
    }
    return null;
  }

  final sameDay = schedule.where((stop) {
    final day = stop['dayNumber'];
    return day is int && day == dayNumber;
  });
  for (final stop in sameDay) {
    final city = fromStop(stop);
    if (city != null) return city;
  }

  Map<String, dynamic>? latestStay;
  for (final stop in schedule) {
    final day = stop['dayNumber'];
    if (day is! int || day > dayNumber) continue;
    if (stop['role']?.toString() != 'accommodation') continue;
    latestStay = stop;
  }
  if (latestStay != null) {
    final city = fromStop(latestStay);
    if (city != null) return city;
  }

  return 'Phuket';
}

List<String> _areasFromSchedule(Object? raw) {
  if (raw is! List) return const [];
  final cities = <String>{};
  for (final item in raw) {
    if (item is! Map) continue;
    final stop = Map<String, dynamic>.from(item);
    final area = stop['areaSlug']?.toString().trim().toLowerCase();
    final city = _cityForAreaSlug(area)?.toLowerCase();
    if (city == 'bangkok') cities.add('bangkok');
    if (city == 'phuket') cities.add('phuket');
    final label = stop['label']?.toString().toLowerCase() ?? '';
    if (label.contains('sukhumvit') || label.contains('bangkok')) {
      cities.add('bangkok');
    }
    if (label.contains('patong') ||
        (label.contains('phuket') && !label.contains('bangkok'))) {
      cities.add('phuket');
    }
  }
  if (cities.contains('bangkok') && cities.contains('phuket')) {
    return const ['bangkok', 'phuket'];
  }
  if (cities.contains('bangkok')) return const ['bangkok'];
  if (cities.contains('phuket')) return const ['phuket'];
  return const [];
}

String? _cityForAreaSlug(String? area) {
  if (area == null || area.isEmpty) return null;
  const bangkok = {
    'sukhumvit',
    'silom',
    'siam',
    'riverside',
    'bangkok',
  };
  if (bangkok.contains(area)) return 'Bangkok';
  const phuket = {
    'patong',
    'kata',
    'kata-noi',
    'karon',
    'kamala',
    'rawai',
    'chalong',
    'phuket-town',
    'mai-khao',
    'phuket',
  };
  if (phuket.contains(area)) return 'Phuket';
  return null;
}

Set<TripInterest> _parsePlannerInterests(Object? raw) {
  final interests = <TripInterest>{};
  if (raw is! List) return interests;
  for (final item in raw) {
    if (item is! String) continue;
    final key = item.trim().toLowerCase();
    for (final value in TripInterest.values) {
      if (value.name == key) interests.add(value);
    }
    if (key == 'nature_unwind' || key == 'nature-unwind') {
      interests.add(TripInterest.nature);
    }
  }
  return interests.take(3).toSet();
}

TripPace? _parsePlannerPace(Object? raw) {
  if (raw is! String) return null;
  final key = raw.trim().toLowerCase();
  for (final value in TripPace.values) {
    if (value.name == key) return value;
  }
  return null;
}

TripBudgetKind? _parsePlannerBudgetKind(Object? raw) {
  if (raw is! String) return null;
  switch (raw.trim().toLowerCase()) {
    case 'hard_cap':
    case 'firm_cap':
    case 'firmcap':
      return TripBudgetKind.firmCap;
    case 'target':
      return TripBudgetKind.target;
  }
  return null;
}

Set<TripBudgetCategory>? _parsePlannerBudgetInclusions(Object? raw) {
  if (raw is! List) return null;
  final categories = <TripBudgetCategory>{};
  for (final item in raw) {
    if (item is! String) continue;
    switch (item.trim().toLowerCase()) {
      case 'stays':
        categories.add(TripBudgetCategory.stays);
      case 'activities':
        categories.add(TripBudgetCategory.activities);
      case 'flights':
        categories.add(TripBudgetCategory.flights);
      case 'transfers':
        categories.add(TripBudgetCategory.localTransport);
    }
  }
  return categories.isEmpty ? null : categories;
}

int? _positiveInt(Object? raw) {
  if (raw is int && raw > 0) return raw;
  if (raw is num && raw > 0) return raw.toInt();
  return null;
}

List<int> _intList(Object? raw) {
  if (raw is! List) return const [];
  final out = <int>[];
  for (final item in raw) {
    if (item is int) out.add(item);
    if (item is num) out.add(item.toInt());
  }
  return out;
}

DateTime? _parseIsoDate(Object? raw) {
  if (raw is! String || raw.trim().isEmpty) return null;
  final match = RegExp(r'^(\d{4})-(\d{2})-(\d{2})').firstMatch(raw.trim());
  if (match == null) return null;
  final year = int.tryParse(match.group(1)!);
  final month = int.tryParse(match.group(2)!);
  final day = int.tryParse(match.group(3)!);
  if (year == null || month == null || day == null) return null;
  return DateTime(year, month, day);
}
