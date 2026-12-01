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
import 'package:helm_mobile/build/trip_gen/trip_demo_pricing.dart';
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

TripAnswers _previewAnswers({
  TripPace pace = TripPace.relaxed,
  int budgetEgp = 120000,
  TripBudgetKind budgetKind = TripBudgetKind.firmCap,
  Set<TripBudgetCategory> budgetCategories = const {
    TripBudgetCategory.flights,
    TripBudgetCategory.stays,
    TripBudgetCategory.activities,
    TripBudgetCategory.localTransport,
  },
}) {
  return TripAnswers(
    budgetEgp: budgetEgp,
    budgetKind: budgetKind,
    budgetCategories: budgetCategories,
    destination: TripDestinationChoice.ubud,
    travelerCount: 2,
    adultCount: 2,
    lifestyle: TripLifestyle.culture,
    interests: {TripInterest.culture},
    pace: pace,
    nights: 3,
    departureCity: 'Cairo',
    departureCityId: seedCairoCityId,
    arrivalTimeMinutes: 17 * 60,
    nothingSpecific: false,
    reservationItems: const [
      TripFixedReservation(
        name: 'Spa booking',
        dayNumber: 2,
        startTimeMinutes: 13 * 60,
        endTimeMinutes: 15 * 60,
      ),
    ],
  );
}

Finder _previewScrollable() => find
    .descendant(
      of: find.byKey(const Key('trip-preview')),
      matching: find.byType(Scrollable),
    )
    .first;

