import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/tabs/discover_tab.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'support/test_network_images.dart';

/// Phone viewport used for Explore layout checks.
const Size explorePhone = Size(390, 844);

/// Storytelling area cards in [DestinationStoryTemplate] (_AreasRow / _AreaCard).
const Size exploreStoryAreaCard = Size(148, 168);

http.Response _jsonOk(Object body) => http.Response(
      jsonEncode(body),
      200,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

HelmApiClient _client(MockClient mock) =>
    HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

Future<void> _pumpExplore(
  WidgetTester tester, {
  required ThemeData theme,
  required Size viewport,
  bool includeCover = false,
}) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = viewport;
  addTearDown(tester.view.reset);
  final mock = MockClient((request) async {
    if (request.url.path.contains('/geo/countries')) {
      return _jsonOk({
        'items': [
          {'code': 'ID', 'nameEn': 'Indonesia'},
        ],
        'total': 1,
        'limit': 100,
        'offset': 0,
      });
    }
    if (request.url.path == '/v1/catalog/places') {
      return _jsonOk({
        'items': <Object>[],
        'total': 0,
        'limit': 20,
        'offset': 0,
      });
    }
    // Omit coordinates so the globe stays empty and does not keep a ticker.
    return _jsonOk({
      'items': [
        {
          'id': '11111111-1111-1111-1111-111111111111',
          'slug': 'ubud',
          'nameEn': 'Ubud',
          'nameAr': 'أوبود',
          'summaryEn': 'Central Bali cultural heart with temples and terraces.',
          'countryCode': 'ID',
          'status': 'published',
          if (includeCover)
            'cover': {
              'url': 'https://cdn.example.com/ubud.jpg',
              'altTextEn': 'Rice terraces near Ubud',
              'altTextAr': 'مدرجات الأرز قرب أوبود',
            },
        },
        {
          'id': '22222222-2222-2222-2222-222222222222',
          'slug': 'canggu',
          'nameEn': 'Canggu',
          'summaryEn': 'Surf towns and cafes on Bali’s southwest coast.',
          'countryCode': 'ID',
          'status': 'published',
        },
      ],
      'total': 2,
      'limit': 20,
      'offset': 0,
    });
  });

  await tester.pumpWidget(
    MaterialApp(
      theme: theme,
      home: Scaffold(
        body: DiscoverTab(apiClient: _client(mock)),
      ),
    ),
  );
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 100));
}

Future<void> _openBaliGroup(WidgetTester tester) async {
  expect(find.byKey(const Key('explore-group-bali')), findsOneWidget);
  await tester.tap(find.byKey(const Key('explore-group-bali')));
  await tester.pumpAndSettle();
  expect(find.byKey(const Key('explore-group-screen-bali')), findsOneWidget);
  expect(
    find.byKey(const Key('destination-story-sides-heading-bali')),
    findsOneWidget,
  );
  expect(find.text('Different sides of Bali, Indonesia'), findsOneWidget);
}

