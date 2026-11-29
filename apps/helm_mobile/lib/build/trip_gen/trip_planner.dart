import 'trip_answers.dart';
import 'trip_demo_pricing.dart';
import 'ubud_demo_catalog.dart';

/// One stop in a preview day — catalog place only (no invented rates).
class TripPreviewStop {
  static const unscheduledRole = 'Stop';

  const TripPreviewStop({
    required this.place,
    required this.roleLabel,
  });

  final UbudDemoPlace place;
  final String roleLabel;
}

class TripPreviewDay {
  const TripPreviewDay({
    required this.dayNumber,
    required this.title,
    required this.stops,
    this.note,
  });

  final int dayNumber;
  final String title;
  final List<TripPreviewStop> stops;

  /// Optional travel-day or downtime note shown in preview.
  final String? note;
}

/// In-memory trip preview produced by [planDemoTrip].
class TripPreviewPlan {
  const TripPreviewPlan({
    required this.destinationName,
    required this.destinationSlug,
    required this.surpriseResolvedToUbud,
    required this.answers,
    required this.staySuggestion,
    required this.days,
    required this.requestedPreferences,
    this.uncertainties = const [],
    this.planningConflict,
  });

  final String destinationName;
  final String destinationSlug;
  final bool surpriseResolvedToUbud;
  final TripAnswers answers;
  final UbudDemoPlace staySuggestion;
  final List<TripPreviewDay> days;

  /// Inputs retained as preferences when catalog matching is not verified yet.
  final List<String> requestedPreferences;

  /// Essential requirements the demo planner cannot verify against the catalog.
  final List<String> uncertainties;

  /// Non-null when no feasible demo trip fits the firm constraints.
  final String? planningConflict;

  bool get isFeasible => planningConflict == null;

  TripPreviewPlan withDays(List<TripPreviewDay> days) {
    return TripPreviewPlan(
      destinationName: destinationName,
      destinationSlug: destinationSlug,
      surpriseResolvedToUbud: surpriseResolvedToUbud,
      answers: answers,
      staySuggestion: staySuggestion,
      days: List.unmodifiable(days),
      requestedPreferences: requestedPreferences,
      uncertainties: uncertainties,
      planningConflict: planningConflict,
    );
  }
}

int _stopTimeOrder(TripPreviewStop stop) => switch (stop.roleLabel) {
      'Morning' => 0,
      'Afternoon' => 1,
      'Evening' => 2,
      _ => 3,
    };

/// Move a stop after any stops in the same time slot on the target day.
TripPreviewPlan movePreviewStop(
  TripPreviewPlan plan, {
  required TripPreviewStop stop,
  required int fromDay,
  required int toDay,
}) {
  final source = plan.days.indexWhere((day) => day.dayNumber == fromDay);
  final target = plan.days.indexWhere((day) => day.dayNumber == toDay);
  if (source < 0 ||
      target < 0 ||
      source == target ||
      !plan.days[source].stops.contains(stop)) {
    return plan;
  }

  final days = [...plan.days];
  final sourceDay = days[source];
  final targetDay = days[target];
  final targetStops = [...targetDay.stops];
  final insertionIndex = targetStops.indexWhere(
    (existing) => _stopTimeOrder(existing) > _stopTimeOrder(stop),
  );
  targetStops.insert(
    insertionIndex < 0 ? targetStops.length : insertionIndex,
    stop,
  );
  days[source] = TripPreviewDay(
    dayNumber: sourceDay.dayNumber,
    title: sourceDay.title,
    stops: List.unmodifiable([...sourceDay.stops]..remove(stop)),
    note: sourceDay.note,
  );
  days[target] = TripPreviewDay(
    dayNumber: targetDay.dayNumber,
    title: targetDay.title,
    stops: List.unmodifiable(targetStops),
    note: targetDay.note,
  );
  return plan.withDays(days);
}

const _baturSlug = 'ubud-mount-batur-sunrise-trek';

/// Demo-only eligibility floors for active excursions (not catalog inventory).
const _minAgeBySlug = <String, int>{
  _baturSlug: 10,
  'ubud-atv-quad-bike-adventure': 12,
  'ubud-ayung-river-rafting': 8,
};

