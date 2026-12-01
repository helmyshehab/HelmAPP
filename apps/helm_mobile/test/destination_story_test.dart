import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/discover/destination_detail.dart';
import 'package:helm_mobile/discover/destination_group.dart';
import 'package:helm_mobile/discover/destination_group_screen.dart';
import 'package:helm_mobile/discover/destination_list_item.dart';
import 'package:helm_mobile/discover/destination_overview_screen.dart';
import 'package:helm_mobile/discover/destination_story_adapters.dart';
import 'package:helm_mobile/discover/destination_story_model.dart';
import 'package:helm_mobile/discover/place_list_item.dart';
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

DestinationListItem _member({
  required String slug,
  required String nameEn,
  String? coverUrl,
  String id = '11111111-1111-1111-1111-111111111111',
}) {
  return DestinationListItem.fromJson({
    'id': id,
    'slug': slug,
    'nameEn': nameEn,
    'nameAr': nameEn,
    'countryCode': 'ID',
    'status': 'published',
    if (coverUrl != null)
      'cover': {'url': coverUrl, 'altTextEn': '$nameEn cover'},
  });
}

Map<String, dynamic> _detail({
  required String slug,
  required String nameEn,
  String? summaryEn,
  String? descriptionEn,
  String? coverUrl,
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
    'tags': const <String>['culture'],
    'status': 'published',
    if (coverUrl != null)
      'cover': {'url': coverUrl, 'altTextEn': '$nameEn hero'},
  };
}

Map<String, dynamic> _place({
  required String id,
  required String slug,
  required String nameEn,
  required String category,
  String? coverUrl,
}) {
  return {
    'id': id,
    'slug': slug,
    'nameEn': nameEn,
    'nameAr': nameEn,
    'category': category,
    'status': 'published',
    if (coverUrl != null)
      'cover': {'url': coverUrl, 'altTextEn': nameEn},
  };
}

