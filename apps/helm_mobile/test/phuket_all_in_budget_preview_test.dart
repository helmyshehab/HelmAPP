import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/phuket_planner_request.dart';
import 'package:helm_mobile/build/trip_gen/phuket_trip_preview.dart';
import 'package:helm_mobile/build/trip_gen/planner_rollout.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const _userId = 'user-all-in';

http.Response _json(Object body, {int status = 200}) => http.Response(
      jsonEncode(body),
      status,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

Map<String, dynamic> _allInBody() => {
      'outcome': 'validated_complete',
      'destinationScope': 'phuket',
      'datesEvaluated': ['2026-08-10', '2026-08-11'],
      'selectedCheckIn': '2026-08-10',
      'selectedCheckOut': '2026-08-12',
      'nights': 2,
      'hardBudgetFit': true,
      'supplierConfirmationRequired': false,
      'limitations': const [],
      'blockingConstraints': const [],
      'versions': const {'templateVersion': 'phuket-single-base.v1'},
      'aiProviderCalls': 0,
      'allInQuoteVersion': 'mock-all-in-quotes.v1',
      'selectionReason': 'Cheapest trip checked.',
      'syntheticPricing': true,
      'schedule': [
        {
          'dayNumber': 1,
          'role': 'accommodation',
          'placeId': '22222222-2222-4222-8222-222222222222',
          'startLocal': '15:00',
          'endLocal': '16:00',
          'durationMinutes': 60,
          'label': 'Check-in · Kata Hotel',
        },
        {
          'dayNumber': 1,
          'role': 'rest',
          'placeId': '22222222-2222-4222-8222-222222222222',
          'startLocal': '16:00',
          'endLocal': '17:00',
          'durationMinutes': 60,
          'label': 'Rest at Kata Hotel',
        },
      ],
      'selected': {
        'destinationId': '11111111-1111-4111-8111-111111111111',
        'placeId': '22222222-2222-4222-8222-222222222222',
        'accommodationUnitId': '33333333-3333-4333-8333-333333333333',
        'experiences': const [],
      },
      'estimate': {
        'totals': {
          'currency': 'EGP',
          'groupTotalMinor': 8750000,
          'groupSubtotalMinor': 8750000,
        },
        'completeness': {
          'isComplete': true,
          'hardBudgetEligible': true,
          'missing': const [],
        },
        'lineItems': [
          {
            'key': 'allin-flight-cai',
            'label': 'MOCK CAI ↔ HKT round-trip (test data)',
            'totalMinor': 2500000,
            'currency': 'EGP',
          },
          {
            'key': 'allin-stay-kata',
            'label': 'MOCK Kata stay · Kata Hotel',
            'totalMinor': 1050000,
            'currency': 'EGP',
          },
          {
            'key': 'allin-activity-cruise',
            'label': 'MOCK Sunset Cruise',
            'totalMinor': 540000,
            'currency': 'EGP',
          },
          {
            'key': 'allin-transfer-kata',
            'label': 'MOCK HKT ↔ Kata airport transfers (test data)',
            'totalMinor': 120000,
            'currency': 'EGP',
          },
        ],
      },
    };

void main() {
  tearDown(PlannerRollout.resetOverrides);

  test('request maps Cairo departure city to CAI airport', () {
    final body = buildPhuketPlannerRequestBody(
      const TripAnswers(
        destination: TripDestinationChoice.thailand,
        originatingAreaSlug: 'phuket',
        budgetEgp: 90000,
        nights: 3,
        adultCount: 2,
        budgetCategories: {
          TripBudgetCategory.flights,
          TripBudgetCategory.stays,
          TripBudgetCategory.activities,
          TripBudgetCategory.localTransport,
        },
        departureCity: 'Cairo',
        departureCityId: 'cairo-city',
      ),
    );
    expect(body['departureAirportCode'], 'CAI');
    expect(body['budgetInclusions'],
        containsAll(['flights', 'stays', 'activities', 'transfers']));
  });

  test('all-in flag defaults off', () {
    expect(PlannerRollout.isPhuketAllInBudgetEnabled, isFalse);
  });

  testWidgets(
    'questionnaire completion shows total and activity prices automatically',
    (tester) async {
      PlannerRollout.phuketPlannerEnabledOverride = true;
      PlannerRollout.phuketAllInBudgetEnabledOverride = true;
      PlannerRollout.phuketPersonalizationEnabledOverride = false;
      PlannerRollout.phuketHotelQuotesEnabledOverride = false;

      var generateCalls = 0;
      final client = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: MockClient((request) async {
          final path = request.url.path;
          if (path == '/v1/customer/profile/bootstrap') {
            return _json({
              'userId': _userId,
              'accountStatus': 'active',
              'preferredLocale': 'en',
              'preferredCurrency': 'EGP',
              'accountCreated': false,
              'profileCreated': false,
            });
          }
          if (path == '/v1/planner/generate') {
            generateCalls += 1;
            final body = jsonDecode(request.body) as Map<String, dynamic>;
            expect(body['departureAirportCode'], 'CAI');
            expect(body['budgetInclusions'], contains('flights'));
            return _json(_allInBody());
          }
          if (path == '/v1/trips/requests') {
            return _json({'items': <Map<String, dynamic>>[]});
          }
          return http.Response('unexpected $path', 500);
        }),
      );

      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: _userId, accessToken: 'tok'),
      );

      await tester.pumpWidget(
        MaterialApp(
          home: PhuketTripPreview(
            answers: TripAnswers(
              destination: TripDestinationChoice.thailand,
              originatingAreaSlug: 'phuket',
              budgetEgp: 90000,
              nights: 2,
              adultCount: 2,
              travelerCount: 2,
              budgetKind: TripBudgetKind.firmCap,
              budgetCategories: {
                TripBudgetCategory.flights,
                TripBudgetCategory.stays,
                TripBudgetCategory.activities,
                TripBudgetCategory.localTransport,
              },
              departureCity: 'Cairo',
              dateMode: TripDateMode.exactDates,
              exactStartDate: DateTime(2026, 8, 10),
              exactEndDate: DateTime(2026, 8, 12),
            ),
            apiClient: client,
            auth: auth,
          ),
        ),
      );

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pumpAndSettle();

      expect(generateCalls, 1);
      expect(find.byKey(const Key('trip-preview')), findsOneWidget);
      expect(find.textContaining('Cheapest trip checked'), findsWidgets);
      expect(find.textContaining('synthetic test quotes'), findsWidgets);
      expect(find.textContaining('EGP'), findsWidgets);

      await tester.tap(find.text('Details'));
      await tester.pumpAndSettle();
      expect(find.textContaining('MOCK CAI'), findsNothing);
      expect(find.textContaining('airport transfers'), findsNothing);
      expect(find.byKey(const Key('trip-preview-all-in-itemized')),
          findsOneWidget);
      expect(find.byKey(const Key('trip-preview-synthetic-pricing')),
          findsWidgets);
      expect(find.byKey(const Key('trip-preview-selection-reason')),
          findsOneWidget);
      expect(find.textContaining('Requested check-in checked'), findsWidgets);
    },
  );

  testWidgets(
    'no_match with missing_fx shows concrete blocker and hides empty days',
    (tester) async {
      PlannerRollout.phuketPlannerEnabledOverride = true;
      PlannerRollout.phuketAllInBudgetEnabledOverride = true;
      PlannerRollout.phuketPersonalizationEnabledOverride = false;
      PlannerRollout.phuketHotelQuotesEnabledOverride = false;

      final client = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: MockClient((request) async {
          final path = request.url.path;
          if (path == '/v1/customer/profile/bootstrap') {
            return _json({
              'userId': _userId,
              'accountStatus': 'active',
              'preferredLocale': 'en',
              'preferredCurrency': 'EGP',
              'accountCreated': false,
              'profileCreated': false,
            });
          }
          if (path == '/v1/planner/generate') {
            final body = jsonDecode(request.body) as Map<String, dynamic>;
            expect(body['departureAirportCode'], 'CAI');
            expect(body['checkIn'], '2027-03-16');
            expect(body['checkOut'], '2027-03-20');
            expect(body['budgetAmountMinor'], 15000000);
            expect(
              body['budgetInclusions'],
              containsAll(['flights', 'stays', 'activities', 'transfers']),
            );
            return _json({
              'outcome': 'no_match',
              'destinationScope': 'phuket',
              'datesEvaluated': ['2027-03-16'],
              'hardBudgetFit': false,
              'supplierConfirmationRequired': false,
              'limitations': const [],
              'blockingConstraints': [
                {
                  'code': 'missing_fx',
                  'message':
                      'No approved FX rate from THB to EGP for synthetic quote stay-kata-night',
                  'field': 'fx',
                },
                {
                  'code': 'hard_budget_incomplete_estimate',
                  'message':
                      'Hard budget cannot be evaluated because required costs are unknown, unpriced, or not in the budget currency',
                  'field': 'budgetKind',
                },
              ],
              'versions': const {'templateVersion': 'phuket-single-base.v1'},
              'aiProviderCalls': 0,
              'schedule': const [],
              'estimate': null,
            });
          }
          if (path == '/v1/trips/requests') {
            return _json({'items': <Map<String, dynamic>>[]});
          }
          return http.Response('unexpected $path', 500);
        }),
      );

      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: _userId, accessToken: 'tok'),
      );

      await tester.pumpWidget(
        MaterialApp(
          home: PhuketTripPreview(
            answers: TripAnswers(
              destination: TripDestinationChoice.thailand,
              originatingAreaSlug: 'phuket',
              budgetEgp: 150000,
              nights: 4,
              adultCount: 2,
              travelerCount: 2,
              budgetKind: TripBudgetKind.firmCap,
              budgetCategories: {
                TripBudgetCategory.flights,
                TripBudgetCategory.stays,
                TripBudgetCategory.activities,
                TripBudgetCategory.localTransport,
              },
              departureCity: 'Cairo',
              dateMode: TripDateMode.exactDates,
              exactStartDate: DateTime(2027, 3, 16),
              exactEndDate: DateTime(2027, 3, 20),
            ),
            apiClient: client,
            auth: auth,
          ),
        ),
      );

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pumpAndSettle();

      expect(find.textContaining('No approved FX rate from THB to EGP'),
          findsWidgets);
      expect(find.textContaining('Day 1 in Phuket'), findsNothing);
      expect(
          find.byKey(const Key('trip-preview-all-in-itemized')), findsNothing);

      await tester.tap(find.text('Details'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('trip-preview-all-in-no-match')),
          findsOneWidget);
    },
  );

  testWidgets(
    'no_match hard_budget_exceeded is distinct from missing pricing',
    (tester) async {
      PlannerRollout.phuketPlannerEnabledOverride = true;
      PlannerRollout.phuketAllInBudgetEnabledOverride = true;
      PlannerRollout.phuketPersonalizationEnabledOverride = false;
      PlannerRollout.phuketHotelQuotesEnabledOverride = false;

      final client = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: MockClient((request) async {
          final path = request.url.path;
          if (path == '/v1/customer/profile/bootstrap') {
            return _json({
              'userId': _userId,
              'accountStatus': 'active',
              'preferredLocale': 'en',
              'preferredCurrency': 'EGP',
              'accountCreated': false,
              'profileCreated': false,
            });
          }
          if (path == '/v1/planner/generate') {
            return _json({
              'outcome': 'no_match',
              'destinationScope': 'phuket',
              'datesEvaluated': ['2027-03-16'],
              'hardBudgetFit': false,
              'supplierConfirmationRequired': false,
              'limitations': const [],
              'blockingConstraints': [
                {
                  'code': 'hard_budget_exceeded',
                  'message':
                      'Estimated total 5260000 EGP exceeds hard budget 100',
                  'field': 'budgetAmountMinor',
                },
              ],
              'versions': const {'templateVersion': 'phuket-single-base.v1'},
              'aiProviderCalls': 0,
              'estimate': null,
            });
          }
          if (path == '/v1/trips/requests') {
            return _json({'items': <Map<String, dynamic>>[]});
          }
          return http.Response('unexpected $path', 500);
        }),
      );

      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: _userId, accessToken: 'tok'),
      );

      await tester.pumpWidget(
        MaterialApp(
          home: PhuketTripPreview(
            answers: TripAnswers(
              destination: TripDestinationChoice.thailand,
              originatingAreaSlug: 'phuket',
              budgetEgp: 1,
              nights: 4,
              adultCount: 2,
              travelerCount: 2,
              budgetKind: TripBudgetKind.firmCap,
              budgetCategories: {
                TripBudgetCategory.flights,
                TripBudgetCategory.stays,
                TripBudgetCategory.activities,
                TripBudgetCategory.localTransport,
              },
              departureCity: 'Cairo',
              dateMode: TripDateMode.exactDates,
              exactStartDate: DateTime(2027, 3, 16),
              exactEndDate: DateTime(2027, 3, 20),
            ),
            apiClient: client,
            auth: auth,
          ),
        ),
      );

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pumpAndSettle();

      expect(find.textContaining('exceeds hard budget'), findsWidgets);
      expect(find.textContaining('No approved FX rate'), findsNothing);
      expect(find.textContaining('Day 1 in Phuket'), findsNothing);

      await tester.tap(find.text('Details'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('trip-preview-all-in-no-match')),
          findsOneWidget);
    },
  );
}
