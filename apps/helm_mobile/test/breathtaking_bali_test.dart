import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/breathtaking_screen.dart';
import 'package:helm_mobile/build/trip_gen/breathtaking_services.dart';
import 'package:helm_mobile/build/trip_gen/breathtaking_trip.dart';
import 'package:helm_mobile/build/trip_gen/trip_mode_assistance.dart';
import 'package:helm_mobile/build/trip_gen/trip_mode_vouchers.dart';
import 'package:helm_mobile/build/trip_gen/trip_wayfinding.dart';
import 'package:helm_mobile/main.dart' show HelmShell;
import 'package:helm_mobile/tabs/trip_brief.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _quote = TripDraftQuote(
    id: 'quote',
    draftId: 'draft',
    currency: 'EGP',
    source: 'mock',
    rateVersion: 'test',
    travelerCount: 2,
    nights: 2,
    flightTotalEgp: 0,
    lodgingTotalEgp: 0,
    activitiesTotalEgp: 0,
    transferTotalEgp: 0,
    totalEgp: 13800,
    createdAt: '',
    expiresAt: '');

const _baliDays = [
  {
    'dayNumber': 1,
    'date': '2027-03-12',
    'city': 'bali',
    'zone': 'seminyak',
    'stops': [
      {
        'label': 'Arrival and hotel check-in',
        'role': 'transfer',
        'startLocal': '15:00',
        'endLocal': '17:00'
      }
    ]
  },
  {
    'dayNumber': 2,
    'date': '2027-03-13',
    'city': 'bali',
    'zone': 'seminyak',
    'stops': [
      {
        'label': 'Free time near the hotel',
        'role': 'rest',
        'startLocal': '10:00',
        'endLocal': '11:00'
      }
    ]
  },
  {
    'dayNumber': 3,
    'date': '2027-03-14',
    'city': 'bali',
    'zone': 'seminyak',
    'stops': [
      {
        'label': 'Hotel checkout and departure',
        'role': 'transfer',
        'startLocal': '09:00',
        'endLocal': '11:00'
      }
    ]
  },
];

const _pdf = DemoBookingServiceDocument(
    available: true,
    fileName: 'Seminyak voucher.pdf',
    contentType: 'application/pdf');

DemoBookingService _service(String id, String kind, Map<String, dynamic> details,
        {String status = 'confirmed', bool document = false, String? lodgingSlug}) =>
    DemoBookingService(
        id: id,
        kind: kind,
        activitySlug: null,
        lodgingSlug: lodgingSlug,
        status: status,
        details: details,
        attentionNote: null,
        confirmedAt: null,
        document: document
            ? _pdf
            : const DemoBookingServiceDocument(
                available: false, fileName: null, contentType: null));

DemoTripBooking _bali(
        {String stayStatus = 'confirmed',
        String payment = 'paid_in_full',
        String? acceptedHotel = 'Seminyak Mock Hotel',
        List<Map<String, dynamic>> days = _baliDays,
        String checkInAt = '2027-03-12T15:00:00+08:00',
        String checkOutAt = '2027-03-14T11:00:00+08:00'}) =>
    DemoTripBooking(
      id: 'bali-booking',
      draftId: 'draft',
      title: 'Seminyak Mock Hotel',
      status: stayStatus == 'confirmed' ? 'confirmed' : 'pending',
      bookingKind: 'bali_stay_mock',
      paymentStatus: payment,
      mockPayment: true,
      quote: _quote,
      createdAt: '',
      constraints: {
        'bookingKind': 'bali_stay_mock',
        'itinerary': {
          'selectedCheckIn': '2027-03-12',
          'selectedCheckOut': '2027-03-14',
          'answers': {'destination': 'seminyak', 'adults': 2},
          'schedule': [
            {
              'dayNumber': 1,
              'role': 'accommodation',
              'label': acceptedHotel,
              'accommodationUnitId': 'unit-1',
            }
          ],
          'tripMode': {'days': days, 'flexibleDays': []},
        },
      },
      services: [
        _service(
            'stay',
            'stay',
            stayStatus == 'confirmed'
                ? {
                    'property': 'Seminyak Mock Hotel',
                    'room': 'Deluxe Garden',
                    'checkInAt': checkInAt,
                    'checkOutAt': checkOutAt,
                    'reservationReference': 'MOCK-SMK-0001',
                  }
                : {},
            status: stayStatus,
            document: stayStatus == 'confirmed',
            lodgingSlug: 'bali-stay-unit-1'),
        _service('arrival', 'transfers', {
          'pickup': 'DPS Arrivals Hall',
          'dropoff': 'Seminyak Mock Hotel',
          'pickupAt': '2027-03-12T13:30:00+08:00',
          'providerContact': 'Mock Bali Transfers',
        }),
        _service('departure', 'transfers', {
          'pickup': 'Seminyak Mock Hotel',
          'dropoff': 'DPS Departures',
          'pickupAt': '2027-03-14T09:15:00+08:00',
          'providerContact': 'Mock Bali Transfers',
        }),
      ],
    );