/// Local deterministic planner — no network / AI provider.
TripPreviewPlan planDemoTrip(TripAnswers answers) {
  final normalized = normalizeTripAnswers(answers);
  final validation = validateTripAnswers(normalized);
  if (!validation.isValid) {
    throw ArgumentError('Trip answers failed validation');
  }

  final nights = normalized.nights!;
  final interests = normalized.resolvedInterests;
  final pace = normalized.pace;
  final surprise = normalized.destination == TripDestinationChoice.surprise;
  final uncertainties = _buildUncertainties(normalized);
  final conflict = _planningConflict(normalized);
  if (conflict != null) {
    return TripPreviewPlan(
      destinationName: 'Ubud',
      destinationSlug: 'ubud',
      surpriseResolvedToUbud: surprise,
      answers: normalized,
      staySuggestion: _pickStay(normalized),
      days: const [],
      requestedPreferences: _requestedPreferences(normalized),
      uncertainties: uncertainties,
      planningConflict: conflict,
    );
  }

  final reservationConflict = _reservationConflict(normalized);
  if (reservationConflict != null) {
    return TripPreviewPlan(
      destinationName: 'Ubud',
      destinationSlug: 'ubud',
      surpriseResolvedToUbud: surprise,
      answers: normalized,
      staySuggestion: _pickStay(normalized),
      days: const [],
      requestedPreferences: _requestedPreferences(normalized),
      uncertainties: uncertainties,
      planningConflict: reservationConflict,
    );
  }

  final stay = _pickStay(normalized);
  final ranked = _rankPlaces(normalized);
  final evening = _eveningCandidates(interests);
  final used = <String>{};
  final days = <TripPreviewDay>[];
  final mustSeeSlugs = _mustSeeSlugs(normalized);
  final pendingMustSee = <String>{
    for (final slug in mustSeeSlugs)
      if (_eligibleSlugForGroup(slug, normalized)) slug,
  };
  final ineligibleMustSees = mustSeeSlugs.difference(pendingMustSee);
  if (ineligibleMustSees.isNotEmpty) {
    final names = ineligibleMustSees
        .map((slug) => ubudPlaceBySlug(slug)?.nameEn ?? slug)
        .join(', ');
    return TripPreviewPlan(
      destinationName: 'Ubud',
      destinationSlug: 'ubud',
      surpriseResolvedToUbud: surprise,
      answers: normalized,
      staySuggestion: stay,
      days: const [],
      requestedPreferences: _requestedPreferences(normalized),
      uncertainties: uncertainties,
      planningConflict:
          'Could not include required stops ($names) with this group. '
          'Revise who’s coming or the must-see list.',
    );
  }

  for (var day = 1; day <= nights; day++) {
    final travelShape = _travelDayShape(normalized, day, nights);
    final dayReservations = _reservationsForDay(normalized, day);
    final blockedRoles = <String>{
      for (final reservation in dayReservations)
        ..._rolesBlockedByReservation(reservation),
    };
    final capacity = travelShape.maxStops;
    final stops = <TripPreviewStop>[];
    final roles = [
      for (final role in _rolesForCapacity(capacity, travelShape))
        if (!blockedRoles.contains(role)) role,
    ];

    for (final role in roles) {
      UbudDemoPlace? place;
      if (pendingMustSee.isNotEmpty && role != 'Evening') {
        place = _takeUnused(
          [
            for (final slug in pendingMustSee)
              if (ubudPlaceBySlug(slug) != null) ubudPlaceBySlug(slug)!,
          ],
          used,
        );
        if (place != null) pendingMustSee.remove(place.slug);
      }
      place ??= role == 'Evening'
          ? _takeUnused(evening, used)
          : _takeUnused(
              role == 'Morning' ? _morningFirst(ranked, interests) : ranked,
              used,
            );
      if (place != null) {
        stops.add(TripPreviewStop(place: place, roleLabel: role));
      }
    }

    final reservationNotes = [
      for (final reservation in dayReservations)
        'Reserved: ${reservation.displayLabel}',
    ];
    final noteParts = <String>[
      if (travelShape.note != null) travelShape.note!,
      ...reservationNotes,
      if (pace == TripPace.relaxed &&
          stops.length <= 1 &&
          reservationNotes.isEmpty)
        'Open time kept for a slower day.',
    ];

    days.add(
      TripPreviewDay(
        dayNumber: day,
        title: 'Day $day',
        stops: List.unmodifiable(stops),
        note: noteParts.isEmpty ? null : noteParts.join(' '),
      ),
    );
  }

  // If a must-see never fit (filtered by age / pool), treat as conflict.
  if (pendingMustSee.isNotEmpty) {
    final names = pendingMustSee
        .map((slug) => ubudPlaceBySlug(slug)?.nameEn ?? slug)
        .join(', ');
    return TripPreviewPlan(
      destinationName: 'Ubud',
      destinationSlug: 'ubud',
      surpriseResolvedToUbud: surprise,
      answers: normalized,
      staySuggestion: stay,
      days: const [],
      requestedPreferences: _requestedPreferences(normalized),
      uncertainties: uncertainties,
      planningConflict:
          'Could not include required stops ($names) with this group, '
          'pace, and travel-day shape. Revise who’s coming, must-sees, '
          'or daily pace.',
    );
  }

  return TripPreviewPlan(
    destinationName: 'Ubud',
    destinationSlug: 'ubud',
    surpriseResolvedToUbud: surprise,
    answers: normalized,
    staySuggestion: stay,
    days: List.unmodifiable(days),
    requestedPreferences: _requestedPreferences(normalized),
    uncertainties: uncertainties,
  );
}

