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
import 'package:helm_mobile/main.dart' show HelmShell;
import 'package:helm_mobile/tabs/build_tab.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const _draftId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const _userId = 'user-a';
const _bookingId = 'demo-booking-a';

Map<String, dynamic> _serviceJson({
  required String id,
  required String kind,
  String? activitySlug,
  String status = 'pending',
  Map<String, dynamic>? details,
  String? confirmedAt,
  bool documentAvailable = false,
}) =>
    {
      'id': id,
      'kind': kind,
      'activitySlug': activitySlug,
      'status': status,
      'details': details ??
          (kind == 'activity' && activitySlug != null
              ? {'activityName': activitySlug}
              : <String, dynamic>{}),
      'attentionNote': null,
      'document': {
        'available': documentAvailable,
        'fileName': documentAvailable ? 'ticket.pdf' : null,
        'contentType': documentAvailable ? 'application/pdf' : null,
      },
      'confirmedAt': confirmedAt,
    };

Map<String, dynamic> _bookingJson({
  required Map<String, dynamic> quote,
  required Map<String, dynamic> constraints,
  String status = 'pending_confirmation',
  List<Map<String, dynamic>>? services,
}) =>
    {
      'id': _bookingId,
      'draftId': _draftId,
      'title': 'Ubud trip · 2 nights',
      'status': status,
      'services': services ??
          <Map<String, dynamic>>[
            _serviceJson(id: 'svc-flights', kind: 'flights'),
            _serviceJson(id: 'svc-stay', kind: 'stay'),
            if ((quote['activitiesTotalEgp'] as int) > 0)
              _serviceJson(
                id: 'svc-activity',
                kind: 'activity',
                activitySlug: 'ubud-tirta-empul',
              ),
            if ((quote['transferTotalEgp'] as int? ?? 0) > 0)
              _serviceJson(id: 'svc-transfers', kind: 'transfers'),
          ],
      'quote': quote,
      'constraints': constraints,
      'createdAt': '2026-01-01T00:00:00Z',
    };

Map<String, dynamic> _quoteJson({String id = 'quote-a'}) {
  final now = DateTime.now().toUtc();
  return {
    'id': id,
    'draftId': _draftId,
    'currency': 'EGP',
    'source': 'demo',
    'rateVersion': 'ubud-demo-v2',
    'travelerCount': 3,
    'nights': 2,
    'flightTotalEgp': 79500,
    'lodgingTotalEgp': 9000,
    'activitiesTotalEgp': 6500,
    'transferTotalEgp': 1500,
    'totalEgp': 96500,
    'createdAt': now.toIso8601String(),
    'expiresAt': now.add(const Duration(minutes: 30)).toIso8601String(),
  };
}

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

Map<String, dynamic> _draftJson({
  required Map<String, dynamic> constraints,
  String? title,
  String id = _draftId,
}) =>
    {
      'id': id,
      'destinationId': null,
      'title': title ?? 'Ubud trip · 2 nights',
      'constraints': constraints,
      'status': 'draft',
      'createdAt': '2026-01-01T00:00:00.000Z',
      'updatedAt': '2026-01-02T00:00:00.000Z',
    };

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

TripPreviewPlan _samplePlan() {
  return planDemoTrip(
    const TripAnswers(
      budgetEgp: 85000,
      destination: TripDestinationChoice.ubud,
      travelerCount: 2,
      lifestyle: TripLifestyle.culture,
      nights: 2,
    ),
  );
}

