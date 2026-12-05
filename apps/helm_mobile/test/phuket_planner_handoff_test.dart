import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/phuket_trip_preview.dart';
import 'package:helm_mobile/build/trip_gen/planner_rollout.dart';
import 'package:helm_mobile/build/trip_gen/route_intent.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const _userId = 'user-phuket';

http.Response _json(Object body, {int status = 200}) => http.Response(
      jsonEncode(body),
      status,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

Map<String, dynamic> _plannerBody() => {
      'outcome': 'validated_incomplete_estimate',
      'destinationScope': 'phuket',
      'datesEvaluated': ['2026-03-01'],
      'selectedCheckIn': '2026-03-01',
      'selectedCheckOut': '2026-03-04',
      'nights': 3,
      'hardBudgetFit': true,
      'supplierConfirmationRequired': true,
      'limitations': const [],
      'blockingConstraints': const [],
      'versions': const {'templateVersion': 'phuket-single-base.v1'},
      'aiProviderCalls': 0,
      'mode': 'personalized',
      'previewToken': 'a' * 48,
      'previewExpiresAt': '2026-12-01T00:00:00.000Z',
      'schedule': [
        {
          'dayNumber': 1,
          'role': 'accommodation',
          'placeId': '22222222-2222-4222-8222-222222222222',
          'startLocal': '14:00',
          'endLocal': '14:30',
          'durationMinutes': 30,
          'label': 'Check-in · Easy Planet Phuket Patong',
        },
        {
          'dayNumber': 1,
          'role': 'experience',
          'startLocal': '09:00',
          'endLocal': '12:00',
          'durationMinutes': 180,
          'label': 'Morning outing',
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
          'groupTotalMinor': 120000,
          'groupSubtotalMinor': 115000,
        },
        'completeness': {
          'isComplete': false,
          'hardBudgetEligible': true,
          'missing': [
            {'code': 'transfers', 'message': 'Transfers'},
          ],
        },
      },
    };

void main() {
  tearDown(PlannerRollout.resetOverrides);

  for (final liveEnabled in [false, true]) {
    testWidgets(
        'Phuket preview keeps the trip estimate with live quotes set to $liveEnabled',
        (tester) async {
      PlannerRollout.phuketPlannerEnabledOverride = true;
      PlannerRollout.phuketHotelQuotesEnabledOverride = liveEnabled;
      var generateCalls = 0;
      var quoteCalls = 0;
      final client = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: MockClient((request) async {
          final path = request.url.path;
          if (path.endsWith('/bootstrap')) {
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
            return _json(_plannerBody());
          }
          if (path == '/v1/planner/selected-hotel-quote') {
            quoteCalls++;
            final body = jsonDecode(request.body) as Map<String, dynamic>;
            expect(body, {
              'placeId': '22222222-2222-4222-8222-222222222222',
              'checkIn': '2026-03-01',
              'checkOut': '2026-03-04',
              'adults': 2,
              'children': 0,
            });
            return _json({
              ...body,
              'currency': 'USD',
              'totalMinor': 11800,
              'supplierConfirmationRequired': true,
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
              routeIntent: TripRouteIntent.stayOne,
              budgetEgp: 120000,
              dateMode: TripDateMode.exactDates,
              exactStartDate: DateTime(2026, 3, 1),
              exactEndDate: DateTime(2026, 3, 4),
              nights: 3,
              adultCount: 2,
              travelerCount: 2,
              interests: {TripInterest.nature},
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
      expect(quoteCalls, liveEnabled ? 1 : 0);
      expect(find.byKey(const Key('trip-preview')), findsOneWidget);
      expect(find.textContaining('1,200'), findsWidgets);
      expect(find.textContaining('16,950'), findsNothing);
      expect(find.textContaining('Missing priced items'), findsOneWidget);
      await tester.tap(find.text('Details'));
      await tester.pumpAndSettle();
      final check = find.byKey(const Key('trip-preview-check-hotel-quote'));
      if (liveEnabled) {
        expect(quoteCalls, 1);
        expect(check, findsNothing);
        expect(find.text('Easy Planet Phuket Patong'), findsOneWidget);
        expect(find.textContaining('USD 118.00'), findsOneWidget);
        expect(find.textContaining('Supplier confirmation required.'),
            findsWidgets);
      } else {
        expect(check, findsNothing);
      }
      expect(find.textContaining('1,200'), findsWidgets);
      auth.dispose();
    });
  }

  testWidgets('late planner HTTP response is ignored after regeneration',
      (tester) async {
    PlannerRollout.phuketPlannerEnabledOverride = true;
    var plannerCalls = 0;
    final client = HelmApiClient(
      baseUrl: 'https://api.test',
      httpClient: MockClient((request) async {
        final path = request.url.path;
        if (path.endsWith('/bootstrap')) {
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
          plannerCalls += 1;
          if (plannerCalls == 1) {
            await Future<void>.delayed(const Duration(milliseconds: 300));
            return _json({
              ..._plannerBody(),
              'estimate': {
                'totals': {
                  'currency': 'EGP',
                  'groupTotalMinor': 50000,
                },
                'completeness': {'isComplete': true, 'missing': const []},
              },
            });
          }
          return _json(_plannerBody());
        }
        if (path == '/v1/trips/requests') {
          return _json({'items': const []});
        }
        return http.Response('unexpected $path', 500);
      }),
    );
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: _userId, accessToken: 'tok'),
    );
    final key = GlobalKey<_PhuketTripPreviewTestHostState>();
    await tester.pumpWidget(
      MaterialApp(
        home: _PhuketTripPreviewTestHost(
          key: key,
          client: client,
          auth: auth,
        ),
      ),
    );
    await tester.pump();
    key.currentState!.regenerate();
    await tester.pump(const Duration(milliseconds: 350));
    await tester.pumpAndSettle();
    expect(find.textContaining('1,200'), findsWidgets);
    expect(find.textContaining('500'), findsNothing);
    auth.dispose();
  });
}

class _PhuketTripPreviewTestHost extends StatefulWidget {
  const _PhuketTripPreviewTestHost({
    super.key,
    required this.client,
    required this.auth,
  });

  final HelmApiClient client;
  final FakeTravelerAuth auth;

  @override
  State<_PhuketTripPreviewTestHost> createState() =>
      _PhuketTripPreviewTestHostState();
}

class _PhuketTripPreviewTestHostState
    extends State<_PhuketTripPreviewTestHost> {
  var _generation = 0;

  void regenerate() {
    setState(() => _generation += 1);
  }

  @override
  Widget build(BuildContext context) {
    return PhuketTripPreview(
      key: ValueKey(_generation),
      answers: const TripAnswers(
        destination: TripDestinationChoice.thailand,
        originatingAreaSlug: 'phuket',
        budgetEgp: 90000,
        nights: 2,
        adultCount: 2,
      ),
      apiClient: widget.client,
      auth: widget.auth,
    );
  }
}
