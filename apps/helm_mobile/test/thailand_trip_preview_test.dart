import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/money_takes_you/thailand_budget_options.dart';
import 'package:helm_mobile/build/trip_gen/overnight_stops.dart';
import 'package:helm_mobile/build/trip_gen/route_intent.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_draft.dart';
import 'package:helm_mobile/build/trip_gen/route_intent_screen.dart';
import 'package:helm_mobile/build/trip_gen/thailand_trip_preview.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_planner_destination_eligibility.dart';

class _Catalog extends Fake implements HelmApiClient {
  @override
  Future<({Map<String, int> lodgingRatesEgp, Set<String> activitySlugs})>
      getThailandPricingCoverage({required String accessToken}) async => (
            lodgingRatesEgp: {'bangkok-hotel': 4000, 'phuket-hotel': 6000},
            activitySlugs: {'bangkok-tour'},
          );

  @override
  Future<int?> estimateTripDraftPrice({
    required String accessToken,
    required Map<String, dynamic> constraints,
  }) async {
    final selections = constraints['selections'] as Map;
    final stays = (selections['overnightStops'] as List).length;
    return stays == 1 ? 62000 : 68000;
  }

  @override
  Future<Map<String, dynamic>> listDestinations({
    String? country,
    String? q,
    bool? featured,
    int? limit,
    int? offset,
  }) async =>
      {
        'total': 2,
        'items': [
          for (final area in ['bangkok', 'phuket'])
            {'id': area, 'slug': area, 'nameEn': area},
        ],
      };

  @override
  Future<Map<String, dynamic>> listCatalogPlaces({
    String? destinationSlug,
    String? country,
    String? q,
    String? category,
    int? limit,
    int? offset,
  }) async =>
      {
        'total': 2,
        'offset': 0,
        'items': [
          {
            'id': '$destinationSlug-hotel',
            'slug': '$destinationSlug-hotel',
            'nameEn': '$destinationSlug hotel',
            'category': 'accommodation',
          },
          {
            'id': '$destinationSlug-tour',
            'slug': '$destinationSlug-tour',
            'nameEn': '$destinationSlug tour',
            'category': 'activity',
          },
        ],
      };
}

void main() {
  const answers = TripAnswers(
    destination: TripDestinationChoice.thailand,
    destinationGroupId: 'thailand',
    originatingAreaSlug: 'bangkok',
    nights: 6,
  );

  test('Thailand budget options use server totals and filter by group budget',
      () async {
    final options = await loadThailandBudgetOptions(
      _Catalog(),
      answers.copyWith(budgetEgp: 65000, travelerCount: 2),
      'test-token',
    );

    expect(options.single.totalEgp, 62000);
    expect(options.single.snapshot.overnightStops.single.id, 'bangkok');
    expect(options.single.snapshot.flightId, 'thailand-economy-demo');
  });

  testWidgets('priced Thailand preview enables simulated checkout',
      (tester) async {
    final auth = FakeTravelerAuth(
        initial: const TravelerSession(
      userId: 'test-user',
      accessToken: 'test-token',
    ));
    await tester.pumpWidget(MaterialApp(
      home: ThailandTripPreview(
        answers: answers.copyWith(
          routeIntent: TripRouteIntent.chooseAreas,
          selectedAreaSlugs: const ['bangkok', 'phuket'],
          budgetEgp: 100000,
          travelerCount: 2,
        ),
        apiClient: _Catalog(),
        auth: auth,
      ),
    ));
    await tester.pumpAndSettle();
    final checkout = find.widgetWithText(FilledButton, 'Continue to payment');
    await tester.scrollUntilVisible(checkout, 300);
    expect(tester.widget<FilledButton>(checkout).onPressed, isNotNull);
    expect(find.text('Group demo total: EGP 68000'), findsOneWidget);
  });

  test('Thailand draft keeps its route and cannot request a Bali quote', () {
    final snapshot = TripPreviewDraftSnapshot(
      answers: answers.copyWith(budgetEgp: 100000, travelerCount: 2),
      flightId: 'none',
      hotelSlug: 'bangkok-hotel',
      includedActivitySlugs: const {},
      dayStopSlugs: const [
        ['bangkok-tour'],
        [],
        [],
        [],
        [],
        []
      ],
      overnightStops: const [
        OvernightStop(
          id: 'bangkok',
          lodgingSlug: 'bangkok-hotel',
          fromNight: 1,
          toNight: 6,
          areaLabel: 'Bangkok',
        ),
      ],
      constraintKind: tripPreviewConstraintKind,
    );

    final restored = tryParseTripPreviewDraft(snapshot.toConstraints());
    expect(restored, isNotNull);
    expect(restored!.answers.destination, TripDestinationChoice.thailand);
    expect(restored.overnightStops.single.id, 'bangkok');
    expect(restored.dayStopSlugs.first, ['bangkok-tour']);
    expect(restored.supportsDemoQuote, isFalse);
  });
  testWidgets('Thailand route picker offers only published members',
      (tester) async {
    expect(
        tripDestinationChoiceForSlug('phuket'), TripDestinationChoice.thailand);
    await tester.pumpWidget(MaterialApp(
      home: RouteIntentScreen(
        initialAnswers: answers,
        eligibleAreaSlugs: const ['bangkok', 'phuket', 'krabi'],
        groupLabel: 'Thailand',
        apiClient: _Catalog(),
      ),
    ));
    await tester.pumpAndSettle();
    expect(
        find.text('Where in Thailand would you like to go?'), findsOneWidget);
    expect(find.byKey(const Key('route-intent-area-phuket')), findsOneWidget);
    expect(find.byKey(const Key('route-intent-area-krabi')), findsNothing);
  });

  testWidgets('published Thailand stays split six nights without checkout',
      (tester) async {
    await tester.pumpWidget(MaterialApp(
      home: ThailandTripPreview(
        answers: answers.copyWith(
          routeIntent: TripRouteIntent.chooseAreas,
          selectedAreaSlugs: const ['bangkok', 'phuket'],
        ),
        apiClient: _Catalog(),
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.text('Bangkok → Phuket'), findsOneWidget);
    expect(find.text('Bangkok · 3 nights'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Day 4 · Move to Phuket'), 250);
    expect(find.text('Phuket · 3 nights'), findsOneWidget);
    expect(find.text('Day 4 · Move to Phuket'), findsOneWidget);
    expect(find.text('Continue to payment'), findsNothing);
  });
}
