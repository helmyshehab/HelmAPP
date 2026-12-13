import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/thailand_expansion_demo_screen.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/planner_rollout.dart';
import 'package:helm_mobile/build/trip_gen/route_intent.dart';
import 'package:helm_mobile/build/trip_gen/route_intent_screen.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  test('six and seven nights preserve both city selections', () {
    for (final pair in [
      ['bangkok', 'krabi'], ['krabi', 'phuket'],
    ]) {
      final answers = TripAnswers(destination: TripDestinationChoice.thailand,
          selectedAreaSlugs: pair, adultCount: 2);
      for (final nights in [6, 7]) {
        final request = thailandDemoRequest(
          answers, thailandDemoCities(answers), DateTime(2027, 3, 16), nights,
        );
        final segments = request['segments'] as List<Map<String, dynamic>>;
        expect(segments.map((s) => s['city']), pair);
        expect(segments.map((s) => s['nights']), nights == 6 ? [3, 3] : [4, 3]);
      }
    }
  });

  testWidgets('the enabled route picker offers and returns all three cities', (tester) async {
    TripAnswers? picked;
    await tester.pumpWidget(MaterialApp(home: Builder(builder: (context) {
      return Scaffold(body: TextButton(
        onPressed: () async {
          picked = await Navigator.of(context).push<TripAnswers>(MaterialPageRoute(
            builder: (_) => const RouteIntentScreen(
              initialAnswers: TripAnswers(
                destination: TripDestinationChoice.thailand,
                originatingAreaSlug: 'bangkok', routeIntent: TripRouteIntent.helpMeChoose,
              ),
              groupLabel: 'Thailand',
              eligibleAreaSlugs: ['bangkok', 'krabi', 'phuket'],
            ),
          ));
        }, child: const Text('Choose route'),
      ));
    })));
    await tester.tap(find.text('Choose route'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();
    expect(picked?.selectedAreaSlugs, ['bangkok', 'krabi', 'phuket']);
  }, skip: !PlannerRollout.isThailandExpansionDemoEnabled);

  testWidgets('customizes three cities, changes the total and saves the draft', (tester) async {
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'sample-user', accessToken: 'test-token'),
    );
    addTearDown(auth.dispose);
    final answers = TripAnswers(destination: TripDestinationChoice.thailand,
        selectedAreaSlugs: ['bangkok', 'krabi', 'phuket'], adultCount: 2);
    final request = thailandDemoRequest(
      answers, thailandDemoCities(answers), DateTime(2027, 3, 16), 9,
    );
    Map<String, dynamic>? saved;
    final api = HelmApiClient(baseUrl: 'https://helm.test', httpClient: MockClient((call) async {
      final payload = jsonDecode(call.body) as Map<String, dynamic>;
      Object response;
      var status = 200;
      if (call.url.path.endsWith('/route-preview')) {
        final options = payload['mockPricing'] as Map;
        final upgrade = options['upgrade'] == true;
        final total = upgrade ? 9720000 : 9000000;
        response = {
          'stays': [
            for (final row in (payload['segments'] as List).whereType<Map>())
              {...row, 'checkIn': '2027-03-16', 'checkOut': '2027-03-19',
                'rooms': 1, 'roomLabel': upgrade ? 'Upgraded test room' : 'Standard test room'},
          ],
          'bookable': false,
          'packageTotal': {'totalMinor': total, 'rangeLowMinor': total,
            'rangeHighMinor': total, 'upgradeDifferenceMinor': 720000},
          'activity': {'name': 'Emerald Pool', 'priceMinor': 136000, 'selected': true},
          'legs': [{'from': 'krabi', 'to': 'phuket', 'mode': 'ferry_or_speedboat', 'date': '2027-03-22'}],
        };
      } else {
        expect(call.url.path, '/v1/trips/drafts');
        saved = payload['constraints'] as Map<String, dynamic>;
        status = 201;
        response = {'id': 'sample-draft', 'title': 'Thailand sample trip',
          'constraints': saved, 'status': 'draft',
          'createdAt': '2026-12-13T10:00:00Z', 'updatedAt': '2026-12-13T10:00:00Z'};
      }
      return http.Response(jsonEncode(response), status,
        headers: {'content-type': 'application/json'});
    }));
    await tester.pumpWidget(MaterialApp(home: ThailandExpansionDemoScreen(
      apiClient: api, auth: auth, request: request,
    )));
    await tester.pumpAndSettle();
    expect(find.textContaining('EGP 90,000'), findsWidgets);
    final upgrade = find.byKey(const Key('thailand-demo-upgrade'));
    await tester.scrollUntilVisible(upgrade, 220);
    await tester.tap(upgrade);
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('Save sample trip'), 150);
    await tester.tap(find.text('Save sample trip'));
    await tester.pumpAndSettle();
    expect(saved?['kind'], thailandExpansionDemoDraftKind);
    expect(saved?['request']['mockPricing']['upgrade'], true);
    expect(find.text('Pay deposit'), findsNothing);
  });
}
