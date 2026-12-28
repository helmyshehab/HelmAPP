import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/tabs/stay_quote.dart';
import 'package:helm_mobile/tabs/trips_tab.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _quoteId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const _draftId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const _bookingId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const _stayId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const _placeId = 'adf14c9a-cbdf-4fad-8401-806a8bf98ad6';

Map<String, dynamic> _quote({
  int revision = 1,
  int? acceptedRevision,
  String status = 'issued',
  bool expired = false,
  int totalMinor = 1250000,
  String includedStatus = 'unknown',
  String? includedNote =
      'Included meals and extras were not confirmed on this quote.',
  String cancellationStatus = 'recorded',
  String? cancellationNote = 'Free cancellation until 7 days before arrival.',
}) =>
    {
      'id': _quoteId,
      'draftId': _draftId,
      'revision': revision,
      'status': status,
      'acceptedRevision': acceptedRevision,
      'expired': expired,
      'propertyName': 'Theanna Villa and Spa Canggu',
      'placeId': _placeId,
      'destinationSlug': 'canggu',
      'checkIn': '2027-03-12',
      'checkOut': '2027-03-15',
      'guests': {'adults': 2, 'children': 1},
      'travelerTotal': {'currency': 'EGP', 'totalMinor': totalMinor},
      'includedTerms': {'status': includedStatus, 'note': includedNote},
      'cancellationTerms': {
        'status': cancellationStatus,
        'note': cancellationNote,
      },
      'room': {
        'status': 'not_promised',
        'note': 'Property-level stay: no specific room or villa was promised.',
      },
      'expiresAt': '2027-03-01T12:00:00.000Z',
      'internalCost': {'currency': 'IDR', 'totalMinor': 5436936},
      'internalNotes': 'Staff only supplier note',
      'supplierId': 'supplier-secret',
    };

Map<String, dynamic> _booking({
  String stayStatus = 'pending',
  bool voucher = false,
}) =>
    {
      'id': _bookingId,
      'draftId': _draftId,
      'title': 'Theanna Villa and Spa Canggu',
      'status': stayStatus == 'confirmed' ? 'confirmed' : 'pending',
      'bookingKind': 'bali_stay_mock',
      'paymentStatus': 'paid_in_full',
      'mockPayment': true,
      'currency': 'EGP',
      'totalMinor': 1250000,
      'amountPaidMinor': 1250000,
      'createdAt': '2026-12-26T00:00:00Z',
      'constraints': {
        'kind': 'staff_issued_stay_quote_v1',
        'quoteId': _quoteId,
        'revision': 1,
      },
      'quote': {
        'id': 'quote',
        'draftId': _draftId,
        'currency': 'EGP',
        'source': 'mock',
        'rateVersion': 'test',
        'travelerCount': 3,
        'nights': 3,
        'flightTotalEgp': 0,
        'lodgingTotalEgp': 0,
        'activitiesTotalEgp': 0,
        'transferTotalEgp': 0,
        'totalEgp': 12500,
        'createdAt': '',
        'expiresAt': '',
      },
      'services': [
        {
          'id': _stayId,
          'kind': 'stay',
          'activitySlug': null,
          'lodgingSlug': null,
          'status': stayStatus,
          'details': stayStatus == 'confirmed'
              ? {'reservationReference': 'MOCK-THEANNA-0001'}
              : <String, dynamic>{},
          'attentionNote': null,
          'confirmedAt':
              stayStatus == 'confirmed' ? '2026-12-26T01:00:00Z' : null,
          'document': {
            'available': voucher,
            'fileName': voucher ? 'MOCK-theanna-voucher.pdf' : null,
            'contentType': voucher ? 'application/pdf' : null,
          },
        },
      ],
    };

class _Server {
  _Server({
    Map<String, dynamic>? quote,
    this.quotesEnabled = true,
  }) : quote = quote ?? _quote();

  Map<String, dynamic> quote;
  Map<String, dynamic>? booking;
  bool quotesEnabled;
  static const travelerToken = 'token-a';
  final List<http.Request> requests = [];
  final List<int> accepted = [];
  int payCalls = 0;
  int? preparedTotalOverride;
  Future<http.Response> Function(int revision)? nextAccept;
  Future<http.Response> Function()? nextPay;