Future<void> _scrollTo(WidgetTester tester, Finder finder) async {
  final key = finder.evaluate().isEmpty
      ? null
      : finder.evaluate().first.widget.key;
  if (key is ValueKey<String>) {
    final match = RegExp(r'^trip-preview-day-note-(\d+)$').firstMatch(key.value);
    if (match != null) {
      await expandPreviewDay(tester, int.parse(match.group(1)!));
    }
  } else if (finder.evaluate().isEmpty) {
    // Finder may be empty until the day body is expanded.
    for (var day = 2; day <= 8; day++) {
      await expandPreviewDay(tester, day);
      if (finder.evaluate().isNotEmpty) break;
    }
  }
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

Future<void> _expandEstimateBreakdown(WidgetTester tester) async {
  if (find.byKey(const Key('trip-preview-estimate-meter')).evaluate().isNotEmpty) {
    return;
  }
  final open = find.byKey(const Key('trip-preview-estimate-breakdown'));
  expect(open, findsOneWidget);
  await tester.ensureVisible(open);
  await tester.tap(open);
  await tester.pumpAndSettle();
}

Future<void> _closeEstimateBreakdown(WidgetTester tester) async {
  final close = find.byKey(const Key('trip-preview-budget-sheet-close'));
  if (close.evaluate().isEmpty) return;
  await tester.tap(close);
  await tester.pumpAndSettle();
}

Finder _dayStopFinder(int dayNumber) => find.descendant(
      of: find.byKey(Key('trip-preview-day-$dayNumber')),
      matching: find.byWidgetPredicate((widget) {
        if (widget.key is! ValueKey<String>) return false;
        final key = (widget.key! as ValueKey<String>).value;
        // Match stop blocks only, not menu/cover/reorder controls.
        return RegExp(r'^trip-stop-(?!move-|cover-|up-|down-|menu-)')
            .hasMatch(key);
      }),
    );

void main() {
  testWidgets(
    'fit reasons, budget coverage, and edit pace regenerate while cancel keeps plan',
    (tester) async {
      final mock = MockClient((request) async {
        final geo = maybeGeoFixtureResponse(request);
        if (geo != null) return geo;
        if (request.url.path == '/v1/catalog/places') {
          return publishedUbudFixture();
        }
        if (request.url.path.endsWith('/bootstrap')) {
          return _json({
            'userId': 'user-a',
            'accountStatus': 'active',
            'preferredLocale': 'en',
            'preferredCurrency': 'USD',
            'accountCreated': false,
            'profileCreated': false,
          });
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
      final answers = _previewAnswers();
      final plan = planDemoTrip(answers);
      expect(plan.isFeasible, isTrue);
      final day2 = plan.days.firstWhere((day) => day.dayNumber == 2);
      expect(day2.note, contains('Spa booking'));
      expect(day2.stops.any((stop) => stop.roleLabel == 'Afternoon'), isFalse);
      final reasons = tripFitReasons(plan);
      expect(
        reasons.any((line) =>
            line.contains('Spa booking') &&
            line.contains('Day 2') &&
            line.contains('Afternoon')),
        isTrue,
      );

      final originalDay1Stops = plan.days.first.stops.length;

      await tester.pumpWidget(
        MaterialApp(
          home: TripPreviewScreen(
            plan: plan,
            auth: auth,
            apiClient: client,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('trip-preview-fit-title')), findsOneWidget);
      expect(
        find.byKey(const Key('trip-preview-fit-reason-0')),
        findsOneWidget,
      );
      expect(find.textContaining('Spa booking'), findsWidgets);

      await _scrollTo(tester, find.byKey(const Key('trip-preview-day-note-2')));
      expect(
        find.byKey(const Key('trip-preview-day-note-2')),
        findsOneWidget,
      );
      expect(
        tester
            .widget<Text>(find.byKey(const Key('trip-preview-day-note-2')))
            .data,
        contains('Spa booking'),
      );

      await _scrollTo(tester, find.byKey(const Key('trip-preview-estimate')));
      await _expandEstimateBreakdown(tester);
      expect(
        find.byKey(const Key('trip-preview-estimate-covered-total')),
        findsOneWidget,
      );
      expect(
        find.byKey(const Key('trip-preview-estimate-partial')),
        findsOneWidget,
      );
      expect(
        find.textContaining('airport transfer estimate only'),
        findsOneWidget,
      );
      expect(
        find.textContaining('Cannot confirm within the firm cap'),
        findsOneWidget,
      );
      await _closeEstimateBreakdown(tester);

      // Canceling a direct edit preserves the prior itinerary and answers.
      await _tapPreviewKey(tester, const Key('trip-preview-edit-pace'));
      expect(find.byKey(const Key('trip-pace-relaxed')), findsOneWidget);
      expect(find.text('Update preview'), findsOneWidget);
      final packedPace = find.byKey(const Key('trip-pace-packed'));
      await tester.ensureVisible(packedPace);
      await tester.tap(packedPace);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('trip-questionnaire-back')));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('trip-preview')), findsOneWidget);
      expect(
        find.textContaining(paceLabel(TripPace.relaxed)),
        findsWidgets,
      );
      expect(_dayStopFinder(1), findsNWidgets(originalDay1Stops));

      await showPreviewSection(tester, 'Flights');
      await _tapPreviewKey(tester, const Key('trip-preview-edit-pace'));
      await tester.tap(find.byKey(const Key('trip-questionnaire-back')));
      await tester.pumpAndSettle();
      expect(find.text('Getting there'), findsOneWidget);
      expect(find.byKey(const Key('trip-preview-day-1')), findsNothing);
      await showPreviewSection(tester, 'Itinerary');

      final packedPlan = planDemoTrip(_previewAnswers(pace: TripPace.packed));
      final packedDay3Stops =
          packedPlan.days.firstWhere((day) => day.dayNumber == 3).stops.length;
      expect(packedDay3Stops, greaterThan(originalDay1Stops));

      // Edit pace and regenerate — schedule changes; budget/reservations stay.
      await _tapPreviewKey(tester, const Key('trip-preview-edit-pace'));
      final packedPaceAgain = find.byKey(const Key('trip-pace-packed'));
      await tester.ensureVisible(packedPaceAgain);
      await tester.tap(packedPaceAgain);
      await tester.pumpAndSettle();
      await submitTripQuestionnaireToPreview(tester);

      expect(find.byKey(const Key('trip-preview')), findsOneWidget);
      expect(find.textContaining(paceLabel(TripPace.packed)), findsWidgets);
      await expandPreviewDay(tester, 3);
      expect(_dayStopFinder(3), findsNWidgets(packedDay3Stops));
      await _expandEstimateBreakdown(tester);
      await _scrollTo(tester, find.byKey(const Key('trip-preview-day-note-2')));
      expect(
        find.byKey(const Key('trip-preview-day-note-2')),
        findsOneWidget,
      );
      expect(find.textContaining('Spa booking'), findsWidgets);
      expect(
        find.byKey(const Key('trip-preview-estimate-partial')),
        findsOneWidget,
      );

      // Edit budget applies a firm-cap change and returns to preview.
      // 55000 stays above the planner floor but keeps local-transport incomplete.
      await _tapPreviewKey(tester, const Key('trip-preview-edit-budget'));
      expect(find.byKey(const Key('trip-budget')), findsOneWidget);
      await tester.enterText(find.byKey(const Key('trip-budget')), '55000');
      await submitTripQuestionnaireToPreview(tester);
      expect(find.byKey(const Key('trip-preview')), findsOneWidget);
      await _expandEstimateBreakdown(tester);
      expect(
        find.byKey(const Key('trip-preview-estimate-vs-budget')),
        findsOneWidget,
      );
      expect(find.textContaining('firm cap'), findsWidgets);
      expect(find.textContaining(paceLabel(TripPace.packed)), findsWidgets);
      await _tapPreviewKey(tester, const Key('trip-preview-edit-budget'));
      expect(
        tester
            .widget<TextField>(find.byKey(const Key('trip-budget')))
            .controller
            ?.text,
        '55,000',
      );
      await tester.tap(find.byKey(const Key('trip-questionnaire-back')));
      await tester.pumpAndSettle();

      // Full questionnaire edit remains available.
      await showPreviewSection(tester, 'Details');
      await _scrollTo(tester, find.byKey(const Key('trip-preview-edit')));
      expect(find.byKey(const Key('trip-preview-edit')), findsOneWidget);
      expect(find.text('Edit answers'), findsOneWidget);

      auth.dispose();
    },
  );

  testWidgets('edit budget and edit reservations open the matching steps',
      (tester) async {
    final mock = MockClient((request) async {
      final geo = maybeGeoFixtureResponse(request);
      if (geo != null) return geo;
      if (request.url.path == '/v1/catalog/places') {
        return publishedUbudFixture();
      }
      return http.Response('unexpected ${request.method} ${request.url}', 500);
    });
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await tester.pumpWidget(
      MaterialApp(
        home: TripPreviewScreen(
          plan: planDemoTrip(_previewAnswers()),
          auth: auth,
          apiClient: client,
        ),
      ),
    );
    await tester.pumpAndSettle();

    await _expandEstimateBreakdown(tester);
    await _tapPreviewKey(tester, const Key('trip-preview-edit-budget'));
    expect(find.byKey(const Key('trip-budget')), findsOneWidget);
    expect(
      tester
          .widget<TextField>(find.byKey(const Key('trip-budget')))
          .controller
          ?.text,
      '120,000',
    );
    expect(find.text('Update preview'), findsOneWidget);
    await tester.tap(find.byKey(const Key('trip-questionnaire-back')));
    await tester.pumpAndSettle();

    await _tapPreviewKey(tester, const Key('trip-preview-edit-reservations'));
    expect(find.byKey(const Key('trip-reservation-0')), findsOneWidget);
    expect(
      tester
          .widget<TextFormField>(
            find.byKey(const Key('trip-reservation-name-0')),
          )
          .initialValue,
      'Spa booking',
    );
    await tester.enterText(
      find.byKey(const Key('trip-reservation-name-0')),
      'Temple ceremony',
    );
    await submitTripQuestionnaireToPreview(tester);

    expect(find.byKey(const Key('trip-preview')), findsOneWidget);
    expect(find.byKey(const Key('trip-preview-edit')), findsOneWidget);
    await showPreviewSection(tester, 'Itinerary');
    await _scrollTo(tester, find.byKey(const Key('trip-preview-day-note-2')));
    expect(
      tester
          .widget<Text>(find.byKey(const Key('trip-preview-day-note-2')))
          .data,
      contains('Temple ceremony'),
    );
    expect(find.textContaining('Temple ceremony'), findsWidgets);

    auth.dispose();
  });

  testWidgets(
    'reopened saved draft keeps fit reasons, warnings, and direct-edit targets',
    (tester) async {
      const draftId = 'draft-fit-reopen';
      final answers = _previewAnswers();
      final plan = planDemoTrip(answers);
      final snapshot = TripPreviewDraftSnapshot.fromPlan(
        plan: plan,
        flightId: demoFlightOptions.first.id,
        hotelSlug: plan.staySuggestion.slug,
        includedActivitySlugs: {
          for (final day in plan.days)
            for (final stop in day.stops)
              if (isPricedDemoActivity(stop.place)) stop.place.slug,
        },
      );
      final constraints = snapshot.toConstraints();

      final mock = MockClient((request) async {
        final geo = maybeGeoFixtureResponse(request);
        if (geo != null) return geo;
        if (request.url.path == '/v1/catalog/places') {
          return publishedUbudFixture();
        }
        if (request.url.path.endsWith('/bootstrap')) {
          return _json({
            'userId': 'user-a',
            'accountStatus': 'active',
            'preferredLocale': 'en',
            'preferredCurrency': 'USD',
            'accountCreated': false,
            'profileCreated': false,
          });
        }
        if (request.url.path.endsWith('/drafts/$draftId') &&
            request.method == 'GET') {
          return _json({
            'id': draftId,
            'title': 'Ubud trip',
            'constraints': constraints,
            'createdAt': '2026-01-01T00:00:00Z',
            'updatedAt': '2026-01-01T00:00:00Z',
          });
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
      final restored = planFromTripPreviewDraft(snapshot);

      await tester.pumpWidget(
        MaterialApp(
          home: TripPreviewScreen(
            plan: restored,
            auth: auth,
            apiClient: client,
            draftId: draftId,
            initialFlightId: snapshot.flightId,
            initialHotelSlug: snapshot.hotelSlug,
            initialIncludedActivitySlugs: snapshot.includedActivitySlugs,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('trip-preview-fit-title')), findsOneWidget);
      expect(find.textContaining('Spa booking'), findsWidgets);
      await _scrollTo(tester, find.byKey(const Key('trip-preview-day-note-2')));
      expect(
        tester
            .widget<Text>(find.byKey(const Key('trip-preview-day-note-2')))
            .data,
        contains('Spa booking'),
      );
      await _expandEstimateBreakdown(tester);
      expect(
        find.textContaining('Cannot confirm within the firm cap'),
        findsOneWidget,
      );
      await _closeEstimateBreakdown(tester);
      expect(find.byTooltip('Remove saved trip'), findsOneWidget);
      expect(find.byKey(const Key('trip-demo-checkout')), findsOneWidget);

      await _tapPreviewKey(tester, const Key('trip-preview-edit-pace'));
      expect(find.byKey(const Key('trip-pace-relaxed')), findsOneWidget);
      expect(
        find.textContaining(paceLabel(TripPace.relaxed)),
        findsWidgets,
      );
      await tester.tap(find.byKey(const Key('trip-questionnaire-back')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('trip-preview')), findsOneWidget);

      auth.dispose();
    },
  );
}
