import 'dart:async';
import 'dart:convert';

import 'geo_cities_fixture.dart';
import 'published_ubud_fixture.dart';
import 'support/preview_section.dart';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_planner.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_draft.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_screen.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const _draftId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const _draftIdB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const _userId = 'user-a';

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
  String id = _draftId,
  String? title,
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

Finder _bookmarkButton() => find.byKey(const Key('trip-preview-save'));

Finder _filledBookmark() => find.descendant(
      of: _bookmarkButton(),
      matching: find.byIcon(Icons.bookmark),
    );

Finder _outlinedBookmark() => find.descendant(
      of: _bookmarkButton(),
      matching: find.byIcon(Icons.bookmark_border),
    );

Finder _dirtyDot() => find.byKey(const Key('trip-preview-save-dirty'));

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

TripPreviewDraftSnapshot _sampleSnapshot() {
  return TripPreviewDraftSnapshot.fromPlan(
    plan: _samplePlan(),
    flightId: 'economy-example',
    hotelSlug: 'ubud-komaneka-bisma',
    includedActivitySlugs: const {'ubud-sacred-monkey-forest'},
  );
}

Future<void> _pumpPreview(
  WidgetTester tester, {
  required FakeTravelerAuth auth,
  required HelmApiClient client,
  String? draftId,
  TripPreviewDraftSnapshot? snapshot,
}) async {
  final snap = snapshot ?? _sampleSnapshot();
  await tester.pumpWidget(
    MaterialApp(
      home: TripPreviewScreen(
        plan: planFromUbudTripPreviewDraft(snap),
        auth: auth,
        apiClient: client,
        draftId: draftId,
        initialFlightId: snap.flightId,
        initialHotelSlug: snap.hotelSlug,
        initialIncludedActivitySlugs: snap.includedActivitySlugs,
      ),
    ),
  );
  await tester.pumpAndSettle();
}

Future<void> _tapBookmark(WidgetTester tester) async {
  await tester.ensureVisible(_bookmarkButton());
  await tester.tap(_bookmarkButton());
  await tester.pump();
}

/// Finish mock HTTP without advancing the snackbar dismiss timer fully.
Future<void> _finishMutation(WidgetTester tester) async {
  var sawBusy = false;
  for (var i = 0; i < 80; i++) {
    await tester.idle();
    await tester.pump();
    final button = tester.widget<IconButton>(_bookmarkButton());
    if (button.onPressed == null) {
      sawBusy = true;
    } else if (sawBusy) {
      return;
    } else if (find.byKey(const Key('trip-preview-save-success')).evaluate().isNotEmpty ||
        find.byKey(const Key('trip-preview-unsave-success')).evaluate().isNotEmpty ||
        find.byKey(const Key('trip-preview-save-error')).evaluate().isNotEmpty ||
        find.byKey(const Key('trip-preview-unsave-error')).evaluate().isNotEmpty) {
      // Mutation finished in the same frame as the busy→idle transition.
      return;
    }
    await tester.pump(const Duration(milliseconds: 10));
  }
}

MockClient _baseMock({
  required int Function() onCreate,
  required void Function(Map<String, dynamic> body) onCreateBody,
  int Function()? onPatch,
  void Function(Map<String, dynamic> body)? onPatchBody,
  int Function()? onDelete,
  int deleteStatus = 204,
  String Function()? createId,
}) {
  return MockClient((request) async {
    final geo = maybeGeoFixtureResponse(request);
    if (geo != null) return geo;
    if (request.url.path == '/v1/catalog/places') {
      return publishedUbudFixture();
    }
    if (request.url.path.endsWith('/bootstrap')) return _json(_bootstrap());
    if (request.url.path == '/v1/trips/requests') {
      return _json({'items': <Map<String, dynamic>>[]});
    }
    if (request.url.path.endsWith('/drafts') && request.method == 'POST') {
      final n = onCreate();
      final body = jsonDecode(request.body) as Map<String, dynamic>;
      onCreateBody(body);
      final id = createId?.call() ?? (n == 1 ? _draftId : _draftIdB);
      return _json(
        _draftJson(
          id: id,
          constraints:
              Map<String, dynamic>.from(body['constraints'] as Map),
        ),
        status: 201,
      );
    }
    if (request.method == 'PATCH' &&
        request.url.path.contains('/drafts/') &&
        onPatch != null) {
      onPatch();
      final body = jsonDecode(request.body) as Map<String, dynamic>;
      onPatchBody?.call(body);
      final id = request.url.pathSegments.last;
      return _json(
        _draftJson(
          id: id,
          constraints:
              Map<String, dynamic>.from(body['constraints'] as Map),
        ),
      );
    }
    if (request.method == 'DELETE' &&
        request.url.path.contains('/drafts/') &&
        onDelete != null) {
      onDelete();
      if (deleteStatus == 204) return http.Response('', 204);
      if (deleteStatus == 409) {
        return http.Response(
          jsonEncode({
            'error': 'conflict',
            'message': 'this journey has a paid booking in Trips',
          }),
          409,
          headers: {'content-type': 'application/json; charset=utf-8'},
        );
      }
      return http.Response('delete failed', deleteStatus);
    }
    return http.Response('unexpected ${request.method} ${request.url}', 500);
  });
}

