import 'dart:convert';
import 'dart:io';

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

http.Response _json(Object body, {int status = 200}) => http.Response(
      jsonEncode(body),
      status,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

Map<String, dynamic> _loadFixture(String name) {
  final file = File('test/fixtures/$name');
  return jsonDecode(file.readAsStringSync()) as Map<String, dynamic>;
}

TripAnswers get _juneAnswers => TripAnswers(
      destination: TripDestinationChoice.thailand,
      originatingAreaSlug: 'phuket',
      budgetEgp: 200000,
      nights: 6,
      adultCount: 2,
      travelerCount: 2,
      budgetCategories: {
        TripBudgetCategory.stays,
        TripBudgetCategory.activities,
        TripBudgetCategory.flights,
        TripBudgetCategory.localTransport,
      },
      departureCity: 'Cairo',
      dateMode: TripDateMode.exactDates,
      exactStartDate: DateTime(2027, 6, 1),
      exactEndDate: DateTime(2027, 6, 7),
    );

void main() {
  tearDown(PlannerRollout.resetOverrides);

  test(
    'generated Dart client keeps June live estimate line items from backend shape',
    () {
      final raw = _loadFixture('phuket_june_live_generate_plan.json');
      final plan = PlannerGenerateResponse.fromJson(raw);
      final estimate = plan.estimate;
      expect(estimate, isNotNull);
      final lines = estimate!['lineItems'];
      expect(lines, isA<List>());
      expect((lines as List).length, 6);
      final totals = estimate['totals'] as Map;
      expect(totals['groupTotalMinor'], 10771130);
      var sum = 0;
      for (final rawLine in lines) {
        final line = Map<String, dynamic>.from(rawLine as Map);
        expect(line['currency'], 'EGP');
        expect(line['label'], isNotEmpty);
        expect(line['totalMinor'], isA<num>());
        sum += (line['totalMinor'] as num).toInt();
      }
      expect(sum, 10771130);
    },
  );

  test(
    'generated Dart client merges hydrated draft line items when content omits them',
    () async {
      final draftResponse = _loadFixture('phuket_june_draft_get_response.json');
      final contentSummary =
          (draftResponse['content'] as Map)['estimateSummary'] as Map;
      expect(contentSummary.containsKey('lineItems'), isFalse);

      final client = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: MockClient((request) async {
          expect(request.url.path, contains('/v1/planner/drafts/'));
          return _json(draftResponse);
        }),
      );

      final view = await client.getPlannerDraft(
        accessToken: 'token',
        id: '856037ef-743d-4497-9897-fe6107ca9d45',
      );
      final summary =
          Map<String, dynamic>.from(view.content['estimateSummary'] as Map);
      final lines = summary['lineItems'] as List;
      expect(lines.length, 6);
      expect(summary['groupTotalMinor'], 10771130);
      expect(
        lines.map((e) => (e as Map)['key']).toList(),
        containsAll([
          'live-hotel-ae349a0d-78f4-4cf3-9064-e8df67a09903',
          'live-flight-Air Arabia',
          'live-transfer-airport_to_hotel',
          'live-transfer-hotel_to_airport',
        ]),
      );
    },
  );

  testWidgets(
    'June preview shows the trip total and excludes staff-only prices',
    (tester) async {
      PlannerRollout.phuketPlannerEnabledOverride = true;
      PlannerRollout.phuketLiveItineraryEnabledOverride = true;
      PlannerRollout.phuketBookingCheckoutEnabledOverride = true;
      PlannerRollout.phuketPersonalizationEnabledOverride = false;

      final plan = _loadFixture('phuket_june_live_generate_plan.json');
      final client = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: MockClient((request) async {
          final path = request.url.path;
          if (path == '/v1/customer/profile/bootstrap') {
            return _json({
              'userId': '55555555-5555-5555-5555-555555555555',
              'accountStatus': 'active',
              'preferredLocale': 'en',
              'preferredCurrency': 'EGP',
              'accountCreated': false,
              'profileCreated': false,
            });
          }
          if (path == '/v1/planner/generate') {
            return _json(plan);
          }
          return _json({'error': 'unexpected ${request.method} $path'},
              status: 500);
        }),
      );
      final auth = FakeTravelerAuth(
        initial: TravelerSession(
          accessToken: 'token',
          userId: '55555555-5555-5555-5555-555555555555',
          email: 'demo.customer@helm.local',
        ),
      );

      await tester.pumpWidget(
        MaterialApp(
          home: PhuketTripPreview(
            answers: _juneAnswers,
            apiClient: client,
            auth: auth,
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('trip-preview')), findsOneWidget);
      expect(find.text('EGP 107,711.30'), findsWidgets);

      await tester.tap(find.text('View budget'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('trip-preview-all-in-itemized')),
          findsOneWidget);
      expect(find.textContaining('Activity prices'), findsOneWidget);
      expect(
        find.textContaining('Live hotel · Syama Mansion Patong'),
        findsNothing,
      );
      expect(find.textContaining('EGP 18,716.21'), findsNothing);
      expect(find.textContaining('Live flight · Air Arabia'), findsNothing);
      expect(find.textContaining('EGP 70,657.73'), findsNothing);
      expect(
          find.textContaining('Pilot outbound airport transfer'), findsNothing);
      expect(find.textContaining('EGP 1,428.88'), findsNothing);
      expect(
          find.textContaining('Pilot return airport transfer'), findsNothing);
      expect(find.textContaining('EGP 1,190.74'), findsNothing);
      expect(find.textContaining('Phi Phi'), findsOneWidget);
      expect(find.textContaining('EGP 8,890.84'), findsOneWidget);
      expect(find.textContaining('James Bond'), findsOneWidget);
      expect(find.textContaining('EGP 6,826.90'), findsOneWidget);
    },
  );

  testWidgets(
    'reopening June draft keeps activity prices and hides staff-only prices',
    (tester) async {
      PlannerRollout.phuketPlannerEnabledOverride = true;
      PlannerRollout.phuketLiveItineraryEnabledOverride = true;
      PlannerRollout.phuketBookingCheckoutEnabledOverride = true;
      PlannerRollout.phuketPersonalizationEnabledOverride = true;

      final draftResponse = _loadFixture('phuket_june_draft_get_response.json');
      final client = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: MockClient((request) async {
          if (request.url.path.contains('/v1/planner/drafts/')) {
            return _json(draftResponse);
          }
          return _json({'error': 'unexpected'}, status: 500);
        }),
      );
      final auth = FakeTravelerAuth(
        initial: TravelerSession(
          accessToken: 'token',
          userId: '55555555-5555-5555-5555-555555555555',
          email: 'demo.customer@helm.local',
        ),
      );

      final view = await client.getPlannerDraft(
        accessToken: 'token',
        id: '856037ef-743d-4497-9897-fe6107ca9d45',
      );

      await tester.pumpWidget(
        MaterialApp(
          home: PhuketTripPreview(
            answers: _juneAnswers,
            apiClient: client,
            auth: auth,
            draftId: '856037ef-743d-4497-9897-fe6107ca9d45',
            initialView: view,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('EGP 107,711.30'), findsWidgets);
      await tester.tap(find.text('Details'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('trip-preview-all-in-itemized')),
          findsOneWidget);
      expect(find.textContaining('EGP 70,657.73'), findsNothing);
      expect(find.textContaining('EGP 18,716.21'), findsNothing);
      expect(find.textContaining('EGP 8,890.84'), findsOneWidget);
    },
  );
}