class _TravelDayShape {
  const _TravelDayShape({required this.maxStops, this.note});

  final int maxStops;
  final String? note;
}

_TravelDayShape _travelDayShape(TripAnswers answers, int day, int nights) {
  final base = stopsForPace(answers.pace);
  final arrival = answers.arrivalTimeMinutes;
  final departure = answers.departureTimeMinutes;

  if (day == 1 && arrival != null) {
    if (arrival >= 16 * 60) {
      return _TravelDayShape(
        maxStops: 1.clamp(0, base),
        note:
            'Arrival at ${formatTripTimeMinutes(arrival)} — light first day.',
      );
    }
    if (arrival >= 12 * 60) {
      return _TravelDayShape(
        maxStops: (base - 1).clamp(1, base),
        note:
            'Afternoon arrival at ${formatTripTimeMinutes(arrival)} — '
            'morning left open for travel.',
      );
    }
  }

  if (day == nights && departure != null) {
    if (departure <= 10 * 60) {
      return _TravelDayShape(
        maxStops: 0,
        note:
            'Departure at ${formatTripTimeMinutes(departure)} — '
            'no scheduled stops on the travel day.',
      );
    }
    if (departure <= 14 * 60) {
      return _TravelDayShape(
        maxStops: 1.clamp(0, base),
        note:
            'Departure at ${formatTripTimeMinutes(departure)} — '
            'morning-only last day.',
      );
    }
    return _TravelDayShape(
      maxStops: (base - 1).clamp(1, base),
      note:
          'Departure at ${formatTripTimeMinutes(departure)} — '
          'evening left open for travel.',
    );
  }

  return _TravelDayShape(maxStops: base);
}

List<String> _rolesForCapacity(int capacity, _TravelDayShape shape) {
  if (capacity <= 0) return const [];
  if (capacity == 1) {
    // Late arrival prefers evening; early last-day prefers morning.
    if (shape.note != null && shape.note!.contains('Arrival')) {
      return const ['Evening'];
    }
    return const ['Morning'];
  }
  if (capacity == 2) return const ['Morning', 'Afternoon'];
  return const ['Morning', 'Afternoon', 'Evening'];
}

