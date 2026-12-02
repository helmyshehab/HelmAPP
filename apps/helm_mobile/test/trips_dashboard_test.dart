import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/tabs/trips_dashboard.dart';
import 'package:helm_mobile/tabs/trips_tab.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'support/test_network_images.dart';

const _readyId = '11111111-1111-4111-8111-111111111111';
const _preparingId = '22222222-2222-4222-8222-222222222222';
const _attentionId = '33333333-3333-4333-8333-333333333333';
const _requestId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const _draftId = '44444444-4444-4444-8444-444444444444';
const _quoteId = '55555555-5555-4555-8555-555555555555';

DemoBookingServiceDocument get _noDoc => const DemoBookingServiceDocument(
      available: false,
      fileName: null,
      contentType: null,
    );

Map<String, dynamic> _ubudConstraints() => {
      'kind': 'ubud_trip_preview',
      'version': 1,
      'answers': {
        'budgetEgp': 85000,
        'destination': 'ubud',
        'travelerCount': 2,
        'lifestyle': 'culture',
        'nights': 3,
        'amenities': <String>[],
        'dateMode': 'nightsOnly',
      },
      'selections': {
        'flightId': 'economy-example',
        'hotelSlug': 'ubud-village-hotel',
        'includedActivitySlugs': <String>[],
      },
      'itinerary': {
        'days': [
          {'dayNumber': 1, 'stopSlugs': <String>[]},
          {'dayNumber': 2, 'stopSlugs': <String>[]},
          {'dayNumber': 3, 'stopSlugs': <String>[]},
        ],
      },
    };

Map<String, dynamic> _quoteJson({int nights = 3}) => {
      'id': _quoteId,
      'draftId': _draftId,
      'currency': 'EGP',
      'source': 'demo',
      'rateVersion': 'ubud-demo-v2',
      'travelerCount': 2,
      'nights': nights,
      'flightTotalEgp': 1000,
      'lodgingTotalEgp': 2000,
      'activitiesTotalEgp': 0,
      'transferTotalEgp': 1500,
      'totalEgp': 4500,
      'createdAt': '2026-11-28T00:00:00.000Z',
      'expiresAt': '2026-11-28T01:00:00.000Z',
    };

Map<String, dynamic> _serviceJson({
  required String id,
  required String status,
  String kind = 'stay',
}) =>
    {
      'id': id,
      'kind': kind,
      'activitySlug': null,
      'status': status,
      'details': <String, dynamic>{},
      'attentionNote': status == 'needs_attention' ? 'Share flight times' : null,
      'document': {
        'available': false,
        'fileName': null,
        'contentType': null,
      },
      'confirmedAt': null,
    };

Map<String, dynamic> _bookingJson({
  required String id,
  required String status,
  required List<Map<String, dynamic>> services,
  int nights = 3,
}) =>
    {
      'id': id,
      'draftId': _draftId,
      'title': 'Ubud trip',
      'status': status,
      'services': services,
      'quote': _quoteJson(nights: nights),
      'constraints': _ubudConstraints(),
      'createdAt': '2026-11-28T00:00:00.000Z',
    };

Map<String, dynamic> _requestJson() => {
      'id': _requestId,
      'draftId': _draftId,
      'destinationSlug': 'ubud',
      'title': 'Ubud request',
      'status': 'submitted',
      'constraints': _ubudConstraints(),
      'createdAt': '2026-11-28T00:00:00.000Z',
      'updatedAt': '2026-11-28T00:00:00.000Z',
    };

Map<String, dynamic> _destinationJson() => {
      'id': 'dest-ubud',
      'slug': 'ubud',
      'nameEn': 'Ubud, Bali',
      'nameAr': null,
      'summaryEn': 'Jungle calm',
      'summaryAr': null,
      'countryCode': 'ID',
      'latitude': -8.5,
      'longitude': 115.2,
      'isFeatured': true,
      'tags': <String>[],
      'cover': {
        'url': 'https://cdn.example.com/ubud.jpg',
        'altTextEn': 'Misty palms in Ubud',
        'altTextAr': null,
      },
    };

