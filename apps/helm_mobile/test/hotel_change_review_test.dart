import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/tabs/hotel_change_review.dart';
import 'package:helm_mobile/tabs/trips_tab.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const _v1 = 'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1';
const _v2 = 'b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2';
const _changePath =
    '/v1/trips/demo-bookings/bali-booking/services/stay/hotel-change';

Map<String, dynamic> _bookingJson() => {
      'id': 'bali-booking',
      'draftId': 'draft',
      'title': 'Bali trip',
      'status': 'pending',
      'bookingKind': 'bali_stay_mock',
      'paymentStatus': 'paid_in_full',
      'mockPayment': true,
      'currency': 'EGP',
      'totalMinor': 1380000,
      'amountPaidMinor': 1380000,
      'createdAt': '2026-12-24T12:00:00Z',
      'constraints': {
        'bookingKind': 'bali_stay_mock',
        'itinerary': {
          'selectedCheckIn': '2027-03-12',
          'selectedCheckOut': '2027-03-14',
          'answers': {'destination': 'seminyak', 'adults': 2},
          'schedule': [
            {
              'dayNumber': 1,
              'role': 'accommodation',
              'label': 'Seminyak Mock Hotel',
              'accommodationUnitId': 'unit-1',
            }
          ],
        },
      },
      'quote': {
        'id': 'quote',
        'draftId': 'draft',
        'currency': 'EGP',
        'source': 'mock',
        'rateVersion': 'test',
        'travelerCount': 2,
        'nights': 2,
        'flightTotalEgp': 0,
        'lodgingTotalEgp': 0,
        'activitiesTotalEgp': 0,
        'transferTotalEgp': 0,
        'totalEgp': 13800,
        'createdAt': '',
        'expiresAt': '',
      },
      'services': [
        {
          'id': 'stay',
          'kind': 'stay',
          'activitySlug': null,
          'lodgingSlug': 'bali-stay-unit-1',
          'status': 'pending',
          'details': <String, dynamic>{},
          'attentionNote': null,
          'confirmedAt': null,
          'document': {
            'available': false,
            'fileName': null,
            'contentType': null
          },
        },
      ],
    };

Map<String, dynamic> _change(String version,
        {String status = 'awaiting_acceptance',
        String meals = 'Breakfast for two',
        bool raisesPrice = false}) =>
    {
      'status': status,
      'version': version,
      'changes': [
        {'term': 'checkOut', 'accepted': '2027-03-14', 'booked': '2027-03-16'},
        if (raisesPrice)
          {
            'term': 'travelerPrice',
            'accepted': 'EGP 13,800.00',
            'booked': 'EGP 14,800.00'
          },
      ],
      'bookedTerms': {
        'room': null,
        'meals': meals,
        'cancellationTerms': null
      },
      'newTotal':
          raisesPrice ? {'currency': 'EGP', 'totalMinor': 1480000} : null,
    };

/// A traveler API whose hotel change can move between requests.
class _Server {
  _Server(this.change);

  Map<String, dynamic> change;
  final List<String> accepted = [];
  final List<http.Request> requests = [];

  /// Applied to the next accept call instead of the normal behaviour.
  Future<http.Response> Function(String version)? nextAccept;

  http.Response json(Object body, [int status = 200]) =>
      http.Response(jsonEncode(body), status,
          headers: {'content-type': 'application/json; charset=utf-8'});

  late final client = HelmApiClient(
    baseUrl: 'https://api.test',
    httpClient: MockClient((request) async {
      requests.add(request);
      final path = request.url.path;
      if (path == '/v1/trips/demo-bookings/bali-booking') {
        return json(_bookingJson());
      }
      if (path == _changePath && request.method == 'GET') return json(change);
      if (path == '$_changePath/accept') {
        final version =
            (jsonDecode(request.body) as Map<String, dynamic>)['version']
                as String;
        final override = nextAccept;
        nextAccept = null;
        if (override != null) return override(version);
        return accept(version);
      }
      return http.Response('{}', 404);
    }),
  );

  http.Response accept(String version) {
    if (change['newTotal'] == null && change['version'] == version) {
      accepted.add(version);
      change = {...change, 'status': 'accepted'};
      return json(change);
    }
    return json({'message': 'The hotel changes were updated'}, 409);
  }

  int get acceptCalls =>
      requests.where((r) => r.url.path.endsWith('/accept')).length;
}