List<String> _buildUncertainties(TripAnswers answers) {
  final lines = <String>[];
  final cats = answers.budgetCategories;

  if (cats.contains(TripBudgetCategory.flights) &&
      (answers.departureCity == null ||
          answers.departureCity!.trim().isEmpty)) {
    lines.add(
      'Departure city was not provided; flight examples are illustrative '
      'only.',
    );
  }
  if (cats.contains(TripBudgetCategory.meals)) {
    lines.add(
      answers.budgetKind == TripBudgetKind.firmCap
          ? 'Meals are covered by a firm cap, but this demo cannot estimate '
              'meal costs — the preview will not confirm the trip is within '
              'the cap.'
          : 'Meals are marked as covered by your budget, but this demo cannot '
              'estimate meal costs from the catalog.',
    );
  }
  if (cats.contains(TripBudgetCategory.localTransport)) {
    lines.add(
      answers.budgetKind == TripBudgetKind.firmCap
          ? 'Local transport is only partly estimated (airport-transfer '
              'example). Remaining rides are unpriced, so a firm cap cannot '
              'be confirmed unless known covered costs already exceed it.'
          : 'Local transport beyond the demo airport-transfer example is not '
              'estimated.',
    );
  }
  if (answers.dietaryNeeds.trim().isNotEmpty) {
    lines.add(
      'Dietary needs (“${answers.dietaryNeeds.trim()}”) are recorded but '
      'not verified against restaurant or activity inventory.',
    );
  }
  if (answers.accessibilityNeeds.trim().isNotEmpty) {
    lines.add(
      'Accessibility needs (“${answers.accessibilityNeeds.trim()}”) are '
      'recorded but not verified against catalog places.',
    );
  }
  if (answers.maxDriveTimeHours != null) {
    lines.add(
      'Maximum drive time (${answers.maxDriveTimeHours}h) cannot be verified '
      '— the demo catalog has no drive-time data.',
    );
  }
  for (final reservation in answers.resolvedReservations) {
    if (!reservation.canBlockTime) {
      lines.add(
        'Reservation “${reservation.name}” needs a trip day (or date) and '
        'start/end times before it can block itinerary time.',
      );
    } else {
      lines.add(
        'Fixed reservation “${reservation.displayLabel}” is scheduled as a '
        'time block; booking status is not verified.',
      );
    }
  }
  if (answers.amenities.isNotEmpty) {
    lines.add(
      'Hotel amenities are ranking preferences only — catalog amenity '
      'inventory is not available in this demo.',
    );
  }
  if (answers.transportPreferences.isNotEmpty) {
    lines.add(
      'Transport preferences are noted for planning context and are not '
      'matched to live transfer inventory.',
    );
  }
  for (final label in answers.mustSeePlaces) {
    if (!tripMustSeeSlugByLabel.containsKey(label)) {
      lines.add(
        'Must-see “$label” is not in the demo catalog, so it cannot be '
        'scheduled automatically.',
      );
    }
  }
  return List.unmodifiable(lines);
}

String? _planningConflict(TripAnswers answers) {
  if (answers.budgetKind != TripBudgetKind.firmCap) return null;

  // Unpriced covered categories are surfaced as uncertainties / estimate
  // warnings — they do not invent a trip conflict by themselves.
  final minTotal = _minimumCoveredEstimateEgp(answers);
  final budget = answers.budgetEgp!;
  if (minTotal > budget) {
    final covered = answers.budgetCategories
        .map(budgetCategoryLabel)
        .join(', ');
    return 'No feasible demo trip fits a firm cap of '
        '${_formatEgp(budget)} covering $covered. The lowest demo estimate '
        'for those categories is about ${_formatEgp(minTotal)}. '
        'Raise the budget, switch to a target, or remove categories.';
  }
  return null;
}

