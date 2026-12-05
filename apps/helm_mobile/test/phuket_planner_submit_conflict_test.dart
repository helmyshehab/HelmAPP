import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/phuket_trip_preview.dart';
import 'package:helm_mobile/build/trip_gen/planner_rollout.dart';
import 'package:helm_mobile/build/trip_gen/planner_strings.dart';
import 'package:helm_mobile/build/trip_gen/route_intent.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const _userId = 'user-phuket-payment-only';
const _draftId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
final _previewToken = 'b' * 48;

http.Response _json(Object body, {int status = 200}) => http.Response(
      jsonEncode(body),
      status,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

Map<String, dynamic> _plannerPlan({int groupTotalMinor = 120_000}) => {
      'outcome': 'validated_incomplete_estimate',
      'destinationScope': 'phuket',
      'datesEvaluated': ['2026-08-10'],
      'selectedCheckIn': '2026-08-10',
      'selectedCheckOut': '2026-08-12',
      'nights': 2,
      'hardBudgetFit': true,
      'supplierConfirmationRequired': true,
      'limitations': const [],
      'blockingConstraints': const [],
      'versions': const {'templateVersion': 'phuket-single-base.v1'},
      'aiProviderCalls': 0,
      'mode': 'personalized',
      'previewToken': _previewToken,
      'previewExpiresAt': '2026-12-01T00:00:00.000Z',
      'schedule': [
        {
          'dayNumber': 1,
          'role': 'experience',
          'startLocal': '09:00',
          'endLocal': '12:00',
          'durationMinutes': 180,
          'label': 'Morning outing',
          'experienceId': 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
          'offerId': 'ffffffff-ffff-4fff-8fff-ffffffffffff',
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
          'groupTotalMinor': groupTotalMinor,
          'groupSubtotalMinor': groupTotalMinor - 5_000,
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

Map<String, dynamic> _savedDraftView({required int planVersion, required int totalMinor}) => {
      'draft': {
        'id': _draftId,
        'planVersion': planVersion,
        'plannerSource': 'phuket_personalized',
      },
      'planVersion': planVersion,
      'refreshNeeded': false,
      'content': {
        'kind': 'phuket_planner_v1',
        'mode': 'personalized',
        'selectedCheckIn': '2026-08-10',
        'selectedCheckOut': '2026-08-12',
        'nights': 2,
        'schedule': _plannerPlan()['schedule'],
        'selected': _plannerPlan()['selected'],
        'estimateSummary': {
          'currency': 'EGP',
          'groupTotalMinor': totalMinor,
          'groupSubtotalMinor': totalMinor - 5_000,
          'isComplete': false,
          'hardBudgetEligible': true,
          'missingCodes': ['transfers'],
        },
        'limitations': const [],
        'plannerVersions': const {'templateVersion': 'phuket-single-base.v1'},
      },
      'itinerary': const [],
    };

void main() {
  tearDown(PlannerRollout.resetOverrides);

  testWidgets('Phuket preview offers save for later and payment, never request',
      (tester) async {
    PlannerRollout.phuketPlannerEnabledOverride = true;
    PlannerRollout.phuketPersonalizationEnabledOverride = true;
    PlannerRollout.phuketBookingCheckoutEnabledOverride = true;
    var saveCalls = 0;
    var prepareCalls = 0;
    var requestPosts = 0;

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
        if (path == '/v1/planner/personalize' || path == '/v1/planner/generate') {
          return _json(_plannerPlan());
        }
        if (path.contains('/v1/planner/previews/') && path.endsWith('/save')) {
          saveCalls += 1;
          return _json(_savedDraftView(planVersion: 1, totalMinor: 120_000));
        }
        if (path == '/v1/planner/checkout/prepare' && request.method == 'POST') {
          prepareCalls += 1;
          return _json({
            'offerToken': 'offer-token',
            'offerFingerprint': 'fp',
            'expiresAt': '2026-12-06T00:00:00.000Z',
            'draftId': _draftId,
            'planVersion': 1,
            'requiresAcceptance': false,
            'payment': {
              'mode': 'deposit',
              'currency': 'EGP',
              'totalMinor': 120_000,
              'dueNowMinor': 60_000,
              'balanceMinor': 60_000,
              'balanceDueDate': '2026-07-10',
              'mockPayment': true,
              'syntheticPricing': true,
            },
          });
        }
        if (path == '/v1/trips/requests' && request.method == 'POST') {
          requestPosts += 1;
          return _json({'detail': 'retired'}, status: 410);
        }
        if (path == '/v1/trips/requests' && request.method == 'GET') {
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
          answers: const TripAnswers(
            destination: TripDestinationChoice.thailand,
            originatingAreaSlug: 'phuket',
            routeIntent: TripRouteIntent.stayOne,
            budgetEgp: 120000,
            nights: 2,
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

    expect(find.byKey(const Key('trip-preview')), findsOneWidget);
    expect(find.byKey(const Key('trip-preview-request')), findsNothing);

    final save = find.byKey(const Key('trip-preview-save'));
    await tester.ensureVisible(save);
    await tester.tap(save);
    await tester.pumpAndSettle();
    expect(saveCalls, 1);

    await tester.tap(find.text('Details'));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('trip-preview-proceed-payment')), findsOneWidget);
    expect(find.byKey(const Key('trip-preview-request')), findsNothing);
    expect(find.textContaining('Submit trip request'), findsNothing);

    await tester.ensureVisible(find.byKey(const Key('trip-preview-proceed-payment')));
    await tester.tap(find.byKey(const Key('trip-preview-proceed-payment')));
    await tester.pumpAndSettle();
    expect(prepareCalls, 1);
    expect(requestPosts, 0);
    expect(find.byKey(const Key('phuket-checkout-pay')), findsOneWidget);

    auth.dispose();
  });

  testWidgets('checkout flag off offers save for later without request fallback',
      (tester) async {
    PlannerRollout.phuketPlannerEnabledOverride = true;
    PlannerRollout.phuketPersonalizationEnabledOverride = true;
    PlannerRollout.phuketBookingCheckoutEnabledOverride = false;
    var requestPosts = 0;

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
        if (path == '/v1/planner/personalize' || path == '/v1/planner/generate') {
          return _json(_plannerPlan());
        }
        if (path.contains('/v1/planner/previews/') && path.endsWith('/save')) {
          return _json(_savedDraftView(planVersion: 1, totalMinor: 120_000));
        }
        if (path == '/v1/trips/requests' && request.method == 'POST') {
          requestPosts += 1;
          return _json({'detail': 'retired'}, status: 410);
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
          answers: const TripAnswers(
            destination: TripDestinationChoice.thailand,
            originatingAreaSlug: 'phuket',
            routeIntent: TripRouteIntent.stayOne,
            budgetEgp: 120000,
            nights: 2,
            adultCount: 2,
            travelerCount: 2,
            interests: {TripInterest.nature},
          ),
          apiClient: client,
          auth: auth,
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const Key('trip-preview-save')));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Details'));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('trip-preview-request')), findsNothing);
    expect(find.byKey(const Key('trip-preview-proceed-payment')), findsNothing);
    expect(find.byKey(const Key('trip-preview-checkout-unavailable')), findsOneWidget);
    expect(requestPosts, 0);

    auth.dispose();
  });
}
