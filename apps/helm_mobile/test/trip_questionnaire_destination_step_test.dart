import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_questionnaire_destination_step.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

http.Response _json(Object body, {int status = 200}) => http.Response(
      jsonEncode(body),
      status,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

Map<String, dynamic> _dest({
  required String id,
  required String slug,
  required String nameEn,
  String countryCode = 'ID',
  bool featured = false,
  String? coverUrl,
}) =>
    {
      'id': id,
      'slug': slug,
      'nameEn': nameEn,
      'countryCode': countryCode,
      'isFeatured': featured,
      'status': 'published',
      if (coverUrl != null)
        'cover': {
          'url': coverUrl,
          'altTextEn': '$nameEn cover',
        },
    };

Future<void> _pumpPicker(
  WidgetTester tester, {
  required HelmApiClient client,
  required ValueNotifier<TripDestinationChoice> selected,
  ValueChanged<String>? onAreaSelected,
  String? selectedAreaSlug,
  ThemeData? theme,
  Size size = const Size(390, 844),
}) async {
  await tester.binding.setSurfaceSize(size);
  addTearDown(() => tester.binding.setSurfaceSize(null));
  await tester.pumpWidget(
    MaterialApp(
      theme: theme ?? HelmTheme.light(),
      home: Scaffold(
        body: AnimatedBuilder(
          animation: selected,
          builder: (context, _) {
            return SingleChildScrollView(
              child: TripQuestionnaireDestinationStep(
                // Preserve State across AnimatedBuilder selection rebuilds.
                key: const Key('trip-destination-step'),
                apiClient: client,
                selected: selected.value,
                selectedAreaSlug: selectedAreaSlug,
                onSelected: (next) => selected.value = next,
                onAreaSelected: onAreaSelected,
              ),
            );
          },
        ),
      ),
    ),
  );
  // First frame + post-frame featured load callback.
  await tester.pump();
  await tester.pump();
}

void main() {
  testWidgets('loads featured via featured=true and disables unsupported rows',
      (tester) async {
    final featuredCalls = <Uri>[];
    final mock = MockClient((request) async {
      if (request.url.path == '/v1/geo/countries') {
        return _json({
          'items': [
            {'code': 'ID', 'nameEn': 'Indonesia'},
            {'code': 'TR', 'nameEn': 'Türkiye'},
          ],
          'total': 2,
        });
      }
      if (request.url.path == '/v1/destinations') {
        featuredCalls.add(request.url);
        expect(request.url.queryParameters['featured'], 'true');
        return _json({
          'items': [
            _dest(
              id: '1',
              slug: 'ubud',
              nameEn: 'Ubud',
              featured: true,
            ),
            _dest(
              id: '3',
              slug: 'canggu',
              nameEn: 'Canggu',
              featured: true,
            ),
            _dest(
              id: '2',
              slug: 'istanbul',
              nameEn: 'Istanbul',
              countryCode: 'TR',
              featured: true,
            ),
          ],
          'total': 3,
          'limit': 12,
          'offset': 0,
        });
      }
      return http.Response('unexpected', 500);
    });
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);
    final selected = ValueNotifier(TripDestinationChoice.ubud);
    String? selectedArea;

    await _pumpPicker(
      tester,
      client: client,
      selected: selected,
      onAreaSelected: (slug) => selectedArea = slug,
    );
    await tester.pumpAndSettle();

    expect(featuredCalls, isNotEmpty);
    expect(find.byKey(const Key('trip-destination-featured')), findsOneWidget);
    expect(find.byKey(const Key('trip-destination-ubud')), findsOneWidget);
    expect(find.byKey(const Key('trip-destination-canggu')), findsOneWidget);
    expect(find.byKey(const Key('trip-destination-istanbul')), findsOneWidget);
    expect(find.text('Planning coming soon'), findsOneWidget);
    expect(find.textContaining('Day visits'), findsOneWidget);
    expect(find.text('Indonesia'), findsWidgets);
    expect(find.text('Türkiye'), findsOneWidget);

    await tester.tap(find.byKey(const Key('trip-destination-istanbul')));
    await tester.pump();
    expect(selected.value, TripDestinationChoice.ubud);

    await tester.tap(find.byKey(const Key('trip-destination-canggu')));
    await tester.pump();
    expect(selected.value, TripDestinationChoice.ubud);
    expect(selectedArea, 'canggu');

    await tester.tap(find.byKey(const Key('trip-destination-surprise')));
    await tester.pump();
    expect(selected.value, TripDestinationChoice.surprise);

    await tester.tap(find.byKey(const Key('trip-destination-ubud')));
    await tester.pump();
    expect(selected.value, TripDestinationChoice.ubud);
    expect(selectedArea, 'ubud');
  });

  testWidgets('browse-only Thailand cities stay unavailable in Build',
      (tester) async {
    final mock = MockClient((request) async {
      if (request.url.path == '/v1/geo/countries') {
        return _json({
          'items': [
            {'code': 'TH', 'nameEn': 'Thailand'},
          ],
          'total': 1,
        });
      }
      if (request.url.path == '/v1/destinations') {
        return _json({
          'items': [
            _dest(
              id: 'bkk',
              slug: 'bangkok',
              nameEn: 'Bangkok',
              countryCode: 'TH',
              featured: true,
            ),
            _dest(
              id: 'hkt',
              slug: 'phuket',
              nameEn: 'Phuket',
              countryCode: 'TH',
              featured: true,
            ),
            _dest(
              id: 'kbv',
              slug: 'krabi',
              nameEn: 'Krabi',
              countryCode: 'TH',
              featured: true,
            ),
          ],
          'total': 3,
          'limit': 12,
          'offset': 0,
        });
      }
      return http.Response('unexpected', 500);
    });
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);
    final selected = ValueNotifier(TripDestinationChoice.thailand);
    String? selectedArea;

    await _pumpPicker(
      tester,
      client: client,
      selected: selected,
      onAreaSelected: (slug) => selectedArea = slug,
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('trip-destination-bangkok')), findsOneWidget);
    expect(find.byKey(const Key('trip-destination-phuket')), findsOneWidget);
    expect(find.byKey(const Key('trip-destination-krabi')), findsOneWidget);
    expect(find.text('Planning coming soon'), findsOneWidget);

    await tester.tap(find.byKey(const Key('trip-destination-krabi')));
    await tester.pump();
    expect(selectedArea, isNull);

    await tester.tap(find.byKey(const Key('trip-destination-bangkok')));
    await tester.pump();
    expect(selected.value, TripDestinationChoice.thailand);
    expect(selectedArea, 'bangkok');
  });

  testWidgets('debounced search and browse pagination preserve selection',
      (tester) async {
    var browseCalls = 0;
    final mock = MockClient((request) async {
      if (request.url.path == '/v1/geo/countries') {
        return _json({'items': [], 'total': 0});
      }
      if (request.url.path == '/v1/destinations') {
        final featured = request.url.queryParameters['featured'] == 'true';
        if (featured) {
          return _json({
            'items': [
              _dest(id: '1', slug: 'ubud', nameEn: 'Ubud', featured: true),
            ],
            'total': 1,
          });
        }
        browseCalls += 1;
        final q = request.url.queryParameters['q'];
        final offset =
            int.tryParse(request.url.queryParameters['offset'] ?? '0') ?? 0;
        if (q == 'ub') {
          return _json({
            'items': [
              _dest(id: '1', slug: 'ubud', nameEn: 'Ubud'),
            ],
            'total': 1,
          });
        }
        if (offset == 0) {
          return _json({
            'items': [
              _dest(id: '1', slug: 'ubud', nameEn: 'Ubud'),
              _dest(
                id: '2',
                slug: 'istanbul',
                nameEn: 'Istanbul',
                countryCode: 'TR',
              ),
            ],
            'total': 3,
            'limit': 12,
            'offset': 0,
          });
        }
        return _json({
          'items': [
            _dest(
              id: '3',
              slug: 'cairo',
              nameEn: 'Cairo',
              countryCode: 'EG',
            ),
          ],
          'total': 3,
          'limit': 12,
          'offset': 2,
        });
      }
      return http.Response('unexpected', 500);
    });
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);
    final selected = ValueNotifier(TripDestinationChoice.ubud);

    await _pumpPicker(tester, client: client, selected: selected);
    await tester.pumpAndSettle();

    await tester.tap(find.text('Browse all destinations →'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('trip-destination-load-more')), findsOneWidget);

    await tester.tap(find.byKey(const Key('trip-destination-surprise')));
    await tester.pump();
    expect(selected.value, TripDestinationChoice.surprise);

    await tester.tap(find.byKey(const Key('trip-destination-load-more')));
    await tester.pumpAndSettle();
    expect(find.text('Cairo'), findsOneWidget);
    expect(selected.value, TripDestinationChoice.surprise);

    await tester.enterText(
      find.byKey(TripQuestionnaireDestinationStep.searchFieldKey),
      'ub',
    );
    await tester.pump(TripQuestionnaireDestinationStep.searchDebounce);
    await tester.pumpAndSettle();
    expect(find.text('Ubud'), findsWidgets);
    expect(selected.value, TripDestinationChoice.surprise);
    expect(browseCalls, greaterThan(0));
  });

  testWidgets('featured failure shows retry; works in light and dark',
      (tester) async {
    Future<void> clearTree() async {
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump();
    }

    Future<void> runTheme(ThemeData theme) async {
      await clearTree();
      var failFeatured = true;
      final mock = MockClient((request) async {
        if (request.url.path == '/v1/geo/countries') {
          return _json({'items': [], 'total': 0});
        }
        if (request.url.path == '/v1/destinations' &&
            request.url.queryParameters['featured'] == 'true') {
          if (failFeatured) {
            return http.Response('nope', 500);
          }
          return _json({
            'items': [
              _dest(id: '1', slug: 'ubud', nameEn: 'Ubud', featured: true),
            ],
            'total': 1,
          });
        }
        if (request.url.path == '/v1/destinations') {
          return _json({'items': [], 'total': 0});
        }
        return http.Response('unexpected', 500);
      });
      final client =
          HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);
      final selected = ValueNotifier(TripDestinationChoice.ubud);
      addTearDown(selected.dispose);

      await _pumpPicker(
        tester,
        client: client,
        selected: selected,
        theme: theme,
        size: const Size(320, 640),
      );
      await tester.pumpAndSettle();
      expect(
        find.text('Could not load featured destinations.'),
        findsOneWidget,
      );
      expect(
        find.byKey(TripQuestionnaireDestinationStep.retryKey),
        findsOneWidget,
      );

      failFeatured = false;
      await tester.tap(find.byKey(TripQuestionnaireDestinationStep.retryKey));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('trip-destination-ubud')), findsOneWidget);
      expect(tester.takeException(), isNull);
    }

    await runTheme(HelmTheme.light());
    await runTheme(HelmTheme.dark());
  });

  testWidgets('featured empty state shows empty copy', (tester) async {
    final mock = MockClient((request) async {
      if (request.url.path == '/v1/geo/countries') {
        return _json({'items': [], 'total': 0});
      }
      if (request.url.path == '/v1/destinations' &&
          request.url.queryParameters['featured'] == 'true') {
        return _json({'items': [], 'total': 0, 'limit': 12, 'offset': 0});
      }
      return http.Response('unexpected', 500);
    });
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);
    final selected = ValueNotifier(TripDestinationChoice.ubud);
    addTearDown(selected.dispose);

    await _pumpPicker(tester, client: client, selected: selected);
    await tester.pumpAndSettle();

    expect(find.text('No featured destinations yet.'), findsOneWidget);
    expect(find.byKey(const Key('trip-destination-ubud')), findsNothing);
    expect(find.byKey(const Key('trip-destination-surprise')), findsOneWidget);
  });

  testWidgets('missing cover uses landscape fallback thumb', (tester) async {
    final mock = MockClient((request) async {
      if (request.url.path == '/v1/geo/countries') {
        return _json({
          'items': [
            {'code': 'ID', 'nameEn': 'Indonesia'},
          ],
          'total': 1,
        });
      }
      if (request.url.path == '/v1/destinations' &&
          request.url.queryParameters['featured'] == 'true') {
        return _json({
          'items': [
            // No cover payload → compact row uses _CoverFallback.
            _dest(id: '1', slug: 'ubud', nameEn: 'Ubud', featured: true),
          ],
          'total': 1,
        });
      }
      return http.Response('unexpected', 500);
    });
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);
    final selected = ValueNotifier(TripDestinationChoice.ubud);
    addTearDown(selected.dispose);

    await _pumpPicker(tester, client: client, selected: selected);
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('trip-destination-ubud')), findsOneWidget);
    expect(find.byIcon(Icons.landscape_outlined), findsOneWidget);
    expect(find.byType(Image), findsNothing);
  });

  testWidgets('wide destination step layout stays exception-free',
      (tester) async {
    final mock = MockClient((request) async {
      if (request.url.path == '/v1/geo/countries') {
        return _json({
          'items': [
            {'code': 'ID', 'nameEn': 'Indonesia'},
            {'code': 'TR', 'nameEn': 'Türkiye'},
          ],
          'total': 2,
        });
      }
      if (request.url.path == '/v1/destinations' &&
          request.url.queryParameters['featured'] == 'true') {
        return _json({
          'items': [
            _dest(id: '1', slug: 'ubud', nameEn: 'Ubud', featured: true),
            _dest(
              id: '2',
              slug: 'istanbul',
              nameEn: 'Istanbul',
              countryCode: 'TR',
              featured: true,
            ),
          ],
          'total': 2,
        });
      }
      return http.Response('unexpected', 500);
    });
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);
    final selected = ValueNotifier(TripDestinationChoice.ubud);
    addTearDown(selected.dispose);

    await _pumpPicker(
      tester,
      client: client,
      selected: selected,
      size: const Size(1024, 768),
    );
    await tester.pumpAndSettle();

    expect(tester.takeException(), isNull);
    expect(find.byKey(const Key('trip-destination-featured')), findsOneWidget);
    expect(find.byKey(const Key('trip-destination-ubud')), findsOneWidget);
    expect(find.byKey(const Key('trip-destination-istanbul')), findsOneWidget);
    expect(find.byKey(const Key('trip-destination-surprise')), findsOneWidget);
    expect(find.text('Browse all destinations →'), findsOneWidget);

    final ubudBox = tester.getSize(find.byKey(const Key('trip-destination-ubud')));
    expect(ubudBox.width, greaterThan(400));
  });
}