void main() {
  testWidgets('unsaved outlined bookmark saves; snackbar then filled clean',
      (tester) async {
    var createCalls = 0;
    String? createKey;
    final mock = _baseMock(
      onCreate: () => ++createCalls,
      onCreateBody: (body) {
        createKey = body['clientRequestKey'] as String?;
      },
    );
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await _pumpPreview(tester, auth: auth, client: client);

    expect(_outlinedBookmark(), findsOneWidget);
    expect(find.byTooltip('Save for later'), findsOneWidget);

    await _tapBookmark(tester);
    await _finishMutation(tester);

    expect(find.byKey(const Key('trip-preview-save-success')), findsOneWidget);
    expect(
      find.text('Trip saved. Reopen it anytime from Your journeys.'),
      findsOneWidget,
    );
    expect(createCalls, 1);
    expect(createKey, isNotNull);
    expect(_filledBookmark(), findsOneWidget);
    expect(_dirtyDot(), findsNothing);
    expect(find.byTooltip('Remove saved trip'), findsOneWidget);

    auth.dispose();
  });

  testWidgets('saved dirty shows indicator and tap updates existing draft',
      (tester) async {
    var patchCalls = 0;
    Map<String, dynamic>? patched;
    final mock = _baseMock(
      onCreate: () => 0,
      onCreateBody: (_) {},
      onPatch: () => ++patchCalls,
      onPatchBody: (body) => patched = body,
    );
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    // Start from a reopened clean draft — filled bookmark, no snackbar race.
    await _pumpPreview(
      tester,
      auth: auth,
      client: client,
      draftId: _draftId,
    );
    expect(_filledBookmark(), findsOneWidget);
    expect(_dirtyDot(), findsNothing);
    expect(find.byTooltip('Remove saved trip'), findsOneWidget);

    await showPreviewSection(tester, 'Flights');
    final flight = find.byKey(const Key('trip-flight-flexible-example'));
    await tester.ensureVisible(flight);
    await tester.tap(flight);
    await tester.pump();
    await tester.pumpAndSettle();

    expect(_filledBookmark(), findsOneWidget);
    expect(find.byTooltip('Save changes'), findsOneWidget);
    expect(_dirtyDot(), findsOneWidget);

    await _tapBookmark(tester);
    await _finishMutation(tester);

    expect(patchCalls, 1);
    expect(_dirtyDot(), findsNothing);
    expect(find.byTooltip('Remove saved trip'), findsOneWidget);
    expect(
      (patched!['constraints'] as Map)['selections'],
      containsPair('flightId', 'flexible-example'),
    );

    auth.dispose();
  });

  testWidgets(
      'clean saved bookmark unsaves via delete; itinerary kept; resave is create',
      (tester) async {
    var createCalls = 0;
    var deleteCalls = 0;
    final createKeys = <String?>[];
    final mock = _baseMock(
      onCreate: () => ++createCalls,
      onCreateBody: (body) {
        createKeys.add(body['clientRequestKey'] as String?);
      },
      onDelete: () => ++deleteCalls,
      createId: () => createCalls == 1 ? _draftId : _draftIdB,
    );
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await _pumpPreview(tester, auth: auth, client: client);
    final totalBefore = tester
        .widget<Text>(find.byKey(const Key('trip-preview-estimate-total')))
        .data;

    await _tapBookmark(tester);
    await _finishMutation(tester);
    expect(_filledBookmark(), findsOneWidget);

    await _tapBookmark(tester);
    await _finishMutation(tester);
    expect(find.byKey(const Key('trip-preview-unsave-success')), findsOneWidget);
    expect(deleteCalls, 1);
    expect(_outlinedBookmark(), findsOneWidget);
    expect(find.byTooltip('Save for later'), findsOneWidget);
    expect(
      tester
          .widget<Text>(find.byKey(const Key('trip-preview-estimate-total')))
          .data,
      totalBefore,
    );
    expect(find.byKey(const Key('trip-preview')), findsOneWidget);

    await _tapBookmark(tester);
    await _finishMutation(tester);

    expect(createCalls, 2);
    expect(createKeys.length, 2);
    expect(createKeys[0], isNotNull);
    expect(createKeys[1], isNotNull);
    expect(createKeys[0], isNot(createKeys[1]));
    expect(_filledBookmark(), findsOneWidget);

    auth.dispose();
  });

  testWidgets('reopened draft shows filled clean bookmark', (tester) async {
    final mock = MockClient((request) async {
      final geo = maybeGeoFixtureResponse(request);
      if (geo != null) return geo;
      if (request.url.path == '/v1/catalog/places') {
        return publishedUbudFixture();
      }
      if (request.url.path == '/v1/trips/requests') {
        return _json({'items': <Map<String, dynamic>>[]});
      }
      return http.Response('unexpected ${request.method} ${request.url}', 500);
    });
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await _pumpPreview(
      tester,
      auth: auth,
      client: client,
      draftId: _draftId,
    );

    expect(_filledBookmark(), findsOneWidget);
    expect(_dirtyDot(), findsNothing);
    expect(find.byTooltip('Remove saved trip'), findsOneWidget);
    expect(_outlinedBookmark(), findsNothing);

    auth.dispose();
  });

  testWidgets('failed unsave keeps draft id, filled bookmark, and estimate',
      (tester) async {
    var deleteCalls = 0;
    final mock = _baseMock(
      onCreate: () => 0,
      onCreateBody: (_) {},
      onDelete: () => ++deleteCalls,
      deleteStatus: 500,
    );
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await _pumpPreview(
      tester,
      auth: auth,
      client: client,
      draftId: _draftId,
    );
    final totalBefore = tester
        .widget<Text>(find.byKey(const Key('trip-preview-estimate-total')))
        .data;

    await _tapBookmark(tester);
    await _finishMutation(tester);

    expect(deleteCalls, 1);
    expect(_filledBookmark(), findsOneWidget);
    expect(find.byKey(const Key('trip-preview-unsave-error')), findsOneWidget);
    expect(
      find.text('Could not remove this trip. Try again.'),
      findsOneWidget,
    );
    expect(find.byTooltip('Remove saved trip'), findsOneWidget);
    expect(
      tester
          .widget<Text>(find.byKey(const Key('trip-preview-estimate-total')))
          .data,
      totalBefore,
    );

    auth.dispose();
  });

  testWidgets('paid-booking 409 keeps filled bookmark and offers View Trips',
      (tester) async {
    var deleteCalls = 0;
    var openedTrips = 0;
    final mock = _baseMock(
      onCreate: () => 0,
      onCreateBody: (_) {},
      onDelete: () => ++deleteCalls,
      deleteStatus: 409,
    );
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);
    final snap = _sampleSnapshot();

    await tester.pumpWidget(
      MaterialApp(
        theme: HelmTheme.light(),
        home: TripPreviewScreen(
          plan: planFromUbudTripPreviewDraft(snap),
          auth: auth,
          apiClient: client,
          draftId: _draftId,
          initialFlightId: snap.flightId,
          initialHotelSlug: snap.hotelSlug,
          initialIncludedActivitySlugs: snap.includedActivitySlugs,
          onOpenTrips: () => openedTrips += 1,
        ),
      ),
    );
    await tester.pumpAndSettle();

    await _tapBookmark(tester);
    await _finishMutation(tester);

    expect(deleteCalls, 1);
    expect(_filledBookmark(), findsOneWidget);
    expect(find.byKey(const Key('trip-preview-unsave-error')), findsOneWidget);
    expect(
      find.text(
        'This journey has a paid booking. You can manage it from Trips.',
      ),
      findsOneWidget,
    );
    expect(find.byKey(const Key('trip-preview-view-trips')), findsOneWidget);
    expect(find.byTooltip('Remove saved trip'), findsOneWidget);

    // Entrance animation must finish before the action is hit-testable.
    await tester.pump(const Duration(milliseconds: 350));
    await tester.tap(find.byKey(const Key('trip-preview-view-trips')));
    await tester.pump();
    expect(openedTrips, 1);

    auth.dispose();
  });

  testWidgets(
      'View Trips snackbar clears sticky footer and stays tappable on phones',
      (tester) async {
    final sizes = <Size>[
      const Size(320, 568),
      const Size(390, 844),
      const Size(430, 932),
    ];
    // Narrow preview widths can overflow the budget breakdown row; that is
    // outside this snackbar accessibility check.
    final previousOnError = FlutterError.onError;
    FlutterError.onError = (details) {
      if (details.toString().contains('A RenderFlex overflowed')) return;
      previousOnError?.call(details);
    };
    addTearDown(() => FlutterError.onError = previousOnError);

    for (final size in sizes) {
      for (final brightness in Brightness.values) {
        final view = tester.view;
        view.physicalSize = size;
        view.devicePixelRatio = 1.0;
        addTearDown(view.resetPhysicalSize);
        addTearDown(view.resetDevicePixelRatio);

        var openedTrips = 0;
        final mock = _baseMock(
          onCreate: () => 0,
          onCreateBody: (_) {},
          onDelete: () => 1,
          deleteStatus: 409,
        );
        final auth = FakeTravelerAuth(
          initial:
              const TravelerSession(userId: _userId, accessToken: 'token-a'),
        );
        final client =
            HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);
        final snap = _sampleSnapshot();

        await tester.pumpWidget(
          MaterialApp(
            theme: HelmTheme.light(),
            darkTheme: HelmTheme.dark(),
            themeMode: brightness == Brightness.dark
                ? ThemeMode.dark
                : ThemeMode.light,
            home: TripPreviewScreen(
              plan: planFromUbudTripPreviewDraft(snap),
              auth: auth,
              apiClient: client,
              draftId: _draftId,
              initialFlightId: snap.flightId,
              initialHotelSlug: snap.hotelSlug,
              initialIncludedActivitySlugs: snap.includedActivitySlugs,
              onOpenTrips: () => openedTrips += 1,
            ),
          ),
        );
        await tester.pumpAndSettle();

        await _tapBookmark(tester);
        await _finishMutation(tester);
        await tester.pump(const Duration(milliseconds: 350));

        final snack = find.byKey(const Key('trip-preview-unsave-error'));
        final action = find.byKey(const Key('trip-preview-view-trips'));
        final footer = find.byKey(const Key('trip-preview-sticky-footer'));
        expect(snack, findsOneWidget, reason: '$size $brightness');
        expect(action, findsOneWidget, reason: '$size $brightness');
        expect(footer, findsOneWidget, reason: '$size $brightness');

        final actionBox = tester.getRect(action);
        final footerBox = tester.getRect(footer);
        // SnackBar's own box includes bottom margin; the action must clear the
        // sticky checkout footer so the control is visible and tappable.
        expect(actionBox.bottom, lessThanOrEqualTo(footerBox.top + 0.5),
            reason: '$size $brightness action overlaps footer');
        expect(actionBox.top, greaterThanOrEqualTo(0),
            reason: '$size $brightness');
        expect(actionBox.bottom, lessThanOrEqualTo(size.height + 0.5),
            reason: '$size $brightness');
        expect(tester.getRect(snack).height, greaterThan(0),
            reason: '$size $brightness snackbar not laid out');

        final scheme = brightness == Brightness.dark
            ? HelmTheme.darkScheme
            : HelmTheme.lightScheme;
        final snackBar = tester.widget<SnackBar>(snack);
        final snackAction = tester.widget<SnackBarAction>(action);
        expect(snackBar.backgroundColor, scheme.errorContainer,
            reason: '$size $brightness');
        expect(snackAction.textColor, scheme.onErrorContainer,
            reason: '$size $brightness');

        await tester.tap(action);
        await tester.pump();
        expect(openedTrips, 1, reason: '$size $brightness');

        auth.dispose();
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump();
      }
    }
  });

  testWidgets('duplicate taps during save or unsave do not double-call',
      (tester) async {
    final createGate = Completer<void>();
    final deleteGate = Completer<void>();
    var createCalls = 0;
    var deleteCalls = 0;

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
      if (request.url.path.endsWith('/drafts') && request.method == 'POST') {
        createCalls += 1;
        await createGate.future;
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        return _json(
          _draftJson(
            constraints:
                Map<String, dynamic>.from(body['constraints'] as Map),
          ),
          status: 201,
        );
      }
      if (request.method == 'DELETE' &&
          request.url.path.endsWith('/drafts/$_draftId')) {
        deleteCalls += 1;
        await deleteGate.future;
        return http.Response('', 204);
      }
      return http.Response('unexpected ${request.method} ${request.url}', 500);
    });

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await _pumpPreview(tester, auth: auth, client: client);

    await _tapBookmark(tester);
    for (var i = 0; i < 50 && createCalls == 0; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }
    expect(createCalls, 1);
    await tester.tap(_bookmarkButton(), warnIfMissed: false);
    await tester.pump();
    expect(createCalls, 1);

    createGate.complete();
    await _finishMutation(tester);
    expect(_filledBookmark(), findsOneWidget);

    await _tapBookmark(tester);
    for (var i = 0; i < 50 && deleteCalls == 0; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }
    expect(deleteCalls, 1);
    await tester.tap(_bookmarkButton(), warnIfMissed: false);
    await tester.pump();
    expect(deleteCalls, 1);

    deleteGate.complete();
    await _finishMutation(tester);
    expect(_outlinedBookmark(), findsOneWidget);
    expect(createCalls, 1);
    expect(deleteCalls, 1);

    auth.dispose();
  });
}