void main() {
  group('editorial copy + adapters', () {
    test('omits technical group summaries', () {
      expect(
        isTravelerFacingEditorialCopy(
          'Build my trip opens from any Bali area. Overnight bases today are Ubud.',
        ),
        isFalse,
      );
      expect(
        isTravelerFacingEditorialCopy('Temples, rice terraces, and crafts.'),
        isTrue,
      );
    });

    test('flags internal catalog descriptions without replacing them', () {
      expect(
        looksLikeInternalCatalogDescription('Seaview Jomtien Hotel lead'),
        isTrue,
      );
      expect(
        looksLikeInternalCatalogDescription('Staging smoke draft place notes'),
        isTrue,
      );
      expect(
        looksLikeInternalCatalogDescription(
          'Distinctive luxury tented-camp stay in the Ubud jungle hinterland.',
        ),
        isFalse,
      );
      expect(
        isTravelerFacingEditorialCopy('Seaview Jomtien Hotel lead'),
        isFalse,
      );
    });

    test('group adapter shows all members including those without covers', () {
      final group = DestinationGroupView(
        definition: destinationGroupById('bali')!,
        members: [
          _member(
            id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
            slug: 'ubud',
            nameEn: 'Ubud',
            coverUrl: 'https://cdn.example.com/ubud.jpg',
          ),
          _member(
            id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
            slug: 'canggu',
            nameEn: 'Canggu',
          ),
        ],
      );
      final story = destinationStoryFromGroup(group: group, showBuildCta: true);
      expect(story.hasHero, isTrue);
      expect(story.areas, hasLength(2));
      expect(story.areas.map((a) => a.slug), ['ubud', 'canggu']);
      expect(story.tagline, isNull);
      expect(story.showBuildCta, isTrue);
    });

    test('leaf adapter uses compact header when cover missing', () {
      final detail = DestinationDetail.fromJson(
        _detail(
          slug: 'ubud',
          nameEn: 'Ubud',
          summaryEn: 'Cultural heart of Bali',
          descriptionEn: 'Cultural heart of Bali',
        ),
      );
      final story = destinationStoryFromOverview(detail: detail);
      expect(story.hasHero, isFalse);
      expect(story.tagline, 'Cultural heart of Bali');
      expect(story.introduction, isNull);
      expect(story.hasAreas, isFalse);
      expect(story.hasInterests, isFalse);
    });

    test('interests require photographic covers and map to looking-for groups',
        () {
      final places = [
        PlaceListItem.fromJson(
          _place(
            id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
            slug: 'temple',
            nameEn: 'Temple',
            category: 'attraction',
            coverUrl: 'https://cdn.example.com/temple.jpg',
          ),
        ),
        PlaceListItem.fromJson(
          _place(
            id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
            slug: 'cafe',
            nameEn: 'Cafe',
            category: 'cafe',
          ),
        ),
      ];
      final interests = destinationStoryInterestsFromPlaces(places);
      expect(interests, hasLength(1));
      expect(interests.single.labelEn, 'Attractions');
      expect(interests.single.places, hasLength(1));
    });
  });

  group('widgets', () {
    testWidgets('leaf overview renders hero, tagline, and Build handoff',
        (tester) async {
      await withTestNetworkImages(() async {
        var built = false;
        final mock = MockClient((request) async {
          if (request.url.path == '/v1/destinations/ubud') {
            return _jsonOk(
              _detail(
                slug: 'ubud',
                nameEn: 'Ubud',
                summaryEn: 'Cultural heart of Bali',
                descriptionEn: 'Temples and terraces.',
                coverUrl: 'https://cdn.example.com/ubud.jpg',
              ),
            );
          }
          return _jsonOk({'items': [], 'total': 0, 'limit': 20, 'offset': 0});
        });

        await tester.pumpWidget(
          _wrap(
            DestinationOverviewScreen(
              slug: 'ubud',
              apiClient: _client(mock),
              onBuildTrip: () => built = true,
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.byKey(const Key('destination-story-hero')), findsOneWidget);
        expect(find.text('Cultural heart of Bali'), findsOneWidget);
        expect(find.text('Temples and terraces.'), findsOneWidget);
        expect(
          find.byKey(const Key('destination-story-sides-heading-ubud')),
          findsNothing,
        );
        final buildKey = find.byKey(const Key('destination-story-build-ubud'));
        await tester.ensureVisible(buildKey);
        await tester.pumpAndSettle();
        await tester.tap(buildKey);
        await tester.pumpAndSettle();
        expect(built, isTrue);
      });
    });

    testWidgets('leaf without cover uses compact header and hides empty sections',
        (tester) async {
      final mock = MockClient((request) async {
        if (request.url.path.startsWith('/v1/destinations/')) {
          return _jsonOk(_detail(slug: 'ubud', nameEn: 'Ubud'));
        }
        return _jsonOk({'items': [], 'total': 0, 'limit': 20, 'offset': 0});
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

      expect(
        find.byKey(const Key('destination-story-compact-header-ubud')),
        findsOneWidget,
      );
      expect(find.byKey(const Key('destination-story-hero')), findsNothing);
      expect(
        find.byKey(const Key('destination-story-escape-heading-ubud')),
        findsNothing,
      );
      expect(
        find.byKey(const Key('destination-story-explore-places-ubud')),
        findsNothing,
      );
      expect(
        find.byKey(const Key('destination-story-build-ubud')),
        findsNothing,
      );
    });

    testWidgets('group screen lists all published areas and opens a member',
        (tester) async {
      await withTestNetworkImages(() async {
        DestinationListItem? selected;
        final group = DestinationGroupView(
          definition: destinationGroupById('bali')!,
          members: [
            _member(
              id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
              slug: 'ubud',
              nameEn: 'Ubud',
              coverUrl: 'https://cdn.example.com/ubud.jpg',
            ),
            _member(
              id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
              slug: 'canggu',
              nameEn: 'Canggu',
            ),
          ],
        );
        final mock = MockClient((request) async {
          expect(request.url.path, '/v1/catalog/places');
          return _jsonOk({'items': [], 'total': 0, 'limit': 20, 'offset': 0});
        });

        await tester.pumpWidget(
          _wrap(
            DestinationGroupScreen(
              group: group,
              apiClient: _client(mock),
              onDestinationSelected: (item) => selected = item,
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(
          find.byKey(const Key('explore-group-screen-bali')),
          findsOneWidget,
        );
        expect(
          find.byKey(const Key('destination-story-sides-heading-bali')),
          findsOneWidget,
        );
        expect(find.byKey(const Key('discover-item-ubud')), findsOneWidget);
        expect(find.byKey(const Key('discover-item-canggu')), findsOneWidget);
        expect(find.text('Different sides of Bali, Indonesia'), findsOneWidget);

        final canggu = find.byKey(const Key('discover-item-canggu'));
        await tester.ensureVisible(canggu);
        await tester.pumpAndSettle();
        await tester.tap(canggu);
        await tester.pumpAndSettle();
        expect(selected?.slug, 'canggu');
      });
    });

    testWidgets('group Build CTA preserves callback', (tester) async {
      var built = false;
      final group = DestinationGroupView(
        definition: destinationGroupById('bali')!,
        members: [
          _member(slug: 'ubud', nameEn: 'Ubud'),
        ],
      );
      final mock = MockClient(
        (_) async =>
            _jsonOk({'items': [], 'total': 0, 'limit': 20, 'offset': 0}),
      );

      await tester.pumpWidget(
        _wrap(
          DestinationGroupScreen(
            group: group,
            apiClient: _client(mock),
            onDestinationSelected: (_) {},
            onBuildTrip: () => built = true,
          ),
        ),
      );
      await tester.pumpAndSettle();

      final buildKey = find.byKey(const Key('destination-story-build-bali'));
      await tester.ensureVisible(buildKey);
      await tester.pumpAndSettle();
      await tester.tap(buildKey);
      await tester.pumpAndSettle();
      expect(built, isTrue);
    });
  });
}
