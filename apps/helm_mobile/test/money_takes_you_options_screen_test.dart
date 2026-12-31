import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/money_takes_you/money_budget.dart';
import 'package:helm_mobile/build/money_takes_you/money_takes_you_options_screen.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'published_ubud_fixture.dart';

http.Response _json(Object body) => http.Response(
      jsonEncode(body),
      200,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

TripAnswers _answers({
  int entered = 120000,
  int nights = 6,
  int adults = 2,
  TripBudgetKind kind = TripBudgetKind.target,
}) =>
    syncGroupBudgetFromEntry(
      TripAnswers(
        budgetEnteredEgp: entered,
        budgetEntryMode: MoneyBudgetEntryMode.groupTotal,
        adultCount: adults,
        travelerCount: adults,
        nights: nights,
        budgetKind: kind,
        budgetCategories: {
          TripBudgetCategory.flights,
          TripBudgetCategory.stays,
          TripBudgetCategory.activities,
        },
        interests: {TripInterest.culture},
        pace: TripPace.balanced,
        departureCity: 'Cairo, Egypt',
        departureCityId: 'c3333333-3333-3333-3333-333333333333',
        dateMode: TripDateMode.nightsOnly,
      ),
    );

HelmApiClient _client({
  bool includeCoordinates = true,
  bool includeCover = true,
  bool uluwatuCoordinates = true,
}) {
  Map<String, dynamic> ubudJson() => {
        'id': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        'slug': 'ubud',
        'nameEn': 'Ubud',
        'nameAr': null,
        'summaryEn': 'Cultural heart of Bali',
        'summaryAr': null,
        'countryCode': 'ID',
        if (includeCoordinates) ...{
          'latitude': -8.5069,
          'longitude': 115.2625,
        },
        if (includeCover)
          'cover': {
            'url': 'https://cdn.test/ubud-cover.jpg',
            'altTextEn': 'Ubud rice terraces',
          },
        'status': 'published',
      };

  Map<String, dynamic> uluwatuJson() => {
        'id': 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        'slug': 'uluwatu',
        'nameEn': 'Uluwatu',
        'summaryEn': 'Cliffside south Bali',
        'countryCode': 'ID',
        if (includeCoordinates && uluwatuCoordinates) ...{
          'latitude': -8.8291,
          'longitude': 115.0849,
        },
        'status': 'published',
      };

  final mock = MockClient((request) async {
    final path = request.url.path;
    if (path == '/v1/catalog/places') {
      return publishedBaliPlacesFixture(request);
    }
    if (path == '/v1/destinations') {
      return _json({
        'items': [ubudJson(), uluwatuJson()],
        'total': 2,
      });
    }
    if (path.endsWith('/destinations/ubud')) {
      return _json(ubudJson());
    }
    if (path.endsWith('/destinations/uluwatu')) {
      return _json(uluwatuJson());
    }
    if (path.contains('/destinations/')) {
      return http.Response('missing', 404);
    }
    return http.Response('unhandled $path', 404);
  });
  return HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);
}

Future<void> _pumpOptions(
  WidgetTester tester, {
  required TravelerAuth auth,
  HelmApiClient? apiClient,
  TripAnswers? answers,
  ThemeMode themeMode = ThemeMode.system,
  VoidCallback? onEditBudget,
}) async {
  tester.platformDispatcher.accessibilityFeaturesTestValue =
      const FakeAccessibilityFeatures(disableAnimations: true);
  addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);

  await tester.pumpWidget(
    MaterialApp(
      theme: HelmTheme.light(),
      darkTheme: HelmTheme.dark(),
      themeMode: themeMode,
      home: MoneyTakesYouOptionsScreen(
        auth: auth,
        apiClient: apiClient ?? _client(),
        answers: answers ?? _answers(),
        onAnswersChanged: (_) {},
        onEditBudget: onEditBudget,
      ),
    ),
  );
  // Globe may keep a ticker alive — avoid pumpAndSettle.
  await tester.pump();
  for (var i = 0; i < 40; i++) {
    if (find.byKey(MoneyTakesYouOptionsScreen.loadingKey).evaluate().isEmpty) {
      break;
    }
    await tester.pump(const Duration(milliseconds: 50));
  }
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 50));
}

