import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/discover/destination_places_browse_screen.dart';
import 'package:helm_mobile/discover/place_detail.dart';
import 'package:helm_mobile/discover/place_detail_screen.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'support/test_network_images.dart';

Widget _wrap(Widget child) => MaterialApp(home: child);

HelmApiClient _client(MockClient mock) =>
    HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

http.Response _jsonOk(Object body) => http.Response(
      jsonEncode(body),
      200,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

Map<String, dynamic> _placeDetailPayload({
  required String slug,
  required String nameEn,
  String category = 'restaurant',
  Map<String, dynamic>? details,
}) {
  return {
    'id': 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    'slug': slug,
    'nameEn': nameEn,
    'nameAr': 'مقهى',
    'category': category,
    'destinationSlug': 'phuket',
    'shortDescriptionEn': 'Hillside cafe overlooking the bay.',
    'descriptionEn': 'Open late afternoon with vegetarian options.',
    'websiteUrl': 'https://example.com/cafe',
    'addressText': '255 Phrabaramee Rd, Patong',
    'status': 'published',
    'cover': {
      'url': 'https://cdn.example.com/places/cafe.jpg',
      'altTextEn': '$nameEn cover',
    },
    'details': details ??
        {
          'type': 'dining',
          'cuisineTypes': ['thai', 'cafe'],
          'mealTypes': ['lunch'],
          'dietaryOptions': ['vegetarian'],
          'openingHours': {
            'daily': {'start': '10:30', 'end': '19:30'},
          },
        },
  };
}

void main() {
  test('PlaceDetail parses dining details and daily hours', () {
    final detail = PlaceDetail.fromJson(_placeDetailPayload(
      slug: 'cafe-phuket-viewpoint',
      nameEn: 'Cafe Phuket Viewpoint',
    ));

    expect(detail.isDining, isTrue);
    expect(detail.dining, isNotNull);
    expect(detail.dining!.cuisineTypes, ['thai', 'cafe']);
    expect(detail.dining!.openingHoursSummary, 'Open daily · 10:30-19:30');
    expect(isDiningPlaceCategory('cafe'), isTrue);
    expect(isDiningPlaceCategory('attraction'), isFalse);
  });

  test('PlaceDetail keeps dining after jsonEncode roundtrip', () {
    final encoded = jsonEncode(_placeDetailPayload(
      slug: 'cafe-phuket-viewpoint',
      nameEn: 'Cafe Phuket Viewpoint',
      category: 'cafe',
    ));
    final decoded = jsonDecode(encoded) as Map<String, dynamic>;
    final detail = PlaceDetail.fromJson(decoded);
    expect(decoded['details'], isA<Map>());
    expect(detail.dining, isNotNull);
    expect(detail.dining!.cuisineTypes, isNotEmpty);
    expect(detail.dining!.openingHoursSummary, isNotNull);
  });

  test('summarizeOpeningHours handles weekly windows', () {
    final summary = summarizeOpeningHours({
      'weekly': {
        'mon': {'closed': true},
        'tue': {
          'windows': [
            {'start': '17:00', 'end': '23:59'},
          ],
        },
      },
    });
    expect(summary, 'Mon closed · Tue 17:00-23:59');
  });

  testWidgets('PlaceDetailScreen loads dining fields', (tester) async {
    await withTestNetworkImages(() async {
      final mock = MockClient((request) async {
        expect(request.url.path, '/v1/catalog/places/cafe-phuket-viewpoint');
        return _jsonOk(
          _placeDetailPayload(
            slug: 'cafe-phuket-viewpoint',
            nameEn: 'Cafe Phuket Viewpoint',
            category: 'cafe',
          ),
        );
      });

      await tester.pumpWidget(
        _wrap(
          PlaceDetailScreen(
            slug: 'cafe-phuket-viewpoint',
            apiClient: _client(mock),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(
        find.byKey(const Key('place-detail-cafe-phuket-viewpoint')),
        findsOneWidget,
      );
      expect(find.text('Cafe Phuket Viewpoint'), findsWidgets);
      expect(
        find.byKey(const Key('place-detail-chips-cafe-phuket-viewpoint')),
        findsOneWidget,
      );
      expect(find.text('thai'), findsOneWidget);
      expect(find.text('vegetarian'), findsOneWidget);
      expect(
        find.byKey(const Key('place-detail-hours-cafe-phuket-viewpoint')),
        findsOneWidget,
      );
      expect(find.text('Open daily · 10:30-19:30'), findsOneWidget);
      expect(find.text('255 Phrabaramee Rd, Patong'), findsOneWidget);
    });
  });

  testWidgets('dining browse card opens place detail', (tester) async {
    await withTestNetworkImages(() async {
      final mock = MockClient((request) async {
        if (request.url.path == '/v1/catalog/places/cafe-phuket-viewpoint') {
          return _jsonOk(
            _placeDetailPayload(
              slug: 'cafe-phuket-viewpoint',
              nameEn: 'Cafe Phuket Viewpoint',
              category: 'cafe',
            ),
          );
        }
        expect(request.url.path, '/v1/catalog/places');
        return _jsonOk({
          'items': [
            {
              'id': 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
              'slug': 'cafe-phuket-viewpoint',
              'nameEn': 'Cafe Phuket Viewpoint',
              'nameAr': null,
              'category': 'cafe',
              'destinationSlug': 'phuket',
              'shortDescriptionEn': 'Hillside cafe overlooking the bay.',
              'status': 'published',
            },
            {
              'id': 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
              'slug': 'wat-chalong',
              'nameEn': 'Wat Chalong',
              'nameAr': null,
              'category': 'attraction',
              'destinationSlug': 'phuket',
              'status': 'published',
            },
          ],
          'total': 2,
          'limit': 20,
          'offset': 0,
        });
      });

      await tester.pumpWidget(
        _wrap(
          DestinationPlacesBrowseScreen(
            destinationLabel: 'Phuket',
            apiClient: _client(mock),
            destinationSlugs: const ['phuket'],
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(
        find.byKey(const Key('destination-place-tap-cafe-phuket-viewpoint')),
      );
      await tester.pumpAndSettle();

      expect(
        find.byKey(const Key('place-detail-cafe-phuket-viewpoint')),
        findsOneWidget,
      );
      expect(
        find.byKey(const Key('destination-place-tap-wat-chalong')),
        findsNothing,
      );
    });
  });

  testWidgets('place load failure hides internals and Retry reloads',
      (tester) async {
    var calls = 0;
    final mock = MockClient((request) async {
      calls += 1;
      if (calls == 1) {
        return http.Response('Exception: boom\n#0      HttpClient', 500);
      }
      return _jsonOk(
        _placeDetailPayload(
          slug: 'cafe-phuket-viewpoint',
          nameEn: 'Cafe Phuket Viewpoint',
          category: 'cafe',
        ),
      );
    });

    await tester.pumpWidget(
      _wrap(
        PlaceDetailScreen(
          slug: 'cafe-phuket-viewpoint',
          apiClient: _client(mock),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('place-detail-failure')), findsOneWidget);
    expect(find.text('Check your connection and try again.'), findsOneWidget);
    expect(find.byKey(const Key('place-detail-retry')), findsOneWidget);
    expect(find.textContaining('boom'), findsNothing);
    expect(find.textContaining('failed:'), findsNothing);
    expect(find.textContaining('Exception'), findsNothing);
    expect(find.textContaining('#0'), findsNothing);

    await tester.tap(find.byKey(const Key('place-detail-retry')));
    await tester.pumpAndSettle();

    expect(calls, 2);
    expect(
      find.byKey(const Key('place-detail-cafe-phuket-viewpoint')),
      findsOneWidget,
    );
  });
}
