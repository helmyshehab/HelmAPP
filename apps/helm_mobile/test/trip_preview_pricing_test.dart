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
import 'package:helm_mobile/build/trip_gen/trip_planner.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_screen.dart';
import 'package:helm_mobile/tabs/build_tab.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

http.Response _json(Object body, {int status = 200}) => http.Response(
      jsonEncode(body),
      status,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

String _estimateTotal(WidgetTester tester) {
  return tester
      .widget<Text>(find.byKey(const Key('trip-preview-estimate-total')))
      .data!;
}

Finder _previewScrollable() => find
    .descendant(
      of: find.byKey(const Key('trip-preview')),
      matching: find.byType(Scrollable),
    )
    .first;

void main() {
  testWidgets('preview excludes unpublished stops and lodging', (tester) async {
    final api = HelmApiClient(
      baseUrl: 'https://api.test',
      httpClient: MockClient((request) async {
        expect(request.url.path, '/v1/catalog/places');
        expect(request.url.queryParameters['destinationSlug'], 'ubud');
        return publishedUbudFixture(slugs: {
          'ubud-village-hotel',
          'ubud-sacred-monkey-forest',
        });
      }),
    );
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    await tester.pumpWidget(MaterialApp(
      home: TripPreviewScreen(
        plan: planDemoTrip(const TripAnswers(
          budgetEgp: 85000,
          travelerCount: 2,
          nights: 2,
        )),
        auth: auth,
        apiClient: api,
        initialHotelSlug: 'ubud-swasti-eco-cottages',
      ),
    ));
    await tester.pumpAndSettle();
    await showPreviewSection(tester, 'Stays');
    expect(
        find.byKey(const Key('trip-hotel-ubud-village-hotel')), findsOneWidget);
    expect(find.byKey(const Key('trip-hotel-ubud-swasti-eco-cottages')),
        findsNothing);
    await showPreviewSection(tester, 'Itinerary');
    expect(find.byKey(const Key('trip-stop-ubud-sacred-monkey-forest')),
        findsOneWidget);
    expect(find.byKey(const Key('trip-stop-ubud-balinese-cooking-class')),
        findsNothing);
    final showBreakdown =
        find.byKey(const Key('trip-preview-estimate-breakdown'));
    await tester.ensureVisible(showBreakdown);
    await tester.tap(showBreakdown);
    await tester.pumpAndSettle();
    final transferEstimate = find.byKey(
      const Key('trip-preview-estimate-airport-transfers'),
    );
    expect(transferEstimate, findsOneWidget);
    await tester.tap(find.byKey(const Key('trip-preview-budget-sheet-close')));
    await tester.pumpAndSettle();
    await showPreviewSection(tester, 'Details');
    expect(find.text('Airport transfers'), findsOneWidget);
    final coverage = find.byKey(const Key('trip-preview-coverage'));
    expect(coverage, findsOneWidget);
    expect(
      find.descendant(
        of: coverage,
        matching: find.textContaining('Trip Mode'),
      ),
      findsNothing,
    );
    expect(find.text('Domestic flights'), findsNothing);
    await showPreviewSection(tester, 'Trip Mode');
    expect(find.textContaining('Trip Mode'), findsWidgets);
    expect(find.byKey(const Key('trip-preview-open-trip-mode')), findsOneWidget);
    await showPreviewSection(tester, 'Itinerary');
    expect(find.byKey(const Key('trip-preview-day-1-food')), findsOneWidget);
    expect(find.byKey(const Key('trip-preview-day-2-food')), findsNothing);
    await expandPreviewDay(tester, 2);
    expect(find.byKey(const Key('trip-preview-day-2-food')), findsOneWidget);
    final picker = find.byKey(const Key('trip-day-add-activity-1'));
    await tester.ensureVisible(picker);
    await tester.tap(picker);
    await tester.pumpAndSettle();
    expect(find.text('No additional published activities are available.'),
        findsOneWidget);
  });

  testWidgets(
      'review saves before quoting, retains the draft on failure, and hides stale quotes',
      (tester) async {
    const draftId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    final requests = <String>[];
    var quoteAttempts = 0;
    Object? savedConstraints;
    final now = DateTime.now().toUtc();
    final api = HelmApiClient(
      baseUrl: 'https://api.test',
      httpClient: MockClient((request) async {
        final geo = maybeGeoFixtureResponse(request);
        if (geo != null) return geo;
        if (request.url.path == '/v1/catalog/places') {
          return publishedUbudFixture();
        }
        final path = request.url.path;
        requests.add('${request.method} $path');
        expect(request.headers['authorization'], 'Bearer token-a');
        if (path.endsWith('/bootstrap')) {
          return _json({
            'userId': 'user-a',
            'accountStatus': 'active',
            'preferredLocale': 'en',
            'preferredCurrency': 'EGP',
            'accountCreated': false,
            'profileCreated': false,
          });
        }
        if (path.endsWith('/quote')) {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          expect(body['expectedConstraints'], savedConstraints);
          if (quoteAttempts++ == 0) return _json({}, status: 503);
          return _json({
            'id': 'quote-id',
            'draftId': draftId,
            'currency': 'EGP',
            'source': 'demo',
            'rateVersion': 'ubud-demo-v2',
            'travelerCount': 2,
            'nights': 2,
            'flightTotalEgp': 37000,
            'lodgingTotalEgp': 19600,
            'activitiesTotalEgp': 4400,
            'transferTotalEgp': 1500,
            'totalEgp': 62500,
            'createdAt': now.toIso8601String(),
            'expiresAt': now.add(const Duration(minutes: 30)).toIso8601String(),
          }, status: 201);
        }
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        savedConstraints = body['constraints'];
        return _json({
          'id': draftId,
          'title': body['title'],
          'constraints': body['constraints'],
          'status': 'draft',
          'createdAt': now.toIso8601String(),
          'updatedAt': now.toIso8601String(),
        }, status: request.method == 'POST' ? 201 : 200);
      }),
    );
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    await tester.pumpWidget(MaterialApp(
      home: TripPreviewScreen(
        plan: planDemoTrip(const TripAnswers(
          budgetEgp: 85000,
          travelerCount: 2,
          nights: 2,
        )),
        auth: auth,
        apiClient: api,
      ),
    ));
    await tester.pumpAndSettle();

    Future<void> tapVisible(Finder finder) async {
      await tester.ensureVisible(finder);
      await tester.tap(finder);
      await tester.pumpAndSettle();
    }

    // Sticky Review & continue creates/reuses quotes without Details.
    final checkout = find.byKey(const Key('trip-demo-checkout'));
    await tapVisible(checkout);
    expect(find.text('Could not get a quote. Your draft is saved. Try again.'),
        findsOneWidget);
    expect(find.text('Payment'), findsNothing);
    await tapVisible(checkout);
    expect(requests.where((request) => !request.endsWith('/bootstrap')), [
      'GET /v1/destinations/ubud',
      'POST /v1/trips/drafts',
      'POST /v1/trips/drafts/$draftId/quote',
      'PATCH /v1/trips/drafts/$draftId',
      'POST /v1/trips/drafts/$draftId/quote',
    ]);
    expect(find.text('Payment'), findsOneWidget);
    expect(
      tester.widget<Text>(find.byKey(const Key('trip-demo-checkout-total'))).data,
      '62500 EGP',
    );
    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(_estimateTotal(tester), '62,000 EGP');

    await showPreviewSection(tester, 'Flights');
    await tapVisible(find.byKey(const Key('trip-flight-flexible-example')));
    // Flight change invalidates the cached quote; continue quotes again.
    await tapVisible(checkout);
    expect(find.text('Payment'), findsOneWidget);

    await tester.pumpWidget(const SizedBox());
    auth.dispose();
  });

  testWidgets(
    'preview estimate updates when flight hotel and activity change',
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
        if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
          return _json({'items': <Map<String, dynamic>>[]});
        }
        return http.Response('unexpected', 500);
      });

      final auth = FakeTravelerAuth(
        initial:
            const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
      );
      final client =
          HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: BuildTab(auth: auth, apiClient: client),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('build-my-trip')));
      await tester.pumpAndSettle();
      await fillTripQuestionnaire(tester);
      await submitTripQuestionnaireToPreview(tester);

      expect(
          find.byKey(const Key('trip-preview-estimate-total')), findsOneWidget);
      expect(_estimateTotal(tester), '62,000 EGP');

      String optionCopy(String key) {
        return tester
            .widgetList<Text>(
              find.descendant(
                of: find.byKey(Key(key)),
                matching: find.byType(Text),
              ),
            )
            .map((text) => text.data ?? '')
            .join(' | ');
      }

      await showPreviewSection(tester, 'Flights');
      expect(optionCopy('trip-flight-flexible-example'),
          contains('53,000 EGP'));
      expect(optionCopy('trip-flight-flexible-example'),
          contains('+16,000 EGP'));
      await showPreviewSection(tester, 'Stays');
      expect(optionCopy('trip-hotel-ubud-swasti-eco-cottages'),
          contains('9,000 EGP'));
      expect(optionCopy('trip-hotel-ubud-swasti-eco-cottages'),
          contains('−10,600 EGP'));

      Future<void> tapPreviewKey(Key key) async {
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

      await tapPreviewKey(const Key('trip-flight-flexible-example'));
      expect(_estimateTotal(tester), '78,000 EGP');
      expect(optionCopy('trip-flight-economy-example'),
          contains('37,000 EGP'));
      expect(optionCopy('trip-flight-economy-example'),
          contains('−16,000 EGP'));

      await tapPreviewKey(const Key('trip-hotel-ubud-swasti-eco-cottages'));
      // Flexible flight + base lodging for 2 nights.
      expect(_estimateTotal(tester), '67,400 EGP');
      expect(optionCopy('trip-hotel-ubud-komaneka-bisma'),
          contains('19,600 EGP'));
      expect(optionCopy('trip-hotel-ubud-komaneka-bisma'),
          contains('+10,600 EGP'));
      expect(optionCopy('trip-hotel-ubud-village-hotel'),
          contains('9,000 EGP'));
      expect(optionCopy('trip-hotel-ubud-village-hotel'),
          contains('No change'));

      const activitySlug = 'ubud-sacred-monkey-forest';
      const detailsKey = Key('trip-activity-details-$activitySlug');
      await tapPreviewKey(detailsKey);
      expect(find.text('Padangtegal, Ubud'), findsOneWidget);
      expect(find.textContaining('long-tailed macaques'), findsOneWidget);
      expect(find.textContaining('Confirm the duration, meeting point'),
          findsOneWidget);
      expect(_estimateTotal(tester), '67,400 EGP');
      await tapPreviewKey(detailsKey);
      await tapStopMenuAction(
        tester,
        activitySlug,
        Key('trip-activity-remove-$activitySlug'),
      );
      expect(_estimateTotal(tester), '66,700 EGP');

      await tapStopMenuAction(
        tester,
        activitySlug,
        Key('trip-activity-add-$activitySlug'),
      );
      expect(_estimateTotal(tester), '67,400 EGP');

      await tester.scrollUntilVisible(
        find.byKey(const Key('trip-preview-estimate')),
        -300,
        scrollable: _previewScrollable(),
      );
      expect(find.byKey(const Key('trip-preview-sticky-footer')), findsOneWidget);
      expect(find.byKey(const Key('trip-preview-estimate')), findsOneWidget);
      await tapPreviewKey(const Key('trip-preview-estimate-breakdown'));
      final exclusions = find.text("What's not covered in this estimate?");
      await tester.ensureVisible(exclusions);
      await tester.tap(exclusions);
      await tester.pumpAndSettle();
      expect(find.textContaining('Excluded from this demo estimate'),
          findsOneWidget);
      expect(find.byKey(const Key('trip-preview-edit-budget')), findsOneWidget);
      expect(find.byKey(const Key('trip-demo-checkout')), findsOneWidget);

      auth.dispose();
    },
  );
}