void main() {
  testWidgets('renders cinematic matches with globe below-header and carousel',
      (tester) async {
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    addTearDown(auth.dispose);

    await _pumpOptions(
      tester,
      auth: auth,
      onEditBudget: () {},
    );

    expect(find.text('CURATED FOR YOU'), findsOneWidget);
    expect(find.text('Your next adventure awaits.'), findsOneWidget);
    expect(
      find.byKey(MoneyTakesYouOptionsScreen.budgetCardKey),
      findsOneWidget,
    );
    expect(find.byKey(MoneyTakesYouOptionsScreen.globeKey), findsOneWidget);
    expect(find.byKey(MoneyTakesYouOptionsScreen.carouselKey), findsOneWidget);
    expect(find.byKey(MoneyTakesYouOptionsScreen.skipRevealKey), findsNothing);
    expect(find.byKey(MoneyTakesYouOptionsScreen.emptyKey), findsNothing);
    expect(find.byKey(MoneyTakesYouOptionsScreen.alternativesKey), findsNothing);

    expect(find.text('Explore this journey'), findsWidgets);
    expect(find.text('Within budget'), findsWidgets);
    expect(find.text('A glimpse of your journey'), findsNothing);
    expect(find.text('Make this journey mine'), findsNothing);

    // Stack overlay must not wrap the carousel above the globe.
    final globe = tester.getRect(find.byKey(MoneyTakesYouOptionsScreen.globeKey));
    final carousel =
        tester.getRect(find.byKey(MoneyTakesYouOptionsScreen.carouselKey));
    expect(carousel.top, greaterThanOrEqualTo(globe.bottom - 1));
  });

  testWidgets('over-budget path shows empty state and separated alternatives',
      (tester) async {
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    addTearDown(auth.dispose);

    await _pumpOptions(
      tester,
      auth: auth,
      answers: _answers(entered: 9990, nights: 1, adults: 1),
      onEditBudget: () {},
    );

    expect(find.byKey(MoneyTakesYouOptionsScreen.emptyKey), findsOneWidget);
    expect(find.text('Nothing fits this budget yet.'), findsOneWidget);
    expect(find.byKey(MoneyTakesYouOptionsScreen.alternativesKey), findsOneWidget);
    expect(find.text('1 alternative found'), findsOneWidget);
    expect(find.text('Within budget'), findsNothing);
    expect(find.text('Explore this journey'), findsWidgets);
    expect(find.textContaining('above your budget'), findsWidgets);
    expect(find.byKey(const Key('money-takes-you-edit-budget')), findsWidgets);
  });

  testWidgets('incomplete meal pricing is not framed as a budget miss',
      (tester) async {
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    addTearDown(auth.dispose);

    await _pumpOptions(
      tester,
      auth: auth,
      answers: _answers().copyWith(
        budgetCategories: {
          TripBudgetCategory.flights,
          TripBudgetCategory.stays,
          TripBudgetCategory.activities,
          TripBudgetCategory.meals,
        },
      ),
      onEditBudget: () {},
    );

    expect(find.text('Nothing fits this budget yet.'), findsNothing);
    expect(
      find.text('Pricing is incomplete for these journeys.'),
      findsOneWidget,
    );
    expect(
      find.byKey(const Key('money-takes-you-incomplete-pricing')),
      findsOneWidget,
    );
    expect(find.textContaining('incomplete pricing'), findsWidgets);
  });

  testWidgets('split stay with missing Uluwatu coords shows honest pin note',
      (tester) async {
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    addTearDown(auth.dispose);

    await _pumpOptions(
      tester,
      auth: auth,
      apiClient: _client(uluwatuCoordinates: false),
      answers: _answers(entered: 250000, nights: 7),
    );

    expect(find.byKey(MoneyTakesYouOptionsScreen.globeKey), findsOneWidget);
    // Advance carousel to the split-stay card when it is not first.
    for (var i = 0; i < 3; i++) {
      if (find
          .byKey(const Key('money-takes-you-missing-pin-ubudUluwatuSplit'))
          .evaluate()
          .isNotEmpty) {
        break;
      }
      await tester.drag(
        find.byKey(MoneyTakesYouOptionsScreen.carouselKey),
        const Offset(-280, 0),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
    }
    expect(
      find.byKey(const Key('money-takes-you-missing-pin-ubudUluwatuSplit')),
      findsOneWidget,
    );
    expect(find.textContaining('Uluwatu map pin unavailable'), findsOneWidget);
  });

  testWidgets('dark appearance still keeps cinematic discovery readable',
      (tester) async {
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    addTearDown(auth.dispose);

    await _pumpOptions(
      tester,
      auth: auth,
      themeMode: ThemeMode.dark,
    );

    expect(find.text('Your next adventure awaits.'), findsOneWidget);
    expect(find.byKey(MoneyTakesYouOptionsScreen.globeKey), findsOneWidget);
  });

  testWidgets('missing coordinates keep cards and show globe unavailable copy',
      (tester) async {
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    addTearDown(auth.dispose);

    await _pumpOptions(
      tester,
      auth: auth,
      apiClient: _client(includeCoordinates: false),
    );

    expect(find.byKey(MoneyTakesYouOptionsScreen.carouselKey), findsOneWidget);
    expect(find.text('Explore this journey'), findsWidgets);
    expect(find.byKey(MoneyTakesYouOptionsScreen.globeKey), findsNothing);
    expect(
      find.byKey(const Key('money-takes-you-globe-unavailable')),
      findsOneWidget,
    );
  });

  testWidgets('firm empty path preserves empty and edit actions', (tester) async {
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    addTearDown(auth.dispose);

    await _pumpOptions(
      tester,
      auth: auth,
      answers: _answers(entered: 5000, kind: TripBudgetKind.firmCap),
      onEditBudget: () {},
    );

    expect(find.byKey(MoneyTakesYouOptionsScreen.emptyKey), findsOneWidget);
    expect(find.byKey(MoneyTakesYouOptionsScreen.globeKey), findsNothing);
    expect(find.byKey(MoneyTakesYouOptionsScreen.alternativesKey), findsNothing);
    expect(
      find.byKey(const Key('money-takes-you-edit-budget')),
      findsWidgets,
    );
  });

  testWidgets('incomplete answers keep traveler-safe error and edit actions',
      (tester) async {
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    addTearDown(auth.dispose);

    await _pumpOptions(
      tester,
      auth: auth,
      answers: _answers(entered: 0, nights: 0),
      onEditBudget: () {},
    );

    expect(find.byKey(MoneyTakesYouOptionsScreen.errorKey), findsOneWidget);
    expect(find.textContaining('Exception'), findsNothing);
    expect(find.textContaining('failed:'), findsNothing);
    expect(find.textContaining('#0'), findsNothing);
    expect(
      find.byKey(const Key('money-takes-you-edit-budget')),
      findsWidgets,
    );
  });

  testWidgets('catalog failure hides internals and keeps edit actions',
      (tester) async {
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    addTearDown(auth.dispose);

    final mock = MockClient((request) async {
      return http.Response('Exception: boom\n#0      HttpClient', 500);
    });

    await _pumpOptions(
      tester,
      auth: auth,
      apiClient: HelmApiClient(baseUrl: 'https://api.test', httpClient: mock),
      onEditBudget: () {},
    );

    expect(find.textContaining('boom'), findsNothing);
    expect(find.textContaining('failed:'), findsNothing);
    expect(find.textContaining('Exception'), findsNothing);
    expect(find.textContaining('#0'), findsNothing);
    expect(
      find.byKey(const Key('money-takes-you-edit-budget')),
      findsWidgets,
    );
  });
}
