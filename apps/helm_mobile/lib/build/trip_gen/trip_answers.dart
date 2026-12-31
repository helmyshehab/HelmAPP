/// Traveler questionnaire answers for the local Build trip-preview demo.
library;

import '../money_takes_you/money_budget.dart';
import 'route_intent.dart';

enum TripDestinationChoice { ubud, surprise, istanbul, thailand }

/// Legacy single travel-style choice — still serialized for draft compatibility.
enum TripLifestyle { culture, adventure, food, relaxed }

/// Up to three interests that rank activities in the demo planner.
enum TripInterest { culture, adventure, food, nature, nightlife }

/// Explore discovery chips — same vocabulary as Build, scannable subset.
const exploreTripInterests = <TripInterest>[
  TripInterest.culture,
  TripInterest.nature,
  TripInterest.food,
  TripInterest.nightlife,
];

enum TripPace { relaxed, balanced, packed }

enum TripDateMode { nightsOnly, exactDates, flexibleRange, preferredMonth }

enum TripBudgetKind { target, firmCap }

enum TripBudgetCategory {
  flights,
  stays,
  meals,
  activities,
  localTransport,
}

const tripAmenityOptions = <String>[
  'Pool',
  'Spa',
  'Breakfast included',
  'Family-friendly',
  'Quiet location',
];

const tripTransportPreferenceOptions = <String>[
  // Legacy draft key. The constraints step labels this chip "Walking".
  'Prefer walking / short hops',
  'Short journeys',
  'Private transfers OK',
  'Avoid long drives',
];

/// Catalog-backed must-see chips for the Ubud demo planner.
const tripMustSeeOptions = <String>[
  'Sacred Monkey Forest',
  'Tirta Empul Temple',
  'Campuhan Ridge Walk',
  'Mount Batur Sunrise Trek',
  'Balinese Cooking Class',
];

const tripMustSeeSlugByLabel = <String, String>{
  'Sacred Monkey Forest': 'ubud-sacred-monkey-forest',
  'Tirta Empul Temple': 'ubud-tirta-empul',
  'Campuhan Ridge Walk': 'ubud-campuhan-ridge-walk',
  'Mount Batur Sunrise Trek': 'ubud-mount-batur-sunrise-trek',
  'Balinese Cooking Class': 'ubud-balinese-cooking-class',
};

const tripBudgetCurrency = 'EGP';

/// Structured fixed reservation used to block itinerary time in the demo planner.
class TripFixedReservation {
  const TripFixedReservation({
    required this.name,
    this.dayNumber,
    this.date,
    this.startTimeMinutes,
    this.endTimeMinutes,
    this.durationMinutes,
    this.legacyFreeText = false,
  });

  final String name;

  /// 1-based trip day when the reservation falls inside the stay.
  final int? dayNumber;

  /// Absolute calendar date when known (exact-date trips).
  final DateTime? date;

  final int? startTimeMinutes;
  final int? endTimeMinutes;
  final int? durationMinutes;

  /// True when lifted from a legacy free-text draft field.
  final bool legacyFreeText;

  bool get canBlockTime =>
      name.trim().isNotEmpty &&
      (dayNumber != null || date != null) &&
      startTimeMinutes != null &&
      (endTimeMinutes != null || durationMinutes != null);

  int? get resolvedEndMinutes {
    if (endTimeMinutes != null) return endTimeMinutes;
    if (startTimeMinutes != null && durationMinutes != null) {
      return startTimeMinutes! + durationMinutes!;
    }
    return null;
  }

  String get displayLabel {
    final buf = StringBuffer(name.trim());
    if (dayNumber != null) buf.write(' · day $dayNumber');
    if (date != null) {
      buf.write(' · ${date!.toIso8601String().split('T').first}');
    }
    if (startTimeMinutes != null) {
      buf.write(' · ${formatTripTimeMinutes(startTimeMinutes)}');
      final end = resolvedEndMinutes;
      if (end != null) buf.write('–${formatTripTimeMinutes(end)}');
    }
    return buf.toString();
  }

  Map<String, dynamic> toJson() => {
        'name': name,
        if (dayNumber != null) 'dayNumber': dayNumber,
        if (date != null) 'date': date!.toIso8601String(),
        if (startTimeMinutes != null) 'startTimeMinutes': startTimeMinutes,
        if (endTimeMinutes != null) 'endTimeMinutes': endTimeMinutes,
        if (durationMinutes != null) 'durationMinutes': durationMinutes,
        if (legacyFreeText) 'legacyFreeText': true,
      };

