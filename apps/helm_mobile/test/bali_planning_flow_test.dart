import 'dart:convert';

import 'support/preview_section.dart';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/route_intent.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_questionnaire_screen.dart';
import 'package:helm_mobile/geo/geo_city_fixtures.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'trip_questionnaire_helpers.dart';

http.Response _jsonOk(Object body) => http.Response(
      jsonEncode(body),
      200,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

HelmApiClient _client(MockClient mock) =>
    HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

TripAnswers _sixNightBali({
  TripRouteIntent intent = TripRouteIntent.chooseAreas,
  List<String> areas = const ['ubud', 'uluwatu'],
  String originating = 'ubud',
}) {
  return TripAnswers(
    budgetEgp: 120000,
    budgetKind: TripBudgetKind.target,
    budgetCategories: const {
      TripBudgetCategory.flights,
      TripBudgetCategory.stays,
      TripBudgetCategory.activities,
    },
    destination: TripDestinationChoice.ubud,
    travelerCount: 2,
    adultCount: 2,
    interests: const {TripInterest.culture, TripInterest.nature},
    pace: TripPace.balanced,
    nights: 6,
    departureCity: 'Cairo',
    departureCityId: seedCairoCityId,
    nothingSpecific: true,
    destinationGroupId: 'bali',
    originatingAreaSlug: originating,
    routeIntent: intent,
    selectedAreaSlugs: areas,
  );
}

void main() {
  testWidgets(
      'chooseAreas Ubud+Uluwatu opens Trip Preview directly with 3+3 stays',
      (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(390, 844);
    addTearDown(tester.view.reset);

    final auth = FakeTravelerAuth()
      ..setSession(
        const TravelerSession(
          userId: 'traveler',
          accessToken: 'token',
          email: 'traveler@example.com',
        ),
      );
    addTearDown(auth.dispose);

    final mock = MockClient((request) async {
      if (request.url.path.contains('/catalog/places')) {
        return _jsonOk({
          'items': [
            {
              'id': 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
              'slug': 'ubud-village-hotel',
              'nameEn': 'Ubud Village Hotel',
              'category': 'accommodation',
              'status': 'published',
            },
            {
              'id': 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
              'slug': 'uluwatu-alila-villas',
              'nameEn': 'Alila Villas Uluwatu',
              'category': 'accommodation',
              'status': 'published',
            },
            {
              'id': 'cccccccc-cccc-cccc-cccc-cccccccccccc',
              'slug': 'canggu-echo-beach',
              'nameEn': 'Echo Beach',
              'category': 'attraction',
              'status': 'published',
            },
          ],
          'total': 3,
          'limit': 100,
          'offset': 0,
        });
      }
      if (request.url.path.contains('/geo/cities')) {
        return _jsonOk({
          'items': [
            {
              'id': seedCairoCityId,
              'name': 'Cairo',
              'countryCode': 'EG',
              'isActive': true,
            },
          ],
          'total': 1,
          'limit': 20,
          'offset': 0,
        });
      }
      return _jsonOk({'items': <Object>[], 'total': 0, 'limit': 20, 'offset': 0});
    });

    await tester.pumpWidget(
      MaterialApp(
        theme: HelmTheme.light(),
        home: TripQuestionnaireScreen(
          auth: auth,
          apiClient: _client(mock),
          initialAnswers: _sixNightBali(),
          initialStep: 5,
          onAnswersChanged: (_) {},
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('suggested-route-screen')), findsNothing);
    await submitTripQuestionnaireToPreview(tester);

    expect(find.byKey(const Key('trip-preview')), findsOneWidget);
    expect(find.byKey(const Key('suggested-route-screen')), findsNothing);
    await showPreviewSection(tester, 'Stays');
    expect(find.byKey(const Key('trip-overnight-stop-seg-ubud')), findsOneWidget);
    expect(
      find.byKey(const Key('trip-overnight-stop-seg-uluwatu')),
      findsOneWidget,
    );
    expect(find.textContaining('3 night'), findsWidgets);
    expect(find.byKey(const Key('trip-preview-move-day')), findsOneWidget);
    expect(find.byKey(const Key('trip-demo-checkout')), findsOneWidget);
    expect(
      find.byKey(const Key('trip-preview-multistop-checkout-unavailable')),
      findsNothing,
    );
  });

  testWidgets('Create my journey shows Bali area picker after destination',
      (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(390, 844);
    addTearDown(tester.view.reset);

    final auth = FakeTravelerAuth()
      ..setSession(
        const TravelerSession(
          userId: 'traveler',
          accessToken: 'token',
          email: 'traveler@example.com',
        ),
      );
    addTearDown(auth.dispose);

    final mock = MockClient((request) async {
      if (request.url.path == '/v1/destinations') {
        return _jsonOk({
          'items': [
            {
              'id': '11111111-1111-1111-1111-111111111111',
              'slug': 'ubud',
              'nameEn': 'Ubud',
              'countryCode': 'ID',
              'status': 'published',
            },
          ],
          'total': 1,
          'limit': 20,
          'offset': 0,
        });
      }
      return _jsonOk({'items': <Object>[], 'total': 0, 'limit': 20, 'offset': 0});
    });

    await tester.pumpWidget(
      MaterialApp(
        theme: HelmTheme.light(),
        home: TripQuestionnaireScreen(
          auth: auth,
          apiClient: _client(mock),
          initialAnswers: const TripAnswers(),
          onAnswersChanged: (_) {},
        ),
      ),
    );
    await tester.pumpAndSettle();

    final ubudTile = find.byKey(const Key('trip-destination-ubud'));
    if (ubudTile.evaluate().isEmpty) {
      // Featured tile key may be slug-based differently; tap visible Ubud.
      await tester.tap(find.text('Ubud').first);
    } else {
      await tester.tap(ubudTile);
    }
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('route-intent-screen')), findsOneWidget);
    expect(find.textContaining('Where in Bali'), findsOneWidget);
  });
}
