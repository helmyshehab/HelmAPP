import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_editorial.dart';
import 'package:helm_mobile/discover/destination_overview_screen.dart';
import 'package:helm_mobile/discover/destination_places_browse_screen.dart';
import 'package:helm_mobile/discover/explore_search.dart';
import 'package:helm_mobile/discover/place_list_item.dart';
import 'package:helm_mobile/theme/helm_wordmark.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'support/test_network_images.dart';

Widget _wrap(Widget child) {
  return MaterialApp(home: child);
}

HelmApiClient _client(MockClient mock) =>
    HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

http.Response _jsonOk(Object body) => http.Response(
      jsonEncode(body),
      200,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

Map<String, dynamic> _detailPayload({
  required String slug,
  required String nameEn,
}) {
  return {
    'id': '11111111-1111-1111-1111-111111111111',
    'slug': slug,
    'nameEn': nameEn,
    'nameAr': 'أبود',
    'summaryEn': 'Cultural heart of Bali',
    'summaryAr': null,
    'descriptionEn': null,
    'descriptionAr': null,
    'countryCode': 'ID',
    'tags': const <String>['culture'],
    'status': 'published',
  };
}

Map<String, dynamic> _place({
  required String id,
  required String slug,
  required String nameEn,
  required String category,
  String? shortDescriptionEn,
  String? shortDescriptionAr,
  String? coverUrl,
  String? destinationSlug,
}) {
  return {
    'id': id,
    'slug': slug,
    'nameEn': nameEn,
    'nameAr': null,
    'category': category,
    'destinationSlug': destinationSlug ?? 'ubud',
    'shortDescriptionEn': shortDescriptionEn,
    'shortDescriptionAr': shortDescriptionAr,
    'status': 'published',
    if (coverUrl != null)
      'cover': {
        'url': coverUrl,
        'altTextEn': '$nameEn cover',
      },
  };
}

void main() {
  test('PlaceListItem parses fields and prefers English short description', () {
    final page = PlaceListPage.fromJson({
      'items': [
        _place(
          id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
          slug: 'tirta-empul',
          nameEn: 'Tirta Empul',
          category: 'attraction',
          shortDescriptionEn: 'Holy spring temple',
        ),
      ],
      'total': 1,
      'limit': 20,
      'offset': 0,
    });

    expect(page.items, hasLength(1));
    expect(page.items.first.nameEn, 'Tirta Empul');
    expect(page.items.first.categoryLabel, 'attraction');
    expect(page.items.first.availableShortDescription, 'Holy spring temple');
    expect(page.items.first.coverImageUrl, isNull);
    expect(page.hasMore, isFalse);
  });

  test('PlaceListItem parses cover url and alts without storage internals', () {
    final item = PlaceListItem.fromJson({
      ..._place(
        id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        slug: 'ivy-cafe',
        nameEn: 'Ivy Cafe',
        category: 'cafe',
      ),
      'cover': {
        'url': 'https://cdn.example.com/places/ivy.jpg',
        'altTextEn': 'Cafe terrace',
        'altTextAr': 'تراس',
        'storageBucket': 'should-not-matter',
      },
    });
    expect(item.coverImageUrl, 'https://cdn.example.com/places/ivy.jpg');
    expect(item.coverAltEn, 'Cafe terrace');
    expect(item.coverAltForLanguage('ar'), 'تراس');
  });

  testWidgets('Places request is scoped to destination slug with limit/offset',
      (tester) async {
    Uri? placesUri;
    final mock = MockClient((request) async {
      if (request.url.path == '/v1/destinations/ubud') {
        return _jsonOk(_detailPayload(slug: 'ubud', nameEn: 'Ubud'));
      }
      expect(request.url.path, '/v1/catalog/places');
      placesUri = request.url;
      return _jsonOk({
        'items': [],
        'total': 0,
        'limit': 10,
        'offset': 0,
      });
    });

    await tester.pumpWidget(
      _wrap(
        DestinationOverviewScreen(
          slug: 'ubud',
          apiClient: _client(mock),
          placesPageSize: 10,
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(placesUri, isNotNull);
    expect(placesUri!.queryParameters['destinationSlug'], 'ubud');
    expect(placesUri!.queryParameters['limit'], '10');
    expect(placesUri!.queryParameters['offset'], '0');
    expect(find.byKey(const Key('destination-overview-ubud')), findsOneWidget);
    expect(
      find.byKey(const Key('destination-story-explore-places-ubud')),
      findsNothing,
    );
  });

  testWidgets('Explore all places opens editorial browse', (tester) async {
    final mock = MockClient((request) async {
      if (request.url.path.startsWith('/v1/destinations/')) {
        return _jsonOk(_detailPayload(slug: 'ubud', nameEn: 'Ubud'));
      }
      return _jsonOk({
        'items': [
          _place(
            id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
            slug: 'tirta-empul',
            nameEn: 'Tirta Empul',
            category: 'attraction',
            shortDescriptionEn: 'Holy spring temple',
          ),
          _place(
            id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
            slug: 'warung-babi-guling',
            nameEn: 'Warung Babi Guling',
            category: 'restaurant',
          ),
        ],
        'total': 2,
        'limit': 20,
        'offset': 0,
      });
    });

    await tester.pumpWidget(
      _wrap(
        DestinationOverviewScreen(
          slug: 'ubud',
          apiClient: _client(mock),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final explore =
        find.byKey(const Key('destination-story-explore-places-ubud'));
    await tester.ensureVisible(explore);
    await tester.pumpAndSettle();
    await tester.tap(explore);
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('destination-places-browse-all')), findsOneWidget);
    expect(find.text('Places worth discovering.'), findsOneWidget);
    expect(
      find.text(
        'Discover somewhere to stay, something to taste, and more to explore.',
      ),
      findsOneWidget,
    );
    expect(find.text('Ubud'), findsWidgets);
    expect(find.byKey(const Key('destination-place-tirta-empul')), findsOneWidget);
    expect(find.text('Tirta Empul'), findsOneWidget);
    expect(find.text('Attractions'), findsWidgets);
    expect(find.text('Holy spring temple'), findsOneWidget);
    expect(
      find.byKey(const Key('destination-place-warung-babi-guling')),
      findsOneWidget,
    );
    expect(find.text('Dining'), findsWidgets);
    expect(find.byType(HelmWordmark), findsOneWidget);
  });

  testWidgets('empty Places hides explore action and keeps overview',
      (tester) async {
    final mock = MockClient((request) async {
      if (request.url.path.startsWith('/v1/destinations/')) {
        return _jsonOk(_detailPayload(slug: 'ubud', nameEn: 'Ubud'));
      }
      return _jsonOk({
        'items': [],
        'total': 0,
        'limit': 20,
        'offset': 0,
      });
    });

    await tester.pumpWidget(
      _wrap(
        DestinationOverviewScreen(
          slug: 'ubud',
          apiClient: _client(mock),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('destination-overview-ubud')), findsOneWidget);
    expect(
      find.byKey(const Key('destination-story-explore-places-ubud')),
      findsNothing,
    );
  });

  testWidgets('interest category opens browse with that chip selected',
      (tester) async {
    await withTestNetworkImages(() async {
      final mock = MockClient((request) async {
        if (request.url.path.startsWith('/v1/destinations/')) {
          return _jsonOk(_detailPayload(slug: 'ubud', nameEn: 'Ubud'));
        }
        return _jsonOk({
          'items': [
            _place(
              id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
              slug: 'tirta-empul',
              nameEn: 'Tirta Empul',
              category: 'attraction',
              coverUrl: 'https://cdn.example.com/places/tirta.jpg',
            ),
            _place(
              id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
              slug: 'warung',
              nameEn: 'Warung',
              category: 'restaurant',
              coverUrl: 'https://cdn.example.com/places/warung.jpg',
            ),
          ],
          'total': 2,
          'limit': 20,
          'offset': 0,
        });
      });

      await tester.pumpWidget(
        _wrap(
          DestinationOverviewScreen(
            slug: 'ubud',
            apiClient: _client(mock),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final dining =
          find.byKey(const Key('destination-story-interest-dining'));
      await tester.ensureVisible(dining);
      await tester.pumpAndSettle();
      await tester.tap(dining);
      await tester.pumpAndSettle();

      expect(
        find.byKey(const Key('destination-places-browse-dining')),
        findsOneWidget,
      );
      expect(
        find.byKey(const Key('destination-places-chip-dining')),
        findsOneWidget,
      );
      expect(find.text('Warung'), findsOneWidget);
      expect(find.text('Tirta Empul'), findsNothing);
    });
  });

  testWidgets('browse Load more appends next page', (tester) async {
    final offsets = <String>[];
    final page2Gate = Completer<void>();
    var page2Started = 0;

    final mock = MockClient((request) async {
      expect(request.url.path, '/v1/catalog/places');
      final offset = request.url.queryParameters['offset'] ?? '0';
      offsets.add(offset);
      if (offset == '0') {
        return _jsonOk({
          'items': [
            _place(
              id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
              slug: 'place-a',
              nameEn: 'Place A',
              category: 'restaurant',
            ),
          ],
          'total': 2,
          'limit': 1,
          'offset': 0,
        });
      }
      page2Started += 1;
      await page2Gate.future;
      return _jsonOk({
        'items': [
          _place(
            id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
            slug: 'place-b',
            nameEn: 'Place B',
            category: 'cafe',
          ),
        ],
        'total': 2,
        'limit': 1,
        'offset': 1,
      });
    });

    await tester.pumpWidget(
      _wrap(
        DestinationPlacesBrowseScreen(
          destinationLabel: 'Ubud',
          apiClient: _client(mock),
          destinationSlugs: const ['ubud'],
          placesPageSize: 1,
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('destination-place-name-place-a')), findsOneWidget);
    expect(find.byKey(const Key('destination-places-load-more')), findsOneWidget);

    await tester.ensureVisible(find.byKey(const Key('destination-places-load-more')));
    await tester.tap(find.byKey(const Key('destination-places-load-more')));
    await tester.pump();

    expect(page2Started, 1);
    expect(find.byKey(const Key('destination-places-loading-more')), findsOneWidget);

    page2Gate.complete();
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('destination-place-name-place-a')), findsOneWidget);
    expect(find.byKey(const Key('destination-place-name-place-b')), findsOneWidget);
    expect(find.byKey(const Key('destination-places-load-more')), findsNothing);
    expect(offsets, ['0', '1']);
  });

  testWidgets('browse first-page failure shows Retry', (tester) async {
    var calls = 0;
    final mock = MockClient((request) async {
      calls += 1;
      if (calls == 1) return http.Response('boom', 500);
      return _jsonOk({
        'items': [
          _place(
            id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
            slug: 'place-a',
            nameEn: 'Place A',
            category: 'restaurant',
          ),
        ],
        'total': 1,
        'limit': 20,
        'offset': 0,
      });
    });

    await tester.pumpWidget(
      _wrap(
        DestinationPlacesBrowseScreen(
          destinationLabel: 'Ubud',
          apiClient: _client(mock),
          destinationSlugs: const ['ubud'],
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('destination-places-failure')), findsOneWidget);
    expect(find.text('Check your connection and try again.'), findsOneWidget);
    expect(find.textContaining('boom'), findsNothing);
    expect(find.textContaining('failed:'), findsNothing);
    expect(find.textContaining('Exception'), findsNothing);
    expect(find.textContaining('#0'), findsNothing);
    await tester.tap(find.byKey(const Key('destination-places-retry')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('destination-place-name-place-a')), findsOneWidget);
  });

  testWidgets('coverless rows use compact dividers; covered places keep landscape',
      (tester) async {
    await withTestNetworkImages(() async {
      final mock = MockClient((request) async {
        return _jsonOk({
          'items': [
            _place(
              id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
              slug: 'with-cover',
              nameEn: 'With Cover',
              category: 'attraction',
              shortDescriptionEn: 'A calm forest walk.',
              coverUrl: 'https://cdn.example.com/places/cover.jpg',
            ),
            _place(
              id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
              slug: 'no-cover-a',
              nameEn: 'No Cover A',
              category: 'restaurant',
              shortDescriptionEn: 'Plant-based dining in town.',
            ),
            _place(
              id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
              slug: 'no-cover-b',
              nameEn: 'No Cover B',
              category: 'cafe',
              shortDescriptionEn: 'Quiet courtyard coffee.',
            ),
          ],
          'total': 3,
          'limit': 20,
          'offset': 0,
        });
      });

      await tester.pumpWidget(
        _wrap(
          DestinationPlacesBrowseScreen(
            destinationLabel: 'Ubud',
            apiClient: _client(mock),
            destinationSlugs: const ['ubud'],
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byType(HelmPreviewMediaFrame), findsOneWidget);
      expect(
        find.byKey(const Key('destination-place-divider-no-cover-a')),
        findsOneWidget,
      );
      expect(
        find.byKey(const Key('destination-place-divider-no-cover-b')),
        findsNothing,
      );
      expect(
        find.byKey(const Key('destination-place-divider-with-cover')),
        findsNothing,
      );
    });
  });

  testWidgets('category chips only include available looking-for groups',
      (tester) async {
    final mock = MockClient((request) async {
      return _jsonOk({
        'items': [
          _place(
            id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
            slug: 'temple',
            nameEn: 'Temple',
            category: 'attraction',
          ),
        ],
        'total': 1,
        'limit': 20,
        'offset': 0,
      });
    });

    await tester.pumpWidget(
      _wrap(
        DestinationPlacesBrowseScreen(
          destinationLabel: 'Ubud',
          apiClient: _client(mock),
          destinationSlugs: const ['ubud'],
          initialLookingFor: ExploreLookingFor.attractions,
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('destination-places-chip-all')), findsOneWidget);
    expect(
      find.byKey(const Key('destination-places-chip-attractions')),
      findsOneWidget,
    );
    expect(find.byKey(const Key('destination-places-chip-dining')), findsNothing);
    expect(
      find.byKey(const Key('destination-places-browse-attractions')),
      findsOneWidget,
    );
  });

  testWidgets('place short copy keeps English and directs Arabic fallback',
      (tester) async {
    final mock = MockClient((request) async {
      if (request.url.path.startsWith('/v1/destinations/')) {
        return _jsonOk(_detailPayload(slug: 'ubud', nameEn: 'Ubud'));
      }
      return _jsonOk({
        'items': [
          _place(
            id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
            slug: 'english-place',
            nameEn: 'English Place',
            category: 'attraction',
            shortDescriptionEn: 'English short',
            shortDescriptionAr: 'وصف لا يُعرض',
          ),
          _place(
            id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
            slug: 'arabic-place',
            nameEn: 'Arabic Place',
            category: 'restaurant',
            shortDescriptionEn: '  ',
            shortDescriptionAr: 'وصف عربي',
          ),
        ],
        'total': 2,
        'limit': 20,
        'offset': 0,
      });
    });

    await tester.pumpWidget(
      _wrap(
        DestinationOverviewScreen(
          slug: 'ubud',
          apiClient: _client(mock),
        ),
      ),
    );
    await tester.pumpAndSettle();
    final explore =
        find.byKey(const Key('destination-story-explore-places-ubud'));
    await tester.ensureVisible(explore);
    await tester.pumpAndSettle();
    await tester.tap(explore);
    await tester.pumpAndSettle();

    expect(find.text('English short'), findsOneWidget);
    expect(find.text('وصف لا يُعرض'), findsNothing);
    expect(find.text('وصف عربي'), findsOneWidget);
    expect(
      tester.widget<Text>(find.text('English short')).textDirection,
      TextDirection.ltr,
    );
    expect(
      tester.widget<Text>(find.text('وصف عربي')).textDirection,
      TextDirection.rtl,
    );
  });
}