  static TripFixedReservation? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final map = Map<String, dynamic>.from(raw);
    final name = map['name'];
    if (name is! String || name.trim().isEmpty) return null;
    return TripFixedReservation(
      name: name.trim(),
      dayNumber: map['dayNumber'] is int ? map['dayNumber'] as int : null,
      date: map['date'] is String ? DateTime.tryParse(map['date'] as String) : null,
      startTimeMinutes:
          map['startTimeMinutes'] is int ? map['startTimeMinutes'] as int : null,
      endTimeMinutes:
          map['endTimeMinutes'] is int ? map['endTimeMinutes'] as int : null,
      durationMinutes:
          map['durationMinutes'] is int ? map['durationMinutes'] as int : null,
      legacyFreeText: map['legacyFreeText'] == true,
    );
  }

  TripFixedReservation copyWith({
    String? name,
    int? dayNumber,
    bool clearDayNumber = false,
    DateTime? date,
    bool clearDate = false,
    int? startTimeMinutes,
    bool clearStart = false,
    int? endTimeMinutes,
    bool clearEnd = false,
    int? durationMinutes,
    bool clearDuration = false,
    bool? legacyFreeText,
  }) {
    return TripFixedReservation(
      name: name ?? this.name,
      dayNumber: clearDayNumber ? null : (dayNumber ?? this.dayNumber),
      date: clearDate ? null : (date ?? this.date),
      startTimeMinutes:
          clearStart ? null : (startTimeMinutes ?? this.startTimeMinutes),
      endTimeMinutes: clearEnd ? null : (endTimeMinutes ?? this.endTimeMinutes),
      durationMinutes:
          clearDuration ? null : (durationMinutes ?? this.durationMinutes),
      legacyFreeText: legacyFreeText ?? this.legacyFreeText,
    );
  }

  @override
  bool operator ==(Object other) {
    if (identical(this, other)) return true;
    return other is TripFixedReservation &&
        other.name == name &&
        other.dayNumber == dayNumber &&
        other.date == date &&
        other.startTimeMinutes == startTimeMinutes &&
        other.endTimeMinutes == endTimeMinutes &&
        other.durationMinutes == durationMinutes &&
        other.legacyFreeText == legacyFreeText;
  }

  @override
  int get hashCode => Object.hash(
        name,
        dayNumber,
        date,
        startTimeMinutes,
        endTimeMinutes,
        durationMinutes,
        legacyFreeText,
      );
}

class TripAnswers {
  const TripAnswers({
    this.budgetEgp,
    this.budgetEnteredEgp,
    this.budgetEntryMode = MoneyBudgetEntryMode.groupTotal,
    this.destination = TripDestinationChoice.ubud,
    this.travelerCount,
    this.lifestyle = TripLifestyle.culture,
    this.nights,
    this.amenities = const {},
    this.departureCity,
    this.departureCityId,
    this.savedDepartureAirportCode,
    this.dateMode = TripDateMode.nightsOnly,
    this.exactStartDate,
    this.exactEndDate,
    this.flexibleStartDate,
    this.flexibleEndDate,
    this.preferredMonth,
    this.arrivalTimeMinutes,
    this.departureTimeMinutes,
    this.adultCount,
    this.childCount = 0,
    this.childAges = const [],
    this.budgetKind = TripBudgetKind.target,
    this.budgetCategories = const {
      TripBudgetCategory.flights,
      TripBudgetCategory.stays,
      TripBudgetCategory.activities,
    },
    this.interests = const {},
    /// Defaults to packed so legacy answers without pace keep prior density.
    this.pace = TripPace.packed,
    this.nothingSpecific = true,
    this.mustSeePlaces = const {},
    this.fixedReservations = '',
    this.reservationItems = const [],
    this.dietaryNeeds = '',
    this.accessibilityNeeds = '',
    this.maxDriveTimeHours,
    this.transportPreferences = const {},
    this.destinationGroupId,
    this.originatingAreaSlug,
    this.routeIntent,
    this.selectedAreaSlugs = const [],
  });

