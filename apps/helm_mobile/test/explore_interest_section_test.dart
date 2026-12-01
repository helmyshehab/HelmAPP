import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/tabs/discover_tab.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

Widget _wrap(Widget child) {
  return MaterialApp(
    theme: HelmTheme.light(),
    home: Scaffold(body: child),
  );
}

http.Response _jsonOk(Object body) => http.Response(
      jsonEncode(body),
      200,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

void main() {
  testWidgets(
    'Explore dashboard keeps search and groups without the interest block',
    (tester) async {
      final mock = MockClient((request) async {
        if (request.url.path.contains('/geo/countries')) {
          return _jsonOk({
            'items': <Object>[],
            'total': 0,
            'limit': 100,
            'offset': 0,
          });
        }
        if (request.url.path.contains('/catalog/places')) {
          return _jsonOk({
            'items': [
              {
                'id': 'donna',
                'slug': 'ubud-donna',
                'nameEn': 'Donna',
                'category': 'bar',
                'shortDescriptionEn': 'Cocktail bar in central Ubud.',
              },
            ],
            'total': 1,
            'limit': 20,
            'offset': 0,
          });
        }
        return _jsonOk({
          'items': [
            {
              'id': '11111111-1111-1111-1111-111111111111',
              'slug': 'ubud',
              'nameEn': 'Ubud',
              'summaryEn': 'Cultural heart of Bali',
              'countryCode': 'ID',
              // Omit coordinates so the globe has no endless ticker in tests.
              'tags': ['culture', 'nightlife'],
              'status': 'published',
            },
          ],
          'total': 1,
          'limit': 20,
          'offset': 0,
        });
      });

      await tester.pumpWidget(
        _wrap(
          DiscoverTab(
            apiClient: HelmApiClient(
              baseUrl: 'https://api.test',
              httpClient: mock,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('discover-search-field')), findsOneWidget);
      expect(find.byKey(const Key('explore-interest-section')), findsNothing);
      expect(find.byKey(const Key('discover-search-filters')), findsOneWidget);
      expect(find.byKey(const Key('explore-group-bali')), findsOneWidget);
    },
  );
}
