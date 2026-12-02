import 'dart:convert';

import 'geo_cities_fixture.dart';
import 'published_ubud_fixture.dart';
import 'support/preview_section.dart';
import 'trip_questionnaire_helpers.dart';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/departure_city_picker.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/geo/geo_city_fixtures.dart';
import 'package:helm_mobile/tabs/build_tab.dart';
import 'package:helm_mobile/theme/helm_wordmark.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

http.Response _json(Object body, {int status = 200}) => http.Response(
      jsonEncode(body),
      status,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

void main() {
  testWidgets('questionnaire to preview preserves answers on edit',
      (tester) async {
    final mock = MockClient((request) async {
      final geo = maybeGeoFixtureResponse(request);
      if (geo != null) return geo;
      if (request.url.path == '/v1/catalog/places') {
        return publishedUbudFixture();
      }
      if (request.url.path.endsWith('/bootstrap')) {
        return _json({
          'userId': 'user-a',
          'accountStatus': 'active',
          'preferredLocale': 'en',
          'preferredCurrency': 'USD',
          'accountCreated': false,
          'profileCreated': false,
        });
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        return _json({'items': <Map<String, dynamic>>[]});
      }
      return http.Response('unexpected ${request.method} ${request.url}', 500);
    });

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: BuildTab(auth: auth, apiClient: client),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('build-my-trip')), findsOneWidget);
    await tester.tap(find.byKey(const Key('build-my-trip')));
    await tester.pumpAndSettle();

    await fillTripQuestionnaire(
      tester,
      budget: '80000',
      adults: '2',
      nights: '3',
      interestKey: 'trip-interest-adventure',
    );
    await submitTripQuestionnaireToPreview(tester);

    expect(find.byKey(const Key('trip-preview')), findsOneWidget);
    expect(find.byKey(const Key('trip-preview-destination')), findsOneWidget);
    expect(find.text('Ubud'), findsWidgets);
    expect(find.byKey(const Key('trip-preview-day-1')), findsOneWidget);
    expect(find.byKey(const Key('trip-preview-day-3')), findsOneWidget);
    expect(find.byKey(const Key('trip-preview-day-4')), findsNothing);

    await showPreviewSection(tester, 'Details');
    await tester.scrollUntilVisible(
      find.byKey(const Key('trip-preview-edit')),
      300,
      scrollable: find
          .descendant(
            of: find.byKey(const Key('trip-preview')),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    await tester.tap(find.byKey(const Key('trip-preview-edit')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('trip-questionnaire')), findsOneWidget);
    expect(find.byType(HelmWordmark), findsWidgets);
    expect(
      find.byKey(const Key('trip-questionnaire-progress')),
      findsOneWidget,
    );
    expect(
      find.byKey(const Key('trip-questionnaire-step-label')),
      findsOneWidget,
    );
    // Edit opens on step 1; navigate to budget to assert preserved amount.
    await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
    await tester.pumpAndSettle();

    expect(
      tester
          .widget<TextField>(find.byKey(const Key('trip-budget')))
          .controller
          ?.text,
      '80,000',
    );

    // Inline validation when fields cleared.
    await tester.enterText(find.byKey(const Key('trip-budget')), '');
    await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
    await tester.pumpAndSettle();
    expect(find.text('Enter a total trip budget in EGP.'), findsOneWidget);
    expect(find.byKey(const Key('trip-preview')), findsNothing);

    auth.dispose();
  });

  testWidgets('pace and interests change the generated itinerary',
      (tester) async {
    final mock = MockClient((request) async {
      final geo = maybeGeoFixtureResponse(request);
      if (geo != null) return geo;
      if (request.url.path == '/v1/catalog/places') {
        return publishedUbudFixture();
      }
      if (request.url.path.endsWith('/bootstrap')) {
        return _json({
          'userId': 'user-a',
          'accountStatus': 'active',
          'preferredLocale': 'en',
          'preferredCurrency': 'USD',
          'accountCreated': false,
          'profileCreated': false,
        });
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        return _json({'items': <Map<String, dynamic>>[]});
      }
      return http.Response('unexpected', 500);
    });

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: BuildTab(auth: auth, apiClient: client),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('build-my-trip')));
    await tester.pumpAndSettle();

    await fillTripQuestionnaire(
      tester,
      nights: '2',
      interestKey: 'trip-interest-adventure',
      paceKey: 'trip-pace-packed',
    );
    await submitTripQuestionnaireToPreview(tester);

    expect(find.textContaining('Adventure'), findsWidgets);
    expect(find.textContaining('Packed'), findsWidgets);
    expect(find.textContaining('Mount Batur'), findsWidgets);

    auth.dispose();
  });

  testWidgets('firm budget conflict explains the issue and allows revise',
      (tester) async {
    final mock = MockClient((request) async {
      final geo = maybeGeoFixtureResponse(request);
      if (geo != null) return geo;
      if (request.url.path == '/v1/catalog/places') {
        return publishedUbudFixture();
      }
      if (request.url.path.endsWith('/bootstrap')) {
        return _json({
          'userId': 'user-a',
          'accountStatus': 'active',
          'preferredLocale': 'en',
          'preferredCurrency': 'USD',
          'accountCreated': false,
          'profileCreated': false,
        });
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        return _json({'items': <Map<String, dynamic>>[]});
      }
      return http.Response('unexpected', 500);
    });

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: BuildTab(auth: auth, apiClient: client),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('build-my-trip')));
    await tester.pumpAndSettle();

    await fillTripQuestionnaire(
      tester,
      budget: '10000',
      nights: '3',
      firmBudget: true,
    );
    await submitTripQuestionnaireToPreview(tester);

    expect(find.byKey(const Key('trip-preview-conflict')), findsOneWidget);
    expect(find.textContaining('firm cap'), findsOneWidget);
    expect(find.byKey(const Key('trip-preview-edit')), findsOneWidget);

    auth.dispose();
  });

  testWidgets('unverifiable essential requirement is surfaced in preview',
      (tester) async {
    final mock = MockClient((request) async {
      final geo = maybeGeoFixtureResponse(request);
      if (geo != null) return geo;
      if (request.url.path == '/v1/catalog/places') {
        return publishedUbudFixture();
      }
      if (request.url.path.endsWith('/bootstrap')) {
        return _json({
          'userId': 'user-a',
          'accountStatus': 'active',
          'preferredLocale': 'en',
          'preferredCurrency': 'USD',
          'accountCreated': false,
          'profileCreated': false,
        });
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        return _json({'items': <Map<String, dynamic>>[]});
      }
      return http.Response('unexpected', 500);
    });

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: BuildTab(auth: auth, apiClient: client),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('build-my-trip')));
    await tester.pumpAndSettle();

    await fillTripQuestionnaire(
      tester,
      includeMeals: true,
      dietaryNeeds: 'Halal only',
      maxDriveHours: '1',
    );
    await submitTripQuestionnaireToPreview(tester);

    await showPreviewSection(tester, 'Details');
    expect(find.byKey(const Key('trip-preview-uncertainty-title')), findsOneWidget);
    expect(find.textContaining('Halal only'), findsWidgets);
    expect(find.textContaining('Maximum drive time'), findsWidgets);
    expect(find.textContaining('Meals are marked as covered'), findsWidgets);

    auth.dispose();
  });

  testWidgets('account switch clears questionnaire answers for next open',
      (tester) async {
    var listCalls = 0;
    final mock = MockClient((request) async {
      final geo = maybeGeoFixtureResponse(request);
      if (geo != null) return geo;
      if (request.url.path == '/v1/catalog/places') {
        return publishedUbudFixture();
      }
      if (request.url.path.endsWith('/bootstrap')) {
        return _json({
          'userId': 'user-a',
          'accountStatus': 'active',
          'preferredLocale': 'en',
          'preferredCurrency': 'USD',
          'accountCreated': false,
          'profileCreated': false,
        });
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        listCalls += 1;
        return _json({'items': <Map<String, dynamic>>[]});
      }
      return http.Response('unexpected', 500);
    });

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: BuildTab(auth: auth, apiClient: client),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const Key('build-my-trip')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('trip-departure-city')), findsNothing);
    await tapTripQuestionnaireNext(tester);
    await setTripQuestionnaireNights(tester, 2);
    Navigator.of(tester.element(find.byKey(const Key('trip-questionnaire'))))
        .pop();
    await tester.pumpAndSettle();

    auth.setSession(
      const TravelerSession(userId: 'user-b', accessToken: 'token-b'),
    );
    await tester.pumpAndSettle();
    expect(listCalls, greaterThanOrEqualTo(2));

    await tester.tap(find.byKey(const Key('build-my-trip')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('trip-departure-city')), findsNothing);

    auth.dispose();
  });

  testWidgets(
    'account switch while preview is open closes Build screens and resets questionnaire',
    (tester) async {
      final mock = MockClient((request) async {
        final geo = maybeGeoFixtureResponse(request);
        if (geo != null) return geo;
        if (request.url.path == '/v1/catalog/places') {
          return publishedUbudFixture();
        }
        if (request.url.path.endsWith('/bootstrap')) {
          return _json({
            'userId': 'user-a',
            'accountStatus': 'active',
            'preferredLocale': 'en',
            'preferredCurrency': 'USD',
            'accountCreated': false,
            'profileCreated': false,
          });
        }
        if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
          return _json({'items': <Map<String, dynamic>>[]});
        }
        return http.Response('unexpected', 500);
      });

      final auth = FakeTravelerAuth(
        initial:
            const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
      );
      final generationBefore = auth.authGeneration;
      final client =
          HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: BuildTab(auth: auth, apiClient: client),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('build-my-trip')));
      await tester.pumpAndSettle();
      await fillTripQuestionnaire(tester);
      await submitTripQuestionnaireToPreview(tester);

      expect(find.byKey(const Key('trip-preview')), findsOneWidget);
      expect(
        find.byKey(const Key('trip-questionnaire'), skipOffstage: false),
        findsOneWidget,
      );

      auth.setSession(
        const TravelerSession(
            userId: 'user-a', accessToken: 'token-a-refreshed'),
      );
      await tester.pumpAndSettle();
      expect(auth.authGeneration, generationBefore);
      expect(find.byKey(const Key('trip-preview')), findsOneWidget);

      auth.setSession(
        const TravelerSession(userId: 'user-b', accessToken: 'token-b'),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('trip-preview')), findsNothing);
      expect(find.byKey(const Key('trip-questionnaire')), findsNothing);
      expect(find.byKey(const Key('build-my-trip')), findsOneWidget);

      await tester.tap(find.byKey(const Key('build-my-trip')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('trip-departure-city')), findsNothing);

      auth.dispose();
    },
  );

  testWidgets(
    'auth change removes trip routes under an unrelated cover; private screens stay gone',
    (tester) async {
      final navigatorKey = GlobalKey<NavigatorState>();
      final mock = MockClient((request) async {
        final geo = maybeGeoFixtureResponse(request);
        if (geo != null) return geo;
        if (request.url.path == '/v1/catalog/places') {
          return publishedUbudFixture();
        }
        if (request.url.path.endsWith('/bootstrap')) {
          return _json({
            'userId': 'user-a',
            'accountStatus': 'active',
            'preferredLocale': 'en',
            'preferredCurrency': 'USD',
            'accountCreated': false,
            'profileCreated': false,
          });
        }
        if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
          return _json({'items': <Map<String, dynamic>>[]});
        }
        return http.Response('unexpected', 500);
      });

      final auth = FakeTravelerAuth(
        initial:
            const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
      );
      final client =
          HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

      await tester.pumpWidget(
        MaterialApp(
          navigatorKey: navigatorKey,
          home: Scaffold(
            body: BuildTab(auth: auth, apiClient: client),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('build-my-trip')));
      await tester.pumpAndSettle();
      await fillTripQuestionnaire(tester);
      await submitTripQuestionnaireToPreview(tester);
      expect(find.byKey(const Key('trip-preview')), findsOneWidget);

      final nav = navigatorKey.currentState!;
      nav.push<void>(
        MaterialPageRoute<void>(
          settings: const RouteSettings(name: 'unrelated'),
          builder: (_) => const Scaffold(
            key: Key('unrelated-screen'),
            body: Center(child: Text('Unrelated page')),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('unrelated-screen')), findsOneWidget);

      auth.setSession(
        const TravelerSession(userId: 'user-b', accessToken: 'token-b'),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('unrelated-screen')), findsOneWidget);
      expect(
        find.byKey(const Key('trip-preview'), skipOffstage: false),
        findsNothing,
      );
      expect(
        find.byKey(const Key('trip-questionnaire'), skipOffstage: false),
        findsNothing,
      );

      nav.pop();
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('build-my-trip')), findsOneWidget);

      await tester.tap(find.byKey(const Key('build-my-trip')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('trip-departure-city')), findsNothing);

      auth.dispose();
    },
  );

  test('trip answers validation helpers', () {
    expect(
        destinationChoiceLabel(TripDestinationChoice.surprise), 'Surprise me');
    expect(lifestyleLabel(TripLifestyle.food), 'Food');
    expect(interestLabel(TripInterest.nature), 'Nature & unwind');
    expect(paceLabel(TripPace.balanced), 'Balanced');
  });

  testWidgets(
      'Surprise me opens Money Takes You budget-first options flow',
      (tester) async {
    final mock = MockClient((request) async {
      final geo = maybeGeoFixtureResponse(request);
      if (geo != null) return geo;
      if (request.url.path == '/v1/catalog/places') {
        return publishedUbudFixture();
      }
      if (request.url.path == '/v1/destinations') {
        return _json({
          'items': [
            {
              'id': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              'slug': 'ubud',
              'nameEn': 'Ubud',
              'nameAr': null,
              'summaryEn': 'Cultural heart of Bali',
              'summaryAr': null,
              'countryCode': 'ID',
              'isFeatured': true,
              'status': 'published',
            },
          ],
          'total': 1,
          'limit': 20,
          'offset': 0,
        });
      }
      if (request.url.path.contains('/geo/countries')) {
        return _json({
          'items': <Object>[],
          'total': 0,
          'limit': 100,
          'offset': 0,
        });
      }
      if (request.url.path.endsWith('/bootstrap')) {
        return _json({
          'userId': 'user-a',
          'accountStatus': 'active',
          'preferredLocale': 'en',
          'preferredCurrency': 'USD',
          'accountCreated': false,
          'profileCreated': false,
        });
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        return _json({'items': <Map<String, dynamic>>[]});
      }
      return http.Response('unexpected ${request.method} ${request.url}', 500);
    });

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: BuildTab(auth: auth, apiClient: client),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const Key('build-my-trip')));
    await tester.pumpAndSettle();

    expect(
      find.text('Not sure where to go? Tell us your budget.'),
      findsOneWidget,
    );
    await tester.tap(find.byKey(const Key('trip-destination-surprise')));
    await tester.pumpAndSettle();
    expect(find.text('Discover my possibilities'), findsOneWidget);
    expect(find.byKey(const Key('trip-questionnaire-discover')), findsOneWidget);

    await tester.tap(find.byKey(const Key('trip-questionnaire-discover')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('money-takes-you-budget')), findsOneWidget);
    await tester.enterText(
      find.byKey(const Key('money-takes-you-budget')),
      '120000',
    );
    await tester.tap(find.byKey(const Key('money-takes-you-budget-continue')));
    await tester.pumpAndSettle();

    // Budget-first questionnaire skips destination.
    expect(find.byKey(const Key('trip-questionnaire-destination-step')), findsNothing);
    expect(find.text('WHEN'), findsOneWidget);

    await setTripQuestionnaireNights(tester, 3);
    await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
    await tester.pumpAndSettle();
    await setTripQuestionnaireParty(tester, adults: 2);
    await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
    await tester.pumpAndSettle();
    // Budget step — amount already locked from entry; continue.
    if (find.byKey(DepartureCityPicker.fieldKey).evaluate().isNotEmpty) {
      await selectTripDepartureCity(
        tester,
        query: 'Cairo',
        cityId: seedCairoCityId,
      );
    }
    await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
    await tester.pumpAndSettle();
    expect(find.text('See trip options'), findsOneWidget);
    await tester.tap(find.byKey(const Key('trip-preview-submit')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('money-takes-you-options')), findsOneWidget);
    expect(find.byKey(const Key('money-takes-you-option-ubudSingleStay')),
        findsOneWidget);

    auth.dispose();
  });
}