  /// Group budget used by the planner and demo pricing.
  final int? budgetEgp;

  /// Amount the traveler typed in Money Takes You (group or per person).
  ///
  /// Null on destination-first flows that only set [budgetEgp].
  final int? budgetEnteredEgp;

  /// Whether [budgetEnteredEgp] is a group total or per person.
  final MoneyBudgetEntryMode budgetEntryMode;

  final TripDestinationChoice destination;
  final int? travelerCount;
  final TripLifestyle lifestyle;
  final int? nights;
  final Set<String> amenities;

  /// Display label for the departure city (legacy free-text or geo label).
  final String? departureCity;

  /// Verified [geo.cities.id] when the traveler selected a catalog city.
  final String? departureCityId;

  /// The airport on a saved planner draft, retained until the origin changes.
  final String? savedDepartureAirportCode;

  final TripDateMode dateMode;
  final DateTime? exactStartDate;
  final DateTime? exactEndDate;
  final DateTime? flexibleStartDate;
  final DateTime? flexibleEndDate;

  /// 1–12 when [dateMode] is [TripDateMode.preferredMonth].
  final int? preferredMonth;

  /// Minutes from local midnight; optional travel-day shaping.
  final int? arrivalTimeMinutes;
  final int? departureTimeMinutes;

  final int? adultCount;
  final int childCount;
  final List<int> childAges;

  final TripBudgetKind budgetKind;
  final Set<TripBudgetCategory> budgetCategories;

  final Set<TripInterest> interests;
  final TripPace pace;

  final bool nothingSpecific;
  final Set<String> mustSeePlaces;

  /// Legacy free-text reservations kept readable for older drafts.
  final String fixedReservations;

  /// Structured reservations that can block itinerary time when complete.
  final List<TripFixedReservation> reservationItems;
  final String dietaryNeeds;
  final String accessibilityNeeds;
  final int? maxDriveTimeHours;
  final Set<String> transportPreferences;

  /// Explore / Build group id (`bali`, `turkiye`) when set.
  final String? destinationGroupId;

  /// Area the traveler entered Build from (e.g. `ubud`).
  final String? originatingAreaSlug;

  /// Upfront route choice; null on legacy drafts.
  final TripRouteIntent? routeIntent;

  /// Areas the traveler wants included (empty when Help me choose).
  final List<String> selectedAreaSlugs;

