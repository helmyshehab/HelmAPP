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
    final pricing = request['mockPricing'] as Map;
    pricing['phuketHotel'] = 'marina-phuket';
    pricing.remove('rankedActivities');
    Map<String, dynamic>? saved;
    final api = HelmApiClient(baseUrl: 'https://helm.test', httpClient: MockClient((call) async {
      final payload = jsonDecode(call.body) as Map<String, dynamic>;
      Object response;
      var status = 200;
      if (call.url.path.endsWith('/route-preview')) {
        final options = payload['mockPricing'] as Map;
        final upgrade = options['upgrade'] == true;
        final hotel = options['phuketHotel'] == 'peranakan-boutique';
        final museum = options['activityId'] == 'bangkok-museum';
        final included = options['includeActivity'] == true;
        final total = upgrade ? 9720000 : 9000000;
        response = {
          'stays': [
            for (final row in (payload['segments'] as List).whereType<Map>())
              {...row, 'checkIn': '2027-03-16', 'checkOut': '2027-03-19',
                if (hotel && row['city'] == 'phuket') ...{
                  'hotelName': 'Peranakan Boutique Hotel', 'zone': 'phuket-town',
                },
                'rooms': 1, 'roomLabel': upgrade ? 'Upgraded test room' : 'Standard test room'},
          ],
          'bookable': false,
          'packageTotal': {'totalMinor': total, 'rangeLowMinor': total,
            'rangeHighMinor': total, 'upgradeDifferenceMinor': 720000},
          'activity': {'name': museum ? 'Bangkok National Museum' : 'Emerald Pool',
            'key': museum ? 'bangkok-museum' : 'emerald-pool', 'priceMinor': 136000,
            'selected': included, 'date': '2027-03-17'},
          'activityOptions': [{'key': 'bangkok-museum', 'name': 'Bangkok National Museum',
            'date': '2027-03-17', 'priceMinor': 80000}],
          'phuketHotelOptions': [{'id': 'peranakan-boutique', 'name': 'Peranakan Boutique Hotel',
            'differenceMinor': -260000}],
          'itinerary': {'selection': {'2027-03-17': '0123456789abcdef'}, 'days': []},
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
    final swap = find.byKey(const Key('thailand-demo-hotel-peranakan-boutique'));
    await tester.scrollUntilVisible(swap, 120);
    await tester.tap(swap);
    await tester.pumpAndSettle();
    final activity = find.byKey(const Key('thailand-demo-activity'));
    await tester.scrollUntilVisible(activity, 120);
    await tester.tap(activity);
    await tester.pumpAndSettle();
    expect(tester.widget<SwitchListTile>(activity).value, false);
    final replace = find.byKey(const Key('thailand-demo-activity-bangkok-museum'));
    await tester.scrollUntilVisible(replace, 120);
    await tester.tap(replace);
    await tester.pumpAndSettle();
    expect(tester.widget<SwitchListTile>(activity).value, true);
    await tester.scrollUntilVisible(find.text('Save sample trip'), 150);
    await tester.tap(find.text('Save sample trip'));
    await tester.pumpAndSettle();
    expect(saved?['kind'], thailandExpansionDemoDraftKind);
    expect(saved?['request']['mockPricing']['upgrade'], true);
    expect(saved?['request']['mockPricing']['phuketHotel'], 'peranakan-boutique');
    expect(saved?['request']['mockPricing']['activityId'], 'bangkok-museum');
    expect(saved?['request']['itinerary']['selection']['2027-03-17'], '0123456789abcdef');
    expect(find.text('Pay deposit'), findsNothing);
  });
  testWidgets('gate edits and booked activity edits update different totals', (tester) async {
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'sample-user', accessToken: 'test-token'),
    );
    addTearDown(auth.dispose);
    final answers = TripAnswers(destination: TripDestinationChoice.thailand,
      selectedAreaSlugs: ['bangkok', 'krabi', 'phuket'], adultCount: 2);
    final inputs = <Map<String, dynamic>>[];
    final api = HelmApiClient(baseUrl: 'https://helm.test', httpClient: MockClient((call) async {
      final input = jsonDecode(call.body) as Map<String, dynamic>;
      inputs.add(input);
      final gate = (input['itinerary'] as Map)['gateAttractionIds'] as List?;
      final books = (input['mockPricing'] as Map)['selectedActivityIds'] as List?;
      final gateSelected = gate?.contains('golden-mount-wat-saket') ?? true;
      final tourSelected = books?.contains('phuket-phi-phi') ?? true;
      final total = tourSelected ? 12064000 : 11168000;
      return http.Response(jsonEncode({
        'rankedActivities': true, 'multiCityActivities': true, 'hasTopTierActivity': tourSelected,
        'stays': [
          for (final row in (input['segments'] as List).whereType<Map>())
            {...row, 'checkIn': '2027-03-16', 'checkOut': '2027-03-19',
              'rooms': 1, 'roomLabel': 'Standard test room'},
        ],
        'packageTotal': {'totalMinor': total, 'rangeLowMinor': total, 'rangeHighMinor': total, 'withinBudget': true},
        'activities': [if (tourSelected) {'key': 'phuket-phi-phi'}],
        'activityOptions': [{
          'key': 'phuket-phi-phi', 'name': 'Phi Phi', 'city': 'phuket', 'tier': 'top_tier',
          'selected': tourSelected, 'priceMinor': 896000, 'extraBudgetMinor': 0, 'date': '2027-03-24',
        }],
        'itinerary': {
          'selection': <String, String>{}, 'days': [],
          'gateAttractions': [{
            'id': 'golden-mount-wat-saket', 'name': 'Golden Mount',
            'groupMinor': 20000, 'selected': gateSelected, 'date': '2027-03-17',
          }],
          'estimatedSpendingAbroad': {
            'totalLowMinor': gateSelected ? 1025000 : 1005000,
            'totalHighMinor': gateSelected ? 2295000 : 2275000, 'lines': [],
          },
        },
      }), 200, headers: {'content-type': 'application/json'});
    }));
    await tester.pumpWidget(MaterialApp(home: ThailandExpansionDemoScreen(
      apiClient: api, auth: auth,
      request: thailandDemoRequest(answers, thailandDemoCities(answers), DateTime(2027, 3, 16), 9),
    )));
    await tester.pumpAndSettle();
    final gate = find.byKey(const Key('thailand-gate-golden-mount-wat-saket'));
    await tester.scrollUntilVisible(gate, 140);
    await tester.tap(gate);
    await tester.pumpAndSettle();
    expect(inputs.last['itinerary']['gateAttractionIds'], isEmpty);
    expect(inputs.last['mockPricing']['selectedActivityIds'], isNull);
    final abroad = find.byKey(const Key('thailand-abroad-total'));
    await tester.scrollUntilVisible(abroad, -100);
    expect(tester.widget<Text>(abroad).data, contains('THB 10,050'));
    final tour = find.byKey(const Key('thailand-demo-city-activity-phuket-phi-phi'));
    await tester.scrollUntilVisible(tour, -120);
    await tester.tap(tour);
    await tester.pumpAndSettle();
    expect(inputs.last['mockPricing']['selectedActivityIds'], isEmpty);
    expect(inputs.last['itinerary']['gateAttractionIds'], isEmpty);
    final total = find.byKey(const Key('thailand-demo-total'));
    await tester.scrollUntilVisible(total, -140);
    expect(tester.widget<Text>(total).data, contains('EGP 111,680'));
  });
}