Future<FakeTravelerAuth> _pumpDetail(WidgetTester tester, _Server server) async {
  tester.view.physicalSize = const Size(1000, 2400);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
  final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token'));
  addTearDown(auth.dispose);
  await tester.pumpWidget(MaterialApp(
    home: BookingDetailScreen(
      booking: DemoTripBooking.fromJson(_bookingJson()),
      api: server.client,
      auth: auth,
      accessToken: 'token',
    ),
  ));
  await tester.pumpAndSettle();
  return auth;
}

Future<void> _openReview(WidgetTester tester) async {
  await tester.tap(find.byKey(const Key('trips-review-hotel-changes-stay')));
  await tester.pumpAndSettle();
}

String _termText(WidgetTester tester, String label) => tester
    .widgetList<Text>(find.descendant(
        of: find.byKey(Key('hotel-change-term-$label')),
        matching: find.byType(Text)))
    .map((text) => text.data)
    .join(' | ');

void main() {
  group('Review hotel changes', () {
    test('compares accepted and proposed terms and labels unknown terms', () {
      final booking = DemoTripBooking.fromJson(_bookingJson());
      final rows = hotelChangeTermRows(booking, booking.services.single,
          HotelChange.fromJson(_change(_v1)));
      final byLabel = {for (final row in rows) row.label: row};

      expect(byLabel['Hotel']!.accepted, 'Seminyak Mock Hotel');
      expect(byLabel['Hotel']!.changed, isFalse);
      expect(byLabel['Check-in']!.proposed, 'Mar 12, 2027');
      expect(byLabel['Check-out']!.accepted, 'Mar 14, 2027');
      expect(byLabel['Check-out']!.proposed, 'Mar 16, 2027');
      expect(byLabel['Check-out']!.changed, isTrue);
      expect(byLabel['Guests']!.proposed, '2 adults');
      expect(byLabel['Room or villa']!.accepted,
          'No specific room or villa was promised');
      expect(byLabel['Room or villa']!.proposed, 'Not specified by the hotel');
      expect(byLabel['Room or villa']!.changed, isFalse);
      expect(byLabel['Meals']!.accepted, 'Not confirmed at checkout');
      expect(byLabel['Meals']!.proposed, 'Breakfast for two');
      expect(byLabel['Meals']!.changed, isTrue);
      expect(byLabel['Cancellation terms']!.proposed,
          'Not specified by the hotel');
      expect(byLabel['Trip price']!.proposed, 'EGP 13800.00');
      expect(byLabel['Trip price']!.changed, isFalse);

      final property = hotelChangeTermRows(
          booking,
          booking.services.single,
          HotelChange.fromJson({
            ..._change(_v1),
            'changes': [
              {
                'term': 'property',
                'accepted': 'Seminyak Mock Hotel',
                'booked': 'A different property'
              },
              {'term': 'other', 'accepted': null, 'booked': 'Villa has no pool'},
            ],
          }));
      expect(property.first.proposed, 'A different property');
      expect(property.first.changed, isTrue);
      expect(property.last.label, 'Other change');
      expect(property.last.proposed, 'Villa has no pool');
    });

    testWidgets(
        'accepts exactly the version shown and leaves the stay pending',
        (tester) async {
      final server = _Server(_change(_v1));
      await _pumpDetail(tester, server);

      expect(find.byKey(const Key('trips-service-status-stay')), findsOneWidget);
      expect(find.text('Pending'), findsOneWidget);
      expect(find.byKey(const Key('trips-hotel-change-status-stay')),
          findsOneWidget);
      await _openReview(tester);

      expect(find.text('The hotel’s terms changed'), findsOneWidget);
      expect(_termText(tester, 'Check-out'), contains('Changed'));
      expect(_termText(tester, 'Check-in'), isNot(contains('Changed')));
      expect(_termText(tester, 'Meals'), contains('Not confirmed at checkout'));
      expect(find.textContaining('MOCK'), findsNothing);
      expect(server.acceptCalls, 0, reason: 'opening the review never accepts');

      await tester.tap(find.byKey(const Key('hotel-change-accept')));
      await tester.pumpAndSettle();
      expect(server.accepted, [_v1]);
      expect(find.text(hotelChangeAcceptedLabel), findsOneWidget);
      expect(find.byKey(const Key('hotel-change-accept')), findsNothing);

      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.text('Pending'), findsOneWidget,
          reason: 'acceptance does not confirm the stay');
      expect(
          tester
              .widget<Text>(
                  find.byKey(const Key('trips-hotel-change-status-stay')))
              .data,
          hotelChangeAcceptedLabel);
      expect(find.byKey(const Key('trips-open-doc-stay')), findsNothing);
    });

    testWidgets('a stale version refreshes and asks for a new review',
        (tester) async {
      final server = _Server(_change(_v1));
      await _pumpDetail(tester, server);
      await _openReview(tester);

      // Staff edit the proposal while the traveler is looking at it.
      server.change = _change(_v2, meals: 'Half board');
      await tester.tap(find.byKey(const Key('hotel-change-accept')));
      await tester.pumpAndSettle();

      expect(server.acceptCalls, 1);
      expect(server.accepted, isEmpty, reason: 'the newer version is never auto-accepted');
      expect(find.byKey(const Key('hotel-change-notice')), findsOneWidget);
      expect(find.text('The hotel’s terms changed'), findsOneWidget);
      expect(_termText(tester, 'Meals'), contains('Half board'));

      await tester.tap(find.byKey(const Key('hotel-change-accept')));
      await tester.pumpAndSettle();
      expect(server.accepted, [_v2]);
      expect(find.text(hotelChangeAcceptedLabel), findsOneWidget);
    });

    testWidgets('a price increase explains HELM review and offers no Accept',
        (tester) async {
      final server = _Server(_change(_v1, raisesPrice: true));
      await _pumpDetail(tester, server);
      expect(
          tester
              .widget<Text>(
                  find.byKey(const Key('trips-hotel-change-status-stay')))
              .data,
          contains('HELM needs to review'));
      await _openReview(tester);

      expect(find.text('HELM needs to review this change'), findsOneWidget);
      expect(find.byKey(const Key('hotel-change-accept')), findsNothing);
      expect(_termText(tester, 'Trip price'), contains('EGP 14,800.00'));
      expect(_termText(tester, 'Trip price'), contains('Changed'));

      // An older price increase accepted through the API still reads as blocked.
      server.change = {..._change(_v1, raisesPrice: true), 'status': 'accepted'};
      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.text(hotelChangeAcceptedLabel), findsNothing);
      await _openReview(tester);
      expect(find.text('HELM needs to review this change'), findsOneWidget);
      expect(server.acceptCalls, 0);
    });

    testWidgets('a lost accept response recovers without a second acceptance',
        (tester) async {
      final server = _Server(_change(_v1));
      await _pumpDetail(tester, server);
      await _openReview(tester);

      server.nextAccept = (version) async {
        server.accept(version);
        throw http.ClientException('connection reset');
      };
      await tester.tap(find.byKey(const Key('hotel-change-accept')));
      await tester.pumpAndSettle();

      expect(server.acceptCalls, 1);
      expect(server.accepted, [_v1]);
      expect(find.text(hotelChangeAcceptedLabel), findsOneWidget);
      expect(find.byKey(const Key('hotel-change-error')), findsNothing);
    });

    testWidgets('a failed accept that was not saved can be retried',
        (tester) async {
      final server = _Server(_change(_v1));
      await _pumpDetail(tester, server);
      await _openReview(tester);

      server.nextAccept =
          (_) async => throw http.ClientException('connection reset');
      await tester.tap(find.byKey(const Key('hotel-change-accept')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('hotel-change-error')), findsOneWidget);
      expect(server.accepted, isEmpty);

      await tester.tap(find.byKey(const Key('hotel-change-accept')));
      await tester.pumpAndSettle();
      expect(server.accepted, [_v1]);
      expect(find.text(hotelChangeAcceptedLabel), findsOneWidget);
    });

    testWidgets('leaving without accepting keeps the stay pending',
        (tester) async {
      final server = _Server(_change(_v1));
      await _pumpDetail(tester, server);
      await _openReview(tester);
      await tester.pageBack();
      await tester.pumpAndSettle();

      expect(server.acceptCalls, 0);
      expect(find.text('Pending'), findsOneWidget);
      expect(find.byKey(const Key('trips-review-hotel-changes-stay')),
          findsOneWidget);
    });

    testWidgets('no review action when nothing changed', (tester) async {
      final server = _Server({
        'status': 'none',
        'version': null,
        'changes': const [],
        'bookedTerms': null,
        'newTotal': null,
      });
      await _pumpDetail(tester, server);
      expect(find.byKey(const Key('trips-review-hotel-changes-stay')),
          findsNothing);
    });
  });
}