  /// Compact reminder of chosen areas for questionnaire chrome.
  String? get areasSummaryLabel {
    if (routeIntent == TripRouteIntent.helpMeChoose) {
      return 'Helm will suggest areas';
    }
    final areas = selectedAreaSlugs
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty)
        .toList(growable: false);
    if (areas.isEmpty) return null;
    return areas
        .map((slug) {
          switch (slug.toLowerCase()) {
            case 'ubud':
              return 'Ubud';
            case 'uluwatu':
              return 'Uluwatu';
            case 'canggu':
              return 'Canggu';
            case 'seminyak':
              return 'Seminyak';
            default:
              return slug[0].toUpperCase() + slug.substring(1);
          }
        })
        .join(' · ');
  }

  /// Structured items plus any leftover legacy free-text note.
  List<TripFixedReservation> get resolvedReservations {
    if (reservationItems.isNotEmpty) return reservationItems;
    final legacy = fixedReservations.trim();
    if (legacy.isEmpty) return const [];
    return [
      TripFixedReservation(name: legacy, legacyFreeText: true),
    ];
  }

  /// Adults used for planning when adult/child split is present.
  int get resolvedAdultCount {
    if (adultCount != null) return adultCount!;
    final total = travelerCount ?? 0;
    return (total - childCount).clamp(0, total);
  }

  int get resolvedTravelerCount =>
      travelerCount ?? (resolvedAdultCount + childCount);

  /// Interests used by the planner; falls back to legacy lifestyle.
  Set<TripInterest> get resolvedInterests {
    if (interests.isNotEmpty) return interests;
    return {interestFromLifestyle(lifestyle)};
  }

  /// Primary lifestyle kept for draft titles and legacy callers.
  TripLifestyle get resolvedLifestyle {
    if (interests.isEmpty) return lifestyle;
    return lifestyleFromInterest(interests.first);
  }

  TripAnswers copyWith({
    int? budgetEgp,
    bool clearBudget = false,
    int? budgetEnteredEgp,
    bool clearBudgetEntered = false,
    MoneyBudgetEntryMode? budgetEntryMode,
    TripDestinationChoice? destination,
    int? travelerCount,
    bool clearTravelers = false,
    TripLifestyle? lifestyle,
    int? nights,
    bool clearNights = false,
    Set<String>? amenities,
    String? departureCity,
    bool clearDepartureCity = false,
    String? departureCityId,
    bool clearDepartureCityId = false,
    String? savedDepartureAirportCode,
    TripDateMode? dateMode,
    DateTime? exactStartDate,
    bool clearExactStartDate = false,
    DateTime? exactEndDate,
    bool clearExactEndDate = false,
    DateTime? flexibleStartDate,
    bool clearFlexibleStartDate = false,
    DateTime? flexibleEndDate,
    bool clearFlexibleEndDate = false,
    int? preferredMonth,
    bool clearPreferredMonth = false,
    int? arrivalTimeMinutes,
    bool clearArrivalTime = false,
    int? departureTimeMinutes,
    bool clearDepartureTime = false,
    int? adultCount,
    bool clearAdultCount = false,
    int? childCount,
    List<int>? childAges,
    TripBudgetKind? budgetKind,
    Set<TripBudgetCategory>? budgetCategories,
    Set<TripInterest>? interests,
    TripPace? pace,
    bool? nothingSpecific,
    Set<String>? mustSeePlaces,
    String? fixedReservations,
    List<TripFixedReservation>? reservationItems,
    String? dietaryNeeds,
    String? accessibilityNeeds,
    int? maxDriveTimeHours,
    bool clearMaxDriveTime = false,
    Set<String>? transportPreferences,
    String? destinationGroupId,
    bool clearDestinationGroupId = false,
    String? originatingAreaSlug,
    bool clearOriginatingAreaSlug = false,
    TripRouteIntent? routeIntent,
    bool clearRouteIntent = false,
    List<String>? selectedAreaSlugs,
  }) {
    return TripAnswers(
      budgetEgp: clearBudget ? null : (budgetEgp ?? this.budgetEgp),
      budgetEnteredEgp: clearBudgetEntered
          ? null
          : (budgetEnteredEgp ?? this.budgetEnteredEgp),
      budgetEntryMode: budgetEntryMode ?? this.budgetEntryMode,
      destination: destination ?? this.destination,
      travelerCount:
          clearTravelers ? null : (travelerCount ?? this.travelerCount),
      lifestyle: lifestyle ?? this.lifestyle,
      nights: clearNights ? null : (nights ?? this.nights),
      amenities: amenities ?? this.amenities,
      departureCity: clearDepartureCity
          ? null
          : (departureCity ?? this.departureCity),
      departureCityId: clearDepartureCityId
          ? null
          : (departureCityId ?? this.departureCityId),
      savedDepartureAirportCode: savedDepartureAirportCode ??
          (clearDepartureCity ||
                  clearDepartureCityId ||
                  departureCity != null ||
                  departureCityId != null
              ? null
              : this.savedDepartureAirportCode),
      dateMode: dateMode ?? this.dateMode,
      exactStartDate: clearExactStartDate
          ? null
          : (exactStartDate ?? this.exactStartDate),
      exactEndDate:
          clearExactEndDate ? null : (exactEndDate ?? this.exactEndDate),
      flexibleStartDate: clearFlexibleStartDate
          ? null
          : (flexibleStartDate ?? this.flexibleStartDate),
      flexibleEndDate: clearFlexibleEndDate
          ? null
          : (flexibleEndDate ?? this.flexibleEndDate),
      preferredMonth: clearPreferredMonth
          ? null
          : (preferredMonth ?? this.preferredMonth),
      arrivalTimeMinutes: clearArrivalTime
          ? null
          : (arrivalTimeMinutes ?? this.arrivalTimeMinutes),
      departureTimeMinutes: clearDepartureTime
          ? null
          : (departureTimeMinutes ?? this.departureTimeMinutes),
      adultCount: clearAdultCount ? null : (adultCount ?? this.adultCount),
      childCount: childCount ?? this.childCount,
      childAges: childAges ?? this.childAges,
      budgetKind: budgetKind ?? this.budgetKind,
      budgetCategories: budgetCategories ?? this.budgetCategories,
      interests: interests ?? this.interests,
      pace: pace ?? this.pace,
      nothingSpecific: nothingSpecific ?? this.nothingSpecific,
      mustSeePlaces: mustSeePlaces ?? this.mustSeePlaces,
      fixedReservations: fixedReservations ?? this.fixedReservations,
      reservationItems: reservationItems ?? this.reservationItems,
      dietaryNeeds: dietaryNeeds ?? this.dietaryNeeds,
      accessibilityNeeds: accessibilityNeeds ?? this.accessibilityNeeds,
      maxDriveTimeHours: clearMaxDriveTime
          ? null
          : (maxDriveTimeHours ?? this.maxDriveTimeHours),
      transportPreferences:
          transportPreferences ?? this.transportPreferences,
      destinationGroupId: clearDestinationGroupId
          ? null
          : (destinationGroupId ?? this.destinationGroupId),
      originatingAreaSlug: clearOriginatingAreaSlug
          ? null
          : (originatingAreaSlug ?? this.originatingAreaSlug),
      routeIntent:
          clearRouteIntent ? null : (routeIntent ?? this.routeIntent),
      selectedAreaSlugs: selectedAreaSlugs ?? this.selectedAreaSlugs,
    );
  }
}

