import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/pending_build_storage.dart';
import 'package:helm_mobile/build/trip_gen/route_intent_screen.dart';
import 'package:helm_mobile/discover/destination_detail.dart';
import 'package:helm_mobile/discover/destination_overview_screen.dart';
import 'package:helm_mobile/main.dart';
import 'package:helm_mobile/tabs/discover_tab.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

Widget _wrap(Widget child) {
  return MaterialApp(home: Scaffold(body: child));
}

HelmApiClient _client(MockClient mock) =>
    HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

/// UTF-8 JSON body — charset header selects utf8 (http 1.2.2 has no encoding:).
http.Response _jsonOk(Object body) => http.Response(
      jsonEncode(body),
      200,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

Map<String, dynamic> _listItem({
  required String slug,
  required String nameEn,
  String? summaryEn,
}) {
  return {
    'id': '11111111-1111-1111-1111-111111111111',
    'slug': slug,
    'nameEn': nameEn,
    'nameAr': 'أبود',
    'summaryEn': summaryEn,
    'summaryAr': null,
    'countryCode': 'ID',
    'status': 'published',
  };
}

Map<String, dynamic> _detailPayload({
  required String slug,
  required String nameEn,
  String? summaryEn,
  String? descriptionEn,
  List<String> tags = const [],
}) {
  return {
    'id': '11111111-1111-1111-1111-111111111111',
    'slug': slug,
    'nameEn': nameEn,
    'nameAr': 'أبود',
    'summaryEn': summaryEn,
    'summaryAr': null,
    'descriptionEn': descriptionEn,
    'descriptionAr': null,
    'countryCode': 'ID',
    'tags': tags,
    'status': 'published',
  };
}

void main() {
  test('DestinationDetail parses overview fields and dedupes copy', () {
    final detail = DestinationDetail.fromJson(
      _detailPayload(
        slug: 'ubud',
        nameEn: 'Ubud',
        summaryEn: 'Cultural heart',
        descriptionEn: 'Cultural heart',
        tags: const ['culture', 'rice_terrace'],
      ),
    );

    expect(detail.nameEn, 'Ubud');
    expect(detail.overviewCopy.summary, 'Cultural heart');
    expect(detail.overviewCopy.description, isNull);
    expect(detail.tags, ['culture', 'rice_terrace']);
    expect(isDestinationNotFoundError(Exception('/v1/destinations/x failed: 404')),
        isTrue);
    expect(isDestinationNotFoundError(Exception('/v1/destinations/x failed: 500')),
        isFalse);
  });

  http.Response emptyPlaces() => _jsonOk({
        'items': [],
        'total': 0,
        'limit': 20,
        'offset': 0,
      });


  testWidgets('each Bali area overview can show Build my trip', (tester) async {
    for (final area in const ['ubud', 'uluwatu', 'canggu', 'seminyak']) {
      var tapped = false;
      final mock = MockClient((request) async {
        if (request.url.path == '/v1/catalog/places') {
          return emptyPlaces();
        }
        expect(request.url.path, '/v1/destinations/$area');
        return _jsonOk(
          _detailPayload(
            slug: area,
            nameEn: area[0].toUpperCase() + area.substring(1),
          ),
        );
      });

      await tester.pumpWidget(
        _wrap(
          DestinationOverviewScreen(
            slug: area,
            apiClient: _client(mock),
            onBuildTrip: () => tapped = true,
          ),
        ),
      );
      await tester.pumpAndSettle();
      final buildCta = find.text('Build my journey');
      expect(buildCta, findsOneWidget);
      await tester.ensureVisible(buildCta);
      await tester.pumpAndSettle();
      await tester.tap(buildCta);
      await tester.pumpAndSettle();
      expect(tapped, isTrue);
    }
  });

  testWidgets('Ubud overview resumes Build after sign-in', (tester) async {
    final auth = FakeTravelerAuth();
    addTearDown(auth.dispose);
    final client = _client(MockClient((request) async {
      switch (request.url.path) {
        case '/v1/destinations':
          return _jsonOk({
            'items': [_listItem(slug: 'ubud', nameEn: 'Ubud')],
            'total': 1,
            'limit': 20,
            'offset': 0,
          });
        case '/v1/destinations/ubud':
          return _jsonOk(_detailPayload(slug: 'ubud', nameEn: 'Ubud'));
        case '/v1/trips/drafts':
          return _jsonOk({'items': []});
        default:
          if (request.url.path.endsWith('/bootstrap')) return _jsonOk({});
          return emptyPlaces();
      }
    }));

    await tester.pumpWidget(
      MaterialApp(home: HelmShell(auth: auth, apiClient: client)),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('explore-group-bali')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('discover-item-ubud')));
    await tester.pumpAndSettle();
    final buildCta = find.text('Build my journey');
    await tester.ensureVisible(buildCta);
    await tester.pumpAndSettle();
    await tester.tap(buildCta);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('profile-pending-handoff')), findsOneWidget);

    auth.setSession(
      const TravelerSession(
        userId: 'traveler',
        accessToken: 'token',
        email: 'traveler@example.com',
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('route-intent-screen')), findsOneWidget);
    await tester.ensureVisible(find.byKey(const Key('route-intent-continue')));
    await tester.tap(find.byKey(const Key('route-intent-continue')));
    await tester.pumpAndSettle();
    // Destination was chosen on Explore; questionnaire continues at When.
    expect(find.byKey(const Key('trip-questionnaire')), findsOneWidget);
    expect(
      find.byKey(const Key('trip-questionnaire-areas-summary')),
      findsOneWidget,
    );
    expect(find.textContaining('Question 2 of 6'), findsOneWidget);

    await tester.tap(find.byKey(const Key('trip-questionnaire-back')));
    await tester.pumpAndSettle();
    // Back from When returns to Destination step with areas still set.
    expect(find.byKey(const Key('trip-questionnaire')), findsOneWidget);
    expect(
      find.byKey(const Key('trip-questionnaire-areas-summary')),
      findsOneWidget,
    );
  });

  testWidgets('Phuket Explore choice survives a browser refresh and sign-in',
      (tester) async {
    final auth = FakeTravelerAuth();
    addTearDown(auth.dispose);
    String? savedIntent;
    final storage = PendingBuildStorage(
      read: () => savedIntent,
      write: (value) => savedIntent = value,
    );
    var checkedPublishedOrigin = false;
    final client = _client(MockClient((request) async {
      switch (request.url.path) {
        case '/v1/destinations':
          if (request.url.queryParameters['q'] == 'phuket') {
            checkedPublishedOrigin = true;
          }
          return _jsonOk({
            'items': [
              {..._listItem(slug: 'phuket', nameEn: 'Phuket'), 'countryCode': 'TH'},
            ],
            'total': 1,
            'limit': 20,
            'offset': 0,
          });
        case '/v1/destinations/phuket':
          return _jsonOk(_detailPayload(slug: 'phuket', nameEn: 'Phuket'));
        default:
          if (request.url.path.endsWith('/bootstrap')) return _jsonOk({});
          return emptyPlaces();
      }
    }));

    Future<void> mountShell(String load) => tester.pumpWidget(
      MaterialApp(home: HelmShell(
        key: ValueKey(load),
        auth: auth,
        apiClient: client,
        pendingBuildStorage: storage,
      )),
    );

    await mountShell('initial');
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('explore-group-thailand')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('discover-item-phuket')));
    await tester.pumpAndSettle();
    final buildCta = find.text('Build my journey');
    await tester.ensureVisible(buildCta);
    await tester.pumpAndSettle();
    await tester.tap(buildCta);
    await tester.pumpAndSettle();

    await mountShell('refreshed');
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('profile-pending-handoff')), findsOneWidget);
    auth.setSession(const TravelerSession(userId: 'traveler', accessToken: 'token'));
    await tester.pumpAndSettle();
    final route = tester.widget<RouteIntentScreen>(find.byType(RouteIntentScreen));
    expect(route.initialAnswers.originatingAreaSlug, 'phuket');
    expect(route.initialAnswers.destinationGroupId, 'thailand');
    expect(checkedPublishedOrigin, isTrue);
    expect(savedIntent, isNull);
  });

  testWidgets('tapping a destination row opens overview and loads by slug',
      (tester) async {
    final gate = Completer<void>();
    final mock = MockClient((request) async {
      if (request.url.path == '/v1/destinations') {
        return _jsonOk({
          'items': [
            _listItem(slug: 'ubud', nameEn: 'Ubud', summaryEn: 'Cultural heart'),
          ],
          'total': 1,
          'limit': 20,
          'offset': 0,
        });
      }
      if (request.url.path == '/v1/catalog/places') {
        return emptyPlaces();
      }
      expect(request.url.path, '/v1/destinations/ubud');
      await gate.future;
      return _jsonOk(
        _detailPayload(
          slug: 'ubud',
          nameEn: 'Ubud',
          summaryEn: 'Cultural heart of Bali',
          descriptionEn: 'Temples, rice terraces, and crafts.',
          tags: const ['culture'],
        ),
      );
    });

    await tester.pumpWidget(_wrap(DiscoverTab(apiClient: _client(mock))));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const Key('explore-group-bali')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('discover-item-ubud')));
    // Flush the tap, then advance the route transition so overview builds.
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));

    expect(find.byKey(const Key('destination-overview-loading')), findsOneWidget);

    gate.complete();
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('destination-overview-ubud')), findsOneWidget);
    expect(find.byKey(const Key('destination-overview-name')), findsOneWidget);
    expect(find.text('Ubud'), findsWidgets);
    expect(find.text('Cultural heart of Bali'), findsOneWidget);
    expect(find.text('Temples, rice terraces, and crafts.'), findsOneWidget);
    expect(find.text('culture'), findsNothing);
  });

  testWidgets('overview shows not found when getDestination returns 404',
      (tester) async {
    final mock = MockClient((request) async {
      if (request.url.path == '/v1/destinations') {
        return _jsonOk({
          'items': [_listItem(slug: 'missing', nameEn: 'Missing')],
          'total': 1,
          'limit': 20,
          'offset': 0,
        });
      }
      if (request.url.path == '/v1/catalog/places') {
        return emptyPlaces();
      }
      return http.Response('{"error":"not found"}', 404);
    });

    await tester.pumpWidget(_wrap(DiscoverTab(apiClient: _client(mock))));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const Key('discover-item-missing')));
    await tester.pumpAndSettle();

    expect(
      find.byKey(const Key('destination-overview-not-found')),
      findsOneWidget,
    );
    expect(find.text('Destination not found'), findsOneWidget);
  });

  testWidgets('overview failure shows Retry and reloads on tap', (tester) async {
    var detailCalls = 0;
    final mock = MockClient((request) async {
      if (request.url.path == '/v1/destinations') {
        return _jsonOk({
          'items': [
            _listItem(slug: 'ubud', nameEn: 'Ubud', summaryEn: 'Cultural heart'),
          ],
          'total': 1,
          'limit': 20,
          'offset': 0,
        });
      }
      if (request.url.path == '/v1/geo/countries') {
        return _jsonOk({
          'items': [],
          'total': 0,
          'limit': 100,
          'offset': 0,
        });
      }
      if (request.url.path == '/v1/catalog/places') {
        return emptyPlaces();
      }
      if (request.url.path == '/v1/destinations/ubud') {
        detailCalls += 1;
        if (detailCalls == 1) {
          return http.Response('boom', 500);
        }
        return _jsonOk(
          _detailPayload(
            slug: 'ubud',
            nameEn: 'Ubud',
            summaryEn: 'Cultural heart of Bali',
          ),
        );
      }
      return emptyPlaces();
    });

    await tester.pumpWidget(_wrap(DiscoverTab(apiClient: _client(mock))));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const Key('explore-group-bali')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('discover-item-ubud')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('destination-overview-failure')), findsOneWidget);
    expect(find.byKey(const Key('destination-overview-retry')), findsOneWidget);
    expect(find.text('Check your connection and try again.'), findsOneWidget);
    expect(find.textContaining('boom'), findsNothing);
    expect(find.textContaining('failed:'), findsNothing);
    expect(find.textContaining('Exception'), findsNothing);
    expect(find.textContaining('#0'), findsNothing);

    await tester.tap(find.byKey(const Key('destination-overview-retry')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('destination-overview-ubud')), findsOneWidget);
    expect(find.text('Cultural heart of Bali'), findsOneWidget);
    expect(detailCalls, 2);
  });

  testWidgets('back from a group city returns to the destination group',
      (tester) async {
    final mock = MockClient((request) async {
      if (request.url.path == '/v1/destinations') {
        return _jsonOk({
          'items': [
            _listItem(slug: 'ubud', nameEn: 'Ubud', summaryEn: 'Cultural heart'),
          ],
          'total': 1,
          'limit': 20,
          'offset': 0,
        });
      }
      if (request.url.path == '/v1/catalog/places') {
        return emptyPlaces();
      }
      return _jsonOk(
        _detailPayload(
          slug: 'ubud',
          nameEn: 'Ubud',
          summaryEn: 'Cultural heart of Bali',
        ),
      );
    });

    await tester.pumpWidget(_wrap(DiscoverTab(apiClient: _client(mock))));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const Key('explore-group-bali')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('discover-item-ubud')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('destination-overview-ubud')), findsOneWidget);

    await tester.tap(find.byKey(const Key('destination-overview-back')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('explore-group-screen-bali')), findsOneWidget);
    expect(find.byKey(const Key('destination-overview-ubud')), findsNothing);
  });

  testWidgets('overview directs Arabic copy and keeps the scaffold LTR',
      (tester) async {
    final mock = MockClient((request) async {
      if (request.url.path == '/v1/catalog/places') {
        return emptyPlaces();
      }
      expect(request.url.path, '/v1/destinations/demo');
      return _jsonOk({
        'id': '11111111-1111-1111-1111-111111111111',
        'slug': 'demo',
        'nameEn': 'Harbor',
        'nameAr': 'ميناء',
        'summaryEn': 'English summary',
        'summaryAr': 'ملخص لا يُعرض',
        'descriptionEn': '   ',
        'descriptionAr': 'وصف عربي',
        'countryCode': 'XX',
        'tags': const <String>['culture'],
        'status': 'published',
      });
    });

    await tester.pumpWidget(
      _wrap(
        DestinationOverviewScreen(
          slug: 'demo',
          apiClient: _client(mock),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('English summary'), findsOneWidget);
    expect(find.text('ملخص لا يُعرض'), findsNothing);
    expect(find.text('وصف عربي'), findsOneWidget);
    expect(
      tester.widget<Text>(find.text('ميناء')).textDirection,
      TextDirection.rtl,
    );
    expect(
      tester.widget<Text>(find.text('English summary')).textDirection,
      TextDirection.ltr,
    );
    expect(
      tester.widget<Text>(find.text('وصف عربي')).textDirection,
      TextDirection.rtl,
    );
    expect(
      tester.widget<Text>(find.byKey(const Key('destination-overview-name'))).textDirection,
      isNull,
    );
    expect(find.text('XX'), findsNothing);
    expect(
      Directionality.of(tester.element(find.byType(DestinationOverviewScreen))),
      TextDirection.ltr,
    );

    await tester.pumpWidget(
      MaterialApp(
        builder: (context, child) {
          return MediaQuery(
            data: MediaQuery.of(context).copyWith(
              textScaler: TextScaler.linear(2),
            ),
            child: child!,
          );
        },
        home: Scaffold(
          body: DestinationOverviewScreen(
            slug: 'demo',
            apiClient: _client(mock),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  });
}