Map<String, dynamic> _bookingJson(DemoTripBooking booking) => {
      'id': booking.id,
      'draftId': booking.draftId,
      'title': 'Bali trip',
      'status': booking.status,
      'bookingKind': booking.bookingKind,
      'paymentStatus': booking.paymentStatus,
      'mockPayment': true,
      'currency': 'EGP',
      'totalMinor': 1380000,
      'amountPaidMinor': 1380000,
      'createdAt': '2026-12-24T12:00:00Z',
      'constraints': booking.constraints,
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
        'totalEgp': 13800,
        'createdAt': '',
        'expiresAt': '',
      },
      'services': [
        for (final service in booking.services)
          {
            'id': service.id,
            'kind': service.kind,
            'activitySlug': null,
            'lodgingSlug': service.lodgingSlug,
            'status': service.status,
            'details': service.details,
            'attentionNote': null,
            'confirmedAt': null,
            'document': {
              'available': service.document.available,
              'fileName': service.document.fileName,
              'contentType': service.document.contentType,
            },
          },
      ],
    };

class _Services extends BreathtakingServices {
  _Services(super.api, super.token,
      {required super.client, required super.platform, required this.latest});

  final DemoTripBooking latest;

  @override
  Future<DemoTripBooking> refreshBooking(String id) async => latest;
}