class TripAnswersValidation {
  const TripAnswersValidation({
    this.budgetError,
    this.travelersError,
    this.nightsError,
    this.datesError,
    this.interestsError,
    this.childrenError,
    this.departureError,
  });

  final String? budgetError;
  final String? travelersError;
  final String? nightsError;
  final String? datesError;
  final String? interestsError;
  final String? childrenError;
  final String? departureError;

  bool get isValid =>
      budgetError == null &&
      travelersError == null &&
      nightsError == null &&
      datesError == null &&
      interestsError == null &&
      childrenError == null &&
      departureError == null;
}

TripAnswersValidation validateTripAnswers(
  TripAnswers answers, {
  DateTime? now,
}) {
  String? budgetError;
  final budget = answers.budgetEgp;
  if (budget == null) {
    budgetError = 'Enter a total trip budget in EGP.';
  } else if (budget < 5000) {
    budgetError = 'Budget must be at least 5,000 EGP.';
  } else if (budget > 5000000) {
    budgetError = 'Budget looks too high — check the amount.';
  } else if (answers.budgetCategories.isEmpty) {
    budgetError = 'Select at least one budget category this amount covers.';
  }

  String? travelersError;
  final adults = answers.adultCount ?? answers.travelerCount;
  final children = answers.childCount;
  final total = answers.travelerCount ??
      ((adults ?? 0) + children);
  if (adults == null && answers.travelerCount == null) {
    travelersError = 'Enter how many travelers are going.';
  } else if (total < 1) {
    travelersError = 'At least one traveler is required.';
  } else if (total > 20) {
    travelersError = 'Traveler count must be 20 or fewer.';
  } else if ((adults ?? 0) < 1 && total >= 1) {
    travelersError = 'At least one adult is required.';
  }

  String? childrenError;
  if (children > 0) {
    if (answers.childAges.length != children) {
      childrenError = 'Enter an age for each child.';
    } else if (answers.childAges.any((age) => age < 0 || age > 17)) {
      childrenError = 'Child ages must be between 0 and 17.';
    }
  }

  String? nightsError;
  String? datesError;
  final nights = _resolvedNights(answers);
  if (nights == null) {
    nightsError = 'Enter how many nights you want to stay.';
  } else if (nights < 1) {
    nightsError = 'Stay at least 1 night.';
  } else if (nights > 14) {
    nightsError = 'This preview supports up to 14 nights.';
  }

  switch (answers.dateMode) {
    case TripDateMode.nightsOnly:
      break;
    case TripDateMode.exactDates:
      final start = answers.exactStartDate;
      final end = answers.exactEndDate;
      if (start == null || end == null) {
        datesError = 'Choose arrival and departure dates.';
      } else if (!end.isAfter(start)) {
        datesError = 'Departure must be after arrival.';
      } else if (now != null && _isPastCalendarDay(start, now)) {
        datesError = 'Choose a start date that is today or later.';
      }
    case TripDateMode.flexibleRange:
      final start = answers.flexibleStartDate;
      final end = answers.flexibleEndDate;
      if (start == null || end == null) {
        datesError = 'Choose the earliest and latest travel dates.';
      } else if (!end.isAfter(start)) {
        datesError = 'Latest date must be after the earliest date.';
      } else if (nights != null &&
          end.difference(start).inDays + 1 < nights) {
        datesError =
            'Your flexible window is shorter than $nights nights.';
      } else if (now != null && _isPastCalendarDay(start, now)) {
        datesError = 'Choose a start date that is today or later.';
      }
    case TripDateMode.preferredMonth:
      final month = answers.preferredMonth;
      if (month == null || month < 1 || month > 12) {
        datesError = 'Choose a preferred travel month.';
      }
  }

  String? interestsError;
  if (answers.interests.length > 3) {
    interestsError = 'Choose up to three interests.';
  }

  // Departure city is collected in the questionnaire when relevant; legacy
  // drafts may omit it without failing validation.
  return TripAnswersValidation(
    budgetError: budgetError,
    travelersError: travelersError,
    nightsError: nightsError,
    datesError: datesError,
    interestsError: interestsError,
    childrenError: childrenError,
  );
}

