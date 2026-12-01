import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/tabs/discover_tab.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  testWidgets('debounced search hides the dashboard and clear restores it',
      (tester) async {
    final destinationQueries = <String?>[];
    final mock = MockClient((request) async {
      if (request.url.path.contains('/geo/countries')) {
        return _json({
          'items': [
            {'code': 'ID', 'nameEn': 'Indonesia'},
          ],
          'total': 1,
          'limit': 100,
          'offset': 0,
        });
      }
      if (request.url.path.contains('/catalog/places') ||
          request.url.path.contains('/packages')) {
        return _json({'items': <Object>[], 'total': 0, 'limit': 20, 'offset': 0});
      }
      destinationQueries.add(request.url.queryParameters['q']);
      final q = request.url.queryParameters['q'];
      if (q == 'Ridge') {
        return _json({
          'items': [
            _destination('ridge', 'Ridge', tags: ['culture']),
          ],
          'total': 1,
          'limit': 12,
          'offset': 0,
        });
      }
      return _json({
        'items': [
          _destination('ubud', 'Ubud', tags: ['culture', 'adventure']),
        ],
        'total': 1,
        'limit': 12,
        'offset': 0,
      });
    });

    await tester.pumpWidget(_app(mock));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('explore-interest-section')), findsNothing);
    expect(find.byKey(const Key('explore-group-bali')), findsOneWidget);
    expect(find.byKey(const Key('discover-search-filters')), findsOneWidget);

    await tester.enterText(find.byKey(const Key('discover-search-field')), 'Ridge');
    await tester.pump(const Duration(milliseconds: 299));
    expect(destinationQueries, [null]);
    expect(find.byKey(const Key('explore-group-bali')), findsOneWidget);

    await tester.pump(const Duration(milliseconds: 1));
    await tester.pumpAndSettle();

    expect(destinationQueries, [null, 'Ridge']);
    expect(find.byKey(const Key('explore-search-destinations')), findsOneWidget);
    expect(find.byKey(const Key('discover-item-ridge')), findsOneWidget);
    expect(find.byKey(const Key('explore-group-bali')), findsNothing);
    expect(find.byKey(const Key('discover-globe-status')), findsNothing);

    await tester.tap(find.byKey(const Key('discover-search-clear')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('explore-group-bali')), findsOneWidget);
    expect(find.byKey(const Key('explore-search-destinations')), findsNothing);
    expect(find.byKey(const Key('discover-search-clear')), findsNothing);
  });

  testWidgets('multi-interest filters union results and restore on reset',
      (tester) async {
    final placeQueries = <Map<String, String>>[];
    final mock = MockClient((request) async {
      if (request.url.path.contains('/geo/countries')) {
        return _json({
          'items': [
            {'code': 'ID', 'nameEn': 'Indonesia'},
          ],
          'total': 1,
          'limit': 100,
          'offset': 0,
        });
      }
      if (request.url.path.contains('/catalog/tags')) {
        return _json({
          'items': [
            {'slug': 'culture', 'nameEn': 'Culture'},
            {'slug': 'adventure', 'nameEn': 'Adventure'},
          ],
        });
      }
      if (request.url.path.contains('/packages')) {
        return _json({'items': <Object>[]});
      }
      if (request.url.path.contains('/catalog/places')) {
        placeQueries.add(Map<String, String>.from(request.url.queryParameters));
        final subcategory = request.url.queryParameters['subcategory'];
        final category = request.url.queryParameters['category'];
        if (request.url.queryParameters['limit'] == '100' && category == null) {
          return _json({
            'items': [
              _place('warung', 'Warung', 'restaurant'),
              _place('kayak', 'Kayak', 'activity', subcategory: 'kayak'),
            ],
            'total': 2,
            'limit': 100,
            'offset': 0,
          });
        }
        if (category == 'restaurant' || subcategory == 'cooking_class') {
          return _json({
            'items': [_place('warung', 'Warung', 'restaurant')],
            'total': 1,
            'limit': 100,
            'offset': 0,
          });
        }
        if (subcategory == 'kayak') {
          return _json({
            'items': [
              _place('kayak', 'Kayak', 'activity', subcategory: 'kayak'),
            ],
            'total': 1,
            'limit': 100,
            'offset': 0,
          });
        }
        return _json({
          'items': <Object>[],
          'total': 0,
          'limit': 100,
          'offset': 0,
        });
      }
      return _json({
        'items': [
          _destination('ubud', 'Ubud', tags: ['adventure', 'culture', 'food']),
          _destination('pattaya', 'Pattaya', tags: ['nightlife']),
        ],
        'total': 2,
        'limit': 100,
        'offset': 0,
      });
    });

    await tester.pumpWidget(_app(mock));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const Key('discover-search-filters')));
    await tester.pumpAndSettle();

    final sheetScroll = find.descendant(
      of: find.byKey(const Key('explore-filter-sheet')),
      matching: find.byType(Scrollable),
    );
    await tester.scrollUntilVisible(
      find.byKey(const Key('explore-filter-interest-adventure')),
      120,
      scrollable: sheetScroll,
    );
    expect(find.byKey(const Key('explore-filter-interest-adventure')), findsOneWidget);
    expect(find.byKey(const Key('explore-filter-rating-4')), findsNothing);

    await tester.tap(find.byKey(const Key('explore-filter-interest-food')));
    await tester.tap(find.byKey(const Key('explore-filter-interest-adventure')));
    await tester.tap(find.byKey(const Key('explore-filter-show')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('discover-item-ubud')), findsOneWidget);
    expect(find.byKey(const Key('discover-item-pattaya')), findsNothing);
    expect(find.byKey(const Key('discover-place-warung')), findsOneWidget);
    expect(find.byKey(const Key('discover-place-kayak')), findsOneWidget);
    expect(find.byKey(const Key('discover-search-filter-count')), findsOneWidget);
    expect(
      placeQueries.where((query) => query['category'] == 'restaurant'),
      isNotEmpty,
    );
    expect(
      placeQueries.where((query) => query['subcategory'] == 'kayak'),
      isNotEmpty,
    );

    await tester.tap(find.byKey(const Key('discover-search-filters')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('explore-filter-reset')));
    await tester.tap(find.byKey(const Key('explore-filter-show')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('explore-group-bali')), findsOneWidget);
    expect(find.byKey(const Key('explore-search-destinations')), findsNothing);
    expect(find.byKey(const Key('discover-search-filter-count')), findsNothing);
  });

  testWidgets('accommodation rating sort is conditional and destinations drop out',
      (tester) async {
    final placeQueries = <Map<String, String>>[];
    final mock = MockClient((request) async {
      if (request.url.path.contains('/geo/countries')) {
        return _json({'items': <Object>[], 'total': 0, 'limit': 100, 'offset': 0});
      }
      if (request.url.path.contains('/catalog/tags')) {
        return _json({'items': <Object>[]});
      }
      if (request.url.path.contains('/packages')) {
        return _json({'items': <Object>[]});
      }
      if (request.url.path.contains('/catalog/places')) {
        placeQueries.add(Map<String, String>.from(request.url.queryParameters));
        return _json({
          'items': [
            _place(
              'hotel',
              'Hotel',
              'accommodation',
              subcategory: 'hotel',
              rating: 4.5,
              scale: 5,
              source: 'Tripadvisor',
            ),
          ],
          'total': 1,
          'limit': 100,
          'offset': 0,
        });
      }
      return _json({
        'items': [
          _destination('ubud', 'Ubud', featured: true),
        ],
        'total': 1,
        'limit': 100,
        'offset': 0,
      });
    });

    await tester.pumpWidget(_app(mock, theme: HelmTheme.dark()));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('discover-search-filters')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('explore-filter-rating-4')), findsNothing);
    await tester.tap(find.byKey(const Key('explore-filter-category-accommodation')));
    await tester.pumpAndSettle();
    final sheetScroll = find.descendant(
      of: find.byKey(const Key('explore-filter-sheet')),
      matching: find.byType(Scrollable),
    );
    await tester.scrollUntilVisible(
      find.byKey(const Key('explore-filter-rating-4')),
      120,
      scrollable: sheetScroll,
    );
    expect(find.byKey(const Key('explore-filter-rating-4')), findsOneWidget);
    await tester.tap(find.byKey(const Key('explore-filter-rating-4')));
    await tester.scrollUntilVisible(
      find.byKey(const Key('explore-filter-sort-rating')),
      120,
      scrollable: sheetScroll,
    );
    expect(find.byKey(const Key('explore-filter-sort-rating')), findsOneWidget);
    await tester.tap(find.byKey(const Key('explore-filter-sort-rating')));
    await tester.tap(find.byKey(const Key('explore-filter-show')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('explore-search-destinations')), findsNothing);
    expect(find.byKey(const Key('explore-search-packages')), findsNothing);
    expect(find.byKey(const Key('discover-place-hotel')), findsOneWidget);
    final rated = placeQueries.last;
    expect(rated['category'], 'accommodation');
    expect(rated['minRating'], '4');
    expect(rated['sort'], 'rating');
  });

  testWidgets('a stale search response does not replace the newer query',
      (tester) async {
    var destinationCalls = 0;
    final mock = MockClient((request) async {
      if (request.url.path.contains('/geo/countries')) {
        return _json({'items': <Object>[], 'total': 0, 'limit': 100, 'offset': 0});
      }
      if (request.url.path.contains('/catalog/places') ||
          request.url.path.contains('/packages')) {
        return _json({'items': <Object>[], 'total': 0, 'limit': 20, 'offset': 0});
      }
      destinationCalls += 1;
      final q = request.url.queryParameters['q'];
      if (q == 'slow') {
        await Future<void>.delayed(const Duration(milliseconds: 400));
        return _json({
          'items': [_destination('slow', 'Slow', tags: ['culture'])],
          'total': 1,
          'limit': 12,
          'offset': 0,
        });
      }
      if (q == 'fast') {
        return _json({
          'items': [_destination('fast', 'Fast', tags: ['culture'])],
          'total': 1,
          'limit': 12,
          'offset': 0,
        });
      }
      return _json({
        'items': [_destination('ubud', 'Ubud')],
        'total': 1,
        'limit': 12,
        'offset': 0,
      });
    });

    await tester.pumpWidget(_app(mock));
    await tester.pumpAndSettle();

    await tester.enterText(find.byKey(const Key('discover-search-field')), 'slow');
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pump();
    await tester.enterText(find.byKey(const Key('discover-search-field')), 'fast');
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('discover-item-fast')), findsOneWidget);
    expect(find.byKey(const Key('discover-item-slow')), findsNothing);
    expect(destinationCalls, greaterThan(1));
  });
}

Widget _app(MockClient mock, {ThemeData? theme}) {
  return MaterialApp(
    theme: theme ?? HelmTheme.light(),
    home: Scaffold(
      body: DiscoverTab(
        apiClient: HelmApiClient(
          baseUrl: 'https://api.test',
          httpClient: mock,
        ),
      ),
    ),
  );
}

http.Response _json(Object body) => http.Response(
      jsonEncode(body),
      200,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

Map<String, Object?> _destination(
  String slug,
  String name, {
  List<String> tags = const [],
  bool featured = false,
}) {
  return {
    'id': slug,
    'slug': slug,
    'nameEn': name,
    'countryCode': 'ID',
    'tags': tags,
    'isFeatured': featured,
    'status': 'published',
  };
}

Map<String, Object?> _place(
  String slug,
  String name,
  String category, {
  String? subcategory,
  double? rating,
  double? scale,
  String? source,
}) {
  return {
    'id': slug,
    'slug': slug,
    'nameEn': name,
    'category': category,
    'subcategory': subcategory,
    'destinationSlug': 'ubud',
    'ratingValue': rating,
    'ratingScale': scale,
    'ratingSource': source,
    'status': 'published',
  };
}