void main() {
  testWidgets('Explore 390x844 light: search integrated, no dropdown overflow',
      (tester) async {
    await _pumpExplore(
      tester,
      theme: HelmTheme.light(),
      viewport: explorePhone,
    );

    expect(tester.takeException(), isNull);
    expect(find.byKey(const Key('explore-heading')), findsOneWidget);
    expect(find.byKey(const Key('discover-search-field')), findsOneWidget);
    expect(find.byKey(const Key('discover-search-filters')), findsOneWidget);
    expect(find.byKey(const Key('explore-interest-section')), findsNothing);
    expect(find.text('Search'), findsNothing);
    expect(find.widgetWithText(FilledButton, 'Search'), findsNothing);
    expect(find.byKey(const Key('discover-globe-picker')), findsNothing);
    expect(find.byKey(const Key('explore-group-bali')), findsOneWidget);
    expect(find.text("Through HELM's eyes."), findsOneWidget);
    final searchTop =
        tester.getTopLeft(find.byKey(const Key('discover-search-field'))).dy;
    final sectionTop =
        tester.getTopLeft(find.byKey(const Key('explore-section-heading'))).dy;
    expect(searchTop, lessThan(sectionTop));
    expect(
      tester
          .widget<Text>(find.byKey(const Key('explore-section-subtitle')))
          .style
          ?.fontStyle,
      FontStyle.italic,
    );

    final search = tester.getRect(find.byKey(const Key('discover-search-field')));
    expect(search.left, greaterThanOrEqualTo(0));
    expect(search.right, lessThanOrEqualTo(explorePhone.width));
    expect(search.width, greaterThan(200));

    final filterSize =
        tester.getSize(find.byKey(const Key('discover-search-filters')));
    expect(filterSize.width, greaterThanOrEqualTo(48));
    expect(filterSize.height, greaterThanOrEqualTo(48));
  });

  testWidgets('Explore 390x844 dark: rows use theme surface containers',
      (tester) async {
    await _pumpExplore(
      tester,
      theme: HelmTheme.dark(),
      viewport: explorePhone,
    );

    expect(tester.takeException(), isNull);
    await _openBaliGroup(tester);
    final row = tester.widget<Material>(
      find.byKey(const Key('discover-item-ubud')),
    );
    expect(row.color, HelmTheme.darkScheme.surface);

    expect(find.byKey(const Key('discover-search-field')), findsNothing);
    expect(find.byKey(const Key('discover-globe-picker')), findsNothing);
  });

  testWidgets('Explore 390x844 light: cover renders without breaking layout',
      (tester) async {
    await withTestNetworkImages(() async {
      await _pumpExplore(
        tester,
        theme: HelmTheme.light(),
        viewport: explorePhone,
        includeCover: true,
      );

      expect(tester.takeException(), isNull);
      expect(find.byKey(const Key('explore-group-bali')), findsOneWidget);
      expect(find.byType(Image), findsOneWidget);
      await _openBaliGroup(tester);
      expect(
        find.byKey(const Key('destination-story-area-cover-ubud')),
        findsOneWidget,
      );
      expect(
        tester
            .widget<Image>(
              find.byKey(const Key('destination-story-area-cover-ubud')),
            )
            .semanticLabel,
        'Rice terraces near Ubud',
      );

      final row = tester.getRect(find.byKey(const Key('discover-item-ubud')));
      expect(row.left, greaterThanOrEqualTo(0));
      expect(row.right, lessThanOrEqualTo(explorePhone.width + 0.5));
      expect(row.width, closeTo(exploreStoryAreaCard.width, 0.5));
      expect(row.height, closeTo(exploreStoryAreaCard.height, 0.5));

      final imageSize = tester.getSize(
        find.byKey(const Key('destination-story-area-cover-ubud')),
      );
      expect(imageSize.width, closeTo(exploreStoryAreaCard.width, 0.5));
      expect(imageSize.height, greaterThan(80));
      expect(imageSize.height, lessThan(exploreStoryAreaCard.height));

      // Area without cover stays selectable and omits the cover image key.
      final canggu =
          tester.getRect(find.byKey(const Key('discover-item-canggu')));
      expect(canggu.width, closeTo(exploreStoryAreaCard.width, 0.5));
      expect(canggu.height, closeTo(exploreStoryAreaCard.height, 0.5));
      expect(
        find.byKey(const Key('destination-story-area-cover-canggu')),
        findsNothing,
      );
      expect(find.text('Canggu'), findsOneWidget);
    });
  });

  testWidgets('Explore 390x844 dark: cover + missing cover coexist',
      (tester) async {
    await withTestNetworkImages(() async {
      await _pumpExplore(
        tester,
        theme: HelmTheme.dark(),
        viewport: explorePhone,
        includeCover: true,
      );

      expect(tester.takeException(), isNull);
      await _openBaliGroup(tester);
      expect(
        find.byKey(const Key('destination-story-area-cover-ubud')),
        findsOneWidget,
      );
      expect(
        find.byKey(const Key('destination-story-area-cover-canggu')),
        findsNothing,
      );
      expect(
        tester
            .widget<Material>(find.byKey(const Key('discover-item-ubud')))
            .color,
        HelmTheme.darkScheme.surface,
      );
      expect(
        tester
            .widget<Material>(find.byKey(const Key('discover-item-canggu')))
            .color,
        HelmTheme.darkScheme.surface,
      );
    });
  });

  for (final width in const <double>[320, 390, 1024, 1440]) {
    testWidgets(
        'Explore ${width.toInt()}dp: content maxWidth and bounded cover row',
        (tester) async {
      await withTestNetworkImages(() async {
        final viewport = Size(width, 900);
        await _pumpExplore(
          tester,
          theme: HelmTheme.light(),
          viewport: viewport,
          includeCover: true,
        );

        expect(tester.takeException(), isNull);

        final column =
            tester.getRect(find.byKey(const Key('explore-content-column')));
        expect(column.width, lessThanOrEqualTo(DiscoverTab.contentMaxWidth + 0.5));
        if (width > DiscoverTab.contentMaxWidth + 40) {
          expect(column.width, closeTo(DiscoverTab.contentMaxWidth, 0.5));
        }

        final heading = tester.getRect(find.byKey(const Key('explore-heading')));
        final search =
            tester.getRect(find.byKey(const Key('discover-search-field')));
        final group = tester.getRect(find.byKey(const Key('explore-group-bali')));
        expect(heading.left, closeTo(column.left, 1));
        expect(search.left, closeTo(column.left, 1));
        expect(group.left, closeTo(column.left, 1));
        expect(group.right, closeTo(column.right, 1));

        await _openBaliGroup(tester);
        final row = tester.getRect(find.byKey(const Key('discover-item-ubud')));
        expect(row.left, greaterThanOrEqualTo(0));
        expect(row.right, lessThanOrEqualTo(viewport.width + 0.5));
        expect(row.width, closeTo(exploreStoryAreaCard.width, 0.5));
        expect(row.height, closeTo(exploreStoryAreaCard.height, 0.5));

        final imageSize = tester.getSize(
          find.byKey(const Key('destination-story-area-cover-ubud')),
        );
        expect(imageSize.width, closeTo(exploreStoryAreaCard.width, 0.5));
        expect(imageSize.height, greaterThan(80));
        expect(imageSize.height, lessThan(exploreStoryAreaCard.height));
      });
    });
  }
}