bool _isPastCalendarDay(DateTime value, DateTime now) {
  final day = DateTime(value.year, value.month, value.day);
  final today = DateTime(now.year, now.month, now.day);
  return day.isBefore(today);
}

bool tripAnswersNeedDepartureCity(TripAnswers answers) {
  return answers.destination == TripDestinationChoice.surprise ||
      answers.budgetCategories.contains(TripBudgetCategory.flights);
}

/// Strict gate for new/edited questionnaire input. Does not run inside
/// [validateTripAnswers] so legacy label-only drafts still deserialize.
String? departureCityError(TripAnswers answers) {
  if (!tripAnswersNeedDepartureCity(answers)) return null;
  final id = answers.departureCityId?.trim() ?? '';
  final label = answers.departureCity?.trim() ?? '';
  if (answers.savedDepartureAirportCode != null ||
      (id.isNotEmpty && label.isNotEmpty)) {
    return null;
  }
  if (label.isNotEmpty && id.isEmpty) {
    return answers.destination == TripDestinationChoice.surprise
        ? 'Select a departure city from the list so Surprise me can plan around flights.'
        : 'Select a departure city from the list for flight planning.';
  }
  return answers.destination == TripDestinationChoice.surprise
      ? 'Add a departure city so Surprise me can plan around flights.'
      : 'Add a departure city for flight planning.';
}

int? _resolvedNights(TripAnswers answers) {
  if (answers.dateMode == TripDateMode.exactDates &&
      answers.exactStartDate != null &&
      answers.exactEndDate != null) {
    final nights =
        answers.exactEndDate!.difference(answers.exactStartDate!).inDays;
    return nights;
  }
  return answers.nights;
}

/// Clears firm constraint fields when [TripAnswers.nothingSpecific] is true.
///
/// Shared by questionnaire collection, draft hydration, and the planner so
/// hidden must-sees, reservations, dietary/accessibility needs, and max drive
/// never affect itinerary generation or persist as active requirements.
TripAnswers inertFirmConstraintsIfNothingSpecific(TripAnswers answers) {
  if (!answers.nothingSpecific) return answers;
  return answers.copyWith(
    mustSeePlaces: const {},
    fixedReservations: '',
    reservationItems: const [],
    dietaryNeeds: '',
    accessibilityNeeds: '',
    clearMaxDriveTime: true,
  );
}

/// Normalize answers after collection (derive nights, totals, lifestyle).
TripAnswers normalizeTripAnswers(TripAnswers raw) {
  final adults = raw.adultCount ?? raw.travelerCount ?? 1;
  final children = raw.childCount;
  final total = adults + children;
  final nights = _resolvedNights(raw) ?? raw.nights;
  final interests = raw.interests.isEmpty
      ? {interestFromLifestyle(raw.lifestyle)}
      : raw.interests.take(3).toSet();
  final lifestyle = lifestyleFromInterest(interests.first);
  final ages = children == 0
      ? const <int>[]
      : List<int>.from(raw.childAges.take(children));
  while (ages.length < children) {
    ages.add(8);
  }

  return inertFirmConstraintsIfNothingSpecific(
    raw.copyWith(
      adultCount: adults,
      childCount: children,
      travelerCount: total,
      nights: nights,
      interests: interests,
      lifestyle: lifestyle,
      childAges: ages,
      nothingSpecific: raw.nothingSpecific,
    ),
  );
}