String? _reservationConflict(TripAnswers answers) {
  final nights = answers.nights!;
  for (final reservation in answers.resolvedReservations) {
    if (!reservation.canBlockTime) continue;
    final day = _resolvedReservationDay(answers, reservation);
    if (day == null || day < 1 || day > nights) {
      return 'Reservation “${reservation.name}” falls outside the '
          '$nights-night trip. Revise the reservation day or trip dates.';
    }
    final start = reservation.startTimeMinutes!;
    final end = reservation.resolvedEndMinutes!;
    if (end <= start) {
      return 'Reservation “${reservation.name}” needs an end time after '
          'its start time.';
    }
    if (day == 1 && answers.arrivalTimeMinutes != null) {
      final arrival = answers.arrivalTimeMinutes!;
      if (start < arrival) {
        return 'Reservation “${reservation.name}” starts before arrival at '
            '${formatTripTimeMinutes(arrival)} on day 1. Revise the '
            'reservation or arrival time.';
      }
    }
    if (day == nights && answers.departureTimeMinutes != null) {
      final departure = answers.departureTimeMinutes!;
      if (end > departure) {
        return 'Reservation “${reservation.name}” runs past departure at '
            '${formatTripTimeMinutes(departure)} on day $nights. Revise the '
            'reservation or departure time.';
      }
    }
  }
  return null;
}

int? _resolvedReservationDay(
  TripAnswers answers,
  TripFixedReservation reservation,
) {
  if (reservation.dayNumber != null) return reservation.dayNumber;
  final date = reservation.date;
  if (date == null) return null;
  if (answers.dateMode == TripDateMode.exactDates &&
      answers.exactStartDate != null) {
    final start = DateTime(
      answers.exactStartDate!.year,
      answers.exactStartDate!.month,
      answers.exactStartDate!.day,
    );
    final target = DateTime(date.year, date.month, date.day);
    return target.difference(start).inDays + 1;
  }
  return null;
}

List<TripFixedReservation> _reservationsForDay(
  TripAnswers answers,
  int day,
) {
  return [
    for (final reservation in answers.resolvedReservations)
      if (reservation.canBlockTime &&
          _resolvedReservationDay(answers, reservation) == day)
        reservation,
  ];
}

/// Role windows used only to keep fixed reservations from overlapping stops.
const _roleWindows = <String, List<int>>{
  'Morning': [6 * 60, 12 * 60],
  'Afternoon': [12 * 60, 17 * 60],
  'Evening': [17 * 60, 22 * 60],
};

Set<String> _rolesBlockedByReservation(TripFixedReservation reservation) {
  final start = reservation.startTimeMinutes!;
  final end = reservation.resolvedEndMinutes!;
  final blocked = <String>{};
  _roleWindows.forEach((role, window) {
    final roleStart = window[0];
    final roleEnd = window[1];
    if (start < roleEnd && end > roleStart) blocked.add(role);
  });
  return blocked;
}

int _minimumCoveredEstimateEgp(TripAnswers answers) {
  final travelers = answers.resolvedTravelerCount;
  final nights = answers.nights!;
  final cats = answers.budgetCategories;
  var total = 0;
  if (cats.contains(TripBudgetCategory.flights)) {
    total += demoFlightOptions.first.rateEgpPerTraveler * travelers;
  }
  if (cats.contains(TripBudgetCategory.stays)) {
    total += demoHotelBaseRateEgpPerNight * nights;
  }
  if (cats.contains(TripBudgetCategory.activities)) {
    // Keep activities optional in the floor so nights/stays/flights dominate.
  }
  if (cats.contains(TripBudgetCategory.localTransport)) {
    total += ubudDemoAirportTransferTotalEgp;
  }
  // Meals cannot be estimated — excluded from floor, surfaced as uncertainty.
  return total;
}

String _formatEgp(int amount) {
  final digits = amount.toString();
  final buf = StringBuffer();
  for (var i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 == 0) buf.write(',');
    buf.write(digits[i]);
  }
  return '$buf EGP';
}

