import 'dart:math';

import 'departure_airport.dart';
import 'phuket_planner_eligibility.dart';
import 'planner_rollout.dart';
import 'trip_answers.dart';

String newPhuketPlannerClientRequestKey() {
  final random = Random.secure();
  final suffix =
      List.generate(12, (_) => random.nextInt(16).toRadixString(16)).join();
  return 'phuket-planner-${DateTime.now().toUtc().microsecondsSinceEpoch}-$suffix';
}

/// Reuse one payment key for the same accepted offer, including after the
/// traveler leaves checkout and returns.
String checkoutPayClientRequestKey(Map<String, dynamic> offer) {
  final fingerprint = offer['offerFingerprint'];
  if (fingerprint is String &&
      fingerprint.length >= 8 &&
      fingerprint.length <= 128) {
    return fingerprint;
  }
  return newPhuketPlannerClientRequestKey();
}

/// Reuse one balance key for the same booking across retries.
String checkoutBalanceClientRequestKey(String bookingId) {
  final key = 'balance-$bookingId';
  if (key.length >= 8 && key.length <= 128) return key;
  return newPhuketPlannerClientRequestKey();
}

/// Maps questionnaire answers to the Prompt 5/6 planner request body.
Map<String, dynamic> buildPhuketPlannerRequestBody(
  TripAnswers answers, {
  bool surpriseHandoff = false,
  String? clientRequestKey,
  DateTime? today,
}) {
  final originSlug = answers.originatingAreaSlug?.trim().toLowerCase();
  final selected = answers.selectedAreaSlugs
      .map((slug) => slug.trim().toLowerCase())
      .where((slug) => slug.isNotEmpty)
      .toSet();
  final wantsCombo = selected.contains('bangkok') && selected.contains('phuket');
  final destination = surpriseHandoff || isSurprisePhuketPlannerHandoff(answers)
      ? 'help_me_choose'
      : wantsCombo || originSlug == 'bangkok' || selected.contains('bangkok')
          ? 'bangkok'
          : originSlug == 'chiang-mai' || selected.contains('chiang-mai')
              ? 'chiang-mai'
              : 'phuket';
  final adults = answers.resolvedAdultCount;
  final childrenAges = answers.childAges;
  final now = today ?? DateTime.now();
  final preferredMonth = answers.preferredMonth ?? now.month;
  final preferredYear = preferredMonth < now.month ? now.year + 1 : now.year;

  final dateMode = switch (answers.dateMode) {
    TripDateMode.exactDates => 'exact',
    TripDateMode.flexibleRange => 'flexible_range',
    TripDateMode.preferredMonth => 'flexible_month',
    TripDateMode.nightsOnly => 'flexible_month',
  };

  final body = <String, dynamic>{
    'destination': destination,
    'dateMode': dateMode,
    'adults': adults,
    'nights': answers.nights,
    'pace': _plannerPace(answers.pace),
    'interests': [
      for (final interest in answers.resolvedInterests) _plannerInterest(interest),
    ],
    'budgetCurrency': tripBudgetCurrency,
    'budgetKind':
        answers.budgetKind == TripBudgetKind.firmCap ? 'hard_cap' : 'target',
    'budgetInclusions': _plannerBudgetInclusions(answers),
    'displayCurrency': tripBudgetCurrency,
    'clientRequestKey': clientRequestKey ?? newPhuketPlannerClientRequestKey(),
  };

  if (childrenAges.isNotEmpty) {
    body['childrenAges'] = childrenAges;
  }

  final budgetEgp = answers.budgetEgp;
  if (budgetEgp != null) {
    body['budgetAmountMinor'] = budgetEgp * 100;
  }

  if (dateMode == 'exact') {
    final start = answers.exactStartDate;
    final end = answers.exactEndDate;
    if (start != null && end != null) {
      body['checkIn'] = _isoDate(start);
      body['checkOut'] = _isoDate(end);
    }
  } else if (dateMode == 'flexible_range') {
    final from = answers.flexibleStartDate;
    final to = answers.flexibleEndDate;
    if (from != null && to != null) {
      body['flexibleFrom'] = _isoDate(from);
      body['flexibleTo'] = _isoDate(to);
    }
  } else {
    body['preferredMonth'] = preferredMonth;
    body['preferredYear'] = preferredYear;
  }

  final restrictions = <String, dynamic>{};
  final dietary = _splitNeeds(answers.dietaryNeeds);
  if (dietary.isNotEmpty) restrictions['dietary'] = dietary;
  final accessibility = _splitNeeds(answers.accessibilityNeeds);
  if (accessibility.isNotEmpty) {
    restrictions['accessibility'] = accessibility;
  }
  if (restrictions.isNotEmpty) {
    body['restrictions'] = restrictions;
  }

  final inclusions = body['budgetInclusions'] as List<String>;
  final needsFlightOrigin = PlannerRollout.isPhuketLiveItineraryEnabled ||
      PlannerRollout.isPhuketAllInBudgetEnabled;
  if (needsFlightOrigin && !inclusions.contains('flights')) {
    inclusions.add('flights');
  }
  if (needsFlightOrigin && !inclusions.contains('transfers')) {
    inclusions.add('transfers');
  }
  if (needsFlightOrigin && !inclusions.contains('stays')) {
    inclusions.add('stays');
  }
  if (needsFlightOrigin && !inclusions.contains('activities')) {
    inclusions.add('activities');
  }
  if (inclusions.contains('flights')) {
    final airport = resolveDepartureAirportCode(
      departureCity: answers.departureCity,
      departureCityId: answers.departureCityId,
    ) ?? answers.savedDepartureAirportCode;
    if (airport != null) {
      body['departureAirportCode'] = airport;
    } else if (needsFlightOrigin) {
      throw StateError(
        'departureAirportCode is required when flights are included in the all-in budget planner',
      );
    }
  }

  if (wantsCombo) {
    final gate = thailandComboExactDatesGateMessage(answers);
    if (gate != null) {
      throw StateError(gate);
    }
    // Locked product rule: Bangkok nights always precede Phuket nights.
    // Night split matches backend recommendThailandMultiCity (ceil Bangkok).
    final totalNights = answers.nights;
    if (totalNights == null || totalNights < 2) {
      throw StateError('Bangkok → Phuket trips need at least 2 nights.');
    }
    final bangkokNights = (totalNights / 2).ceil().clamp(1, 13);
    final phuketNights = (totalNights - bangkokNights).clamp(1, 13);
    body['destination'] = 'bangkok';
    body['dateMode'] = 'exact';
    final start = answers.exactStartDate!;
    final end = answers.exactEndDate!;
    body['checkIn'] = _isoDate(start);
    body['checkOut'] = _isoDate(end);
    body['segments'] = [
      {
        'destination': 'bangkok',
        'nights': bangkokNights,
        'stayAreaSlug': 'sukhumvit',
      },
      {
        'destination': 'phuket',
        'nights': phuketNights,
        'stayAreaSlug': 'patong',
      },
    ];
  }

  return body;
}

