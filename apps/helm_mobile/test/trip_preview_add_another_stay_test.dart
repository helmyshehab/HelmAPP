import 'dart:convert';

import 'geo_cities_fixture.dart';
import 'published_ubud_fixture.dart';
import 'support/preview_section.dart';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/overnight_stops.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_planner.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_draft.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_screen.dart';
import 'package:helm_mobile/geo/geo_city_fixtures.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

http.Response _json(Object body, {int status = 200}) => http.Response(
      jsonEncode(body),
      status,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

const _draftId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

TripAnswers _sixNightAnswers() {
  return TripAnswers(
    budgetEgp: 120000,
    budgetKind: TripBudgetKind.target,
    budgetCategories: const {
      TripBudgetCategory.flights,
      TripBudgetCategory.stays,
      TripBudgetCategory.activities,
    },
    destination: TripDestinationChoice.ubud,
    travelerCount: 2,
    adultCount: 2,
    lifestyle: TripLifestyle.culture,
    interests: {TripInterest.culture},
    pace: TripPace.balanced,
    nights: 6,
    departureCity: 'Cairo',
    departureCityId: seedCairoCityId,
    nothingSpecific: true,
  );
}

Map<String, dynamic> _bootstrap() => {
      'userId': 'user-a',
      'accountStatus': 'active',
      'preferredLocale': 'en',
      'preferredCurrency': 'USD',
      'accountCreated': false,
      'profileCreated': false,
    };

Map<String, dynamic> _draftJson({
  required Map<String, dynamic> constraints,
}) =>
    {
      'id': _draftId,
      'destinationId': null,
      'title': 'Ubud trip · 6 nights',
      'status': 'draft',
      'constraints': constraints,
      'createdAt': '2026-01-01T00:00:00.000Z',
      'updatedAt': '2026-01-02T00:00:00.000Z',
    };

Finder _previewScrollable() => find
    .descendant(
      of: find.byKey(const Key('trip-preview')),
      matching: find.byType(Scrollable),
    )
    .first;

Future<void> _scrollTo(WidgetTester tester, Finder finder) async {
  final inside = find.descendant(
    of: find.byKey(const Key('trip-preview')),
    matching: finder,
  );
  if (inside.evaluate().isNotEmpty) {
    await tester.scrollUntilVisible(
      inside,
      300,
      scrollable: _previewScrollable(),
    );
  } else {
    await tester.ensureVisible(finder);
  }
  await tester.pumpAndSettle();
}

Future<void> _tapPreviewKey(WidgetTester tester, Key key) async {
  await showPreviewSectionForKey(tester, key);
  await _scrollTo(tester, find.byKey(key));
  await tester.tap(find.byKey(key));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets(
    'Add another stay splits six nights Ubud→Uluwatu, shows day-4 move, '
    'keeps demo checkout, and saves/reopens both stays',
    (tester) async {
      Map<String, dynamic>? storedConstraints;
      var createCalls = 0;

      final mock = MockClient((request) async {
        final geo = maybeGeoFixtureResponse(request);
        if (geo != null) return geo;
        if (request.url.path == '/v1/catalog/places') {
          return publishedBaliPlacesFixture(request);
        }
        if (request.url.path.endsWith('/bootstrap')) {
          return _json(_bootstrap());
        }
        if (request.url.path == '/v1/trips/requests') {
          return _json({'items': <Map<String, dynamic>>[]});
        }
        if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
          if (storedConstraints == null) {
            return _json({'items': <Map<String, dynamic>>[]});
          }
          return _json({
            'items': [
              _draftJson(constraints: storedConstraints!),
            ],
          });
        }
        if (request.url.path.endsWith('/drafts') && request.method == 'POST') {
          createCalls += 1;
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
        return http.Response(
          'unexpected ${request.method} ${request.url}',
          500,
        );
      });

      final auth = FakeTravelerAuth(
        initial:
            const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
      );
      final client =
          HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);
      final answers = _sixNightAnswers();
      final plan = planDemoTrip(answers);
      expect(plan.isFeasible, isTrue);
      expect(plan.days, hasLength(6));

      await tester.pumpWidget(
        MaterialApp(
          home: TripPreviewScreen(
            plan: plan,
            auth: auth,
            apiClient: client,
            initialHotelSlug: 'ubud-village-hotel',
          ),
        ),
      );
      await tester.pumpAndSettle();

      await showPreviewSection(tester, 'Stays');
      expect(find.byKey(const Key('trip-add-another-stay')), findsOneWidget);
      expect(find.byKey(const Key('trip-demo-checkout')), findsOneWidget);

      await _tapPreviewKey(tester, const Key('trip-add-another-stay'));
      expect(
          find.byKey(const Key('trip-add-stay-area-Uluwatu')), findsOneWidget);
      expect(
        find.byKey(const Key('trip-add-stay-hotel-uluwatu-alila-villas')),
        findsOneWidget,
      );
      expect(
        tester
            .widget<Text>(find.byKey(const Key('trip-add-stay-night-summary')))
            .data,
        'Ubud: 3 nights · Uluwatu: 3 nights',
      );

      await _tapPreviewKey(tester, const Key('trip-add-stay-area-Uluwatu'));
      await _tapPreviewKey(
        tester,
        const Key('trip-add-stay-hotel-uluwatu-alila-villas'),
      );
      await _tapPreviewKey(tester, const Key('trip-add-stay-confirm'));

      expect(find.byKey(const Key('trip-overnight-stop-seg-ubud')),
          findsOneWidget);
      expect(
        find.byKey(const Key('trip-overnight-stop-seg-uluwatu')),
        findsOneWidget,
      );
      expect(find.textContaining('nights 1–3'), findsOneWidget);
      expect(find.textContaining('nights 4–6'), findsOneWidget);
      await showPreviewSection(tester, 'Itinerary');
      await expandPreviewDay(tester, 4);
      expect(
        find.textContaining('Move to Uluwatu'),
        findsWidgets,
      );
      expect(
        tester
            .widget<Text>(find.byKey(const Key('trip-preview-day-note-4')))
            .data,
        contains('Change of overnight base to Uluwatu'),
      );
      expect(find.byKey(const Key('trip-demo-checkout')), findsOneWidget);
      expect(
        find.byKey(const Key('trip-preview-multistop-checkout-unavailable')),
        findsNothing,
      );
      expect(find.byKey(const Key('trip-add-another-stay')), findsNothing);

      await _tapPreviewKey(tester, const Key('trip-preview-save'));
      expect(
        find.descendant(
          of: find.byKey(const Key('trip-preview-save')),
          matching: find.byIcon(Icons.bookmark),
        ),
        findsOneWidget,
      );
      expect(createCalls, 1);
      expect(storedConstraints, isNotNull);

      final parsed = tryParseTripPreviewDraft(storedConstraints!);
      expect(parsed, isNotNull);
      expect(parsed!.overnightStops, hasLength(2));
      expect(parsed.overnightStops.first.toNight, 3);
      expect(parsed.overnightStops.last.fromNight, 4);
      expect(parsed.overnightStops.last.lodgingSlug, 'uluwatu-alila-villas');
      expect(parsed.hotelSlug, 'ubud-village-hotel');
      expect(parsed.supportsDemoQuote, isTrue);
      expect(isOvernightMoveDay(parsed.overnightStops, 4), isTrue);

      final reopened = planFromTripPreviewDraft(parsed);
      expect(reopened.days[3].title, 'Day 4 · Move to Uluwatu');
      expect(reopened.days[0].title, contains('Base: Ubud'));
      expect(reopened.days[3].note, contains('Change of overnight base'));

      await tester.pumpWidget(const SizedBox());
      await tester.pumpWidget(
        MaterialApp(
          home: TripPreviewScreen(
            plan: reopened,
            auth: auth,
            apiClient: client,
            draftId: _draftId,
            initialFlightId: parsed.flightId,
            initialHotelSlug: parsed.hotelSlug,
            initialIncludedActivitySlugs: parsed.includedActivitySlugs,
            initialOvernightStops: parsed.overnightStops,
          ),
        ),
      );
      await tester.pumpAndSettle();

      await showPreviewSection(tester, 'Stays');
      expect(find.byKey(const Key('trip-overnight-stop-seg-ubud')),
          findsOneWidget);
      expect(
        find.byKey(const Key('trip-overnight-stop-seg-uluwatu')),
        findsOneWidget,
      );
      await showPreviewSection(tester, 'Itinerary');
      expect(find.textContaining('Move to Uluwatu'), findsWidgets);
      expect(find.byKey(const Key('trip-demo-checkout')), findsOneWidget);
      expect(
        find.byKey(const Key('trip-preview-multistop-checkout-unavailable')),
        findsNothing,
      );
    },
  );
}