List<String> _requestedPreferences(TripAnswers answers) {
  final lines = <String>[
    'Total budget: ${answers.budgetEgp} $tripBudgetCurrency '
        '(${budgetKindLabel(answers.budgetKind).toLowerCase()})',
    'Budget covers: ${answers.budgetCategories.map(budgetCategoryLabel).join(', ')}',
    'Travelers: ${answers.resolvedTravelerCount} '
        '(${answers.resolvedAdultCount} adult'
        '${answers.resolvedAdultCount == 1 ? '' : 's'}'
        '${answers.childCount > 0 ? ', ${answers.childCount} child'
            '${answers.childCount == 1 ? '' : 'ren'}' : ''})',
    'Interests: ${answers.resolvedInterests.map(interestLabel).join(', ')}',
    'Daily pace: ${paceLabel(answers.pace)}',
  ];
  if (answers.departureCity != null &&
      answers.departureCity!.trim().isNotEmpty) {
    lines.add('Departure city: ${answers.departureCity!.trim()}');
  }
  if (answers.amenities.isNotEmpty) {
    final joined = answers.amenities.toList()..sort();
    lines.add(
      'Requested amenities: ${joined.join(', ')} '
      '(not confirmed against catalog inventory)',
    );
  } else {
    lines.add('No accommodation amenities requested');
  }
  if (!answers.nothingSpecific) {
    if (answers.mustSeePlaces.isNotEmpty) {
      final joined = answers.mustSeePlaces.toList()..sort();
      lines.add('Must-see: ${joined.join(', ')}');
    }
  }
  for (final reservation in answers.resolvedReservations) {
    lines.add('Fixed reservation: ${reservation.displayLabel}');
  }
  return List.unmodifiable(lines);
}

Set<String> _mustSeeSlugs(TripAnswers answers) {
  if (answers.nothingSpecific) return {};
  final slugs = <String>{};
  for (final label in answers.mustSeePlaces) {
    final slug = tripMustSeeSlugByLabel[label];
    if (slug != null) slugs.add(slug);
  }
  return slugs;
}

UbudDemoPlace _pickStay(TripAnswers answers) {
  final budgetEgp = answers.budgetEgp!;
  final lifestyle = answers.resolvedLifestyle;
  if (budgetEgp < 40000) {
    return ubudPlaceBySlug('ubud-swasti-eco-cottages')!;
  }
  if (lifestyle == TripLifestyle.relaxed ||
      answers.pace == TripPace.relaxed ||
      budgetEgp >= 120000) {
    return ubudPlaceBySlug('ubud-alila-ubud')!;
  }
  return ubudPlaceBySlug('ubud-komaneka-bisma')!;
}

List<UbudDemoPlace> _rankPlaces(TripAnswers answers) {
  final scored = <UbudDemoPlace, int>{};
  for (final interest in answers.resolvedInterests) {
    final pool = _daytimePoolForInterest(interest);
    for (var i = 0; i < pool.length; i++) {
      final place = pool[i];
      if (!_eligibleForGroup(place, answers)) continue;
      final boost = pool.length - i;
      scored[place] = (scored[place] ?? 0) + boost;
    }
  }
  final ranked = scored.keys.toList()
    ..sort((a, b) {
      final byScore = scored[b]!.compareTo(scored[a]!);
      if (byScore != 0) return byScore;
      return a.slug.compareTo(b.slug);
    });
  return ranked;
}

List<UbudDemoPlace> _morningFirst(
  List<UbudDemoPlace> ranked,
  Set<TripInterest> interests,
) {
  if (!interests.contains(TripInterest.adventure)) return ranked;
  final batur = ubudPlaceBySlug(_baturSlug);
  if (batur == null || !ranked.any((p) => p.slug == _baturSlug)) {
    return ranked;
  }
  return [
    batur,
    ...ranked.where((p) => p.slug != _baturSlug),
  ];
}

List<UbudDemoPlace> _eveningCandidates(Set<TripInterest> interests) {
  final seen = <String>{};
  final out = <UbudDemoPlace>[];
  for (final interest in interests) {
    for (final place in _eveningPoolForInterest(interest)) {
      if (seen.add(place.slug)) out.add(place);
    }
  }
  if (out.isEmpty) {
    return [
      ubudPlaceBySlug('ubud-donna')!,
      ubudPlaceBySlug('ubud-murnis-warung')!,
    ];
  }
  return out;
}

bool _eligibleForGroup(UbudDemoPlace place, TripAnswers answers) =>
    _eligibleSlugForGroup(place.slug, answers);

