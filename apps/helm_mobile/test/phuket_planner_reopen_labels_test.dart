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

Map<String, dynamic> _savedDraftView() => {
      'draft': {
        'id': _draftId,
        'planVersion': 1,
        'plannerSource': 'phuket_personalized',
      },
      'planVersion': 1,
      'refreshNeeded': false,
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
        return _json({'error': 'unexpected ${request.method} $path'}, status: 500);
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
