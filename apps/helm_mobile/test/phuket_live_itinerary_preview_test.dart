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

const _userId = 'user-live-itinerary';

http.Response _json(Object body, {int status = 200}) => http.Response(
      jsonEncode(body),
      status,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

Map<String, dynamic> _liveBody({
  required bool complete,
  List<Map<String, dynamic>> missing = const [],
  int? groupTotalMinor = 8347500,
  String? previewToken = 'preview-token-live-itinerary-credential-32chars',
}) =>
    {
      'outcome': complete ? 'validated_complete' : 'validated_incomplete_estimate',
      'destinationScope': 'phuket',
      'datesEvaluated': ['2027-03-16'],
      'selectedCheckIn': '2027-03-16',
      'selectedCheckOut': '2027-03-20',
      'nights': 4,
      'hardBudgetFit': complete ? true : null,
      'supplierConfirmationRequired': true,
      'limitations': [
        for (final item in missing) item,
      ],
      'blockingConstraints': const [],
      'versions': const {'templateVersion': 'phuket-single-base.v1'},
      'aiProviderCalls': 0,
      'syntheticPricing': false,
      'liveBudgetVerified': complete,
      'liveItineraryQuoteVersion': 'live-pilot-itinerary.v1',
      'transferFitAssumed': false,
      if (previewToken != null) 'previewToken': previewToken,
      if (previewToken != null) 'previewExpiresAt': '2027-03-16T12:00:00.000Z',
      'hotelObservation': {
        'status': 'ok',
        'hotelName': 'Syama Mansion Patong',
        'placeId': '22222222-2222-4222-8222-222222222222',
        'checkIn': '2027-03-16',
        'checkOut': '2027-03-20',
        'amountMinor': 18600,
        'currency': 'USD',
        'supplierConfirmationRequired': true,
        'datesChecked': [
          {'checkIn': '2027-03-16', 'checkOut': '2027-03-20'},
        ],
        'possibleCheckInDates': 1,
        'rangeCoverage': 1,
        'selectionReason': 'Cheapest stay checked.',
      },
      'flightObservation': {
        'status': 'observed',
        'requests': 8,
        'quote': {
          'currency': 'USD',
          'totalMinor': 201900,
          'seller': 'Air Arabia',
          'checkedBagsPerAdult': 1,
          'baggageEvidence':
              'Air Arabia fare verified: one included checked bag per adult in both directions',
          'outboundStops': 1,
          'inboundStops': 1,
          'outboundDurationMinutes': 700,
          'inboundDurationMinutes': 800,
          'outbound': const [],
          'inbound': const [],
        },
      },
      'transferReferences': [
        {
          'direction': 'airport_to_hotel',
          'pickupLocal': '2027-03-16 18:20',
          'totalMinor': 90000,
          'currency': 'THB',
          'vehicle': '5-seat SUV',
          'source': 'Klook',
          'fitAssumption':
              'Airport pickup from 2027-03-16 18:20 (arrival + 60m exit buffer); 75m drive to hotel',
          'areaRateId': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          'priceBasis': 'per_vehicle_one_way',
          'driveMinutes': 75,
        },
        {
          'direction': 'hotel_to_airport',
          'pickupLocal': '2027-03-20 06:50',
          'totalMinor': 75000,
          'currency': 'THB',
          'vehicle': '5-seat SUV',
          'source': 'Klook',
          'fitAssumption':
              'Hotel pickup at 2027-03-20 06:50 so the car reaches HKT by 2027-03-20 08:05',
          'areaRateId': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
          'priceBasis': 'per_vehicle_one_way',
          'driveMinutes': 75,
        },
      ],
      'schedule': [
        {
          'dayNumber': 1,
          'role': 'accommodation',
          'placeId': '22222222-2222-4222-8222-222222222222',
          'startLocal': '15:00',
          'endLocal': '16:00',
          'durationMinutes': 60,
          'label': 'Check-in · Syama Mansion',
        },
        {
          'dayNumber': 2,
          'role': 'experience',
          'experienceId': '55555555-5555-4555-8555-555555555555',
          'placeId': '66666666-6666-4666-8666-666666666666',
          'startLocal': '16:00',
          'endLocal': '18:00',
          'durationMinutes': 120,
          'label': 'Sunset Cruise',
        },
      ],
      'selected': {
        'destinationId': '11111111-1111-4111-8111-111111111111',
        'placeId': '22222222-2222-4222-8222-222222222222',
        'accommodationUnitId': '33333333-3333-4333-8333-333333333333',
        'experiences': [
          {
            'experienceId': '55555555-5555-4555-8555-555555555555',
            'offerId': '77777777-7777-4777-8777-777777777777',
            'serviceDate': '2027-03-17',
            'placeId': '66666666-6666-4666-8666-666666666666',
          },
        ],
      },
      'estimate': {
        'totals': {
          'currency': 'EGP',
          'groupTotalMinor': groupTotalMinor,
          'groupSubtotalMinor': groupTotalMinor,
        },
        'completeness': {
          'isComplete': complete,
          'hardBudgetEligible': complete,
          'missing': missing,
        },
        'lineItems': [
          {
            'key': 'live-hotel-22222222-2222-4222-8222-222222222222',
            'label': 'Live hotel · Syama Mansion Patong',
            'totalMinor': complete || missing.every((m) => m['code'] != 'missing_fx')
                ? 930030
                : null,
            'currency': 'EGP',
          },
          {
            'key': 'live-flight-Air Arabia',
            'label': 'Live flight · Air Arabia (2 adults, 1 checked bag each)',
            'totalMinor': complete || missing.every((m) => m['code'] != 'missing_fx')
                ? 10095000
                : null,
            'currency': 'EGP',
          },
          {
            'key': 'live-transfer-airport_to_hotel',
            'label': 'Pilot outbound airport transfer · Klook',
            'totalMinor': 135000,
            'currency': 'EGP',
          },
          {
            'key': 'live-transfer-hotel_to_airport',
            'label': 'Pilot return airport transfer · Klook',
            'totalMinor': 112500,
            'currency': 'EGP',
          },
          {
            'key': 'experience.sunset.adult',
            'label': 'Sunset Cruise (adult)',
            'totalMinor': missing.any((m) => m['code'] == 'missing_activity_rate')
                ? null
                : 540000,
            'currency': 'EGP',
          },
        ],
      },
    };

void main() {
  tearDown(PlannerRollout.resetOverrides);

  test('live itinerary flag defaults off', () {
    expect(PlannerRollout.isPhuketLiveItineraryEnabled, isFalse);
  });

  test('live itinerary request includes CAI and all priced inclusions', () {
    PlannerRollout.phuketLiveItineraryEnabledOverride = true;
    final body = buildPhuketPlannerRequestBody(
      TripAnswers(
        destination: TripDestinationChoice.thailand,
        originatingAreaSlug: 'phuket',
        budgetEgp: 200000,
        nights: 4,
        adultCount: 2,
        travelerCount: 2,
        budgetCategories: {
          TripBudgetCategory.stays,
          TripBudgetCategory.activities,
        },
        departureCity: 'Cairo',
        dateMode: TripDateMode.exactDates,
        exactStartDate: DateTime(2027, 3, 16),
        exactEndDate: DateTime(2027, 3, 20),
      ),
    );
    expect(body['departureAirportCode'], 'CAI');
    expect(
      body['budgetInclusions'],
      containsAll(['flights', 'stays', 'activities', 'transfers']),
    );
  });

  testWidgets(
    'questionnaire completion shows live itinerary EGP total and permitted prices automatically',
    (tester) async {
      PlannerRollout.phuketPlannerEnabledOverride = true;
      PlannerRollout.phuketLiveItineraryEnabledOverride = true;
      PlannerRollout.phuketAllInBudgetEnabledOverride = false;
      PlannerRollout.phuketPersonalizationEnabledOverride = false;
      PlannerRollout.phuketBookingCheckoutEnabledOverride = true;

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
            expect(body['checkIn'], '2027-03-16');
            expect(body['checkOut'], '2027-03-20');
            expect(body['adults'], 2);
            expect(body['budgetInclusions'], contains('flights'));
            return _json(_liveBody(complete: true, groupTotalMinor: 11812530));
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
              budgetEgp: 200000,
              nights: 4,
              adultCount: 2,
              travelerCount: 2,
              budgetKind: TripBudgetKind.target,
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

      expect(generateCalls, 1);
      expect(find.byKey(const Key('trip-preview')), findsOneWidget);
      expect(find.text('EGP 118,125.30'), findsOneWidget);
      expect(find.textContaining('Price preview only'), findsNothing);

      await tester.tap(find.text('View budget'));
      await tester.pumpAndSettle();
      final paymentButton = tester.widget<FilledButton>(
        find.byKey(const Key('trip-preview-proceed-payment')),
      );
      expect(paymentButton.onPressed, isNotNull);
      expect(find.byKey(const Key('trip-preview-live-selection')), findsOneWidget);
      expect(find.byKey(const Key('trip-preview-transfer-fit-assumed')), findsNothing);
      expect(find.byKey(const Key('trip-preview-all-in-itemized')), findsOneWidget);
      expect(find.textContaining('Activity prices'), findsOneWidget);
      expect(
        find.textContaining('EGP 9,300.30'),
        findsNothing,
      );
      expect(find.textContaining('airport_to_hotel'), findsWidgets);
      expect(find.textContaining('Flight · Air Arabia'), findsWidgets);
      expect(find.textContaining('airport_to_hotel'), findsWidgets);
      expect(find.textContaining('Sunset Cruise (adult) · EGP 5,400'), findsWidgets);
      expect(find.byKey(const Key('trip-preview-personal-spending')), findsOneWidget);
    },
  );

  testWidgets('Bangkok and Phuket does not reprice the full trip as one hotel',
      (tester) async {
    PlannerRollout.phuketPlannerEnabledOverride = true;
    PlannerRollout.phuketPersonalizationEnabledOverride = true;
    PlannerRollout.phuketLiveItineraryEnabledOverride = true;
    PlannerRollout.phuketHotelQuotesEnabledOverride = true;
    var singleHotelCalls = 0;
    var personalized = false;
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
        if (path == '/v1/planner/personalize') {
          personalized = true;
          final requestBody = jsonDecode(request.body) as Map<String, dynamic>;
          final segments = requestBody['segments'] as List<dynamic>;
          expect(segments.map((entry) => entry['nights']), [3, 3]);
          final plan = _liveBody(complete: true)
            ..remove('hotelObservation')
            ..['destinationScope'] = 'bangkok'
            ..['selectedCheckOut'] = '2027-03-22'
            ..['nights'] = 6;
          (plan['estimate'] as Map<String, dynamic>)['hotels'] = [
            {'destination': 'Bangkok', 'name': 'Riverside Hotel',
              'area': 'rattanakosin', 'room': 'standard-double'},
            {'destination': 'Phuket', 'name': 'Patong Hotel',
              'area': 'patong', 'room': 'standard-twin'},
          ];
          plan['alternateOptions'] = [
            {'selectionKey': 'thailand:hotel_upgrade',
              'selectedCheckIn': '2027-03-16', 'selectedCheckOut': '2027-03-22',
              'totalMinor': 8647500, 'currency': 'EGP', 'hotels': [
                {'destination': 'Bangkok', 'name': 'City Park Hotel',
                  'area': 'sukhumvit', 'room': 'deluxe-double'},
                {'destination': 'Phuket', 'name': 'Patong Hotel',
                  'area': 'patong', 'room': 'standard-twin'},
              ]},
          ];
          return _json(plan);
        }
        if (path == '/v1/planner/selected-hotel-quote') {
          singleHotelCalls++;
          return _json({});
        }
        if (path == '/v1/trips/requests') return _json({'items': []});
        return http.Response('Unexpected $path', 500);
      }),
    );
    await tester.pumpWidget(MaterialApp(
      home: PhuketTripPreview(
        answers: TripAnswers(
          destination: TripDestinationChoice.thailand,
          originatingAreaSlug: 'bangkok',
          selectedAreaSlugs: const ['bangkok', 'phuket'],
          budgetEgp: 150000,
          nights: 6,
          adultCount: 2,
          travelerCount: 2,
          departureCity: 'Cairo',
          dateMode: TripDateMode.exactDates,
          exactStartDate: DateTime(2027, 3, 16),
          exactEndDate: DateTime(2027, 3, 22),
        ),
        apiClient: client,
        auth: FakeTravelerAuth(
          initial: const TravelerSession(userId: _userId, accessToken: 'tok'),
        ),
      ),
    ));
    await tester.pumpAndSettle();

    expect(personalized, isTrue);
    expect(find.byKey(const Key('trip-preview')), findsOneWidget);
    expect(singleHotelCalls, 0);
    expect(find.byKey(const Key('trip-preview-check-hotel-quote')), findsNothing);
    await tester.tap(find.text('Details'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Riverside Hotel · rattanakosin · standard double'), findsOneWidget);
    expect(find.textContaining('City Park Hotel · sukhumvit · deluxe double'), findsOneWidget);
    expect(find.textContaining('+EGP 3,000'), findsOneWidget);
    expect(find.textContaining('EGP 86,475'), findsNothing);
  });

  testWidgets(
    'missing drive duration shows transfer details and blocks checkout',
    (tester) async {
      PlannerRollout.phuketPlannerEnabledOverride = true;
      PlannerRollout.phuketLiveItineraryEnabledOverride = true;
      PlannerRollout.phuketBookingCheckoutEnabledOverride = true;
      PlannerRollout.phuketPersonalizationEnabledOverride = false;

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
            return _json(_liveBody(
              complete: false,
              groupTotalMinor: null,
              missing: [
                {
                  'code': 'missing_transfer_drive_duration',
                  'message':
                      'Sourced drive duration is missing; transfer prices are shown but pickup timing cannot be verified for checkout',
                  'field': 'transfers.airport_to_hotel',
                },
              ],
            ));
          }
          if (path == '/v1/trips/requests') {
            return _json({'items': <Map<String, dynamic>>[]});
          }
          return http.Response('unexpected $path', 500);
        }),
      );

      await tester.pumpWidget(
        MaterialApp(
          home: PhuketTripPreview(
            answers: TripAnswers(
              destination: TripDestinationChoice.thailand,
              originatingAreaSlug: 'phuket',
              budgetEgp: 200000,
              nights: 4,
              adultCount: 2,
              travelerCount: 2,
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
            auth: FakeTravelerAuth(
              initial: const TravelerSession(userId: _userId, accessToken: 'tok'),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(
        find.textContaining('checkout is blocked until a sourced drive duration'),
        findsWidgets,
      );
      await tester.tap(find.text('Details'));
      await tester.pumpAndSettle();
      expect(find.textContaining('airport_to_hotel'), findsWidgets);
      final paymentButton = tester.widget<FilledButton>(
        find.byKey(const Key('trip-preview-proceed-payment')),
      );
      expect(paymentButton.onPressed, isNull);
    },
  );

  testWidgets('missing FX shows priced items and specific gap', (tester) async {
    PlannerRollout.phuketPlannerEnabledOverride = true;
    PlannerRollout.phuketLiveItineraryEnabledOverride = true;
    PlannerRollout.phuketAllInBudgetEnabledOverride = false;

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
          return _json(_liveBody(
            complete: false,
            groupTotalMinor: null,
            missing: [
              {
                'code': 'missing_fx',
                'message':
                    'No approved FX rate from USD to EGP for Live hotel · Syama Mansion Patong',
                'field': 'fx',
              },
            ],
          ));
        }
        if (path == '/v1/trips/requests') {
          return _json({'items': <Map<String, dynamic>>[]});
        }
        return http.Response('unexpected $path', 500);
      }),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: PhuketTripPreview(
          answers: TripAnswers(
            destination: TripDestinationChoice.thailand,
            originatingAreaSlug: 'phuket',
            budgetEgp: 200000,
            nights: 4,
            adultCount: 2,
            travelerCount: 2,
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
          auth: FakeTravelerAuth(
            initial: const TravelerSession(userId: _userId, accessToken: 'tok'),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.textContaining('missing_fx'), findsWidgets);
    await tester.tap(find.text('Details'));
    await tester.pumpAndSettle();
    expect(find.textContaining('missing_fx'), findsWidgets);
    expect(find.textContaining('airport_to_hotel'), findsWidgets);
    expect(find.textContaining('EGP 9,300.30'), findsNothing);
  });

  testWidgets('missing activity rate shows priced items and specific gap', (tester) async {
    PlannerRollout.phuketPlannerEnabledOverride = true;
    PlannerRollout.phuketLiveItineraryEnabledOverride = true;
    PlannerRollout.phuketAllInBudgetEnabledOverride = false;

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
          return _json(_liveBody(
            complete: false,
            groupTotalMinor: null,
            missing: [
              {
                'code': 'missing_activity_rate',
                'message': 'Sunset Cruise (adult) is missing an approved activity rate',
                'field': 'experience.sunset.adult',
              },
            ],
          ));
        }
        if (path == '/v1/trips/requests') {
          return _json({'items': <Map<String, dynamic>>[]});
        }
        return http.Response('unexpected $path', 500);
      }),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: PhuketTripPreview(
          answers: TripAnswers(
            destination: TripDestinationChoice.thailand,
            originatingAreaSlug: 'phuket',
            budgetEgp: 200000,
            nights: 4,
            adultCount: 2,
            travelerCount: 2,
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
          auth: FakeTravelerAuth(
            initial: const TravelerSession(userId: _userId, accessToken: 'tok'),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.textContaining('missing_activity_rate'), findsWidgets);
    await tester.tap(find.text('Details'));
    await tester.pumpAndSettle();
    expect(find.textContaining('missing_activity_rate'), findsWidgets);
    expect(find.textContaining('Hotel · Syama Mansion Patong'), findsWidgets);
    expect(find.textContaining('Flight · Air Arabia'), findsWidgets);
    expect(find.textContaining('Sunset Cruise'), findsWidgets);
    expect(find.textContaining('price missing'), findsWidgets);
  });

  testWidgets(
    'refreshed alternate requires acceptance before save and checkout',
    (tester) async {
      PlannerRollout.phuketPlannerEnabledOverride = true;
      PlannerRollout.phuketLiveItineraryEnabledOverride = true;
      PlannerRollout.phuketHotelQuotesEnabledOverride = false;
      PlannerRollout.phuketPersonalizationEnabledOverride = false;
      PlannerRollout.phuketAllInBudgetEnabledOverride = false;
      PlannerRollout.phuketBookingCheckoutEnabledOverride = true;

      var pollCount = 0;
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
              ..._liveBody(complete: true),
              'limitations': [
                {
                  'code': 'live_search_quota_limited',
                  'message': 'The remaining allowance covered 2 of 3 sampled dates.',
                },
              ],
              'liveSearch': {
                'sessionId': '11111111-1111-4111-8111-111111111111',
                'status': 'comparing',
                'datesChecked': ['2027-03-16'],
                'datesPending': ['2027-03-20'],
                'comparisonVisible': true,
              },
              'alternateOptions': <Map<String, dynamic>>[],
              'selectionReason': null,
            });
          }
          if (path.endsWith('/select') &&
              path.contains('/v1/planner/live-search/')) {
            final body = jsonDecode(request.body) as Map<String, dynamic>;
            expect(body['selectionKey'], '2027-03-20|hotel');
            return _json({
              'plan': {
                ..._liveBody(
                  complete: true,
                  groupTotalMinor: 8000000,
                  previewToken:
                      'preview-token-selected-alternate-credential-32',
                ),
                'selectedCheckIn': '2027-03-20',
                'selectedCheckOut': '2027-03-24',
                'datesEvaluated': ['2027-03-16', '2027-03-20'],
                'liveSearch': {
                  'sessionId': '11111111-1111-4111-8111-111111111111',
                  'status': 'complete',
                  'datesChecked': ['2027-03-16', '2027-03-20'],
                  'datesPending': <String>[],
                  'comparisonVisible': true,
                },
                'alternateOptions': <Map<String, dynamic>>[],
              },
              'requiresAcceptance': true,
              'previousSelectedCheckIn': '2027-03-16',
              'previousTotalMinor': 8347500,
              'priceDifferenceMinor': -347500,
              'refreshed': true,
            });
          }
          if (path.startsWith('/v1/planner/live-search/')) {
            pollCount += 1;
            return _json({
              'liveSearch': {
                'sessionId': '11111111-1111-4111-8111-111111111111',
                'status': pollCount >= 2 ? 'complete' : 'comparing',
                'datesChecked': ['2027-03-16', '2027-03-20'],
                'datesPending': <String>[],
                'comparisonVisible': true,
              },
              'selectionReason':
                  pollCount >= 2 ? 'Cheapest trip checked.' : null,
              // Alternates intentionally omit previewToken — select API supplies it.
              'alternateOptions': [
                {
                  'selectedCheckIn': '2027-03-20',
                  'selectedCheckOut': '2027-03-24',
                  'totalMinor': 8000000,
                  'currency': 'EGP',
                  'selectionKey': '2027-03-20|hotel',
                },
              ],
              'primarySelectedCheckIn': '2027-03-16',
              'primaryTotalMinor': 8347500,
            });
          }
          if (path == '/v1/trips/requests') {
            return _json({'items': <Map<String, dynamic>>[]});
          }
          return http.Response('unexpected $path', 500);
        }),
      );

      await tester.pumpWidget(
        MaterialApp(
          home: PhuketTripPreview(
            answers: TripAnswers(
              destination: TripDestinationChoice.thailand,
              originatingAreaSlug: 'phuket',
              budgetEgp: 200000,
              nights: 4,
              adultCount: 2,
              travelerCount: 2,
              budgetCategories: {
                TripBudgetCategory.flights,
                TripBudgetCategory.stays,
                TripBudgetCategory.activities,
                TripBudgetCategory.localTransport,
              },
              departureCity: 'Cairo',
              dateMode: TripDateMode.flexibleRange,
              flexibleStartDate: DateTime(2027, 3, 16),
              flexibleEndDate: DateTime(2027, 3, 28),
            ),
            apiClient: client,
            auth: FakeTravelerAuth(
              initial:
                  const TravelerSession(userId: _userId, accessToken: 'tok'),
            ),
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Details'));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('trip-preview-live-comparing')), findsOneWidget);
      expect(find.byKey(const Key('trip-preview-live-quota-coverage')), findsOneWidget);
      expect(find.textContaining('2 of 3 sampled dates'), findsOneWidget);
      expect(find.textContaining('2027-03-16'), findsWidgets);

      await tester.pump(const Duration(seconds: 3));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('trip-preview-live-alternates')), findsOneWidget);
      // Reviewed check-in stays until explicit alternate tap.
      expect(find.textContaining('2027-03-16'), findsWidgets);

      final alternate = find.byKey(
        const Key('trip-preview-live-alternate-2027-03-20|hotel'),
      );
      await tester.ensureVisible(alternate);
      await tester.pumpAndSettle();
      await tester.tap(alternate);
      await tester.pumpAndSettle();
      // Full plan replaced together: dates + lower total from select response.
      expect(find.textContaining('2027-03-20'), findsWidgets);
      expect(find.textContaining('80,000'), findsWidgets);
      final payment = find.byKey(const Key('trip-preview-proceed-payment'));
      final save = find.byKey(const Key('trip-preview-save-for-later'));
      expect(tester.widget<FilledButton>(payment).onPressed, isNull);
      expect(save, findsNothing);
      final accept = find.byKey(const Key('trip-preview-refresh-accept'));
      expect(find.textContaining('Accept updated plan'), findsOneWidget);
      await tester.ensureVisible(accept);
      await tester.tap(accept);
      await tester.pumpAndSettle();
      expect(tester.widget<FilledButton>(payment).onPressed, isNotNull);
      expect(save, findsOneWidget);
    },
  );

  testWidgets(
    'failed alternate select keeps reviewed plan and shows error',
    (tester) async {
      PlannerRollout.phuketPlannerEnabledOverride = true;
      PlannerRollout.phuketLiveItineraryEnabledOverride = true;
      PlannerRollout.phuketHotelQuotesEnabledOverride = false;
      PlannerRollout.phuketPersonalizationEnabledOverride = false;
      PlannerRollout.phuketAllInBudgetEnabledOverride = false;
      PlannerRollout.phuketBookingCheckoutEnabledOverride = true;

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
              ..._liveBody(complete: true),
              'liveSearch': {
                'sessionId': '11111111-1111-4111-8111-111111111111',
                'status': 'complete',
                'datesChecked': ['2027-03-16', '2027-03-20'],
                'datesPending': <String>[],
                'comparisonVisible': true,
              },
              'alternateOptions': [
                {
                  'selectedCheckIn': '2027-03-20',
                  'selectedCheckOut': '2027-03-24',
                  'totalMinor': 8000000,
                  'currency': 'EGP',
                  'selectionKey': '2027-03-20|hotel',
                },
              ],
              'selectionReason': 'Cheapest trip checked.',
            });
          }
          if (path.endsWith('/select')) {
            return http.Response('{"title":"Conflict"}', 409);
          }
          if (path.startsWith('/v1/planner/live-search/')) {
            return _json({
              'liveSearch': {
                'sessionId': '11111111-1111-4111-8111-111111111111',
                'status': 'complete',
                'datesChecked': ['2027-03-16', '2027-03-20'],
                'datesPending': <String>[],
                'comparisonVisible': true,
              },
              'selectionReason': 'Cheapest trip checked.',
              'alternateOptions': [
                {
                  'selectedCheckIn': '2027-03-20',
                  'selectedCheckOut': '2027-03-24',
                  'totalMinor': 8000000,
                  'currency': 'EGP',
                  'selectionKey': '2027-03-20|hotel',
                },
              ],
              'primarySelectedCheckIn': '2027-03-16',
              'primaryTotalMinor': 8347500,
            });
          }
          if (path == '/v1/trips/requests') {
            return _json({'items': <Map<String, dynamic>>[]});
          }
          return http.Response('unexpected $path', 500);
        }),
      );

      await tester.pumpWidget(
        MaterialApp(
          home: PhuketTripPreview(
            answers: TripAnswers(
              destination: TripDestinationChoice.thailand,
              originatingAreaSlug: 'phuket',
              budgetEgp: 200000,
              nights: 4,
              adultCount: 2,
              travelerCount: 2,
              budgetCategories: {
                TripBudgetCategory.flights,
                TripBudgetCategory.stays,
                TripBudgetCategory.activities,
                TripBudgetCategory.localTransport,
              },
              departureCity: 'Cairo',
              dateMode: TripDateMode.flexibleRange,
              flexibleStartDate: DateTime(2027, 3, 16),
              flexibleEndDate: DateTime(2027, 3, 28),
            ),
            apiClient: client,
            auth: FakeTravelerAuth(
              initial:
                  const TravelerSession(userId: _userId, accessToken: 'tok'),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Details'));
      await tester.pumpAndSettle();

      final alternate = find.byKey(
        const Key('trip-preview-live-alternate-2027-03-20|hotel'),
      );
      await tester.ensureVisible(alternate);
      await tester.pumpAndSettle();
      await tester.tap(alternate);
      // Advance async select without pumpAndSettle (that dismisses the SnackBar).
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 500));

      expect(
        find.byKey(const Key('trip-preview-select-alternate-error')),
        findsOneWidget,
      );
      expect(find.textContaining('2027-03-16'), findsWidgets);
    },
  );
}