void main() {
  group('Bali Breathtaking Trip Mode', () {
    test('opens for a confirmed, paid Bali stay on Bali time', () {
      final trip = BreathtakingTrip.fromBooking(_bali())!;
      expect(trip.isBali, isTrue);
      expect(trip.clock, same(TripClock.bali));
      expect(trip.days.map((day) => day.date),
          ['2027-03-12', '2027-03-13', '2027-03-14']);
      expect(trip.days.first.cityLabel, 'Bali');
      expect(trip.todayIndex(DateTime.utc(2027, 3, 12, 16)), 1,
          reason: 'midnight in Bali starts the next trip day');
    });

    test('stays gated until every service is confirmed and paid', () {
      expect(BreathtakingTrip.fromBooking(_bali(stayStatus: 'pending')), isNull);
      expect(BreathtakingTrip.fromBooking(_bali(payment: 'unpaid')), isNull);
      expect(
          buildTripBrief(_bali(stayStatus: 'pending')).tripModeState,
          TripBriefTripModeState.preparing);
      expect(buildTripBrief(_bali()).tripModeState,
          TripBriefTripModeState.open);
    });

    test(
        'a pending stay is named from the accepted booking, stays pending, and has no voucher',
        () {
      TripBriefService stay(DemoTripBooking booking) =>
          buildTripBrief(booking).services.firstWhere((s) => s.service.kind == 'stay');

      final pending = stay(_bali(stayStatus: 'pending'));
      expect(pending.label, 'Accommodation · Seminyak Mock Hotel');
      expect(pending.statusLabel, 'Pending');
      expect(pending.service.document.available, isFalse);
      expect(pending.detailLines, isEmpty);
      expect(stay(_bali(stayStatus: 'pending', acceptedHotel: null)).label,
          'Hotel stay');
      expect(stay(_bali(stayStatus: 'pending', acceptedHotel: ' ')).label,
          'Hotel stay');
      expect(stay(_bali()).label, 'Accommodation · Seminyak Mock Hotel');

      final thailandStay = _service('stay', 'stay', const {},
          status: 'pending', lodgingSlug: 'phuket-sample-stay');
      final thailand = DemoTripBooking(
          id: 'thai',
          draftId: 'draft',
          title: null,
          status: 'pending',
          bookingKind: 'phuket_planner',
          quote: _quote,
          createdAt: '',
          constraints: const {},
          services: [thailandStay]);
      expect(tripBriefServiceLabel(thailandStay, booking: thailand),
          'Accommodation · phuket-sample-stay');
    });

    testWidgets('the voucher action says Open voucher only when it opens the dialog',
        (tester) async {
      final service = _bali().services.first;
      Future<void> pump({required bool opensDocument}) => tester.pumpWidget(
          MaterialApp(
              home: Scaffold(
                  body: TripModeVouchers(
                      services: [service],
                      savedIds: const {},
                      busyId: null,
                      opensDocument: opensDocument,
                      onOpenOrSave: (_) {}))));

      await pump(opensDocument: true);
      expect(find.byTooltip('Open voucher'), findsOneWidget);
      expect(find.byTooltip('Save voucher offline'), findsNothing);
      await pump(opensDocument: false);
      expect(find.byTooltip('Save voucher offline'), findsOneWidget);
      expect(find.byTooltip('Open voucher'), findsNothing);
    });

    test(
        'a confirmed date change rebuilds the stay days on Bali time and leaves booked services where they are',
        () {
      final booking = _bali(
          checkInAt: '2027-03-12T06:00:00Z',
          checkOutAt: '2027-03-15T12:00:00+08:00');
      final trip = BreathtakingTrip.fromBooking(booking)!;
      expect(trip.days.map((day) => day.date),
          ['2027-03-12', '2027-03-13', '2027-03-14', '2027-03-15']);
      expect(trip.days.first.original.single,
          containsPair('startLocal', '14:00'));
      expect(trip.days.first.original.single, containsPair('endLocal', '16:00'));
      expect(trip.days[2].original.single['label'], 'Free time near the hotel');
      expect(trip.days.last.original.single['label'],
          'Hotel checkout and departure');
      expect(trip.days.last.original.single, containsPair('startLocal', '10:00'));
      expect(trip.days.last.original.single, containsPair('endLocal', '12:00'));
      final frozen = ((booking.constraints['itinerary'] as Map)['tripMode']
          as Map)['days'] as List;
      expect(frozen.map((day) => day['date']),
          ['2027-03-12', '2027-03-13', '2027-03-14'],
          reason: 'the checkout snapshot is never rewritten');
      expect(confirmedPickupSummary(trip)['departure'],
          contains('2027-03-14 09:15'),
          reason: 'the departure transfer keeps its booked time for staff to review');
      final lines = OfflineTripCard.fromTrip(trip)
          .sections
          .expand((section) => section.lines)
          .toList();
      expect(lines, contains('2027-03-12 to 2027-03-15 · Bali time'));
      expect(lines, contains('Check-in · 2027-03-12 14:00'));

      expect(BreathtakingTrip.fromBooking(_bali())!.days.map((day) => day.original),
          _baliDays.map((day) => day['stops']),
          reason: 'unchanged dates keep the frozen days');
    });

    test('ignores Thailand days on a Bali booking', () {
      final mixed = [
        ..._baliDays,
        {'date': '2027-03-15', 'city': 'phuket', 'stops': const []},
      ];
      expect(BreathtakingTrip.fromBooking(_bali(days: mixed))!.days.length, 3);
      expect(
          BreathtakingTrip.fromBooking(_bali(days: [mixed.last])), isNull);
    });

    test('pickups and the trip card use Asia/Makassar and say Bali time', () {
      final trip = BreathtakingTrip.fromBooking(_bali())!;
      final arrival = GuidedStop.fromTransfer(
          trip.booking.services.firstWhere((s) => s.id == 'arrival'),
          trip.clock)!;
      expect(arrival.time, DateTime.utc(2027, 3, 12, 5, 30));
      expect(trip.clock.local(arrival.time), '2027-03-12 13:30');
      expect(arrival.query, 'DPS Arrivals Hall, Indonesia');
      expect(TripClock.bali.parse('2027-03-12T13:30:00'),
          DateTime.utc(2027, 3, 12, 5, 30));
      expect(thailandLabel(arrival.time), '2027-03-12 12:30');

      final card = OfflineTripCard.fromTrip(trip);
      final lines = card.sections.expand((section) => section.lines).toList();
      expect(lines, contains('2027-03-12 to 2027-03-14 · Bali time'));
      expect(lines, contains('Check-in · 2027-03-12 15:00'));
      expect(lines, contains('Pickup · 2027-03-12 13:30'));
      expect(lines.join('\n'), isNot(contains('Thailand')));
      expect(confirmedPickupSummary(trip)['departure'],
          contains('2027-03-14 09:15'));
    });

    Future<
        ({
          List<http.Request> requests,
          List<String> opened,
          List<String> nativeCalls
        })> pumpBali(WidgetTester tester, DateTime now,
        {DemoTripBooking? booking}) async {
      SharedPreferences.setMockInitialValues({});
      tester.view.physicalSize = const Size(1000, 1800);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      const channel = MethodChannel('helm/breathtaking-bali-test');
      final nativeCalls = <String>[];
      tester.binding.defaultBinaryMessenger
          .setMockMethodCallHandler(channel, (call) async {
        nativeCalls.add(call.method);
        return null;
      });
      final requests = <http.Request>[];
      final network = MockClient((request) async {
        requests.add(request);
        return http.Response('{}', 404);
      });
      final api =
          HelmApiClient(baseUrl: 'https://example.test', httpClient: network);
      booking ??= _bali();
      final opened = <String>[];
      await tester.pumpWidget(MaterialApp(
          home: BreathtakingScreen(
        trip: BreathtakingTrip.fromBooking(booking)!,
        account: 'traveler',
        services: _Services(api, 'token',
            client: network, platform: channel, latest: booking),
        openDocument: (service) async => opened.add(service.id),
        now: () => now,
      )));
      await tester.pumpAndSettle();
      return (requests: requests, opened: opened, nativeCalls: nativeCalls);
    }

    testWidgets(
        'shows Bali time, hides THB spending, weather, ideas, and chat, and opens the PDF in the document dialog',
        (tester) async {
      final run = await pumpBali(tester, DateTime.utc(2027, 3, 12, 4));

      expect(find.byKey(const Key('breathtaking-city')), findsOneWidget);
      expect(find.text('Bali'), findsWidgets);
      expect(find.text('Bali time'), findsOneWidget);
      expect(find.textContaining('Indonesia'), findsWidgets);
      expect(find.textContaining('Thailand'), findsNothing);
      expect(find.textContaining('THB'), findsNothing);
      expect(find.byKey(const Key('breathtaking-spend')), findsNothing);
      expect(find.byType(TripModeAssistance), findsNothing);
      expect(find.byTooltip('Ask HELM'), findsNothing);
      expect(find.textContaining('Forecast'), findsNothing);
      expect(find.text('13:30'), findsOneWidget,
          reason: 'the confirmed arrival pickup is the next moment');
      expect(find.textContaining('MOCK-SMK-0001'), findsNothing);
      expect(
          run.requests.where((r) => r.url.path.contains('/breathtaking/')),
          isEmpty);

      final vouchers = find.text('Trip vouchers');
      await tester.dragUntilVisible(
          vouchers,
          find.descendant(
              of: find.byType(RefreshIndicator),
              matching: find.byType(Scrollable)),
          const Offset(0, -300));
      await tester.tap(vouchers);
      await tester.pumpAndSettle();
      expect(find.text('Seminyak voucher.pdf'), findsOneWidget);
      expect(find.byTooltip('Save voucher offline'), findsNothing);
      await tester.tap(find.byTooltip('Open voucher'));
      await tester.pumpAndSettle();
      expect(run.opened, ['stay']);
      expect(run.nativeCalls, isNot(contains('saveVoucher')));
    });

    testWidgets('Trips opens Breathtaking Trip Mode for a confirmed Bali stay',
        (tester) async {
      tester.view.physicalSize = const Size(1000, 1800);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      SharedPreferences.setMockInitialValues({});
      final booking = _bookingJson(_bali());
      http.Response json(Object body) => http.Response(jsonEncode(body), 200,
          headers: {'content-type': 'application/json; charset=utf-8'});
      final client = HelmApiClient(
          baseUrl: 'https://api.test',
          httpClient: MockClient((request) async {
            final path = request.url.path;
            if (path.endsWith('/bootstrap')) {
              return json({
                'userId': 'user-a',
                'accountStatus': 'active',
                'preferredLocale': 'en',
                'preferredCurrency': 'USD',
                'accountCreated': false,
                'profileCreated': false,
              });
            }
            if (path.endsWith('/demo-bookings')) {
              return json({
                'items': [booking]
              });
            }
            if (path.endsWith('/demo-bookings/bali-booking')) {
              return json(booking);
            }
            if (path.endsWith('/destinations')) {
              return json({'items': [], 'total': 0, 'limit': 20, 'offset': 0});
            }
            if (path.endsWith('/drafts') ||
                path.endsWith('/requests') ||
                path.endsWith('/packages')) {
              return json({'items': []});
            }
            return http.Response('{}', 404);
          }));
      final auth = FakeTravelerAuth(
          initial:
              const TravelerSession(userId: 'user-a', accessToken: 'token'));
      addTearDown(auth.dispose);
      await tester
          .pumpWidget(MaterialApp(home: HelmShell(auth: auth, apiClient: client)));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Trips'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Bali trip').first);
      await tester.pumpAndSettle();
      expect(find.textContaining('1:30 PM Bali time'), findsWidgets);
      expect(find.textContaining('Pickup time: Mar 14, 2027 · 9:15 AM Bali time'),
          findsOneWidget);
      expect(find.textContaining(' local'), findsNothing);
      final open = find.byKey(const Key('trips-open-trip-mode'));
      await tester.ensureVisible(open);
      await tester.tap(open);
      await tester.pumpAndSettle();

      expect(find.byType(BreathtakingScreen), findsOneWidget);
      expect(find.text('Bali time'), findsOneWidget);
      expect(find.byKey(const Key('breathtaking-spend')), findsNothing);
    });

    testWidgets('departure day lists the confirmed pickup in Bali time',
        (tester) async {
      await pumpBali(tester, DateTime.utc(2027, 3, 14, 0, 30));
      expect(find.text('Departure Mode'), findsOneWidget);
      expect(
          find.text('Today’s checkout and confirmed transport · Bali time'),
          findsOneWidget);
      expect(find.text('Check out by 11:00'), findsOneWidget);
      expect(find.text('Pickup · 09:15'), findsOneWidget);
    });

    testWidgets(
        'a later confirmed check-in keeps the earlier arrival transfer on its own day',
        (tester) async {
      final booking = _bali(checkInAt: '2027-03-13T15:00:00+08:00');
      final trip = BreathtakingTrip.fromBooking(booking)!;
      expect(trip.days.map((day) => day.date),
          ['2027-03-12', '2027-03-13', '2027-03-14']);
      expect(trip.days.first.original, isEmpty);
      expect(trip.days[1].original.single['label'], 'Arrival and hotel check-in');

      await pumpBali(tester, DateTime.utc(2027, 3, 12, 4), booking: booking);
      expect(find.text('13:30'), findsOneWidget,
          reason: 'the confirmed arrival pickup stays at its booked time');
    });
  });
}