  http.Response json(Object body, [int status = 200]) => http.Response(
        jsonEncode(body),
        status,
        headers: {'content-type': 'application/json; charset=utf-8'},
      );

  String? _token(http.Request request) {
    for (final entry in request.headers.entries) {
      if (entry.key.toLowerCase() != 'authorization') continue;
      final header = entry.value;
      if (header.toLowerCase().startsWith('bearer ')) {
        return header.substring(7);
      }
    }
    return null;
  }

  bool _assigned(http.Request request) => _token(request) == travelerToken;

  late final client = HelmApiClient(
    baseUrl: 'https://api.test',
    httpClient: MockClient((request) async {
      requests.add(request);
      final path = request.url.path;
      if (!quotesEnabled && path.startsWith('/v1/trips/hotel-quotes')) {
        return json({'message': 'Staff-issued stay quotes are disabled'}, 404);
      }
      if (!_assigned(request) &&
          (path.startsWith('/v1/trips/hotel-quotes') ||
              path.contains('/document') ||
              path.startsWith('/v1/trips/demo-bookings/'))) {
        return json({'message': 'Not found'}, 404);
      }
      if (path == '/v1/trips/demo-bookings' && request.method == 'GET') {
        return json({
          'items': [if (booking != null) booking],
        });
      }
      if (path == '/v1/trips/hotel-quotes' && request.method == 'GET') {
        return json({
          'items': [quote],
        });
      }
      if (path == '/v1/trips/hotel-quotes/$_quoteId' &&
          request.method == 'GET') {
        return json(quote);
      }
      if (path == '/v1/trips/hotel-quotes/$_quoteId/accept') {
        final revision = (jsonDecode(request.body)
            as Map<String, dynamic>)['revision'] as int;
        final override = nextAccept;
        nextAccept = null;
        if (override != null) return override(revision);
        return accept(revision);
      }
      if (path == '/v1/planner/checkout/prepare') {
        return json({
          'offerToken': 'offer-token',
          'offerFingerprint': 'offer-fingerprint',
          if (quote['livePayment'] == true)
            'payment': {
              'mockPayment': false,
              'syntheticPricing': false,
              'currency': 'EGP',
              'dueNowMinor': preparedTotalOverride ??
                  (quote['travelerTotal'] as Map)['totalMinor'],
              'balanceMinor': 0,
            },
        });
      }
      if (path == '/v1/planner/checkout/pay') {
        final override = nextPay;
        nextPay = null;
        if (override != null) return override();
        return pay();
      }
      if (path == '/v1/trips/demo-bookings/$_bookingId') {
        return json(booking ?? _booking());
      }
      if (path ==
          '/v1/trips/demo-bookings/$_bookingId/services/$_stayId/document') {
        final current = booking ?? _booking();
        final stay = (current['services'] as List).first as Map;
        final document = stay['document'] as Map;
        if (stay['status'] != 'confirmed' || document['available'] != true) {
          return json({'message': 'Not found'}, 404);
        }
        return json({
          'url': 'https://storage.test/voucher/theanna.pdf',
          'expiresInSeconds': 300,
          'fileName': 'MOCK-theanna-voucher.pdf',
          'contentType': 'application/pdf',
        });
      }
      if (path.contains('/hotel-change')) {
        return json({
          'status': 'none',
          'version': null,
          'changes': const [],
          'bookedTerms': null,
          'newTotal': null,
        });
      }
      return http.Response('unexpected ${request.method} $path', 404);
    }),
  );

  http.Response accept(int revision) {
    if (quote['expired'] == true) {
      return json({'message': 'This quote has expired'}, 409);
    }
    if (quote['revision'] != revision) {
      return json({'message': 'This quote was updated'}, 409);
    }
    accepted.add(revision);
    quote = {
      ...quote,
      'status': 'accepted',
      'acceptedRevision': revision,
    };
    return json(quote);
  }

  http.Response pay() {
    payCalls++;
    quote = {...quote, 'status': 'paid', 'acceptedRevision': quote['revision']};
    booking = _booking();
    return json({
      'bookingId': _bookingId,
      'paymentAttempt': {'status': 'succeeded'},
    });
  }

