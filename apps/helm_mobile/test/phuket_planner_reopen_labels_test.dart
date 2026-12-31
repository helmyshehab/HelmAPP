import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/phuket_trip_preview.dart';
import 'package:helm_mobile/build/trip_gen/planner_rollout.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const _userId = 'user-reopen-labels';
const _draftId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

http.Response _json(Object body, {int status = 200}) => http.Response(
      jsonEncode(body),
      status,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

Map<String, dynamic> _savedDraftView({bool refreshNeeded = false}) => {
      'draft': {
        'id': _draftId,
        'planVersion': 1,
        'plannerSource': 'phuket_personalized',
      },
      'planVersion': 1,
      'refreshNeeded': refreshNeeded,
      'content': {
        'kind': 'phuket_planner_v1',
        'mode': 'deterministic_fallback',
        'selectedCheckIn': '2027-01-10',
        'selectedCheckOut': '2027-01-16',
        'nights': 6,
        'schedule': [
          {
            'dayNumber': 1,
            'role': 'accommodation',
            'areaSlug': 'sukhumvit',
            'startLocal': '15:00',
            'endLocal': '16:00',
            'durationMinutes': 60,
            'label': 'Check-in · Sukhumvit Planner Stay',
          },
          {
            'dayNumber': 4,
            'role': 'accommodation',
            'areaSlug': 'patong',
            'startLocal': '15:00',
            'endLocal': '16:00',
            'durationMinutes': 60,
            'label': 'Check-in · Patong Planner Stay',
          },
        ],
        'selected': {
          'destinationId': '11111111-1111-4111-8111-111111111111',
          'placeId': '22222222-2222-4222-8222-222222222222',
          'accommodationUnitId': '33333333-3333-4333-8333-333333333333',
          'experiences': const [],
        },
        'estimateSummary': {
          'currency': 'EGP',
          'groupTotalMinor': 8340000,
          'groupSubtotalMinor': 8340000,
          'isComplete': true,
          'hardBudgetEligible': true,
          'missingCodes': const [],
          'lineItems': [
            {
              'label': 'MOCK CAI → BKK outbound (open-jaw test data)',
              'amountMinor': 1240000,
              'currency': 'EGP',
            },
          ],
          'syntheticPricing': true,
        },
        'limitations': const [],
        'plannerVersions': const {'templateVersion': 'thailand-combo.v1'},
        'answers': {
          'destination': 'phuket',
          'adults': 2,
          'departureAirportCode': 'CAI',
          'budgetInclusions': ['flights', 'stays', 'transfers'],
          'childrenAges': const <int>[],
          'interests': ['culture', 'food'],
          'pace': 'balanced',
          'budgetKind': 'target',
          'budgetAmountMinor': 12000000,
        },
      },
      'itinerary': const [],
    };

void main() {
  tearDown(PlannerRollout.resetOverrides);

  testWidgets('reopened combo refreshes Cairo and reaches mock checkout',
      (tester) async {
    PlannerRollout.phuketPlannerEnabledOverride = true;
    PlannerRollout.phuketPersonalizationEnabledOverride = true;
    PlannerRollout.phuketAllInBudgetEnabledOverride = true;
    PlannerRollout.phuketBookingCheckoutEnabledOverride = true;
    final view = _savedDraftView(refreshNeeded: true);
    final saved = view['content'] as Map<String, dynamic>;
    saved['selectedCheckIn'] = '2027-04-10';
    saved['selectedCheckOut'] = '2027-04-16';
    final previewToken = 'p' * 48;
    Map<String, dynamic>? refreshRequest;
    Map<String, dynamic>? checkoutRequest;
    final client = HelmApiClient(
      baseUrl: 'https://api.test',
      httpClient: MockClient((request) async {
        final path = request.url.path;
        if (path.endsWith('/planner/drafts/$_draftId')) return _json(view);
        if (path.endsWith('/customer/profile/bootstrap')) {
          return _json({
            'userId': _userId,
            'accountStatus': 'active',
            'preferredLocale': 'en',
            'preferredCurrency': 'EGP',
            'accountCreated': false,
            'profileCreated': false,
          });
        }
        if (path.endsWith('/planner/personalize')) {
          refreshRequest = jsonDecode(request.body) as Map<String, dynamic>;
          return _json({
            'mode': 'deterministic_fallback',
            'previewToken': previewToken,
            'outcome': 'validated_complete',
            'destinationScope': 'bangkok',
            'selectedCheckIn': saved['selectedCheckIn'],
            'selectedCheckOut': saved['selectedCheckOut'],
            'datesEvaluated': [saved['selectedCheckIn']],
            'nights': 6,
            'schedule': saved['schedule'],
            'selected': saved['selected'],
            'limitations': const [],
            'blockingConstraints': const [],
            'versions': saved['plannerVersions'],
          });
        }
        if (path.endsWith('/planner/checkout/prepare')) {
          checkoutRequest = jsonDecode(request.body) as Map<String, dynamic>;
          return _json({
            'offerToken': 'mock-offer',
            'offerFingerprint': 'mock-fingerprint',
            'draftId': _draftId,
            'planVersion': 2,
            'requiresAcceptance': false,
            'selectedCheckIn': saved['selectedCheckIn'],
            'payment': {
              'mode': 'deposit',
              'currency': 'EGP',
              'totalMinor': 8340000,
              'dueNowMinor': 4170000,
              'balanceMinor': 4170000,
              'mockPayment': true,
            },
          });
        }
        return _json({'error': 'unexpected request to $path'}, status: 500);
      }),
    );

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: _userId, accessToken: 'token'),
    );
    addTearDown(auth.dispose);
    await tester.pumpWidget(MaterialApp(
      home: PhuketTripPreview(
        answers: const TripAnswers(destination: TripDestinationChoice.thailand),
        apiClient: client,
        auth: auth,
        draftId: _draftId,
      ),
    ));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Details'));
    await tester.pumpAndSettle();
    final review = find.byKey(const Key('trip-preview-refresh-accept'));
    await tester.scrollUntilVisible(review, 300);
    await tester.tap(review);
    await tester.pumpAndSettle();

    expect(refreshRequest, containsPair('departureAirportCode', 'CAI'));
    expect(refreshRequest, containsPair('checkIn', '2027-04-10'));
    expect(refreshRequest, containsPair('checkOut', '2027-04-16'));
    expect(refreshRequest, containsPair('adults', 2));
    expect(refreshRequest?['segments'], [
      {'destination': 'bangkok', 'nights': 3, 'stayAreaSlug': 'sukhumvit'},
      {'destination': 'phuket', 'nights': 3, 'stayAreaSlug': 'patong'},
    ]);

    await tester.scrollUntilVisible(review, 300);
    await tester.tap(review);
    await tester.pumpAndSettle();
    final checkout = find.byKey(const Key('trip-preview-proceed-payment'));
    await tester.scrollUntilVisible(checkout, 250);
    await tester.tap(checkout);
    await tester.pumpAndSettle();

    expect(checkoutRequest, containsPair('previewToken', previewToken));
    expect(find.byKey(const Key('phuket-checkout-pay')), findsOneWidget);
    expect(
        find.textContaining('Mock payment — no real charge.'), findsOneWidget);
  });

  testWidgets(
      'reopening a Bangkok–Phuket draft restores travelers and city day labels',
      (tester) async {
    PlannerRollout.phuketPlannerEnabledOverride = true;
    PlannerRollout.phuketPersonalizationEnabledOverride = true;
    PlannerRollout.phuketBookingCheckoutEnabledOverride = true;

    final client = HelmApiClient(
      baseUrl: 'https://api.test',
      httpClient: MockClient((request) async {
        final path = request.url.path;
        if (path.endsWith('/planner/drafts/$_draftId')) {
          return _json(_savedDraftView());
        }
        return _json({'error': 'unexpected ${request.method} $path'},
            status: 500);
      }),
    );

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: _userId, accessToken: 'token'),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: PhuketTripPreview(
          // Empty defaults match Build → Your journeys before draft hydrate.
          answers: const TripAnswers(
            destination: TripDestinationChoice.thailand,
          ),
          apiClient: client,
          auth: auth,
          draftId: _draftId,
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.textContaining('2 travelers'), findsWidgets);
    expect(find.textContaining('Culture, Food'), findsWidgets);
    expect(find.textContaining('Balanced'), findsWidgets);
    expect(find.textContaining('Bangkok → Phuket'), findsWidgets);
    expect(find.textContaining('Day 1 in Bangkok'), findsOneWidget);
    expect(find.textContaining('Day 4 in Phuket'), findsOneWidget);
    expect(find.textContaining('0 travelers'), findsNothing);
  });
}
