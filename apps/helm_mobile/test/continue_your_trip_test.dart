import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_planner.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_draft.dart';
import 'package:helm_mobile/discover/continue_your_trip.dart';
import 'package:helm_mobile/main.dart';
import 'package:helm_mobile/tabs/discover_tab.dart';
import 'package:helm_mobile/tabs/trips_tab.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'published_ubud_fixture.dart';

const _userId = 'user-continue-test';
const _bookingOlder = '11111111-1111-4111-8111-111111111111';
const _bookingNewer = '22222222-2222-4222-8222-222222222222';
const _draftOlder = '33333333-3333-4333-8333-333333333333';
const _draftNewer = '44444444-4444-4444-8444-444444444444';
const _quoteId = '55555555-5555-4555-8555-555555555555';
const _stayId = '66666666-6666-4666-8666-666666666666';
const _transferId = '77777777-7777-4777-8777-777777777777';

DemoBookingServiceDocument get _noDoc => const DemoBookingServiceDocument(
      available: false,
      fileName: null,
      contentType: null,
    );

TripDraftQuote get _quote => const TripDraftQuote(
      id: _quoteId,
      draftId: _draftOlder,
      currency: 'EGP',
      source: 'demo',
      rateVersion: 'ubud-demo-v2',
      travelerCount: 2,
      nights: 2,
      flightTotalEgp: 1000,
      lodgingTotalEgp: 2000,
      activitiesTotalEgp: 0,
      transferTotalEgp: 1500,
      totalEgp: 4500,
      createdAt: '2026-11-28T00:00:00.000Z',
      expiresAt: '2026-11-28T01:00:00.000Z',
    );

DemoTripBooking _booking({
  required String id,
  required String status,
  required String createdAt,
  String? title,
  String draftId = _draftOlder,
  List<DemoBookingService>? services,
}) {
  return DemoTripBooking(
    id: id,
    draftId: draftId,
    title: title,
    status: status,
    services: services ??
        [
          DemoBookingService(
            id: _stayId,
            kind: 'stay',
            activitySlug: null,
            status: status == 'confirmed' ? 'confirmed' : 'pending',
            details: const {},
            attentionNote: null,
            document: _noDoc,
            confirmedAt: null,
          ),
        ],
    quote: _quote,
    constraints: const {},
    createdAt: createdAt,
  );
}

TripDraft _draft({
  required String id,
  required String updatedAt,
  String? title,
  Map<String, dynamic>? constraints,
}) {
  return TripDraft(
    id: id,
    title: title,
    constraints: constraints ?? const {},
    status: 'draft',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: updatedAt,
  );
}

Map<String, dynamic> _bookingJson(DemoTripBooking booking) => {
      'id': booking.id,
      'draftId': booking.draftId,
      'title': booking.title,
      'status': booking.status,
      'services': [
        for (final service in booking.services)
          {
            'id': service.id,
            'kind': service.kind,
            'activitySlug': service.activitySlug,
            'status': service.status,
            'details': service.details,
            'attentionNote': service.attentionNote,
            'document': {
              'available': service.document.available,
              'fileName': service.document.fileName,
              'contentType': service.document.contentType,
            },
            'confirmedAt': service.confirmedAt,
          },
      ],
      'quote': {
        'id': booking.quote.id,
        'draftId': booking.quote.draftId,
        'currency': booking.quote.currency,
        'source': booking.quote.source,
        'rateVersion': booking.quote.rateVersion,
        'travelerCount': booking.quote.travelerCount,
        'nights': booking.quote.nights,
        'flightTotalEgp': booking.quote.flightTotalEgp,
        'lodgingTotalEgp': booking.quote.lodgingTotalEgp,
        'activitiesTotalEgp': booking.quote.activitiesTotalEgp,
        'transferTotalEgp': booking.quote.transferTotalEgp,
        'totalEgp': booking.quote.totalEgp,
        'createdAt': booking.quote.createdAt,
        'expiresAt': booking.quote.expiresAt,
      },
      'constraints': booking.constraints,
      'createdAt': booking.createdAt,
    };

Map<String, dynamic> _draftJson(TripDraft draft) => {
      'id': draft.id,
      'destinationId': draft.destinationId,
      'title': draft.title,
      'constraints': draft.constraints,
      'status': draft.status,
      'createdAt': draft.createdAt,
      'updatedAt': draft.updatedAt,
    };