http.Response _json(Object body, {int status = 200}) => http.Response(
      jsonEncode(body),
      status,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

HelmApiClient _clientFor(List<Map<String, dynamic>> bookings,
    {List<Map<String, dynamic>> requests = const []}) {
  return HelmApiClient(
    baseUrl: 'https://api.test',
    httpClient: MockClient((request) async {
      final path = request.url.path;
      if (path == '/v1/trips/demo-bookings' && request.method == 'GET') {
        return _json({'items': bookings});
      }
      if (path.startsWith('/v1/trips/demo-bookings/') &&
          request.method == 'GET') {
        final id = path.split('/').last;
        for (final booking in bookings) {
          if (booking['id'] == id) return _json(booking);
        }
      }
      if (path == '/v1/trips/requests' && request.method == 'GET') {
        return _json({'items': requests});
      }
      if (path == '/v1/destinations/ubud') {
        return _json(_destinationJson());
      }
      return http.Response('unhandled $path', 404);
    }),
  );
}

Future<void> _pumpTrips(
  WidgetTester tester, {
  required TravelerAuth auth,
  required HelmApiClient client,
  ThemeData? theme,
  TextDirection textDirection = TextDirection.ltr,
  OpenTripModeCallback? onOpenTrip,
}) async {
  await tester.binding.setSurfaceSize(const Size(390, 844));
  addTearDown(() => tester.binding.setSurfaceSize(null));
  await tester.pumpWidget(
    MaterialApp(
      theme: theme ?? HelmTheme.light(),
      home: Directionality(
        textDirection: textDirection,
        child: Scaffold(
          body: TripsTab(
            auth: auth,
            apiClient: client,
            onOpenTrip: onOpenTrip,
          ),
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  test('dashboard helpers classify ready, attention, and nights', () {
    final ready = DemoTripBooking(
      id: _readyId,
      draftId: _draftId,
      title: 'Ready',
      status: 'confirmed',
      services: [
        DemoBookingService(
          id: 's1',
          kind: 'stay',
          activitySlug: null,
          status: 'confirmed',
          details: const {},
          attentionNote: null,
          document: _noDoc,
          confirmedAt: null,
        ),
      ],
      quote: const TripDraftQuote(
        id: _quoteId,
        draftId: _draftId,
        currency: 'EGP',
        source: 'demo',
        rateVersion: 'v',
        travelerCount: 1,
        nights: 1,
        flightTotalEgp: 0,
        lodgingTotalEgp: 0,
        activitiesTotalEgp: 0,
        transferTotalEgp: 0,
        totalEgp: 100,
        createdAt: '2026-11-28T00:00:00.000Z',
        expiresAt: '2026-11-28T01:00:00.000Z',
      ),
      constraints: _ubudConstraints(),
      createdAt: '2026-11-28T00:00:00.000Z',
    );
    expect(tripBookingIsReady(ready), isTrue);
    expect(tripsDashboardStatusLabel(ready), 'Trip ready');
    expect(tripsDashboardNightsLabel(ready), '1 night');
    expect(tripsBriefPaidTotalLabel(ready), '100 EGP');
  });

  testWidgets('editorial heading, filters, ready and preparing cards',
      (tester) async {
    await withTestNetworkImages(() async {
      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: 'user-a', accessToken: 'token'),
      );
      addTearDown(auth.dispose);

      final client = _clientFor(
        [
          _bookingJson(
            id: _readyId,
            status: 'confirmed',
            nights: 1,
            services: [_serviceJson(id: 's-ready', status: 'confirmed')],
          ),
          _bookingJson(
            id: _preparingId,
            status: 'pending_confirmation',
            nights: 3,
            services: [
              for (var i = 1; i <= 4; i++)
                _serviceJson(id: 's-p$i', status: 'pending'),
            ],
          ),
          _bookingJson(
            id: _attentionId,
            status: 'pending_confirmation',
            nights: 3,
            services: [
              _serviceJson(id: 's-a1', status: 'confirmed'),
              _serviceJson(
                id: 's-a2',
                status: 'needs_attention',
                kind: 'transfers',
              ),
              _serviceJson(id: 's-a3', status: 'pending'),
              _serviceJson(id: 's-a4', status: 'pending'),
              _serviceJson(id: 's-a5', status: 'pending'),
            ],
          ),
        ],
        requests: [_requestJson()],
      );

      await _pumpTrips(
        tester,
        auth: auth,
        client: client,
        onOpenTrip: (_, __) {},
      );

      expect(find.text('Your adventures.'), findsOneWidget);
      expect(find.text('Every journey, one place.'), findsOneWidget);
      expect(find.byKey(const Key('trips-filter-bar')), findsOneWidget);
      expect(find.byKey(const Key('trips-refresh')), findsOneWidget);
      expect(find.text('Refresh trips'), findsNothing);

      expect(find.byKey(const Key('trips-ready-heading')), findsOneWidget);
      expect(find.byKey(const Key('trips-preparing-heading')), findsOneWidget);
      expect(find.byKey(const Key('trips-requests-heading')), findsOneWidget);
      expect(find.byKey(Key('trips-request-$_requestId')), findsOneWidget);

      expect(find.byKey(Key('trips-demo-booking-$_readyId')), findsOneWidget);
      expect(find.byKey(Key('trips-ready-cover-$_readyId')), findsOneWidget);
      expect(
        find.byKey(Key('trips-open-trip-mode-dashboard-$_readyId')),
        findsOneWidget,
      );
      expect(find.text('View trip details'), findsOneWidget);

      expect(
          find.byKey(Key('trips-demo-booking-$_preparingId')), findsOneWidget);
      expect(find.text('Booking in progress'), findsOneWidget);
      expect(find.text('0 of 4 confirmed'), findsOneWidget);
      expect(
        find.byKey(Key('trips-service-progress-$_preparingId')),
        findsOneWidget,
      );

      expect(find.byKey(Key('trips-attention-$_attentionId')), findsOneWidget);
      expect(find.text('Booking update'), findsOneWidget);
      expect(find.text('1 of 5 confirmed'), findsOneWidget);

      expect(find.text('4500 EGP'), findsNothing);
      expect(find.byKey(Key('trips-request-$_requestId')), findsOneWidget);
    });
  });

  testWidgets('filters hide other sections and pull-to-refresh is present',
      (tester) async {
    await withTestNetworkImages(() async {
      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: 'user-a', accessToken: 'token'),
      );
      addTearDown(auth.dispose);

      final client = _clientFor(
        [
          _bookingJson(
            id: _readyId,
            status: 'confirmed',
            nights: 1,
            services: [_serviceJson(id: 's-ready', status: 'confirmed')],
          ),
          _bookingJson(
            id: _preparingId,
            status: 'pending_confirmation',
            services: [_serviceJson(id: 's-p1', status: 'pending')],
          ),
        ],
        requests: [_requestJson()],
      );

      await _pumpTrips(tester, auth: auth, client: client);

      await tester.tap(find.byKey(const Key('trips-filter-ready')));
      await tester.pumpAndSettle();
      expect(find.byKey(Key('trips-demo-booking-$_readyId')), findsOneWidget);
      expect(find.byKey(Key('trips-demo-booking-$_preparingId')), findsNothing);
      // Unpaid requests stay visible in their own section.
      expect(find.byKey(Key('trips-request-$_requestId')), findsOneWidget);

      await tester.tap(find.byKey(const Key('trips-filter-preparing')));
      await tester.pumpAndSettle();
      expect(find.byKey(Key('trips-demo-booking-$_readyId')), findsNothing);
      expect(
          find.byKey(Key('trips-demo-booking-$_preparingId')), findsOneWidget);

      await tester.tap(find.byKey(const Key('trips-filter-all')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('trips-pull-to-refresh')), findsOneWidget);
      expect(find.byKey(Key('trips-request-$_requestId')), findsOneWidget);
    });
  });

  testWidgets('Trip Brief shows paid total after opening details',
      (tester) async {
    await withTestNetworkImages(() async {
      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: 'user-a', accessToken: 'token'),
      );
      addTearDown(auth.dispose);

      final booking = _bookingJson(
        id: _readyId,
        status: 'confirmed',
        nights: 1,
        services: [_serviceJson(id: 's-ready', status: 'confirmed')],
      );
      final client = _clientFor([booking]);

      await _pumpTrips(tester, auth: auth, client: client);
      expect(find.textContaining('EGP'), findsNothing);

      await tester.tap(find.byKey(Key('trips-view-details-$_readyId')));
      await tester.pumpAndSettle();

      expect(find.text('Paid total'), findsOneWidget);
      expect(find.byKey(const Key('trips-brief-total')), findsOneWidget);
      expect(find.textContaining('EGP'), findsOneWidget);
    });
  });

  testWidgets('dashboard works in dark theme and RTL', (tester) async {
    await withTestNetworkImages(() async {
      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: 'user-a', accessToken: 'token'),
      );
      addTearDown(auth.dispose);

      final client = _clientFor([
        _bookingJson(
          id: _preparingId,
          status: 'pending_confirmation',
          services: [_serviceJson(id: 's-p1', status: 'pending')],
        ),
      ]);

      await _pumpTrips(
        tester,
        auth: auth,
        client: client,
        theme: HelmTheme.dark(),
        textDirection: TextDirection.rtl,
      );

      expect(find.text('Your adventures.'), findsOneWidget);
      expect(
          find.byKey(Key('trips-demo-booking-$_preparingId')), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  });
}
