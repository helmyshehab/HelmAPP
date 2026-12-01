import 'dart:convert';

import 'geo_cities_fixture.dart';
import 'published_ubud_fixture.dart';
import 'support/test_network_images.dart';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/overnight_stops.dart';
import 'package:helm_mobile/build/trip_gen/route_intent.dart';
import 'package:helm_mobile/build/trip_gen/thailand_trip_preview.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_planner.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_editorial.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_screen.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

http.Response _json(Object body, {int status = 200}) => http.Response(
      jsonEncode(body),
      status,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

Map<String, dynamic> _bootstrap() => {
      'userId': 'user-a',
      'accountStatus': 'active',
      'preferredLocale': 'en',
      'preferredCurrency': 'USD',
      'accountCreated': false,
      'profileCreated': false,
    };

MockClient _previewMock({
  required Map<String, dynamic> destination,
  Map<String, Map<String, dynamic>> placeCovers = const {},
}) {
  return MockClient((request) async {
    final geo = maybeGeoFixtureResponse(request);
    if (geo != null) return geo;
    if (request.url.path.endsWith('/bootstrap')) return _json(_bootstrap());
    if (request.url.path == '/v1/trips/requests') {
      return _json({'items': <Map<String, dynamic>>[]});
    }
    if (request.url.path == '/v1/destinations/ubud') {
      return _json(destination);
    }
    if (request.url.path == '/v1/catalog/places') {
      final base =
          jsonDecode(publishedUbudFixture().body) as Map<String, dynamic>;
      final items = <Map<String, dynamic>>[
        for (final raw in (base['items'] as List).whereType<Map>())
          () {
            final item = Map<String, dynamic>.from(raw);
            final cover = placeCovers[item['slug'] as String];
            if (cover != null) item['cover'] = cover;
            return item;
          }(),
      ];
      return _json({...base, 'items': items, 'total': items.length});
    }
    return http.Response('unexpected ${request.method} ${request.url}', 500);
  });
}

Finder _networkIn(Key key) => find.descendant(
      of: find.byKey(key),
      matching: find.byType(Image),
    );

Finder _placeholderIn(Key key) => find.descendant(
      of: find.byKey(key),
      matching: find.byIcon(Icons.landscape_outlined),
    );

void main() {
  testWidgets('Bali hero and hotel use destination/place covers by slug',
      (tester) async {
    await withTestNetworkImages(() async {
      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: 'user-a', accessToken: 't'),
      );
      addTearDown(auth.dispose);
      final client = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: _previewMock(
          destination: {
            'id': 'dest-ubud',
            'slug': 'ubud',
            'nameEn': 'Ubud',
            'cover': {
              'url': 'https://cdn.example.com/ubud-hero.jpg',
              'altTextEn': 'Ubud rice terraces',
            },
          },
          placeCovers: {
            'ubud-komaneka-bisma': {
              'url': 'https://cdn.example.com/komaneka.jpg',
              'altTextEn': 'Komaneka Bisma',
            },
            'ubud-sacred-monkey-forest': {
              'url': 'https://cdn.example.com/monkey.jpg',
              'altTextEn': 'Sacred Monkey Forest',
            },
          },
        ),
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: HelmTheme.light(),
          home: TripPreviewScreen(
            plan: planDemoTrip(
              const TripAnswers(
                budgetEgp: 85000,
                destination: TripDestinationChoice.ubud,
                travelerCount: 2,
                lifestyle: TripLifestyle.culture,
                nights: 2,
              ),
            ),
            auth: auth,
            apiClient: client,
            initialHotelSlug: 'ubud-komaneka-bisma',
            initialIncludedActivitySlugs: const {'ubud-sacred-monkey-forest'},
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(
        _networkIn(const Key('trip-preview-destination-media')),
        findsOneWidget,
      );
      final hero = tester.widget<Image>(
        _networkIn(const Key('trip-preview-destination-media')),
      );
      expect(
        (hero.image as NetworkImage).url,
        'https://cdn.example.com/ubud-hero.jpg',
      );
      expect(hero.semanticLabel, 'Ubud rice terraces');

      await tester.tap(find.widgetWithText(TextButton, 'Stays'));
      await tester.pumpAndSettle();
      expect(
        _networkIn(const Key('trip-hotel-ubud-komaneka-bisma')),
        findsOneWidget,
      );
    });
  });

  testWidgets('missing destination cover keeps hero placeholder',
      (tester) async {
    await withTestNetworkImages(() async {
      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: 'user-a', accessToken: 't'),
      );
      addTearDown(auth.dispose);
      final client = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: _previewMock(
          destination: {
            'id': 'dest-ubud',
            'slug': 'ubud',
            'nameEn': 'Ubud',
          },
        ),
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: HelmTheme.dark(),
          home: TripPreviewScreen(
            plan: planDemoTrip(
              const TripAnswers(
                budgetEgp: 85000,
                destination: TripDestinationChoice.ubud,
                travelerCount: 2,
                lifestyle: TripLifestyle.culture,
                nights: 2,
              ),
            ),
            auth: auth,
            apiClient: client,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('trip-preview-destination-media')),
          findsOneWidget);
      expect(
        _placeholderIn(const Key('trip-preview-destination-media')),
        findsOneWidget,
      );
      expect(
        _networkIn(const Key('trip-preview-destination-media')),
        findsNothing,
      );
    });
  });

  testWidgets('overnight lodging covers map by lodgingSlug', (tester) async {
    await withTestNetworkImages(() async {
      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: 'user-a', accessToken: 't'),
      );
      addTearDown(auth.dispose);
      const lodgingA = 'ubud-village-hotel';
      const lodgingB = 'ubud-capella-ubud';
      final client = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: _previewMock(
          destination: {
            'id': 'dest-ubud',
            'slug': 'ubud',
            'nameEn': 'Ubud',
          },
          placeCovers: {
            lodgingA: {
              'url': 'https://cdn.example.com/village.jpg',
              'altTextEn': 'Village hotel',
            },
            lodgingB: {
              'url': 'https://cdn.example.com/capella.jpg',
              'altTextEn': 'Capella Ubud',
            },
          },
        ),
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: HelmTheme.light(),
          home: TripPreviewScreen(
            plan: planDemoTrip(
              const TripAnswers(
                budgetEgp: 120000,
                destination: TripDestinationChoice.ubud,
                travelerCount: 2,
                lifestyle: TripLifestyle.culture,
                nights: 4,
              ),
            ),
            auth: auth,
            apiClient: client,
            initialHotelSlug: lodgingA,
            initialOvernightStops: const [
              OvernightStop(
                id: 'ubud',
                lodgingSlug: lodgingA,
                fromNight: 1,
                toNight: 2,
                areaLabel: 'Ubud',
              ),
              OvernightStop(
                id: 'uluwatu',
                lodgingSlug: lodgingB,
                fromNight: 3,
                toNight: 4,
                areaLabel: 'Uluwatu',
              ),
            ],
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(TextButton, 'Stays'));
      await tester.pumpAndSettle();

      expect(
        _networkIn(const Key('trip-overnight-cover-$lodgingA')),
        findsOneWidget,
      );
      expect(
        _networkIn(const Key('trip-overnight-cover-$lodgingB')),
        findsOneWidget,
      );
      expect(find.byType(HelmPreviewMediaFrame), findsWidgets);
    });
  });

  testWidgets('Thailand area hotel and activity covers use catalog slugs',
      (tester) async {
    await withTestNetworkImages(() async {
      final client = _ThailandCoverCatalog();
      await tester.pumpWidget(
        MaterialApp(
          theme: HelmTheme.light(),
          darkTheme: HelmTheme.dark(),
          themeMode: ThemeMode.light,
          home: ThailandTripPreview(
            answers: const TripAnswers(
              destination: TripDestinationChoice.thailand,
              destinationGroupId: 'thailand',
              originatingAreaSlug: 'bangkok',
              nights: 6,
              routeIntent: TripRouteIntent.chooseAreas,
              selectedAreaSlugs: ['bangkok', 'phuket'],
            ),
            apiClient: client,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(
        find.byKey(const Key('trip-preview-destination-media')),
        findsOneWidget,
      );
      expect(
        _networkIn(const Key('trip-preview-destination-media')),
        findsOneWidget,
      );
      final hero = tester.widget<Image>(
        _networkIn(const Key('trip-preview-destination-media')),
      );
      expect(
        (hero.image as NetworkImage).url,
        'https://cdn.example.com/bangkok.jpg',
      );
      expect(
          find.byKey(const Key('thailand-area-cover-bangkok')), findsNothing);
      expect(
        find.byKey(const Key('trip-stop-cover-bangkok-tour')),
        findsOneWidget,
      );
      expect(
        _networkIn(const Key('trip-stop-cover-bangkok-tour')),
        findsOneWidget,
      );

      await tester.tap(find.widgetWithText(TextButton, 'Stays'));
      await tester.pumpAndSettle();
      expect(
        _networkIn(const Key('thailand-hotel-cover-bangkok-hotel')),
        findsOneWidget,
      );
      // Phuket lodging has no cover, so the later base uses its own area photo.
      await tester.scrollUntilVisible(
        find.byKey(const Key('trip-stay-area-cover-phuket')),
        300,
      );
      expect(
        _networkIn(const Key('trip-stay-area-cover-phuket')),
        findsOneWidget,
      );
      expect(
        find.byKey(const Key('trip-preview-destination-media')),
        findsNothing,
      );
    });
  });

  testWidgets('hero and overnight frames fit 390 light and dark',
      (tester) async {
    await withTestNetworkImages(() async {
      for (final dark in [false, true]) {
        final view = tester.view;
        view.physicalSize = const Size(390, 844);
        view.devicePixelRatio = 1;
        addTearDown(view.resetPhysicalSize);
        addTearDown(view.resetDevicePixelRatio);

        final auth = FakeTravelerAuth(
          initial: const TravelerSession(userId: 'user-a', accessToken: 't'),
        );
        addTearDown(auth.dispose);
        final client = HelmApiClient(
          baseUrl: 'https://api.test',
          httpClient: _previewMock(
            destination: {
              'id': 'dest-ubud',
              'slug': 'ubud',
              'nameEn': 'Ubud',
              'cover': {
                'url': 'https://cdn.example.com/ubud-hero.jpg',
                'altTextEn': 'Ubud',
              },
            },
          ),
        );

        await tester.pumpWidget(
          MaterialApp(
            theme: HelmTheme.light(),
            darkTheme: HelmTheme.dark(),
            themeMode: dark ? ThemeMode.dark : ThemeMode.light,
            home: TripPreviewScreen(
              plan: planDemoTrip(
                const TripAnswers(
                  budgetEgp: 85000,
                  destination: TripDestinationChoice.ubud,
                  travelerCount: 2,
                  lifestyle: TripLifestyle.culture,
                  nights: 2,
                ),
              ),
              auth: auth,
              apiClient: client,
            ),
          ),
        );
        await tester.pumpAndSettle();

        final media = tester.getRect(
          find.byKey(const Key('trip-preview-destination-media')),
        );
        expect(media.width, lessThanOrEqualTo(390), reason: 'dark=$dark');
        expect(media.left, greaterThanOrEqualTo(0), reason: 'dark=$dark');
        expect(media.right, lessThanOrEqualTo(390.5), reason: 'dark=$dark');
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump();
      }
    });
  });
}

class _ThailandCoverCatalog extends Fake implements HelmApiClient {
  @override
  Future<Map<String, dynamic>> listDestinations({
    String? country,
    String? q,
    bool? featured,
    int? limit,
    int? offset,
  }) async =>
      {
        'total': 2,
        'items': [
          {
            'id': 'bangkok',
            'slug': 'bangkok',
            'nameEn': 'Bangkok',
            'cover': {
              'url': 'https://cdn.example.com/bangkok.jpg',
              'altTextEn': 'Bangkok skyline',
            },
          },
          {
            'id': 'phuket',
            'slug': 'phuket',
            'nameEn': 'Phuket',
            'cover': {
              'url': 'https://cdn.example.com/phuket.jpg',
              'altTextEn': 'Phuket beach',
            },
          },
        ],
      };

  @override
  Future<Map<String, dynamic>> listCatalogPlaces({
    String? category,
    String? subcategory,
    String? country,
    String? city,
    String? area,
    String? destinationSlug,
    String? tag,
    bool? featured,
    num? minRating,
    int? priceLevel,
    String? q,
    String? sort,
    int? limit,
    int? offset,
  }) async {
    final hotelCover = destinationSlug == 'bangkok'
        ? {
            'url': 'https://cdn.example.com/bangkok-hotel.jpg',
            'altTextEn': 'Bangkok hotel',
          }
        : null;
    final tourCover = destinationSlug == 'bangkok'
        ? {
            'url': 'https://cdn.example.com/bangkok-tour.jpg',
            'altTextEn': 'Bangkok tour',
          }
        : null;
    return {
      'total': 2,
      'offset': 0,
      'items': [
        {
          'id': '$destinationSlug-hotel',
          'slug': '$destinationSlug-hotel',
          'nameEn': '$destinationSlug hotel',
          'category': 'accommodation',
          if (hotelCover != null) 'cover': hotelCover,
        },
        {
          'id': '$destinationSlug-tour',
          'slug': '$destinationSlug-tour',
          'nameEn': '$destinationSlug tour',
          'category': 'activity',
          if (tourCover != null) 'cover': tourCover,
        },
      ],
    };
  }
}