Map<String, dynamic> _bootstrap() => {
      'userId': _userId,
      'accountStatus': 'active',
      'preferredLocale': 'en',
      'preferredCurrency': 'USD',
      'accountCreated': false,
      'profileCreated': false,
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
  List<DemoTripBooking> bookings = const [],
  List<TripDraft> drafts = const [],
  bool failContinueLookup = false,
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
      if (failContinueLookup) {
        return http.Response('boom', 500);
      }
      return _jsonOk(_bootstrap());
    }
    if (path.endsWith('/demo-bookings') || path.contains('/demo-bookings/')) {
      if (failContinueLookup) {
        return http.Response('boom', 500);
      }
      if (path.contains('/demo-bookings/') &&
          !path.endsWith('/demo-bookings')) {
        final id = path.split('/').last;
        final match = bookings.where((b) => b.id == id);
        if (match.isEmpty) return http.Response('missing', 404);
        return _jsonOk(_bookingJson(match.first));
      }
      return _jsonOk({
        'items': [for (final booking in bookings) _bookingJson(booking)],
      });
    }
    if (path.endsWith('/drafts') || path.contains('/drafts/')) {
      if (failContinueLookup) {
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
  group('selectContinueYourTrip', () {
    test('returns null when nothing is eligible', () {
      expect(
        selectContinueYourTrip(bookings: const [], drafts: const []),
        isNull,
      );
      expect(
        selectContinueYourTrip(
          bookings: [
            _booking(
              id: _bookingOlder,
              status: 'confirmed',
              createdAt: '2026-11-28T00:00:00.000Z',
            ),
          ],
          drafts: const [],
        ),
        isNull,
      );
    });

    test('ignores paid bookings and selects the newest unpaid draft', () {
      final pending = _booking(
        id: _bookingOlder,
        status: 'pending_confirmation',
        createdAt: '2026-11-28T00:00:00.000Z',
        title: 'Needs help',
        draftId: _draftOlder,
      );
      final confirmed = _booking(
        id: _bookingNewer,
        status: 'confirmed',
        createdAt: '2026-11-29T00:00:00.000Z',
        title: 'Ready trip',
        draftId: _draftNewer,
      );
      final olderUnpaid = _draft(
        id: '88888888-8888-4888-8888-888888888888',
        updatedAt: '2026-11-20T00:00:00.000Z',
        title: 'Older unpaid',
      );
      final newerUnpaid = _draft(
        id: '99999999-9999-4999-8999-999999999999',
        updatedAt: '2026-11-21T00:00:00.000Z',
        title: 'Newer unpaid',
      );

      final selected = selectContinueYourTrip(
        bookings: [pending, confirmed],
        drafts: [
          _draft(
            id: _draftNewer,
            updatedAt: '2026-11-30T00:00:00.000Z',
            title: 'Paid confirmed draft',
          ),
          _draft(
            id: _draftOlder,
            updatedAt: '2026-11-29T00:00:00.000Z',
            title: 'Paid pending draft',
          ),
          olderUnpaid,
          newerUnpaid,
        ],
      );

      expect(selected!.kind, ContinueTripKind.draft);
      expect(selected.draftId, newerUnpaid.id);
      expect(selected.actionLabel, 'Continue planning');
      expect(selected.title, 'Newer unpaid');
    });

    test('selects newest draft by updatedAt', () {
      final selected = selectContinueYourTrip(
        bookings: const [],
        drafts: [
          _draft(
            id: _draftOlder,
            updatedAt: '2026-11-20T00:00:00.000Z',
            title: 'Older draft',
          ),
          _draft(
            id: _draftNewer,
            updatedAt: '2026-11-28T00:00:00.000Z',
            title: 'Newer draft',
          ),
        ],
      );

      expect(selected!.kind, ContinueTripKind.draft);
      expect(selected.draftId, _draftNewer);
      expect(selected.actionLabel, 'Continue planning');
      expect(selected.title, 'Newer draft');
    });

    test('returns null when every draft has a booking', () {
      final selected = selectContinueYourTrip(
        bookings: [
          _booking(
            id: _bookingOlder,
            status: 'pending_confirmation',
            createdAt: '2026-11-20T00:00:00.000Z',
            draftId: _draftOlder,
          ),
          _booking(
            id: _bookingNewer,
            status: 'confirmed',
            createdAt: '2026-11-28T00:00:00.000Z',
            draftId: _draftNewer,
          ),
        ],
        drafts: [
          _draft(id: _draftOlder, updatedAt: '2026-11-29T00:00:00.000Z'),
          _draft(id: _draftNewer, updatedAt: '2026-11-30T00:00:00.000Z'),
        ],
      );

      expect(selected, isNull);
    });
  });

  group('Continue your trip on Explore', () {
    testWidgets('hides the card when signed out or nothing eligible',
        (tester) async {
      final auth = FakeTravelerAuth();
      addTearDown(auth.dispose);

      await tester.pumpWidget(
        _wrap(
          DiscoverTab(
            apiClient: _clientFor(),
            auth: auth,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('explore-continue-card')), findsNothing);
      expect(find.byKey(const Key('discover-list')), findsOneWidget);
      expect(find.byKey(const Key('explore-group-bali')), findsOneWidget);
      expect(find.text('Bali, Indonesia'), findsOneWidget);
    });

    testWidgets('hides a paid booking from Continue your trip', (tester) async {
      final auth = FakeTravelerAuth(
        initial: const TravelerSession(
          userId: _userId,
          accessToken: 'token',
          email: 'traveler@example.com',
        ),
      );
      addTearDown(auth.dispose);

      final booking = _booking(
        id: _bookingOlder,
        status: 'pending_confirmation',
        createdAt: '2026-11-28T00:00:00.000Z',
        title: 'Ubud weekend',
        services: [
          DemoBookingService(
            id: _transferId,
            kind: 'transfers',
            activitySlug: null,
            status: 'needs_attention',
            details: const {},
            attentionNote: 'Confirm pickup time',
            document: _noDoc,
            confirmedAt: null,
          ),
        ],
      );

      await tester.pumpWidget(
        _wrap(
          DiscoverTab(
            apiClient: _clientFor(bookings: [booking]),
            auth: auth,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('explore-continue-card')), findsNothing);
      expect(find.text('Ubud weekend'), findsNothing);
      expect(find.text('Review trip'), findsNothing);
      expect(find.byKey(const Key('discover-list')), findsOneWidget);
    });

    testWidgets('hides an awaiting paid booking from Continue your trip',
        (tester) async {
      final auth = FakeTravelerAuth(
        initial: const TravelerSession(
          userId: _userId,
          accessToken: 'token',
          email: 'traveler@example.com',
        ),
      );
      addTearDown(auth.dispose);

      final booking = _booking(
        id: _bookingOlder,
        status: 'pending_confirmation',
        createdAt: '2026-11-28T00:00:00.000Z',
        title: 'Ubud waiting',
      );

      await tester.pumpWidget(
        _wrap(
          DiscoverTab(
            apiClient: _clientFor(bookings: [booking]),
            auth: auth,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('explore-continue-card')), findsNothing);
      expect(find.text('Ubud waiting'), findsNothing);
      expect(find.text('View trip'), findsNothing);
    });

    testWidgets('shows draft state with Continue planning', (tester) async {
      final auth = FakeTravelerAuth(
        initial: const TravelerSession(
          userId: _userId,
          accessToken: 'token',
          email: 'traveler@example.com',
        ),
      );
      addTearDown(auth.dispose);

      final draft = _draft(
        id: _draftNewer,
        updatedAt: '2026-11-28T00:00:00.000Z',
        title: 'Saved Ubud plan',
        constraints: _ubudPreviewConstraints(),
      );

      await tester.pumpWidget(
        _wrap(
          DiscoverTab(
            apiClient: _clientFor(drafts: [draft]),
            auth: auth,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('explore-continue-card')), findsOneWidget);
      expect(find.text('Saved Ubud plan'), findsOneWidget);
      expect(find.text('Continue planning'), findsOneWidget);
    });

    testWidgets('keeps Explore usable when continue lookup fails',
        (tester) async {
      final auth = FakeTravelerAuth(
        initial: const TravelerSession(
          userId: _userId,
          accessToken: 'token',
          email: 'traveler@example.com',
        ),
      );
      addTearDown(auth.dispose);

      await tester.pumpWidget(
        _wrap(
          DiscoverTab(
            apiClient: _clientFor(failContinueLookup: true),
            auth: auth,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('explore-continue-card')), findsNothing);
      expect(find.byKey(const Key('explore-continue-retry')), findsOneWidget);
      expect(find.text('Could not check your saved journeys.'), findsOneWidget);
      expect(find.byKey(const Key('discover-list')), findsOneWidget);
      expect(find.byKey(const Key('explore-group-bali')), findsOneWidget);
      expect(find.text('Bali, Indonesia'), findsOneWidget);
    });

    testWidgets('a paid booking does not open Trip Brief from Explore',
        (tester) async {
      final auth = FakeTravelerAuth(
        initial: const TravelerSession(
          userId: _userId,
          accessToken: 'token',
          email: 'traveler@example.com',
        ),
      );
      addTearDown(auth.dispose);

      final booking = _booking(
        id: _bookingOlder,
        status: 'pending_confirmation',
        createdAt: '2026-11-28T00:00:00.000Z',
        title: 'Brief target',
        services: [
          DemoBookingService(
            id: _transferId,
            kind: 'transfers',
            activitySlug: null,
            status: 'needs_attention',
            details: const {},
            attentionNote: 'Confirm pickup time',
            document: _noDoc,
            confirmedAt: null,
          ),
        ],
      );

      await tester.pumpWidget(
        _wrap(
          DiscoverTab(
            apiClient: _clientFor(bookings: [booking]),
            auth: auth,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('explore-continue-card')), findsNothing);
      expect(find.text('Brief target'), findsNothing);
      expect(find.byType(BookingDetailScreen), findsNothing);
    });

    testWidgets('Continue planning opens the exact draft preview',
        (tester) async {
      final auth = FakeTravelerAuth(
        initial: const TravelerSession(
          userId: _userId,
          accessToken: 'token',
          email: 'traveler@example.com',
        ),
      );
      addTearDown(auth.dispose);

      final constraints = _ubudPreviewConstraints();
      expect(tryParseUbudTripPreviewDraft(constraints), isNotNull);

      final draft = _draft(
        id: _draftNewer,
        updatedAt: '2026-11-28T00:00:00.000Z',
        title: 'Resume draft',
        constraints: constraints,
      );

      await tester.pumpWidget(
        _wrap(
          DiscoverTab(
            apiClient: _clientFor(drafts: [draft]),
            auth: auth,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Continue planning'), findsOneWidget);
      await tester
          .ensureVisible(find.byKey(const Key('explore-continue-action')));
      await tester.tap(find.byKey(const Key('explore-continue-action')));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('trip-preview')), findsOneWidget);
      expect(find.byKey(const Key('trip-preview-destination')), findsOneWidget);
    });

    testWidgets('HelmShell Explore entry shows the continue card when eligible',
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

      final booking = _booking(
        id: _bookingOlder,
        status: 'pending_confirmation',
        createdAt: '2026-11-28T00:00:00.000Z',
        title: 'Shell resume trip',
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: HelmTheme.light(),
          home: HelmShell(
            auth: auth,
            apiClient: _clientFor(bookings: [booking]),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byType(DiscoverTab), findsOneWidget);
      expect(find.byKey(const Key('explore-heading')), findsOneWidget);
      expect(find.byKey(const Key('explore-continue-card')), findsNothing);
      expect(find.text('Shell resume trip'), findsNothing);
      expect(find.text('View trip'), findsNothing);
    });

    testWidgets(
        'Continue your trip keeps the unpaid draft beside paid bookings',
        (tester) async {
      final auth = FakeTravelerAuth(
        initial: const TravelerSession(
          userId: _userId,
          accessToken: 'token',
          email: 'traveler@example.com',
        ),
      );
      addTearDown(auth.dispose);

      final attention = _booking(
        id: _bookingOlder,
        status: 'pending_confirmation',
        createdAt: '2026-11-20T00:00:00.000Z',
        title: 'Attention trip',
        services: [
          DemoBookingService(
            id: _transferId,
            kind: 'transfers',
            activitySlug: null,
            status: 'needs_attention',
            details: const {},
            attentionNote: 'Confirm pickup time',
            document: _noDoc,
            confirmedAt: null,
          ),
        ],
      );
      final awaiting = _booking(
        id: _bookingNewer,
        status: 'pending_confirmation',
        createdAt: '2026-11-28T00:00:00.000Z',
        title: 'Awaiting trip',
      );
      final draft = _draft(
        id: _draftNewer,
        updatedAt: '2026-11-29T00:00:00.000Z',
        title: 'Draft trip',
        constraints: _ubudPreviewConstraints(),
      );

      await tester.pumpWidget(
        _wrap(
          DiscoverTab(
            apiClient: _clientFor(
              bookings: [awaiting, attention],
              drafts: [draft],
            ),
            auth: auth,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Draft trip'), findsOneWidget);
      expect(find.text('Continue planning'), findsOneWidget);
      expect(find.text('Attention trip'), findsNothing);
      expect(find.text('Awaiting trip'), findsNothing);
      expect(find.byKey(const Key('explore-continue-card')), findsOneWidget);
    });
  });
}