bool _eligibleSlugForGroup(String slug, TripAnswers answers) {
  final minAge = _minAgeBySlug[slug];
  if (minAge == null) return true;
  if (answers.childCount == 0) return true;
  final ages = answers.childAges;
  if (ages.isEmpty) return true;
  final youngest = ages.reduce((a, b) => a < b ? a : b);
  return youngest >= minAge;
}

List<UbudDemoPlace> _daytimePoolForInterest(TripInterest interest) {
  switch (interest) {
    case TripInterest.culture:
      return [
        ubudPlaceBySlug('ubud-sacred-monkey-forest')!,
        ubudPlaceBySlug('ubud-tirta-empul')!,
        ubudPlaceBySlug('ubud-balinese-cooking-class')!,
        ubudPlaceBySlug('ubud-campuhan-ridge-walk')!,
        ubudPlaceBySlug('ubud-murnis-warung')!,
        ubudPlaceBySlug('ubud-suka-ubud')!,
      ];
    case TripInterest.adventure:
      return [
        ubudPlaceBySlug(_baturSlug)!,
        ubudPlaceBySlug('ubud-atv-quad-bike-adventure')!,
        ubudPlaceBySlug('ubud-ayung-river-rafting')!,
        ubudPlaceBySlug('ubud-campuhan-ridge-walk')!,
        ubudPlaceBySlug('ubud-sacred-monkey-forest')!,
        ubudPlaceBySlug('ubud-ivy-cafe')!,
      ];
    case TripInterest.food:
      return [
        ubudPlaceBySlug('ubud-hujan-locale')!,
        ubudPlaceBySlug('ubud-moksa')!,
        ubudPlaceBySlug('ubud-balinese-cooking-class')!,
        ubudPlaceBySlug('ubud-suka-ubud')!,
        ubudPlaceBySlug('ubud-watercress')!,
        ubudPlaceBySlug('ubud-murnis-warung')!,
      ];
    case TripInterest.nature:
      return [
        ubudPlaceBySlug('ubud-campuhan-ridge-walk')!,
        ubudPlaceBySlug('ubud-ivy-cafe')!,
        ubudPlaceBySlug('ubud-suka-ubud')!,
        ubudPlaceBySlug('ubud-moksa')!,
        ubudPlaceBySlug('ubud-sacred-monkey-forest')!,
      ];
    case TripInterest.nightlife:
      // Daytime still offers nearby soft stops; evenings carry venue evidence.
      return [
        ubudPlaceBySlug('ubud-donna')!,
        ubudPlaceBySlug('ubud-hujan-locale')!,
        ubudPlaceBySlug('ubud-suka-ubud')!,
        ubudPlaceBySlug('ubud-murnis-warung')!,
        ubudPlaceBySlug('ubud-ivy-cafe')!,
      ];
  }
}

List<UbudDemoPlace> _eveningPoolForInterest(TripInterest interest) {
  switch (interest) {
    case TripInterest.food:
      return [
        ubudPlaceBySlug('ubud-donna')!,
        ubudPlaceBySlug('ubud-hujan-locale')!,
      ];
    case TripInterest.nature:
      return [
        ubudPlaceBySlug('ubud-donna')!,
        ubudPlaceBySlug('ubud-moksa')!,
      ];
    case TripInterest.adventure:
      return [
        ubudPlaceBySlug('ubud-donna')!,
        ubudPlaceBySlug('ubud-ivy-cafe')!,
      ];
    case TripInterest.culture:
      return [
        ubudPlaceBySlug('ubud-donna')!,
        ubudPlaceBySlug('ubud-murnis-warung')!,
      ];
    case TripInterest.nightlife:
      return [
        ubudPlaceBySlug('ubud-donna')!,
        ubudPlaceBySlug('ubud-hujan-locale')!,
        ubudPlaceBySlug('ubud-suka-ubud')!,
      ];
  }
}

/// Next unused catalog place, or null when the pool is exhausted (leave open).
UbudDemoPlace? _takeUnused(
  List<UbudDemoPlace> candidates,
  Set<String> used,
) {
  for (final place in candidates) {
    if (used.contains(place.slug)) continue;
    used.add(place.slug);
    return place;
  }
  return null;
}

