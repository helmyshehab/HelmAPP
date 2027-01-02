import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/phuket_planner_draft_answers.dart';
import 'package:helm_mobile/build/trip_gen/phuket_planner_request.dart';
import 'package:helm_mobile/build/trip_gen/route_intent.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';

void main() {
  group('tripAnswersFromPlannerDraftContent', () {
    test('restores party, dates, interests, and pace from a saved draft', () {
      final answers = tripAnswersFromPlannerDraftContent({
        'selectedCheckIn': '2027-01-10',
        'selectedCheckOut': '2027-01-16',
        'nights': 6,
        'schedule': [
          {
            'dayNumber': 1,
            'role': 'accommodation',
            'areaSlug': 'sukhumvit',
            'label': 'Check-in · Sukhumvit Planner Stay',
          },
          {
            'dayNumber': 4,
            'role': 'accommodation',
            'areaSlug': 'patong',
            'label': 'Check-in · Patong Planner Stay',
          },
        ],
        'answers': {
          'destination': 'phuket',
          'adults': 2,
          'childrenAges': const <int>[],
          'interests': ['culture', 'food'],
          'pace': 'balanced',
          'budgetKind': 'target',
          'budgetAmountMinor': 12000000,
          'budgetInclusions': ['flights', 'stays', 'activities', 'transfers'],
        },
      });

      expect(answers.destination, TripDestinationChoice.thailand);
      expect(answers.adultCount, 2);
      expect(answers.travelerCount, 2);
      expect(answers.nights, 6);
      expect(answers.dateMode, TripDateMode.exactDates);
      expect(answers.exactStartDate, DateTime(2027, 1, 10));
      expect(answers.exactEndDate, DateTime(2027, 1, 16));
      expect(answers.pace, TripPace.balanced);
      expect(
        answers.resolvedInterests,
        {TripInterest.culture, TripInterest.food},
      );
      expect(answers.budgetEgp, 120000);
      expect(answers.selectedAreaSlugs, ['bangkok', 'phuket']);
      expect(answers.routeIntent, TripRouteIntent.chooseAreas);
      expect(answers.originatingAreaSlug, 'bangkok');
    });

    test('an explicitly changed origin replaces the saved Cairo airport', () {
      final restored = tripAnswersFromPlannerDraftContent({
        'answers': {
          'departureAirportCode': 'cai',
          'budgetInclusions': ['flights'],
        },
      });

      expect(restored.departureCity, 'Cairo');
      expect(departureCityError(restored), isNull);
      expect(buildPhuketPlannerRequestBody(restored)['departureAirportCode'],
          'CAI');

      final changed = restored.copyWith(
        departureCity: 'Abu Dhabi',
        departureCityId: 'abu-dhabi-id',
      );
      expect(changed.savedDepartureAirportCode, isNull);
      expect(buildPhuketPlannerRequestBody(changed)['departureAirportCode'],
          'AUH');

      final cleared = restored.copyWith(
        clearDepartureCity: true,
        clearDepartureCityId: true,
      );
      expect(cleared.savedDepartureAirportCode, isNull);
      expect(departureCityError(cleared), isNotNull);
    });

    test('keeps a Phuket-only stay when the schedule has no Bangkok area', () {
      final answers = tripAnswersFromPlannerDraftContent({
        'nights': 3,
        'schedule': [
          {
            'dayNumber': 1,
            'role': 'accommodation',
            'areaSlug': 'patong',
            'label': 'Check-in · Patong Planner Stay',
          },
        ],
        'answers': {
          'adults': 1,
          'pace': 'relaxed',
          'interests': ['nature'],
        },
      });

      expect(answers.selectedAreaSlugs, ['phuket']);
      expect(answers.originatingAreaSlug, 'phuket');
      expect(answers.pace, TripPace.relaxed);
      expect(answers.travelerCount, 1);
    });
  });

  group('plannerDayCityLabel', () {
    final schedule = [
      {
        'dayNumber': 1,
        'role': 'accommodation',
        'areaSlug': 'sukhumvit',
        'label': 'Check-in · Sukhumvit Planner Stay',
      },
      {
        'dayNumber': 2,
        'role': 'rest',
        'label': 'Breakfast / rest window',
      },
      {
        'dayNumber': 4,
        'role': 'accommodation',
        'areaSlug': 'patong',
        'label': 'Check-in · Patong Planner Stay',
      },
      {
        'dayNumber': 5,
        'role': 'rest',
        'label': 'Breakfast / rest window',
      },
    ];

    test('labels Bangkok nights from the Sukhumvit stay', () {
      expect(plannerDayCityLabel(1, schedule), 'Bangkok');
      expect(plannerDayCityLabel(2, schedule), 'Bangkok');
    });

    test('labels Phuket nights from the Patong stay', () {
      expect(plannerDayCityLabel(4, schedule), 'Phuket');
      expect(plannerDayCityLabel(5, schedule), 'Phuket');
    });
  });
}
