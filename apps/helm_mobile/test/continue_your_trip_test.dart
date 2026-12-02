import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_planner.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_draft.dart';
import 'package:helm_mobile/main.dart';
import 'package:helm_mobile/tabs/discover_tab.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'published_ubud_fixture.dart';

const _userId = 'user-continue-test';
const _draftNewer = '44444444-4444-4444-8444-444444444444';

Map<String, dynamic> _draftJson(TripDraft draft) => {
      'id': draft.id,
      'destinationId': draft.destinationId,
      'title': draft.title,
      'constraints': draft.constraints,
      'status': draft.status,
      'createdAt': draft.createdAt,
      'updatedAt': draft.updatedAt,
    };

Map<String, dynamic> _ubudPreviewConstraints() {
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

http.Response _jsonOk(Object body) => http.Response(
      jsonEncode(body),
      200,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

Widget _wrap(Widget child) {
  return MaterialApp(
    theme: HelmTheme.light(),
    darkTheme: HelmTheme.dark(),
    home: Scaffold(body: child),
  );
}

HelmApiClient _clientFor({
  List<TripDraft> drafts = const [],
  bool failDraftLookup = false,
}) {
  final mock = MockClient((request) async {
    final path = request.url.path;
    if (path.contains('/geo/countries')) {
      return _jsonOk({
        'items': <Object>[],
        'total': 0,
        'limit': 100,
        'offset': 0,
      });
    }
    if (path == '/v1/catalog/places') {
      return publishedUbudFixture();
    }
    if (path == '/v1/trips/requests') {
      return _jsonOk({'items': <Object>[]});
    }
    if (path.contains('/destinations')) {
      return _jsonOk({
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
    if (path.endsWith('/bootstrap')) {
      if (failDraftLookup) {
        return http.Response('boom', 500);
      }
      return _jsonOk({
        'userId': _userId,
        'accountStatus': 'active',
        'preferredLocale': 'en',
        'preferredCurrency': 'USD',
        'accountCreated': false,
        'profileCreated': false,
      });
    }
    if (path.endsWith('/demo-bookings') || path.contains('/demo-bookings/')) {
      return _jsonOk({'items': <Object>[]});
    }
    if (path.endsWith('/drafts') || path.contains('/drafts/')) {
      if (failDraftLookup) {
        return http.Response('boom', 500);
      }
      if (path.contains('/drafts/') && !path.endsWith('/drafts')) {
        final id = path.split('/').last;
        final match = drafts.where((d) => d.id == id);
        if (match.isEmpty) return http.Response('missing', 404);
        return _jsonOk(_draftJson(match.first));
      }
      return _jsonOk({
        'items': [for (final draft in drafts) _draftJson(draft)],
      });
    }
    return http.Response('unhandled $path', 404);
  });
  return HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);
}

void main() {
  group('Explore no longer surfaces Continue your trip', () {
    testWidgets('keeps search, browse, and no continue card when signed out',
        (tester) async {
      await tester.pumpWidget(
        _wrap(
          DiscoverTab(
            apiClient: _clientFor(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('explore-continue-card')), findsNothing);
      expect(find.text('Continue your trip'), findsNothing);
      expect(find.byKey(const Key('discover-list')), findsOneWidget);
      expect(find.byKey(const Key('explore-group-bali')), findsOneWidget);
      expect(find.text('Bali, Indonesia'), findsOneWidget);
      expect(find.byKey(const Key('discover-search-field')), findsOneWidget);
    });

    testWidgets('does not show a continue card for an unpaid draft',
        (tester) async {
      final draft = TripDraft(
        id: _draftNewer,
        title: 'Saved Ubud plan',
        constraints: _ubudPreviewConstraints(),
        status: 'draft',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-11-28T00:00:00.000Z',
      );

      await tester.pumpWidget(
        _wrap(
          DiscoverTab(
            apiClient: _clientFor(drafts: [draft]),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('explore-continue-card')), findsNothing);
      expect(find.text('Continue your trip'), findsNothing);
      expect(find.text('Continue planning'), findsNothing);
      expect(find.text('Saved Ubud plan'), findsNothing);
      expect(find.byKey(const Key('discover-list')), findsOneWidget);
      expect(find.byKey(const Key('explore-group-bali')), findsOneWidget);
    });

    testWidgets('HelmShell Explore entry never shows the continue card',
        (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(390, 844);
      addTearDown(tester.view.reset);

      final auth = FakeTravelerAuth(
        initial: const TravelerSession(
          userId: _userId,
          accessToken: 'token',
          email: 'traveler@example.com',
        ),
      );
      addTearDown(auth.dispose);

      final draft = TripDraft(
        id: _draftNewer,
        title: 'Shell draft trip',
        constraints: _ubudPreviewConstraints(),
        status: 'draft',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-11-28T00:00:00.000Z',
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: HelmTheme.light(),
          home: HelmShell(
            auth: auth,
            apiClient: _clientFor(drafts: [draft]),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byType(DiscoverTab), findsOneWidget);
      expect(find.byKey(const Key('explore-heading')), findsOneWidget);
      expect(find.byKey(const Key('explore-continue-card')), findsNothing);
      expect(find.text('Continue your trip'), findsNothing);
      expect(find.text('Shell draft trip'), findsNothing);
      expect(find.text('Continue planning'), findsNothing);
    });

    testWidgets('Explore stays usable without draft or booking lookups',
        (tester) async {
      await tester.pumpWidget(
        _wrap(
          DiscoverTab(
            apiClient: _clientFor(failDraftLookup: true),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('explore-continue-card')), findsNothing);
      expect(find.byKey(const Key('explore-continue-retry')), findsNothing);
      expect(find.text('Could not check your saved journeys.'), findsNothing);
      expect(find.byKey(const Key('discover-list')), findsOneWidget);
      expect(find.byKey(const Key('explore-group-bali')), findsOneWidget);
    });
  });
}