  int get acceptCalls =>
      requests.where((request) => request.url.path.endsWith('/accept')).length;
}

Future<FakeTravelerAuth> _pumpTrips(
  WidgetTester tester,
  _Server server, {
  String token = 'token-a',
}) async {
  tester.view.physicalSize = const Size(1000, 2400);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
  SharedPreferences.setMockInitialValues({});
  final auth = FakeTravelerAuth(
    initial: TravelerSession(userId: 'user-a', accessToken: token),
  );
  addTearDown(auth.dispose);
  await tester.pumpWidget(MaterialApp(
    home: Scaffold(body: TripsTab(auth: auth, apiClient: server.client)),
  ));
  await tester.pumpAndSettle();
  return auth;
}

Future<void> _openQuote(WidgetTester tester) async {
  await tester.tap(find.byKey(const Key('trips-stay-quote-$_quoteId')));
  await tester.pumpAndSettle();
}

void main() {
  group('Staff-issued stay quote', () {
    testWidgets(
        'opens from Trips and hides staff costs, notes, and supplier identifiers',
        (tester) async {
      final server = _Server();
      await _pumpTrips(tester, server);

      expect(find.byKey(const Key('trips-stay-quotes')), findsOneWidget);
      expect(find.text('Theanna Villa and Spa Canggu'), findsOneWidget);
      await _openQuote(tester);

      expect(find.byKey(const Key('stay-quote-property')), findsOneWidget);
      expect(find.text('Mar 12, 2027 – Mar 15, 2027'), findsOneWidget);
      expect(find.text('2 adults, 1 child'), findsOneWidget);
      expect(find.text('EGP 12500.00'), findsOneWidget);
      expect(find.textContaining('Unknown.'), findsOneWidget);
      expect(
        find.text('Free cancellation until 7 days before arrival.'),
        findsOneWidget,
      );
      expect(find.byKey(const Key('stay-quote-expiry')), findsOneWidget);
      expect(find.textContaining('5436936'), findsNothing);
      expect(find.textContaining('Staff only supplier note'), findsNothing);
      expect(find.textContaining(_placeId), findsNothing);
      expect(find.textContaining('supplier-secret'), findsNothing);
      expect(find.textContaining('canggu'), findsNothing);
    });

    testWidgets('accepts exactly the revision shown and does not charge',
        (tester) async {
      final server = _Server();
      await _pumpTrips(tester, server);
      await _openQuote(tester);

      expect(server.acceptCalls, 0);
      expect(find.byKey(const Key('stay-quote-pay')), findsNothing);
      await tester.tap(find.byKey(const Key('stay-quote-accept')));
      await tester.pumpAndSettle();

      expect(server.accepted, [1]);
      expect(server.payCalls, 0);
      expect(find.byKey(const Key('stay-quote-accept')), findsNothing);
      expect(find.byKey(const Key('stay-quote-pay')), findsOneWidget);
      expect(
        find.textContaining('Accepting did not charge you'),
        findsOneWidget,
      );
      expect(find.byKey(const Key('trips-demo-booking-$_bookingId')),
          findsNothing);
    });

    testWidgets('a stale revision refreshes and asks for a new review',
        (tester) async {
      final server = _Server();
      await _pumpTrips(tester, server);
      await _openQuote(tester);

      server.quote = _quote(revision: 2, totalMinor: 1300000);
      await tester.tap(find.byKey(const Key('stay-quote-accept')));
      await tester.pumpAndSettle();

      expect(server.acceptCalls, 1);
      expect(server.accepted, isEmpty);
      expect(find.byKey(const Key('stay-quote-notice')), findsOneWidget);
      expect(find.text('EGP 13000.00'), findsOneWidget);
      expect(find.text('Revision 2'), findsOneWidget);
      expect(find.textContaining('Total: EGP 12500.00 → EGP 13000.00'),
          findsOneWidget);
      expect(find.byKey(const Key('stay-quote-accept')), findsOneWidget);

      await tester.tap(find.byKey(const Key('stay-quote-accept')));
      await tester.pumpAndSettle();
      expect(server.accepted, [2]);
      expect(find.byKey(const Key('stay-quote-pay')), findsOneWidget);
    });

    testWidgets('an expired quote has no Accept or Pay action', (tester) async {
      final server = _Server(
        quote: _quote(
          status: 'accepted',
          acceptedRevision: 1,
          expired: true,
        ),
      );
      await _pumpTrips(tester, server);
      await _openQuote(tester);

      expect(find.byKey(const Key('stay-quote-expired')), findsOneWidget);
      expect(find.text('This quote has expired.'), findsOneWidget);
      expect(find.byKey(const Key('stay-quote-accept')), findsNothing);
      expect(find.byKey(const Key('stay-quote-pay')), findsNothing);
      expect(server.acceptCalls, 0);
      expect(server.payCalls, 0);
    });

    testWidgets('a lost accept response recovers without a second acceptance',
        (tester) async {
      final server = _Server();
      await _pumpTrips(tester, server);
      await _openQuote(tester);

      server.nextAccept = (revision) async {
        server.accept(revision);
        throw http.ClientException('connection reset');
      };
      await tester.tap(find.byKey(const Key('stay-quote-accept')));
      await tester.pumpAndSettle();

      expect(server.acceptCalls, 1);
      expect(server.accepted, [1]);
      expect(find.byKey(const Key('stay-quote-pay')), findsOneWidget);
      expect(find.byKey(const Key('stay-quote-error')), findsNothing);
      expect(server.payCalls, 0);
    });

    testWidgets('live checkout explains the charge and sends acknowledgement',
        (tester) async {
      final server = _Server(quote: {
        ..._quote(status: 'accepted', acceptedRevision: 1),
        'livePayment': true,
      });
      await _pumpTrips(tester, server);
      await _openQuote(tester);

      expect(find.text('Continue to Paymob'), findsOneWidget);
      expect(find.textContaining('Paymob will show the full amount'),
          findsOneWidget);
      expect(find.text('Pay mock total'), findsNothing);
      await tester.tap(find.byKey(const Key('stay-quote-pay')));
      await tester.pumpAndSettle();

      final request = server.requests.singleWhere(
        (request) => request.url.path == '/v1/planner/checkout/pay',
      );
      expect((jsonDecode(request.body) as Map)['acknowledgeLivePayment'], true);
      expect(server.payCalls, 1);
    });

    testWidgets('a failed Paymob launch lets the traveler reopen checkout',
        (tester) async {
      final server = _Server(quote: {
        ..._quote(status: 'accepted', acceptedRevision: 1),
        'livePayment': true,
      });
      final auth = FakeTravelerAuth(
        initial: TravelerSession(userId: 'user-a', accessToken: 'token-a'),
      );
      addTearDown(auth.dispose);
      tester.view.physicalSize = const Size(1000, 2400);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      var opens = 0;
      await tester.pumpWidget(MaterialApp(
        home: StayQuoteScreen(
          api: server.client,
          auth: auth,
          accessToken: 'token-a',
          quoteId: _quoteId,
          openHostedCheckout: (_) async {
            opens++;
            return false;
          },
        ),
      ));
      await tester.pumpAndSettle();
      Future<http.Response> pending() async => server.json({
            'bookingId': _bookingId,
            'paymentAttempt': {
              'status': 'pending',
              'checkoutUrl': 'https://eg.checkout.paymob.com/',
            },
          });

      for (var attempt = 0; attempt < 2; attempt++) {
        server.nextPay = pending;
        await tester.tap(find.byKey(const Key('stay-quote-pay')));
        await tester.pumpAndSettle();
        expect(find.textContaining('Could not open Paymob'), findsOneWidget);
        expect(find.textContaining('Payment is still pending'), findsNothing);
      }
      expect(opens, 2);
      final keys = server.requests
          .where((request) => request.url.path == '/v1/planner/checkout/pay')
          .map((request) =>
              (jsonDecode(request.body) as Map)['clientRequestKey']);
      expect(keys.length, 2);
      expect(keys.toSet(), hasLength(1));
    });

    testWidgets('live checkout stops if the accepted total changes',
        (tester) async {
      final server = _Server(quote: {
        ..._quote(status: 'accepted', acceptedRevision: 1),
        'livePayment': true,
      })
        ..preparedTotalOverride = 1;
      await _pumpTrips(tester, server);
      await _openQuote(tester);

      await tester.tap(find.byKey(const Key('stay-quote-pay')));
      await tester.pumpAndSettle();

      expect(server.payCalls, 0);
      expect(find.byKey(const Key('stay-quote-error')), findsOneWidget);
    });

    testWidgets(
        'a pending stay has no voucher and a confirmed stay opens the PDF',
        (tester) async {
      final server = _Server(
        quote: _quote(status: 'accepted', acceptedRevision: 1),
      );
      await _pumpTrips(tester, server);
      await _openQuote(tester);

      await tester.tap(find.byKey(const Key('stay-quote-pay')));
      await tester.pumpAndSettle();

      expect(server.payCalls, 1);
      expect(find.byKey(const Key('trips-booking-status')), findsOneWidget);
      expect(find.byKey(const Key('trips-service-status-$_stayId')),
          findsOneWidget);
      expect(
        tester
            .widget<Text>(
                find.byKey(const Key('trips-service-status-$_stayId')))
            .data,
        'Pending',
      );
      expect(find.byKey(const Key('trips-open-doc-$_stayId')), findsNothing);
      expect(find.textContaining('MOCK-THEANNA-0001'), findsNothing);

      server.booking = _booking(stayStatus: 'confirmed', voucher: true);
      await tester.tap(find.byTooltip('Refresh booking'));
      await tester.pumpAndSettle();

      expect(find.textContaining('MOCK-THEANNA-0001'), findsOneWidget);
      expect(find.byKey(const Key('trips-open-doc-$_stayId')), findsOneWidget);
      await tester.tap(find.byKey(const Key('trips-open-doc-$_stayId')));
      await tester.pumpAndSettle();
      expect(find.text('MOCK-theanna-voucher.pdf'), findsOneWidget);
    });

    testWidgets('another traveler cannot open the quote or voucher',
        (tester) async {
      final assigned = _Server(
        quote: _quote(status: 'paid', acceptedRevision: 1),
      );
      assigned.booking = _booking(stayStatus: 'confirmed', voucher: true);

      final otherAuth = FakeTravelerAuth(
        initial:
            const TravelerSession(userId: 'user-b', accessToken: 'token-b'),
      );
      addTearDown(otherAuth.dispose);
      tester.view.physicalSize = const Size(1000, 2400);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      await tester.pumpWidget(MaterialApp(
        home: StayQuoteScreen(
          api: assigned.client,
          auth: otherAuth,
          accessToken: 'token-b',
          quoteId: _quoteId,
        ),
      ));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('stay-quote-unavailable')), findsOneWidget);
      expect(find.byKey(const Key('stay-quote-accept')), findsNothing);
      expect(find.text('Theanna Villa and Spa Canggu'), findsNothing);

      await tester.pumpWidget(MaterialApp(
        home: BookingDetailScreen(
          booking: DemoTripBooking.fromJson(
            _booking(stayStatus: 'confirmed', voucher: true),
          ),
          api: assigned.client,
          auth: otherAuth,
          accessToken: 'token-b',
        ),
      ));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('trips-open-doc-$_stayId')), findsOneWidget);
      await tester.tap(find.byKey(const Key('trips-open-doc-$_stayId')));
      await tester.pumpAndSettle();
      expect(find.text('Could not open this document.'), findsOneWidget);
      expect(find.text('MOCK-theanna-voucher.pdf'), findsNothing);
    });

    testWidgets('keeps the existing Trips experience when stay quotes are off',
        (tester) async {
      final server = _Server(quotesEnabled: false);
      server.booking = _booking();
      await _pumpTrips(tester, server);

      expect(find.byKey(const Key('trips-stay-quotes')), findsNothing);
      expect(find.byKey(const Key('trips-stay-quote-$_quoteId')), findsNothing);
      expect(find.text('Retry loading trips'), findsNothing);
      expect(find.byKey(const Key('trips-demo-booking-$_bookingId')),
          findsOneWidget);
      expect(find.text('Theanna Villa and Spa Canggu'), findsOneWidget);
    });
  });
}