/// Up to three short reasons the itinerary reflects the traveler's answers.
///
/// Only mentions outcomes the plan actually delivers. Empty when nothing
/// meaningful can be claimed from the generated days.
List<String> tripFitReasons(TripPreviewPlan plan) {
  if (!plan.isFeasible || plan.days.isEmpty) return const [];

  final reasons = <String>[];
  final answers = plan.answers;

  void addReason(String reason) {
    if (reasons.length >= 3) return;
    if (reasons.contains(reason)) return;
    reasons.add(reason);
  }

  // Timed reservations that actually blocked a day role.
  for (final day in plan.days) {
    for (final reservation in _reservationsForDay(answers, day.dayNumber)) {
      final blocked = _rolesBlockedByReservation(reservation);
      if (blocked.isEmpty) continue;
      final roles = blocked.toList();
      final roleLabel = roles.length == 1
          ? roles.first
          : '${roles.sublist(0, roles.length - 1).join(', ')} and ${roles.last}';
      addReason(
        '$roleLabel on Day ${day.dayNumber} left open for '
        '${reservation.name.trim()}.',
      );
    }
  }

  // Interests that appear in scheduled stops.
  final scheduledSlugs = {
    for (final day in plan.days)
      for (final stop in day.stops) stop.place.slug,
  };
  final scheduledBySlug = <String, String>{
    for (final day in plan.days)
      for (final stop in day.stops) stop.place.slug: stop.place.nameEn,
  };
  for (final interest in answers.resolvedInterests) {
    final poolSlugs = {
      for (final place in _daytimePoolForInterest(interest)) place.slug,
      for (final place in _eveningPoolForInterest(interest)) place.slug,
    };
    final matches = [
      for (final slug in scheduledSlugs)
        if (poolSlugs.contains(slug)) scheduledBySlug[slug]!,
    ];
    if (matches.isEmpty) continue;
    final example = matches.length == 1
        ? matches.first
        : '${matches.first} and ${matches[1]}';
    addReason(
      '${interestLabel(interest)} shows up in stops like $example.',
    );
  }

  // Lighter arrival / travel-day shaping that the itinerary kept.
  for (final day in plan.days) {
    final note = day.note ?? '';
    if (day.dayNumber == 1 &&
        (note.contains('light first day') ||
            note.contains('morning left open for travel'))) {
      addReason('Day 1 stays lighter around your arrival.');
      break;
    }
  }

  // Relaxed pace with deliberately open time on a day.
  if (answers.pace == TripPace.relaxed) {
    for (final day in plan.days) {
      final note = day.note ?? '';
      if (note.contains('Open time kept for a slower day') ||
          day.stops.length <= 1) {
        addReason(
          'Relaxed pace keeps space open on Day ${day.dayNumber}.',
        );
        break;
      }
    }
  }

  // Must-sees that landed on the itinerary.
  if (!answers.nothingSpecific) {
    final includedMustSees = <String>[];
    for (final label in answers.mustSeePlaces) {
      final slug = tripMustSeeSlugByLabel[label];
      if (slug != null && scheduledSlugs.contains(slug)) {
        includedMustSees.add(label);
      }
    }
    if (includedMustSees.isNotEmpty) {
      final example = includedMustSees.length == 1
          ? includedMustSees.first
          : '${includedMustSees.first} and ${includedMustSees[1]}';
      addReason('Must-see $example is on the itinerary.');
    }
  }

  return List.unmodifiable(reasons.take(3));
}

/// Exposed for tests — every recommended place must exist in the demo catalog.
Set<String> previewPlaceSlugs(TripPreviewPlan plan) {
  final slugs = <String>{plan.staySuggestion.slug};
  for (final day in plan.days) {
    for (final stop in day.stops) {
      slugs.add(stop.place.slug);
    }
  }
  return slugs;
}

/// Day-stop slugs only (excludes stay suggestion).
List<String> previewDayStopSlugs(TripPreviewPlan plan) {
  final slugs = <String>[];
  for (final day in plan.days) {
    for (final stop in day.stops) {
      slugs.add(stop.place.slug);
    }
  }
  return slugs;
}
