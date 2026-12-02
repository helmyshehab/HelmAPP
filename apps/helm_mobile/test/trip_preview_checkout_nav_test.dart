import 'dart:async';
import 'dart:convert';

import 'geo_cities_fixture.dart';
import 'published_ubud_fixture.dart';
import 'support/preview_section.dart';
import 'trip_questionnaire_helpers.dart';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_demo_checkout_screen.dart';
import 'package:helm_mobile/build/trip_gen/trip_planner.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_draft.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_screen.dart';
import 'package:helm_mobile/main.dart' show HelmShell;
import 'package:helm_mobile/tabs/trips_tab.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const _draftId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const _userId = 'user-nav';
const _bookingId = 'demo-booking-nav';

http.Response _json(Object body, {int status = 200}) => http.Response(
      jsonEncode(body),
      status,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

Map<String, dynamic> _bootstrap() => {
      'userId': _userId,
      'accountStatus': 'active',
      'preferredLocale': 'en',
      'preferredCurrency': 'USD',
      'accountCreated': false,
      'profileCreated': false,
    };

Map<String, dynamic> _quoteJson({String id = 'quote-nav'}) {
  final now = DateTime.now().toUtc();
  return {
    'id': id,
    'draftId': _draftId,
    'currency': 'EGP',
    'source': 'demo',
    'rateVersion': 'ubud-demo-v2',
    'travelerCount': 2,
    'nights': 2,
    'flightTotalEgp': 53000,
    'lodgingTotalEgp': 6000,
    'activitiesTotalEgp': 0,
    'transferTotalEgp': 1500,
    'totalEgp': 60500,
    'createdAt': now.toIso8601String(),
    'expiresAt': now.add(const Duration(minutes: 30)).toIso8601String(),
  };
}

Map<String, dynamic> _draftJson({
  required Map<String, dynamic> constraints,
  String? title,
}) =>
    {
      'id': _draftId,
      'destinationId': null,
      'title': title ?? 'Ubud trip · 2 nights',
      'constraints': constraints,
      'status': 'draft',
      'createdAt': '2026-01-01T00:00:00.000Z',
      'updatedAt': '2026-01-02T00:00:00.000Z',
    };

Map<String, dynamic> _serviceJson({
  required String id,
  required String kind,
}) =>
    {
      'id': id,
      'kind': kind,
      'activitySlug': null,
      'status': 'pending',
      'details': <String, dynamic>{},
      'attentionNote': null,
      'document': {
        'available': false,
        'fileName': null,
        'contentType': null,
      },
      'confirmedAt': null,
    };

Map<String, dynamic> _bookingJson({
  required Map<String, dynamic> quote,
  required Map<String, dynamic> constraints,
}) =>
    {
      'id': _bookingId,
      'draftId': _draftId,
      'title': 'Ubud trip · 2 nights',
      'status': 'pending_confirmation',
      'services': [
        _serviceJson(id: 'svc-flights', kind: 'flights'),
        _serviceJson(id: 'svc-stay', kind: 'stay'),
        _serviceJson(id: 'svc-transfers', kind: 'transfers'),
      ],
      'quote': quote,
      'constraints': constraints,
      'createdAt': '2026-01-01T00:00:00Z',
    };

Map<String, dynamic> _sampleConstraints() {
  const answers = TripAnswers(
    budgetEgp: 85000,
    destination: TripDestinationChoice.ubud,
    travelerCount: 2,
    lifestyle: TripLifestyle.culture,
    nights: 2,
    amenities: {'Pool'},
  );
  final plan = planDemoTrip(answers);
  return TripPreviewDraftSnapshot.fromPlan(
    plan: plan,
    flightId: 'economy-example',
    hotelSlug: plan.staySuggestion.slug,
    includedActivitySlugs: {'ubud-sacred-monkey-forest'},
  ).toConstraints();
}

void _expectOnExplore(WidgetTester tester) {
  expect(find.byType(TripPreviewScreen), findsNothing);
  expect(find.byType(TripDemoCheckoutScreen), findsNothing);
  final nav = tester.widget<NavigationBar>(find.byType(NavigationBar));
  expect(nav.selectedIndex, 0);
}

Finder _previewScrollable() => find
    .descendant(
      of: find.byKey(const Key('trip-preview')),
      matching: find.byType(Scrollable),
    )
    .first;

Future<void> _tapPreviewKey(WidgetTester tester, Key key) async {
  await showPreviewSectionForKey(tester, key);
  final target = find.byKey(key);
  final inside = find.descendant(
    of: find.byKey(const Key('trip-preview')),
    matching: target,
  );
  if (inside.evaluate().isNotEmpty) {
    await tester.scrollUntilVisible(
      inside,
      200,
      scrollable: _previewScrollable(),
    );
    await tester.tap(inside);
  } else {
    await tester.ensureVisible(target);
    await tester.tap(target);
  }
  await tester.pumpAndSettle();
}

Future<void> _fillAndOpenPreview(WidgetTester tester) async {
  await tester.tap(find.byKey(const Key('build-my-trip')));
  await tester.pumpAndSettle();
  await fillTripQuestionnaire(tester);
  await submitTripQuestionnaireToPreview(tester);
}

void main() {
  testWidgets('saved preview Back to Explore returns to Explore directly',
      (tester) async {
    Map<String, dynamic>? storedConstraints;
    final mock = MockClient((request) async {
      final geo = maybeGeoFixtureResponse(request);
      if (geo != null) return geo;
      if (request.url.path == '/v1/catalog/places') {
        return publishedUbudFixture();
      }
      if (request.url.path.endsWith('/destinations')) {
        return _json({
          'items': [
            {
              'id': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              'slug': 'ubud',
              'nameEn': 'Ubud',
              'nameAr': null,
              'summaryEn': 'Cultural heart of Bali',
              'summaryAr': null,
              'countryCode': 'ID',
              'status': 'published',
            },
          ],
          'total': 1,
          'limit': 20,
          'offset': 0,
        });
      }
      if (request.url.path.endsWith('/bootstrap')) return _json(_bootstrap());
      if (request.url.path == '/v1/trips/requests') {
        return _json({'items': <Map<String, dynamic>>[]});
      }
      if (request.url.path == '/v1/trips/demo-bookings') {
        return _json({'items': <Map<String, dynamic>>[]});
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        return _json({
          'items': [
            if (storedConstraints != null)
              _draftJson(constraints: storedConstraints!),
          ],
        });
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'POST') {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        storedConstraints =
            Map<String, dynamic>.from(body['constraints'] as Map);
        return _json(
          _draftJson(constraints: storedConstraints!),
          status: 201,
        );
      }
      return http.Response('unexpected ${request.method} ${request.url}', 500);
    });

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await tester.pumpWidget(
      MaterialApp(
        home: HelmShell(auth: auth, apiClient: client),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Build'));
    await tester.pumpAndSettle();
    await _fillAndOpenPreview(tester);

    await _tapPreviewKey(tester, const Key('trip-preview-save'));
    expect(
      find.descendant(
        of: find.byKey(const Key('trip-preview-save')),
        matching: find.byIcon(Icons.bookmark),
      ),
      findsOneWidget,
    );
    // Save success snackbar sits above the sticky footer and can cover Details
    // exit actions; dismiss before tapping Back to Explore.
    ScaffoldMessenger.of(tester.element(find.byType(TripPreviewScreen)))
        .hideCurrentSnackBar();
    await tester.pumpAndSettle();

    await _tapPreviewKey(tester, const Key('trip-preview-back-to-explore'));
    expect(find.byKey(const Key('trip-preview-leave-dialog')), findsNothing);
    _expectOnExplore(tester);
  });

  testWidgets('unsaved preview Back to Explore stay preserves edits',
      (tester) async {
    final mock = MockClient((request) async {
      final geo = maybeGeoFixtureResponse(request);
      if (geo != null) return geo;
      if (request.url.path == '/v1/catalog/places') {
        return publishedUbudFixture();
      }
      if (request.url.path.endsWith('/destinations')) {
        return _json({
          'items': [],
          'total': 0,
          'limit': 20,
          'offset': 0,
        });
      }
      if (request.url.path.endsWith('/bootstrap')) return _json(_bootstrap());
      if (request.url.path == '/v1/trips/requests') {
        return _json({'items': <Map<String, dynamic>>[]});
      }
      if (request.url.path == '/v1/trips/demo-bookings') {
        return _json({'items': <Map<String, dynamic>>[]});
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        return _json({'items': <Map<String, dynamic>>[]});
      }
      return http.Response('unexpected ${request.method} ${request.url}', 500);
    });

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await tester.pumpWidget(
      MaterialApp(
        home: HelmShell(auth: auth, apiClient: client),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Build'));
    await tester.pumpAndSettle();
    await _fillAndOpenPreview(tester);

    final totalBefore = tester
        .widget<Text>(find.byKey(const Key('trip-preview-estimate-total')))
        .data;
    await _tapPreviewKey(tester, const Key('trip-flight-flexible-example'));
    final totalAfterEdit = tester
        .widget<Text>(find.byKey(const Key('trip-preview-estimate-total')))
        .data;
    expect(totalAfterEdit, isNot(totalBefore));

    await _tapPreviewKey(tester, const Key('trip-preview-back-to-explore'));
    expect(find.byKey(const Key('trip-preview-leave-dialog')), findsOneWidget);
    await tester.tap(find.byKey(const Key('trip-preview-leave-stay')));
    await tester.pumpAndSettle();

    expect(find.byType(TripPreviewScreen), findsOneWidget);
    expect(
      tester
          .widget<Text>(find.byKey(const Key('trip-preview-estimate-total')))
          .data,
      totalAfterEdit,
    );

    await _tapPreviewKey(tester, const Key('trip-preview-back-to-explore'));
    await tester.tap(find.byKey(const Key('trip-preview-leave-confirm')));
    await tester.pumpAndSettle();
    _expectOnExplore(tester);
  });

  testWidgets('payment Back to Explore and normal Back return correctly',
      (tester) async {
    Map<String, dynamic>? storedConstraints;
    var quote = _quoteJson();
    final mock = MockClient((request) async {
      final geo = maybeGeoFixtureResponse(request);
      if (geo != null) return geo;
      if (request.url.path == '/v1/catalog/places') {
        return publishedUbudFixture();
      }
      if (request.url.path.endsWith('/destinations')) {
        return _json({
          'items': [
            {
              'id': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              'slug': 'ubud',
              'nameEn': 'Ubud',
              'nameAr': null,
              'summaryEn': 'Cultural heart of Bali',
              'summaryAr': null,
              'countryCode': 'ID',
              'status': 'published',
            },
          ],
          'total': 1,
          'limit': 20,
          'offset': 0,
        });
      }
      if (request.url.path.endsWith('/bootstrap')) return _json(_bootstrap());
      if (request.url.path == '/v1/trips/requests') {
        return _json({'items': <Map<String, dynamic>>[]});
      }
      if (request.url.path == '/v1/trips/demo-bookings') {
        return _json({'items': <Map<String, dynamic>>[]});
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        return _json({
          'items': [
            if (storedConstraints != null)
              _draftJson(constraints: storedConstraints!),
          ],
        });
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'POST') {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        storedConstraints =
            Map<String, dynamic>.from(body['constraints'] as Map);
        return _json(
          _draftJson(constraints: storedConstraints!),
          status: 201,
        );
      }
      if (request.method == 'PATCH' &&
          request.url.path.endsWith('/drafts/$_draftId')) {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        storedConstraints =
            Map<String, dynamic>.from(body['constraints'] as Map);
        return _json(_draftJson(constraints: storedConstraints!));
      }
      if (request.url.path.endsWith('/drafts/$_draftId/quote') &&
          request.method == 'POST') {
        quote = _quoteJson();
        return _json(quote, status: 201);
      }
      return http.Response('unexpected ${request.method} ${request.url}', 500);
    });

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await tester.pumpWidget(
      MaterialApp(
        home: HelmShell(auth: auth, apiClient: client),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Build'));
    await tester.pumpAndSettle();
    await _fillAndOpenPreview(tester);
    await _tapPreviewKey(tester, const Key('trip-demo-checkout'));
    expect(find.text('Payment'), findsOneWidget);
    expect(
        find.byKey(const Key('trip-checkout-back-to-explore')), findsOneWidget);

    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(find.byType(TripPreviewScreen), findsOneWidget);
    expect(find.byType(TripDemoCheckoutScreen), findsNothing);

    await _tapPreviewKey(tester, const Key('trip-demo-checkout'));
    await tester.tap(find.byKey(const Key('trip-checkout-back-to-explore')));
    await tester.pumpAndSettle();
    _expectOnExplore(tester);
  });

  testWidgets(
      'successful checkout View in Trips opens exact booking Brief then Trips',
      (tester) async {
    Map<String, dynamic>? storedConstraints;
    var quote = _quoteJson();
    Map<String, dynamic>? booking;
    final bookingCompleter = Completer<void>();

    final mock = MockClient((request) async {
      final geo = maybeGeoFixtureResponse(request);
      if (geo != null) return geo;
      if (request.url.path == '/v1/catalog/places') {
        return publishedUbudFixture();
      }
      if (request.url.path.endsWith('/destinations')) {
        return _json({
          'items': [
            {
              'id': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              'slug': 'ubud',
              'nameEn': 'Ubud',
              'nameAr': null,
              'summaryEn': 'Cultural heart of Bali',
              'summaryAr': null,
              'countryCode': 'ID',
              'status': 'published',
            },
          ],
          'total': 1,
          'limit': 20,
          'offset': 0,
        });
      }
      if (request.url.path.endsWith('/bootstrap')) return _json(_bootstrap());
      if (request.url.path == '/v1/trips/requests') {
        return _json({'items': <Map<String, dynamic>>[]});
      }
      if (request.url.path == '/v1/trips/demo-bookings') {
        if (request.method == 'GET') {
          return _json({
            'items': [
              if (booking != null) booking,
            ],
          });
        }
        await bookingCompleter.future;
        booking = _bookingJson(
          quote: quote,
          constraints: storedConstraints ?? {},
        );
        return _json(booking!, status: 201);
      }
      if (request.method == 'GET' &&
          request.url.path == '/v1/trips/demo-bookings/$_bookingId') {
        if (booking == null) return _json({}, status: 404);
        return _json(booking!);
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        return _json({
          'items': [
            if (storedConstraints != null)
              _draftJson(constraints: storedConstraints!),
          ],
        });
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'POST') {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        storedConstraints =
            Map<String, dynamic>.from(body['constraints'] as Map);
        return _json(
          _draftJson(constraints: storedConstraints!),
          status: 201,
        );
      }
      if (request.method == 'PATCH' &&
          request.url.path.endsWith('/drafts/$_draftId')) {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        storedConstraints =
            Map<String, dynamic>.from(body['constraints'] as Map);
        return _json(_draftJson(constraints: storedConstraints!));
      }
      if (request.url.path.endsWith('/drafts/$_draftId/quote') &&
          request.method == 'POST') {
        quote = _quoteJson();
        return _json(quote, status: 201);
      }
      return http.Response('unexpected ${request.method} ${request.url}', 500);
    });

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await tester.pumpWidget(
      MaterialApp(
        home: HelmShell(auth: auth, apiClient: client),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Build'));
    await tester.pumpAndSettle();
    await _fillAndOpenPreview(tester);
    await _tapPreviewKey(tester, const Key('trip-demo-checkout'));

    await tester.tap(find.text('Simulate payment'));
    await tester.pump();
    expect(find.text('Processing…'), findsOneWidget);
    // In-flight: system back is blocked; Back to Explore disabled.
    expect(
      tester
          .widget<OutlinedButton>(
            find.byKey(const Key('trip-checkout-back-to-explore')),
          )
          .onPressed,
      isNull,
    );
    bookingCompleter.complete();
    await tester.pump();
    // Passport stamp then existing success screen (finite; avoid pumpAndSettle
    // while any cinematic loop tickers may still be flushing).
    await tester.pump(const Duration(milliseconds: 800));
    expect(find.text('Your journey awaits.'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.byKey(const Key('trip-checkout-view-in-trips')),
      100,
    );
    await tester.tap(find.byKey(const Key('trip-checkout-view-in-trips')));
    await tester.pumpAndSettle();

    expect(find.byType(BookingDetailScreen), findsOneWidget);
    expect(find.byType(TripDemoCheckoutScreen), findsNothing);
    expect(find.byType(TripPreviewScreen), findsNothing);
    expect(find.byKey(const Key('trips-booking-status')), findsOneWidget);
    expect(find.text('Ubud trip · 2 nights'), findsWidgets);

    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(find.byType(BookingDetailScreen), findsNothing);
    expect(find.byKey(const Key('trips-demo-booking-$_bookingId')),
        findsOneWidget);
    expect(find.byType(TripDemoCheckoutScreen), findsNothing);

    await tester.tap(find.text('Explore'));
    await tester.pumpAndSettle();
    _expectOnExplore(tester);
  });

  testWidgets('reopened saved draft Back to Explore returns to Explore',
      (tester) async {
    final constraints = _sampleConstraints();
    final mock = MockClient((request) async {
      final geo = maybeGeoFixtureResponse(request);
      if (geo != null) return geo;
      if (request.url.path == '/v1/catalog/places') {
        return publishedUbudFixture();
      }
      if (request.url.path.endsWith('/destinations')) {
        return _json({
          'items': [
            {
              'id': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              'slug': 'ubud',
              'nameEn': 'Ubud',
              'nameAr': null,
              'summaryEn': 'Cultural heart of Bali',
              'summaryAr': null,
              'countryCode': 'ID',
              'status': 'published',
            },
          ],
          'total': 1,
          'limit': 20,
          'offset': 0,
        });
      }
      if (request.url.path.endsWith('/bootstrap')) return _json(_bootstrap());
      if (request.url.path == '/v1/trips/requests') {
        return _json({'items': <Map<String, dynamic>>[]});
      }
      if (request.url.path == '/v1/trips/demo-bookings') {
        return _json({'items': <Map<String, dynamic>>[]});
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        return _json({
          'items': [_draftJson(constraints: constraints)],
        });
      }
      return http.Response('unexpected ${request.method} ${request.url}', 500);
    });

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await tester.pumpWidget(
      MaterialApp(
        home: HelmShell(auth: auth, apiClient: client),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Build'));
    await tester.pumpAndSettle();

    final reopenCard = find.byKey(const Key('build-draft-$_draftId'));
    await tester.ensureVisible(reopenCard);
    await tester.tap(reopenCard);
    await tester.pumpAndSettle();
    expect(find.byType(TripPreviewScreen), findsOneWidget);

    await _tapPreviewKey(tester, const Key('trip-preview-back-to-explore'));
    expect(find.byKey(const Key('trip-preview-leave-dialog')), findsNothing);
    _expectOnExplore(tester);
  });
}