void main() {
  testWidgets(
      'demo booking skips activity confirmation when activities cost nothing',
      (tester) async {
    final quote = {
      ..._quoteJson(),
      'activitiesTotalEgp': 0,
      'transferTotalEgp': 1500,
      'totalEgp': 90000,
    };
    await tester.pumpWidget(MaterialApp(
      home: TripDemoCheckoutScreen(
        tripLabel: 'Ubud trip',
        quote: TripDraftQuote.fromJson(quote),
        destinationName: 'Ubud',
        days: _samplePlan().days,
        createBooking: () async => DemoTripBooking.fromJson(
          _bookingJson(quote: quote, constraints: {}),
        ),
      ),
    ));
    await tester.tap(find.text('Simulate payment'));
    await tester.pumpAndSettle();
    expect(find.text('0 of 3 services confirmed'), findsOneWidget);
    expect(find.textContaining('Activity ·'), findsNothing);
  });

  testWidgets(
    'save and reopen restores edited day order, activities, and estimate',
    (tester) async {
      Map<String, dynamic>? storedConstraints;
      var createCalls = 0;
      var listPhase = 0;
      var checkoutAttempts = 0;
      var quoteWrites = 0;
      var quote = _quoteJson();
      Map<String, dynamic>? booking;

      final mock = MockClient((request) async {
        final geo = maybeGeoFixtureResponse(request);
        if (geo != null) return geo;
        if (request.url.path == '/v1/catalog/places') {
          return publishedUbudFixture();
        }
        if (request.url.path.endsWith('/bootstrap')) {
          return _json(_bootstrap());
        }
        if (request.url.path == '/v1/trips/requests') {
          return _json({'items': <Map<String, dynamic>>[]});
        }
        if (request.url.path == '/v1/trips/demo-bookings') {
          if (request.method == 'GET') {
            return _json({
              'items': [
                if (booking != null &&
                    request.headers['authorization'] == 'Bearer token-a')
                  booking,
              ]
            });
          }
          final body = jsonDecode(request.body);
          expect(body, {'draftId': _draftId, 'quoteId': quote['id']});
          if (checkoutAttempts++ == 0) return _json({}, status: 409);
          booking = _bookingJson(quote: quote, constraints: storedConstraints!);
          return _json(booking!, status: 201);
        }
        if (request.method == 'GET' &&
            request.url.path == '/v1/trips/demo-bookings/$_bookingId') {
          if (booking == null ||
              request.headers['authorization'] != 'Bearer token-a') {
            return _json({}, status: 404);
          }
          return _json(booking!);
        }
        if (request.method == 'PATCH' &&
            request.url.path.startsWith(
                '/v1/admin/trips/demo-bookings/$_bookingId/services/')) {
          final services =
              (booking!['services'] as List).cast<Map<String, dynamic>>();
          final serviceId = request.url.pathSegments.last;
          final service =
              services.singleWhere((item) => item['id'] == serviceId);
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          service['status'] = body['status'] ?? 'confirmed';
          service['details'] = body['details'] ?? service['details'];
          service['confirmedAt'] = '2026-01-01T00:00:00Z';
          if (services.every((item) => item['status'] == 'confirmed')) {
            booking!['status'] = 'confirmed';
          }
          return _json(booking!);
        }
        if (request.url.path.endsWith('/drafts/$_draftId/quote')) {
          if (request.method == 'POST') {
            quote = _quoteJson(id: 'quote-${++quoteWrites}');
            return _json(quote, status: 201);
          }
        }
        if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
          listPhase += 1;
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
          expect(body['title'], 'Ubud trip · 2 nights');
          expect(storedConstraints!['kind'], ubudTripPreviewConstraintKind);
          return _json(
            _draftJson(constraints: storedConstraints!),
            status: 201,
          );
        }
        if (request.method == 'PATCH' &&
            request.url.path.endsWith('/drafts/$_draftId')) {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          storedConstraints = body['constraints'] as Map<String, dynamic>;
          return _json(_draftJson(constraints: storedConstraints!));
        }
        return http.Response('unexpected ${request.method}', 500);
      });

      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
      );
      final client =
          HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

      await tester.pumpWidget(
        MaterialApp(
          home: HelmShell(
              auth: auth, apiClient: client, allowDemoStaffConfirmation: true),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Trips'));
      await tester.pumpAndSettle();
      expect(find.text('No trips or requests yet'), findsOneWidget);
      await tester.tap(find.text('Build'));
      await tester.pumpAndSettle();
      await _fillAndOpenPreview(tester);

      expect(_estimateTotal(tester), '62,000 EGP');
      await _tapPreviewKey(tester, const Key('trip-flight-flexible-example'));
      await _tapPreviewKey(
        tester,
        const Key('trip-hotel-ubud-swasti-eco-cottages'),
      );
      const activitySlug = 'ubud-sacred-monkey-forest';
      final totalBeforeMove = _estimateTotal(tester);
      await showPreviewSection(tester, 'Itinerary');
      final menu = find.byKey(Key('trip-stop-menu-$activitySlug'));
      await tester.ensureVisible(menu);
      await tester.tap(menu);
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('trip-stop-move-to-1')),
        findsNothing,
      );
      await tester.tap(find.byKey(const Key('trip-stop-move-to-2')));
      await tester.pumpAndSettle();
      expect(_estimateTotal(tester), totalBeforeMove);
      await tapStopMenuAction(
        tester,
        activitySlug,
        Key('trip-activity-remove-$activitySlug'),
      );
      expect(_estimateTotal(tester), '66,700 EGP');

      const addedSlug = 'ubud-ayung-river-rafting';
      const addOnDayTwo = Key('trip-day-add-activity-2');
      final catalogTile =
          find.byKey(const Key('trip-catalog-activity-$addedSlug'));
      expect(find.byKey(const Key('trip-stop-$addedSlug')), findsNothing);
      await _tapPreviewKey(tester, addOnDayTwo);
      final option = tester.widget<ListTile>(catalogTile);
      expect(
          (option.subtitle! as Text).data, contains('Demo 3000 EGP for group'));
      expect(find.byKey(const Key('trip-catalog-activity-$activitySlug')),
          findsNothing);
      await _tapPreviewKey(
          tester, const Key('trip-catalog-activity-$addedSlug'));
      expect(_estimateTotal(tester), '69,700 EGP');
      await _tapPreviewKey(tester, addOnDayTwo);
      expect(catalogTile, findsNothing);
      await _tapPreviewKey(tester, addOnDayTwo);
      await tester.tap(find.byKey(const Key('trip-stop-menu-$addedSlug')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('trip-stop-down-$addedSlug')), findsNothing);
      await tester.tap(find.byKey(const Key('trip-stop-up-$addedSlug')));
      await tester.pumpAndSettle();
      expect(_estimateTotal(tester), '69,700 EGP');

      const removedSlug = 'ubud-balinese-cooking-class';
      final removedStop = find.byKey(const Key('trip-stop-$removedSlug'));
      expect(removedStop, findsOneWidget);
      await tapStopMenuAction(
        tester,
        removedSlug,
        const Key('trip-activity-remove-scheduled-$removedSlug'),
      );
      expect(removedStop, findsNothing);
      expect(_estimateTotal(tester), '67,300 EGP');
      await _tapPreviewKey(tester, addOnDayTwo);
      expect(find.byKey(const Key('trip-catalog-activity-$removedSlug')),
          findsOneWidget);
      await _tapPreviewKey(tester, addOnDayTwo);

      await _tapPreviewKey(tester, const Key('trip-preview-edit'));
      // Step through destination → when → who → budget.
      await tapTripQuestionnaireNext(tester);
      await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
      await tester.pumpAndSettle();
      // Adults default to 2; step once to reach 3 travelers.
      final adultsInc = find.byKey(const Key('trip-adults-increment'));
      await tester.ensureVisible(adultsInc);
      await tester.pumpAndSettle();
      await tester.tap(adultsInc);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('trip-budget')), '90000');
      await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Update preview'));
      await tester.pumpAndSettle();
      final editedTotal = _estimateTotal(tester);
      expect(editedTotal, '95,700 EGP');
      expect(removedStop, findsNothing);

      // Sticky checkout without opening Details / Review dropdown.
      expect(_estimateTotal(tester), '95,700 EGP');
      const checkoutKey = Key('trip-demo-checkout');
      expect(tester.widget<FilledButton>(find.byKey(checkoutKey)).onPressed,
          isNotNull);
      await _tapPreviewKey(tester, checkoutKey);
      expect(find.text('Payment'), findsOneWidget);
      expect(
        tester
            .widget<Text>(find.byKey(const Key('trip-demo-checkout-total')))
            .data,
        '96500 EGP',
      );
      expect(find.byType(TextField), findsNothing);
      await tester.tap(find.text('Simulate payment'));
      await tester.pumpAndSettle();
      expect(
          find.byKey(const Key('trip-checkout-quote-error')), findsOneWidget);
      expect(find.text('Payment complete'), findsNothing);
      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(tester.widget<FilledButton>(find.byKey(checkoutKey)).onPressed,
          isNotNull);
      await _tapPreviewKey(tester, checkoutKey);
      await tester.tap(find.text('Simulate payment'));
      await tester.pumpAndSettle();
      expect(find.text('Payment complete'), findsOneWidget);
      expect(checkoutAttempts, 2);
      expect(createCalls, 1);
      expect(find.text('0 of 4 services confirmed'), findsOneWidget);
      final checkoutScrollable = find
          .descendant(
            of: find.byType(TripDemoCheckoutScreen),
            matching: find.byType(Scrollable),
          )
          .first;
      final openTripMode = find.widgetWithText(FilledButton, 'Open Trip Mode');
      await tester.scrollUntilVisible(
        find.text('Open Trip Mode'),
        200,
        scrollable: checkoutScrollable,
      );
      expect(
          find.byKey(const Key('trip-checkout-view-in-trips')), findsOneWidget);
      expect(openTripMode, findsOneWidget);
      expect(tester.widget<FilledButton>(openTripMode).onPressed, isNull);

      Future<void> confirmService(String serviceId) async {
        final button = find.byKey(Key('trip-demo-confirm-$serviceId'));
        await tester.ensureVisible(button);
        await tester.tap(button);
        await tester.pumpAndSettle();
        expect(tester.widget<TextButton>(button).onPressed, isNull);
      }

      await confirmService('svc-flights');
      expect(find.text('1 of 4 services confirmed'), findsOneWidget);
      expect(tester.widget<FilledButton>(openTripMode).onPressed, isNull);
      await confirmService('svc-stay');
      await confirmService('svc-activity');
      await confirmService('svc-transfers');
      expect(find.text('4 of 4 services confirmed'), findsOneWidget);
      await tester.ensureVisible(openTripMode);
      await tester.tap(openTripMode);
      await tester.pumpAndSettle();
      expect(find.text('Demo Trip Mode'), findsOneWidget);
      // Short trips stay single-area by default; Trip Mode uses day.title + of N.
      expect(find.text('Day 1 of 2'), findsOneWidget);
      expect(find.textContaining('Base:'), findsNothing);
      expect(
          tester
              .widget<TextButton>(
                  find.widgetWithText(TextButton, 'Previous day'))
              .onPressed,
          isNull);
      await tester.tap(find.text('Next day'));
      await tester.pumpAndSettle();
      expect(find.text('Day 2 of 2'), findsOneWidget);
      expect(find.text('Ayung River White-Water Rafting'), findsOneWidget);
      expect(find.text('Sacred Monkey Forest Sanctuary'), findsNothing);
      expect(find.text('Balinese Cooking Class & Market Tour'), findsNothing);
      expect(
          tester
              .widget<TextButton>(find.widgetWithText(TextButton, 'Next day'))
              .onPressed,
          isNull);
      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.text('Payment complete'), findsOneWidget);
      expect(find.text('4 of 4 services confirmed'), findsOneWidget);
      await tester.scrollUntilVisible(
        find.text('Back to trip'),
        200,
        scrollable: find
            .descendant(
              of: find.byType(TripDemoCheckoutScreen),
              matching: find.byType(Scrollable),
            )
            .first,
      );
      await tester.tap(find.text('Back to trip'));
      await tester.pumpAndSettle();
      expect(_estimateTotal(tester), editedTotal);

      expect(
        find.descendant(
          of: find.byKey(const Key('trip-preview-save')),
          matching: find.byIcon(Icons.bookmark),
        ),
        findsOneWidget,
      );
      expect(createCalls, 1);
      final snapshot = tryParseUbudTripPreviewDraft(storedConstraints!)!;
      expect(snapshot.answers.budgetEgp, 90000);
      expect(snapshot.answers.travelerCount, 3);
      final originalDays = _samplePlan().days;
      final originalTarget = originalDays[1].stops;
      expect(snapshot.dayStopSlugs, [
        originalDays[0].stops.skip(1).map((stop) => stop.place.slug).toList(),
        [
          activitySlug,
          ...originalTarget
              .skip(1)
              .take(originalTarget.length - 2)
              .map((stop) => stop.place.slug),
          addedSlug,
          originalTarget.last.place.slug,
        ],
      ]);

      // Leave Build trip flow.
      Navigator.of(tester.element(find.byKey(const Key('trip-preview')))).pop();
      await tester.pumpAndSettle();
      Navigator.of(tester.element(find.byKey(const Key('trip-questionnaire'))))
          .pop();
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('build-draft-list')), findsOneWidget);
      expect(listPhase, greaterThanOrEqualTo(2));

      final reopenCard = find.byKey(Key('build-draft-$_draftId'));
      await tester.ensureVisible(reopenCard);
      await tester.pumpAndSettle();
      await tester.tap(reopenCard);
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('trip-preview')), findsOneWidget);
      expect(_estimateTotal(tester), editedTotal);
      expect(removedStop, findsNothing);
      await showPreviewSection(tester, 'Flights');
      expect(
        find.descendant(
          of: find.byKey(const Key('trip-flight-flexible-example')),
          matching: find.byIcon(Icons.check_circle),
        ),
        findsOneWidget,
      );
      await showPreviewSection(tester, 'Stays');
      expect(
        find.descendant(
          of: find.byKey(
            const Key('trip-hotel-ubud-swasti-eco-cottages'),
          ),
          matching: find.byIcon(Icons.check_circle),
        ),
        findsOneWidget,
      );
      await showPreviewSection(tester, 'Itinerary');
      await expandPreviewDay(tester, 2);
      final reopenMenu = find.byKey(Key('trip-stop-menu-$activitySlug'));
      await tester.scrollUntilVisible(
        reopenMenu,
        240,
        scrollable: _previewScrollable(),
      );
      await tester.tap(reopenMenu);
      await tester.pumpAndSettle();
      expect(
        find.byKey(Key('trip-activity-add-$activitySlug')),
        findsOneWidget,
      );
      Navigator.of(tester.element(reopenMenu)).pop();
      await tester.pumpAndSettle();
      final movedStop = find.byKey(const Key('trip-stop-$activitySlug'));
      final addedStop = find.byKey(const Key('trip-stop-$addedSlug'));
      expect(movedStop, findsOneWidget);
      expect(
        find.descendant(
          of: find.byKey(const Key('trip-preview-day-2')),
          matching: movedStop,
        ),
        findsOneWidget,
      );
      expect(
        find.descendant(
          of: find.byKey(const Key('trip-preview-day-2')),
          matching: addedStop,
        ),
        findsOneWidget,
      );
      expect(
        tester.getTopLeft(movedStop).dy,
        lessThan(tester
            .getTopLeft(find.byKey(
              Key('trip-stop-${originalTarget[1].place.slug}'),
            ))
            .dy),
      );
      final lastStop =
          find.byKey(Key('trip-stop-${originalTarget.last.place.slug}'));
      expect(tester.getTopLeft(addedStop).dy,
          lessThan(tester.getTopLeft(lastStop).dy));

      Navigator.of(tester.element(find.byKey(const Key('trip-preview')))).pop();
      await tester.pumpAndSettle();
      await tester.tap(find.text('Trips'));
      await tester.pumpAndSettle();
      final confirmedTrip = find.byKey(const Key('trips-confirmed-demo'));
      expect(confirmedTrip, findsOneWidget);
      expect(find.textContaining('Trip ready'), findsOneWidget);
      await tester.tap(confirmedTrip);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('trips-booking-status')), findsOneWidget);
      Future<void> openTripModeFromDetail() async {
        final openTripMode = find.byKey(const Key('trips-open-trip-mode'));
        await tester.scrollUntilVisible(
          openTripMode,
          200,
          scrollable: find.byType(Scrollable).last,
        );
        expect(tester.widget<FilledButton>(openTripMode).onPressed, isNotNull);
        await tester.tap(openTripMode);
        await tester.pumpAndSettle();
      }

      await openTripModeFromDetail();
      expect(find.text('Demo Trip Mode'), findsOneWidget);
      await tester.tap(find.text('Next day'));
      await tester.pumpAndSettle();
      expect(find.text('Ayung River White-Water Rafting'), findsOneWidget);

      auth.setSession(
          const TravelerSession(userId: 'user-b', accessToken: 'token-b'));
      await tester.pumpAndSettle();
      expect(find.text('Demo Trip Mode'), findsNothing);
      expect(confirmedTrip, findsNothing);
      expect(find.text('No trips or requests yet'), findsOneWidget);

      // A new shell reopens Trip Mode using the server booking alone.
      await tester.pumpWidget(const SizedBox());
      final restarted = FakeTravelerAuth(
        initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
      );
      await tester.pumpWidget(
          MaterialApp(home: HelmShell(auth: restarted, apiClient: client)));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Trips'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('trips-demo-booking-$_bookingId')),
          findsOneWidget);
      expect(find.textContaining('Trip ready'), findsOneWidget);
      await tester.tap(find.byKey(const Key('trips-confirmed-demo')));
      await tester.pumpAndSettle();
      await openTripModeFromDetail();
      expect(find.text('Demo Trip Mode'), findsOneWidget);
      await tester.tap(find.text('Next day'));
      await tester.pumpAndSettle();
      expect(find.text('Ayung River White-Water Rafting'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      restarted.dispose();

      auth.dispose();
    },
  );

  testWidgets('second save patches the same draft and list stays singular',
      (tester) async {
    Map<String, dynamic>? storedConstraints;
    var createCalls = 0;
    var patchCalls = 0;

    final mock = MockClient((request) async {
      final geo = maybeGeoFixtureResponse(request);
      if (geo != null) return geo;
      if (request.url.path == '/v1/catalog/places') {
        return publishedUbudFixture();
      }
      if (request.url.path.endsWith('/bootstrap')) {
        return _json(_bootstrap());
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        if (storedConstraints == null) {
          return _json({'items': <Map<String, dynamic>>[]});
        }
        return _json({
          'items': [_draftJson(constraints: storedConstraints!)],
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
        patchCalls += 1;
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        storedConstraints =
            Map<String, dynamic>.from(body['constraints'] as Map);
        expect(body['title'], 'Ubud trip · 2 nights');
        return _json(_draftJson(constraints: storedConstraints!));
      }
      return http.Response('unexpected ${request.method} ${request.url}', 500);
    });

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: BuildTab(auth: auth, apiClient: client),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await _fillAndOpenPreview(tester);

    await _tapPreviewKey(tester, const Key('trip-preview-save'));
    expect(createCalls, 1);

    await _tapPreviewKey(tester, const Key('trip-flight-flexible-example'));
    await _tapPreviewKey(tester, const Key('trip-preview-save'));
    expect(createCalls, 1);
    expect(patchCalls, 1);

    Navigator.of(tester.element(find.byKey(const Key('trip-preview')))).pop();
    await tester.pumpAndSettle();
    Navigator.of(tester.element(find.byKey(const Key('trip-questionnaire'))))
        .pop();
    await tester.pumpAndSettle();

    expect(find.byKey(Key('build-draft-$_draftId')), findsOneWidget);
    expect(find.byKey(const Key('build-draft-list')), findsOneWidget);
    expect(
      find.descendant(
        of: find.byKey(const Key('build-draft-list')),
        matching: find.byKey(Key('build-draft-$_draftId')),
      ),
      findsOneWidget,
    );

    auth.dispose();
  });

  testWidgets('failed save keeps edits and retry does not duplicate create',
      (tester) async {
    var createCalls = 0;
    var failNextCreate = true;
    Map<String, dynamic>? storedConstraints;

    final mock = MockClient((request) async {
      final geo = maybeGeoFixtureResponse(request);
      if (geo != null) return geo;
      if (request.url.path == '/v1/catalog/places') {
        return publishedUbudFixture();
      }
      if (request.url.path.endsWith('/bootstrap')) {
        return _json(_bootstrap());
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        if (storedConstraints == null) {
          return _json({'items': <Map<String, dynamic>>[]});
        }
        return _json({
          'items': [_draftJson(constraints: storedConstraints!)],
        });
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'POST') {
        createCalls += 1;
        if (failNextCreate) {
          failNextCreate = false;
          return http.Response('create failed', 500);
        }
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        storedConstraints =
            Map<String, dynamic>.from(body['constraints'] as Map);
        return _json(
          _draftJson(constraints: storedConstraints!),
          status: 201,
        );
      }
      return http.Response('unexpected', 500);
    });

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: BuildTab(auth: auth, apiClient: client),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await _fillAndOpenPreview(tester);

    await _tapPreviewKey(tester, const Key('trip-flight-flexible-example'));
    await _tapPreviewKey(
      tester,
      const Key('trip-hotel-ubud-swasti-eco-cottages'),
    );
    const activitySlug = 'ubud-sacred-monkey-forest';
    await tapStopMenuAction(
      tester,
      activitySlug,
      Key('trip-activity-remove-$activitySlug'),
    );
    final editedTotal = _estimateTotal(tester);

    await _tapPreviewKey(tester, const Key('trip-preview-save'));
    // Failed create stays unsaved (outlined); error is a temporary snackbar.
    expect(
      find.descendant(
        of: find.byKey(const Key('trip-preview-save')),
        matching: find.byIcon(Icons.bookmark_border),
      ),
      findsOneWidget,
    );
    expect(find.textContaining('Trip saved'), findsNothing);
    expect(_estimateTotal(tester), editedTotal);
    expect(createCalls, 1);
    expect(storedConstraints, isNull);

    await _tapPreviewKey(tester, const Key('trip-preview-save'));
    expect(createCalls, 2);
    expect(
      find.descendant(
        of: find.byKey(const Key('trip-preview-save')),
        matching: find.byIcon(Icons.bookmark),
      ),
      findsOneWidget,
    );
    expect(_estimateTotal(tester), editedTotal);
    expect(storedConstraints, isNotNull);

    auth.dispose();
  });

  testWidgets(
    'account switch closes demo checkout and preview; legacy drafts still work',
    (tester) async {
      const titleDraftIdA = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
      const titleDraftIdB = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
      final previewConstraints = TripPreviewDraftSnapshot.fromPlan(
        plan: _samplePlan(),
        flightId: 'economy-example',
        hotelSlug: 'ubud-komaneka-bisma',
        includedActivitySlugs: const {'ubud-sacred-monkey-forest'},
      ).toConstraints();

      final mock = MockClient((request) async {
        final geo = maybeGeoFixtureResponse(request);
        if (geo != null) return geo;
        if (request.url.path == '/v1/catalog/places') {
          return publishedUbudFixture();
        }
        final authHeader = request.headers['Authorization'] ?? '';
        final forUserB = authHeader.contains('token-b');

        if (request.url.path.endsWith('/bootstrap')) {
          return _json({
            ..._bootstrap(),
            'userId': forUserB ? 'user-b' : _userId,
          });
        }
        if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
          if (forUserB) {
            return _json({
              'items': [
                {
                  'id': titleDraftIdB,
                  'destinationId': null,
                  'title': 'User B legacy draft',
                  'constraints': {'party': 1},
                  'status': 'draft',
                  'createdAt': '2026-01-01T00:00:00.000Z',
                  'updatedAt': '2026-01-01T12:00:00.000Z',
                },
              ],
            });
          }
          return _json({
            'items': [
              _draftJson(constraints: previewConstraints),
              {
                'id': titleDraftIdA,
                'destinationId': null,
                'title': 'Legacy title draft',
                'constraints': {'party': 2},
                'status': 'draft',
                'createdAt': '2026-01-01T00:00:00.000Z',
                'updatedAt': '2026-01-01T12:00:00.000Z',
              },
            ],
          });
        }
        if (request.method == 'GET' &&
            request.url.path.endsWith('/drafts/$titleDraftIdB')) {
          return _json({
            'id': titleDraftIdB,
            'destinationId': null,
            'title': 'User B legacy draft',
            'constraints': {'party': 1},
            'status': 'draft',
            'createdAt': '2026-01-01T00:00:00.000Z',
            'updatedAt': '2026-01-01T12:00:00.000Z',
          });
        }
        if (request.method == 'PATCH' &&
            request.url.path.endsWith('/drafts/$_draftId')) {
          return _json(_draftJson(constraints: previewConstraints));
        }
        if (request.method == 'POST' &&
            request.url.path.endsWith('/drafts/$_draftId/quote')) {
          return _json(_quoteJson(), status: 201);
        }
        return http.Response('unexpected ${request.url}', 500);
      });

      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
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

      expect(find.byKey(Key('build-draft-$_draftId')), findsOneWidget);
      expect(
          find.byKey(const Key('build-draft-$titleDraftIdA')), findsOneWidget);

      final previewCard = find.byKey(Key('build-draft-$_draftId'));
      await tester.ensureVisible(previewCard);
      await tester.pumpAndSettle();
      await tester.tap(previewCard);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('trip-preview')), findsOneWidget);

      await _tapPreviewKey(tester, const Key('trip-demo-checkout'));
      expect(find.text('Payment'), findsOneWidget);
      auth.setSession(
        const TravelerSession(userId: 'user-b', accessToken: 'token-b'),
      );
      await tester.pumpAndSettle();
      expect(find.text('Demo checkout', skipOffstage: false), findsNothing);
      expect(
        find.byKey(const Key('trip-preview'), skipOffstage: false),
        findsNothing,
      );
      expect(find.byKey(Key('build-draft-$_draftId')), findsNothing);
      expect(find.byKey(const Key('build-draft-$titleDraftIdA')), findsNothing);
      expect(
          find.byKey(const Key('build-draft-$titleDraftIdB')), findsOneWidget);

      final legacyCard = find.byKey(const Key('build-draft-$titleDraftIdB'));
      await tester.ensureVisible(legacyCard);
      await tester.pumpAndSettle();
      await tester.tap(legacyCard);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('draft-title-field')), findsOneWidget);
      expect(
        tester
            .widget<TextField>(find.byKey(const Key('draft-title-field')))
            .controller
            ?.text,
        'User B legacy draft',
      );

      auth.dispose();
    },
  );

  testWidgets(
    'create commits but dropped response retries to one draft; newer edits patch',
    (tester) async {
      Map<String, dynamic>? storedConstraints;
      String? storedClientRequestKey;
      String? storedTitle;
      var createAttempts = 0;
      var committedCreates = 0;
      var patchCalls = 0;
      var dropNextCreateResponse = true;

      final mock = MockClient((request) async {
        final geo = maybeGeoFixtureResponse(request);
        if (geo != null) return geo;
        if (request.url.path == '/v1/catalog/places') {
          return publishedUbudFixture();
        }
        if (request.url.path.endsWith('/bootstrap')) {
          return _json(_bootstrap());
        }
        if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
          if (storedConstraints == null) {
            return _json({'items': <Map<String, dynamic>>[]});
          }
          return _json({
            'items': [
              _draftJson(
                constraints: storedConstraints!,
                title: storedTitle,
              ),
            ],
          });
        }
        if (request.url.path.endsWith('/drafts') && request.method == 'POST') {
          createAttempts += 1;
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          final key = body['clientRequestKey'] as String?;
          expect(key, isNotNull);

          if (storedClientRequestKey != null &&
              key == storedClientRequestKey &&
              storedConstraints != null) {
            // Idempotent replay — same owner key returns original draft.
            return _json(
              _draftJson(
                constraints: storedConstraints!,
                title: storedTitle,
              ),
              status: 201,
            );
          }

          committedCreates += 1;
          storedClientRequestKey = key;
          storedTitle = body['title'] as String?;
          storedConstraints =
              Map<String, dynamic>.from(body['constraints'] as Map);

          if (dropNextCreateResponse) {
            dropNextCreateResponse = false;
            throw http.ClientException('simulated dropped create response');
          }
          return _json(
            _draftJson(
              constraints: storedConstraints!,
              title: storedTitle,
            ),
            status: 201,
          );
        }
        if (request.method == 'PATCH' &&
            request.url.path.endsWith('/drafts/$_draftId')) {
          patchCalls += 1;
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          storedTitle = body['title'] as String? ?? storedTitle;
          storedConstraints =
              Map<String, dynamic>.from(body['constraints'] as Map);
          return _json(
            _draftJson(
              constraints: storedConstraints!,
              title: storedTitle,
            ),
          );
        }
        return http.Response('unexpected ${request.method}', 500);
      });

      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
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
      await _fillAndOpenPreview(tester);

      await _tapPreviewKey(tester, const Key('trip-preview-save'));
      // Dropped response leaves the preview unsaved; error snackbar is temporary.
      expect(
        find.descendant(
          of: find.byKey(const Key('trip-preview-save')),
          matching: find.byIcon(Icons.bookmark_border),
        ),
        findsOneWidget,
      );
      expect(committedCreates, 1);
      expect(createAttempts, 1);

      // Traveler edits after the timed-out create.
      await _tapPreviewKey(tester, const Key('trip-flight-flexible-example'));
      final editedTotal = _estimateTotal(tester);

      await _tapPreviewKey(tester, const Key('trip-preview-save'));
      expect(
        find.descendant(
          of: find.byKey(const Key('trip-preview-save')),
          matching: find.byIcon(Icons.bookmark),
        ),
        findsOneWidget,
      );
      expect(createAttempts, 2);
      expect(committedCreates, 1);
      expect(patchCalls, 1);
      expect(_estimateTotal(tester), editedTotal);
      expect(
        (storedConstraints!['selections'] as Map)['flightId'],
        'flexible-example',
      );

      Navigator.of(tester.element(find.byKey(const Key('trip-preview')))).pop();
      await tester.pumpAndSettle();
      Navigator.of(tester.element(find.byKey(const Key('trip-questionnaire'))))
          .pop();
      await tester.pumpAndSettle();

      expect(
        find.descendant(
          of: find.byKey(const Key('build-draft-list')),
          matching: find.byKey(Key('build-draft-$_draftId')),
        ),
        findsOneWidget,
      );
      expect(find.byKey(Key('build-draft-$_draftId')), findsOneWidget);

      auth.dispose();
    },
  );
}