TripInterest interestFromLifestyle(TripLifestyle lifestyle) {
  switch (lifestyle) {
    case TripLifestyle.culture:
      return TripInterest.culture;
    case TripLifestyle.adventure:
      return TripInterest.adventure;
    case TripLifestyle.food:
      return TripInterest.food;
    case TripLifestyle.relaxed:
      return TripInterest.nature;
  }
}

TripLifestyle lifestyleFromInterest(TripInterest interest) {
  switch (interest) {
    case TripInterest.culture:
      return TripLifestyle.culture;
    case TripInterest.adventure:
    case TripInterest.nightlife:
      return TripLifestyle.adventure;
    case TripInterest.food:
      return TripLifestyle.food;
    case TripInterest.nature:
      return TripLifestyle.relaxed;
  }
}

String lifestyleLabel(TripLifestyle lifestyle) {
  switch (lifestyle) {
    case TripLifestyle.culture:
      return 'Culture';
    case TripLifestyle.adventure:
      return 'Adventure';
    case TripLifestyle.food:
      return 'Food';
    case TripLifestyle.relaxed:
      return 'Relaxed';
  }
}

String interestLabel(TripInterest interest) {
  switch (interest) {
    case TripInterest.culture:
      return 'Culture';
    case TripInterest.adventure:
      return 'Adventure';
    case TripInterest.food:
      return 'Food';
    case TripInterest.nature:
      return 'Nature & unwind';
    case TripInterest.nightlife:
      return 'Nightlife';
  }
}

/// Short chip label for Explore (Nature without the Build suffix).
String exploreInterestLabel(TripInterest interest) {
  switch (interest) {
    case TripInterest.nature:
      return 'Nature';
    case TripInterest.culture:
    case TripInterest.adventure:
    case TripInterest.food:
    case TripInterest.nightlife:
      return interestLabel(interest);
  }
}

String paceLabel(TripPace pace) {
  switch (pace) {
    case TripPace.relaxed:
      return 'Relaxed';
    case TripPace.balanced:
      return 'Balanced';
    case TripPace.packed:
      return 'Packed';
  }
}

String budgetKindLabel(TripBudgetKind kind) {
  switch (kind) {
    case TripBudgetKind.target:
      return 'Target — flexible';
    case TripBudgetKind.firmCap:
      return 'Firm cap — do not exceed';
  }
}

String budgetCategoryLabel(TripBudgetCategory category) {
  switch (category) {
    case TripBudgetCategory.flights:
      return 'Flights';
    case TripBudgetCategory.stays:
      return 'Stays';
    case TripBudgetCategory.meals:
      return 'Meals';
    case TripBudgetCategory.activities:
      return 'Activities';
    case TripBudgetCategory.localTransport:
      return 'Local transport';
  }
}

String dateModeLabel(TripDateMode mode) {
  switch (mode) {
    case TripDateMode.nightsOnly:
      return 'Number of nights';
    case TripDateMode.exactDates:
      return 'Exact dates';
    case TripDateMode.flexibleRange:
      return 'Flexible date range';
    case TripDateMode.preferredMonth:
      return 'Preferred month';
  }
}

String destinationChoiceLabel(TripDestinationChoice choice) {
  switch (choice) {
    case TripDestinationChoice.ubud:
      return 'Ubud';
    case TripDestinationChoice.surprise:
      return 'Surprise me';
    case TripDestinationChoice.istanbul:
      return 'Istanbul';
    case TripDestinationChoice.thailand:
      return 'Thailand';
  }
}

String formatTripTimeMinutes(int? minutes) {
  if (minutes == null) return 'Not set';
  final h = minutes ~/ 60;
  final m = minutes % 60;
  final period = h >= 12 ? 'PM' : 'AM';
  final hour12 = h % 12 == 0 ? 12 : h % 12;
  return '$hour12:${m.toString().padLeft(2, '0')} $period';
}

int stopsForPace(TripPace pace) {
  switch (pace) {
    case TripPace.relaxed:
      return 1;
    case TripPace.balanced:
      return 2;
    case TripPace.packed:
      return 3;
  }
}
