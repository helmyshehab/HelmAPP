import 'published_ubud_fixture.dart';
import 'support/preview_section.dart';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_demo_mode_screen.dart';
import 'package:helm_mobile/build/trip_gen/trip_planner.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_draft.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_screen.dart';
import 'package:helm_mobile/packages/istanbul_package_fixture.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

HelmApiClient _catalogClient({Set<String>? slugs}) => HelmApiClient(
      baseUrl: 'https://api.test',
      httpClient: MockClient((request) async {
        if (request.url.path == '/v1/catalog/places') {
          return publishedUbudFixture(slugs: slugs);
        }
        return http.Response('unexpected', 500);
      }),
    );

void main() {
  testWidgets(
    'Build preview no longer exposes Trip Mode before payment',
    (tester) async {
      final auth = FakeTravelerAuth(
        initial:
            const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
      );
      final plan = planDemoTrip(const TripAnswers(
        budgetEgp: 85000,
        travelerCount: 2,
        nights: 2,
      ));

      await tester.pumpWidget(MaterialApp(
        home: TripPreviewScreen(
          plan: plan,
          auth: auth,
          apiClient: _catalogClient(),
        ),
      ));
      await tester.pumpAndSettle();

      expect(find.widgetWithText(TextButton, 'Trip Mode'), findsNothing);
      expect(find.byKey(const Key('trip-preview-open-trip-mode')), findsNothing);
      expect(find.text('BEYOND THE PLANNING'), findsNothing);
      expect(find.text('Preview Trip Mode'), findsNothing);
      expect(find.byType(TripDemoModeScreen), findsNothing);

      auth.dispose();
    },
  );

  testWidgets(
    'Istanbul Build preview does not expose Trip Mode',
    (tester) async {
      final auth = FakeTravelerAuth(
        initial:
            const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
      );
      final snapshot = istanbulBosphorusPackageFixture.snapshot;
      final plan = planFromTripPreviewDraft(snapshot);

      await tester.pumpWidget(MaterialApp(
        home: TripPreviewScreen(
          plan: plan,
          auth: auth,
          apiClient: _catalogClient(slugs: {
            'istanbul-ajia-hotel',
            'hagia-sophia-exterior',
            'istanbul-grand-bazaar',
            'istanbul-galata-tower',
          }),
          initialFlightId: snapshot.flightId,
          initialHotelSlug: snapshot.hotelSlug,
          initialIncludedActivitySlugs: snapshot.includedActivitySlugs,
        ),
      ));
      await tester.pumpAndSettle();

      expect(find.text('Istanbul'), findsWidgets);
      expect(find.widgetWithText(TextButton, 'Trip Mode'), findsNothing);
      expect(find.byKey(const Key('trip-preview-open-trip-mode')), findsNothing);
      expect(find.byType(TripDemoModeScreen), findsNothing);

      await showPreviewSection(tester, 'Stays');
      expect(find.byKey(const Key('trip-hotel-istanbul-ajia-hotel')),
          findsOneWidget);

      auth.dispose();
    },
  );

  testWidgets(
    'confirmed Trip Mode screen keeps demo copy without Build planned-feature labels',
    (tester) async {
      await tester.pumpWidget(const MaterialApp(
        home: TripDemoModeScreen(
          destinationName: 'Ubud',
          days: [
            TripPreviewDay(dayNumber: 1, title: 'Day 1', stops: []),
            TripPreviewDay(dayNumber: 2, title: 'Day 2', stops: []),
          ],
        ),
      ));
      await tester.pumpAndSettle();
      expect(find.text('Demo Trip Mode'), findsOneWidget);
      expect(find.text('Sample itinerary from demo checkout'), findsOneWidget);
      expect(find.text('Trip Mode preview'), findsNothing);
      expect(find.text('Trip alerts'), findsNothing);
      expect(find.text('Travel chat'), findsNothing);
      expect(find.text('Planned feature'), findsNothing);
    },
  );
}
