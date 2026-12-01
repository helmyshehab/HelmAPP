import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/route_intent.dart';
import 'package:helm_mobile/build/trip_gen/thailand_trip_preview.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_planner.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_presentation.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_screen.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_shell.dart';
import 'package:http/testing.dart';

import 'published_ubud_fixture.dart';

void main() {
  test('visible sections follow capabilities in canonical order', () {
    expect(
      visibleTripPreviewSections(
        const TripPreviewCapabilities(
          showBudget: true,
          showFlights: true,
          showStays: true,
          showTripMode: false,
          showEstimateFooter: true,
        ),
      ),
      [
        TripPreviewSectionId.itinerary,
        TripPreviewSectionId.flights,
        TripPreviewSectionId.stays,
        TripPreviewSectionId.details,
      ],
    );
    expect(
      visibleTripPreviewSections(
        const TripPreviewCapabilities(
          showBudget: false,
          showFlights: false,
          showStays: true,
          showTripMode: true,
          showEstimateFooter: false,
        ),
      ),
      [
        TripPreviewSectionId.itinerary,
        TripPreviewSectionId.stays,
        TripPreviewSectionId.details,
        TripPreviewSectionId.tripMode,
      ],
    );
  });

  test('fit reasons explain a preference the plan honored', () {
    const tour = CatalogDayFit(
      dayNumber: 1,
      openTime: false,
      moveDay: false,
      placeName: 'Bangkok tour',
      category: 'activity',
    );
    expect(
      catalogJourneyFitReasons(
        interests: {TripInterest.culture},
        pace: TripPace.packed,
        days: const [tour],
      ),
      isEmpty,
    );

    final matched = catalogJourneyFitReasons(
      interests: {TripInterest.adventure},
      pace: TripPace.packed,
      days: const [tour],
    );
    expect(
      matched.single,
      'Adventure shows up in stops like Bangkok tour.',
    );
    expect(matched.single.contains('night'), isFalse);

    expect(
      catalogJourneyFitReasons(
        interests: {TripInterest.culture},
        pace: TripPace.relaxed,
        days: const [
          CatalogDayFit(dayNumber: 2, openTime: true, moveDay: false),
        ],
      ).single,
      'Relaxed pace keeps space open on Day 2.',
    );

    expect(
      catalogCoverageBenefit(
        interest: TripInterest.culture,
        areaLabel: 'Bangkok',
        winningScore: 2,
        runnerUpScore: 2,
        candidateCount: 2,
      ),
      isNull,
    );
    expect(
      catalogCoverageBenefit(
        interest: TripInterest.adventure,
        areaLabel: 'Phuket',
        winningScore: 3,
        runnerUpScore: 1,
        candidateCount: 2,
      ),
      'Adventure is better represented in Phuket, so the route starts there.',
    );
  });

  testWidgets('Bali and Istanbul use the shared preview shell', (tester) async {
    for (final destination in [
      TripDestinationChoice.ubud,
      TripDestinationChoice.istanbul,
    ]) {
      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: 'user-a', accessToken: 'token'),
      );
      addTearDown(auth.dispose);
      await tester.pumpWidget(
        MaterialApp(
          home: TripPreviewScreen(
            plan: planDemoTrip(
              TripAnswers(
                budgetEgp: 85000,
                destination: destination,
                travelerCount: 2,
                nights: 2,
                interests: const {TripInterest.culture},
              ),
            ),
            auth: auth,
            apiClient: HelmApiClient(
              baseUrl: 'https://api.test',
              httpClient: MockClient((request) async => publishedUbudFixture()),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byType(TripPreviewScaffold), findsOneWidget);
      expect(find.byKey(const Key('trip-preview-destination-media')),
          findsOneWidget);
      expect(find.textContaining('Your days in'), findsOneWidget);
      expect(find.text('Flights'), findsOneWidget);
      expect(find.text('Trip Mode'), findsNothing);
      expect(
          find.byKey(const Key('trip-preview-sticky-footer')), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump();
    }
  });

  testWidgets('Thailand uses the same shell without flights or checkout',
      (tester) async {
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token'),
    );
    addTearDown(auth.dispose);
    await tester.pumpWidget(
      MaterialApp(
        home: ThailandTripPreview(
          answers: const TripAnswers(
            destination: TripDestinationChoice.thailand,
            destinationGroupId: 'thailand',
            originatingAreaSlug: 'bangkok',
            nights: 3,
            routeIntent: TripRouteIntent.stayOne,
            interests: {TripInterest.adventure},
            pace: TripPace.packed,
          ),
          apiClient: _ContractCatalog(),
          auth: auth,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byType(TripPreviewScaffold), findsOneWidget);
    expect(find.text('Your days in Thailand'), findsOneWidget);
    expect(find.text('Flights'), findsNothing);
    expect(find.text('Trip Mode'), findsNothing);
    expect(find.byKey(const Key('trip-preview-sticky-footer')), findsNothing);
    expect(find.text('Adventure shows up in stops like bangkok tour.'),
        findsOneWidget);
    expect(find.textContaining('Save this journey'), findsNothing);

    final pace = find.byTooltip('Edit pace');
    await tester.ensureVisible(pace);
    await tester.pumpAndSettle();
    await tester.tap(pace);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('trip-pace-packed')), findsOneWidget);
  });
}

class _ContractCatalog extends Fake implements HelmApiClient {
  @override
  Future<Map<String, dynamic>> listDestinations({
    String? country,
    String? q,
    bool? featured,
    int? limit,
    int? offset,
  }) async =>
      {
        'total': 1,
        'items': [
          {'id': 'bangkok', 'slug': 'bangkok', 'nameEn': 'Bangkok'},
        ],
      };

  @override
  Future<Map<String, dynamic>> listCatalogPlaces({
    String? category,
    String? subcategory,
    String? country,
    String? city,
    String? area,
    String? destinationSlug,
    String? tag,
    bool? featured,
    num? minRating,
    int? priceLevel,
    String? q,
    String? sort,
    int? limit,
    int? offset,
  }) async =>
      {
        'total': 2,
        'offset': 0,
        'items': [
          {
            'id': 'bangkok-hotel',
            'slug': 'bangkok-hotel',
            'nameEn': 'bangkok hotel',
            'category': 'accommodation',
          },
          {
            'id': 'bangkok-tour',
            'slug': 'bangkok-tour',
            'nameEn': 'bangkok tour',
            'category': 'activity',
          },
        ],
      };
}