String _isoDate(DateTime date) {
  final y = date.year.toString().padLeft(4, '0');
  final m = date.month.toString().padLeft(2, '0');
  final d = date.day.toString().padLeft(2, '0');
  return '$y-$m-$d';
}

String _plannerPace(TripPace pace) => switch (pace) {
      TripPace.relaxed => 'relaxed',
      TripPace.balanced => 'balanced',
      TripPace.packed => 'packed',
    };

String _plannerInterest(TripInterest interest) => switch (interest) {
      TripInterest.culture => 'culture',
      TripInterest.adventure => 'adventure',
      TripInterest.food => 'food',
      TripInterest.nature => 'nature',
      TripInterest.nightlife => 'nightlife',
    };

List<String> _plannerBudgetInclusions(TripAnswers answers) {
  final out = <String>[];
  for (final cat in answers.budgetCategories) {
    switch (cat) {
      case TripBudgetCategory.stays:
        out.add('stays');
      case TripBudgetCategory.activities:
        out.add('activities');
      case TripBudgetCategory.flights:
        out.add('flights');
      case TripBudgetCategory.meals:
        break;
      case TripBudgetCategory.localTransport:
        out.add('transfers');
    }
  }
  if (out.isEmpty) return const ['stays', 'activities'];
  return out;
}

List<String> _splitNeeds(String raw) {
  return raw
      .split(RegExp(r'[,;\n]'))
      .map((part) => part.trim())
      .where((part) => part.isNotEmpty)
      .take(20)
      .toList();
}
