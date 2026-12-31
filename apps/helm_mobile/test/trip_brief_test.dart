import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_draft.dart';
import 'package:helm_mobile/build/trip_gen/trip_demo_mode_screen.dart';
import 'package:helm_mobile/tabs/trip_brief.dart';
import 'package:helm_mobile/tabs/trips_tab.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const _bookingId = '11111111-1111-4111-8111-111111111111';
const _draftId = '44444444-4444-4444-8444-444444444444';
const _quoteId = '33333333-3333-4333-8333-333333333333';
const _stayId = '22222222-2222-4222-8222-222222222222';
const _transferId = '55555555-5555-4555-8555-555555555555';
const _flightId = '66666666-6666-4666-8666-666666666666';

DemoBookingServiceDocument get _noDoc => const DemoBookingServiceDocument(
      available: false,
      fileName: null,
      contentType: null,
    );

Map<String, dynamic> _ubudConstraints({
  String dateMode = 'exactDates',
  String? exactStart,
  String? exactEnd,
}) =>
    {
      'kind': 'ubud_trip_preview',
      'version': 1,
      'answers': {
        'budgetEgp': 85000,
        'destination': 'ubud',
        'travelerCount': 2,
        'lifestyle': 'culture',
        'nights': 2,
        'amenities': <String>[],
        'dateMode': dateMode,
        if (exactStart != null) 'exactStartDate': exactStart,
        if (exactEnd != null) 'exactEndDate': exactEnd,
      },
      'selections': {
        'flightId': 'economy-example',
        'hotelSlug': 'ubud-village-hotel',
        'includedActivitySlugs': ['ubud-sacred-monkey-forest'],
      },
      'itinerary': {
        'days': [
          {
            'dayNumber': 1,
            'stopSlugs': ['ubud-sacred-monkey-forest'],
          },
          {'dayNumber': 2, 'stopSlugs': <String>[]},
        ],
      },
    };

DemoTripBooking _booking({
  required String status,
  List<DemoBookingService>? services,
  Map<String, dynamic>? constraints,
  String? bookingKind,
  String? paymentStatus,
  String? currency,
  int? totalMinor,
  int? amountPaidMinor,
  int? balanceMinor,
  String? balanceDueDate,
  int? amountRefundedMinor,
  int? refundPendingMinor,
  bool? canPayBalance,
}) {
  return DemoTripBooking(
    id: _bookingId,
    draftId: _draftId,
    title: 'Ubud trip',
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
    quote: const TripDraftQuote(
      id: _quoteId,
      draftId: _draftId,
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
    ),
    constraints: constraints ?? const {},
    createdAt: '2026-11-28T00:00:00.000Z',
    bookingKind: bookingKind,
    paymentStatus: paymentStatus,
    currency: currency,
    totalMinor: totalMinor,
    amountPaidMinor: amountPaidMinor,
    balanceMinor: balanceMinor,
    balanceDueDate: balanceDueDate,
    amountRefundedMinor: amountRefundedMinor,
    refundPendingMinor: refundPendingMinor,
    canPayBalance: canPayBalance,
  );
}

const _activityId = '77777777-7777-4777-8777-777777777777';

const _phuketItinerary = <String, dynamic>{
  'kind': 'phuket_planner_request_v1',
  'itinerary': {
    'schedule': [
      {'dayNumber': 1, 'label': 'Check-in · Kata Hotel'},
    ],
  },
};

DemoBookingService _stay({
  String status = 'confirmed',
  bool cancelled = false,
  String? note,
}) =>
    DemoBookingService(
      id: _stayId,
      kind: 'stay',
      activitySlug: null,
      status: status,
      details: const {},
      attentionNote: note,
      document: _noDoc,
      confirmedAt: status == 'confirmed' ? '2027-01-01T00:00:00.000Z' : null,
      cancelled: cancelled,
    );

DemoBookingService _activity({String status = 'confirmed'}) =>
    DemoBookingService(
      id: _activityId,
      kind: 'activity',
      activitySlug: 'kata-snorkel',
      status: status,
      details: const {'activityName': 'Kata snorkel'},
      attentionNote: null,
      document: _noDoc,
      confirmedAt: status == 'confirmed' ? '2027-01-01T00:00:00.000Z' : null,
    );

DemoTripBooking _phuketDeposit({
  String status = 'confirmed',
  List<DemoBookingService>? services,
  int? amountRefundedMinor,
  int? refundPendingMinor,
  bool? canPayBalance,
}) =>
    _booking(
      status: status,
      bookingKind: 'phuket_planner',
      paymentStatus: 'deposit_paid',
      currency: 'EGP',
      totalMinor: 2000000,
      amountPaidMinor: 600000,
      balanceMinor: 1400000,
      balanceDueDate: '2027-02-08',
      constraints: _phuketItinerary,
      services: services ?? [_stay()],
      amountRefundedMinor: amountRefundedMinor,
      refundPendingMinor: refundPendingMinor,
      canPayBalance: canPayBalance,
    );

void main() {
  group('refund and balance display', () {
    test('eligible unrefunded booking keeps balance and Pay balance', () {
      final booking = _phuketDeposit(
          amountRefundedMinor: 0, refundPendingMinor: 0, canPayBalance: true);
      final brief = buildTripBrief(booking);
      expect(brief.primaryAction, TripBriefPrimaryAction.payBalance);
      expect(tripBookingPaymentLines(booking),
          contains(contains('Remaining balance · EGP 14000.00 · due by 2027-02-08')));
      expect(brief.statusLabel, 'Confirmed · Balance due');
    });

    test('pending refund shows its amount and removes balance due', () {
      final booking = _phuketDeposit(
          refundPendingMinor: 300000,
          amountRefundedMinor: 0,
          canPayBalance: false);
      final lines = tripBookingPaymentLines(booking);
      expect(lines, contains(contains('Pending refund · EGP 3000.00')));
      expect(lines.where((line) => line.contains('Remaining balance')), isEmpty);
      final brief = buildTripBrief(booking);
      expect(brief.primaryAction, isNot(TripBriefPrimaryAction.payBalance));
      expect(brief.pendingExplanation, contains('refunding EGP 3000.00'));
      expect(brief.pendingExplanation, isNot(contains('Pay the remaining')));
      expect(brief.statusLabel, 'Refund pending');
    });

    test('succeeded refund shows Refunded and no balance due', () {
      final booking = _phuketDeposit(
          refundPendingMinor: 0,
          amountRefundedMinor: 300000,
          canPayBalance: false);
      final lines = tripBookingPaymentLines(booking);
      expect(lines, contains(contains('Refunded · EGP 3000.00')));
      expect(lines.where((line) => line.contains('Remaining balance')), isEmpty);
      final brief = buildTripBrief(booking);
      expect(brief.primaryAction, isNot(TripBriefPrimaryAction.payBalance));
      expect(brief.pendingExplanation, contains('refunded EGP 3000.00'));
      expect(brief.statusLabel, 'Refunded');
    });

    test('refund fields alone block Pay balance even if canPayBalance is stale',
        () {
      final brief = buildTripBrief(_phuketDeposit(
          amountRefundedMinor: 300000, canPayBalance: true));
      expect(brief.primaryAction, isNot(TripBriefPrimaryAction.payBalance));
    });

    test('server canPayBalance false hides Pay balance without a refund', () {
      final booking = _phuketDeposit(
          amountRefundedMinor: 0, refundPendingMinor: 0, canPayBalance: false);
      expect(buildTripBrief(booking).primaryAction,
          isNot(TripBriefPrimaryAction.payBalance));
      expect(tripBookingPaymentLines(booking),
          contains(contains('Remaining balance')));
    });
  });

  group('Trip Mode access with a cancelled stay', () {
    test('cancelled stay plus confirmed activity keeps Trip Mode open', () {
      final booking = _phuketDeposit(
        status: 'pending_confirmation',
        services: [
          _stay(
              status: 'needs_attention',
              cancelled: true,
              note: 'This stay was cancelled with the hotel.'),
          _activity(),
        ],
      );
      final brief = buildTripBrief(booking);
      expect(brief.tripModeState, TripBriefTripModeState.open);
      final stay = brief.services.firstWhere((s) => s.service.kind == 'stay');
      expect(stay.statusLabel, 'Needs attention');
      expect(stay.attentionAction, 'This stay was cancelled with the hotel.');
      expect(stay.service.document.available, isFalse);
      final activity =
          brief.services.firstWhere((s) => s.service.kind == 'activity');
      expect(activity.statusLabel, 'Confirmed');
      expect(brief.primaryAction, isNot(TripBriefPrimaryAction.payBalance));
      expect(brief.pendingExplanation, contains('balance is on hold'));
      expect(brief.statusLabel, 'Booking in progress · Needs attention');
      expect(
          tripBookingPaymentLines(booking)
              .where((line) => line.contains('Remaining balance')),
          isEmpty);
    });

    test('no confirmed services keeps the existing lock', () {
      final booking = _phuketDeposit(
        status: 'pending_confirmation',
        services: [_stay(status: 'needs_attention', cancelled: true)],
      );
      expect(buildTripBrief(booking).tripModeState,
          TripBriefTripModeState.preparing);
    });

    test('attention that is not a cancellation keeps the existing lock', () {
      final booking = _phuketDeposit(
        status: 'pending_confirmation',
        services: [_stay(status: 'needs_attention'), _activity()],
      );
      expect(buildTripBrief(booking).tripModeState,
          TripBriefTripModeState.preparing);
    });

    test('a pending service alongside the cancellation keeps the lock', () {
      final booking = _phuketDeposit(
        status: 'pending_confirmation',
        services: [
          _stay(status: 'needs_attention', cancelled: true),
          _activity(status: 'pending'),
        ],
      );
      expect(buildTripBrief(booking).tripModeState,
          TripBriefTripModeState.preparing);
    });

    test('a pending service does not lock out a confirmed activity', () {
      final booking = _phuketDeposit(
        status: 'pending_confirmation',
        services: [
          _stay(status: 'needs_attention', cancelled: true),
          _activity(),
          DemoBookingService(
            id: _transferId,
            kind: 'transfers',
            activitySlug: null,
            status: 'pending',
            details: const {},
            attentionNote: null,
            document: _noDoc,
            confirmedAt: null,
          ),
        ],
      );
      final brief = buildTripBrief(booking);
      expect(brief.tripModeState, TripBriefTripModeState.open);
      expect(brief.primaryAction, TripBriefPrimaryAction.openTripMode);
      final transfer =
          brief.services.firstWhere((s) => s.service.kind == 'transfers');
      expect(transfer.statusLabel, 'Pending');
      expect(transfer.service.document.available, isFalse);
      expect(
          brief.services
              .firstWhere((s) => s.service.kind == 'activity')
              .statusLabel,
          'Confirmed');
    });
  });

  test('sample Thailand Trip Mode stays locked until confirmation', () {
    final constraints = <String, dynamic>{
      'kind': 'phuket_planner_request_v1',
      'bookingKind': 'thailand_combo',
      'expansionDemo': true,
      'itinerary': {
        'selectedCheckIn': '2027-03-16',
        'selectedCheckOut': '2027-03-25',
        'schedule': [
          {'dayNumber': 1, 'label': 'Arrival', 'areaSlug': 'bangkok'},
          {'dayNumber': 4, 'label': 'Arrival', 'areaSlug': 'krabi'},
          {'dayNumber': 7, 'label': 'Arrival', 'areaSlug': 'phuket'},
        ],
      },
    };
    final waiting = buildTripBrief(_booking(status: 'pending_confirmation',
      bookingKind: 'thailand_combo', constraints: constraints, paymentStatus: 'deposit_paid'));
    final confirmed = buildTripBrief(_booking(status: 'confirmed',
      bookingKind: 'thailand_combo', constraints: constraints, paymentStatus: 'deposit_paid'));
    expect(waiting.tripModeState, TripBriefTripModeState.preparing);
    expect(confirmed.tripModeState, TripBriefTripModeState.open);
    expect(phuketBookingTripModeDays(constraints).map((day) => day.title),
      ['Day 1 in Bangkok', 'Day 4 in Krabi', 'Day 7 in Phuket']);
  });

  test(
      'pending confirmation without traveler action explains Helm is handling it',
      () {
    final brief = buildTripBrief(
      _booking(status: 'pending_confirmation'),
      now: DateTime.utc(2026, 11, 29),
    );
    expect(brief.primaryAction, isNull);
    expect(brief.tripModeState, TripBriefTripModeState.preparing);
    expect(brief.pendingExplanation, contains('nothing you need to do'));
    expect(brief.statusLabel, 'Booking in progress');
  });

  test('confirmed Phuket deposit booking offers Pay balance', () {
    final booking = _booking(
      status: 'confirmed',
      bookingKind: 'phuket_planner',
      paymentStatus: 'deposit_paid',
      currency: 'EGP',
      totalMinor: 10100,
      amountPaidMinor: 5050,
      balanceMinor: 5050,
      balanceDueDate: '2027-05-15',
      constraints: const {
        'kind': 'phuket_planner_request_v1',
        'itinerary': {
          'schedule': [
            {'dayNumber': 1, 'label': 'Check-in · Kata Hotel'},
          ],
        },
      },
      services: [
        DemoBookingService(
          id: _stayId,
          kind: 'stay',
          activitySlug: null,
          status: 'confirmed',
          details: const {},
          attentionNote: null,
          document: _noDoc,
          confirmedAt: '2027-01-01T00:00:00.000Z',
        ),
      ],
    );
    final brief = buildTripBrief(booking, now: DateTime.utc(2027, 1, 2));
    expect(brief.primaryAction, TripBriefPrimaryAction.payBalance);
    expect(brief.tripModeState, TripBriefTripModeState.open);
    expect(
      tripBriefPrimaryActionLabel(
        TripBriefPrimaryAction.payBalance,
        booking: booking,
      ),
      'Pay EGP 50.50 by 2027-05-15',
    );
    expect(brief.pendingExplanation, contains('50.50'));
    expect(brief.pendingExplanation, contains('2027-05-15'));
    expect(brief.statusLabel, 'Confirmed · Balance due');
  });

  test(
      'Phuket payment recap shows the exact remaining balance before Ops confirmation',
      () {
    final booking = _booking(
      status: 'pending_confirmation',
      bookingKind: 'phuket_planner',
      paymentStatus: 'deposit_paid',
      currency: 'EGP',
      totalMinor: 9935103,
      amountPaidMinor: 4967551,
      balanceMinor: 4967552,
      balanceDueDate: '2027-02-16',
    );
    expect(tripBookingPaymentLines(booking), [
      contains('Trip total · EGP 99351.03'),
      contains('Deposit paid · EGP 49675.51'),
      contains('Remaining balance · EGP 49675.52 · due by 2027-02-16'),
    ]);
    expect(buildTripBrief(booking).primaryAction, isNull);
  });

  test('deposit-paid Phuket booking explains Operations confirmation count',
      () {
    final brief = buildTripBrief(
      _booking(
        status: 'pending_confirmation',
        bookingKind: 'phuket_planner',
        paymentStatus: 'deposit_paid',
        currency: 'EGP',
        totalMinor: 10000,
        amountPaidMinor: 5000,
        balanceMinor: 5000,
        services: [
          DemoBookingService(
            id: _stayId,
            kind: 'stay',
            activitySlug: null,
            status: 'confirmed',
            details: const {},
            attentionNote: null,
            document: _noDoc,
            confirmedAt: '2027-01-01T00:00:00.000Z',
          ),
          DemoBookingService(
            id: _transferId,
            kind: 'transfers',
            activitySlug: null,
            status: 'pending',
            details: const {},
            attentionNote: null,
            document: _noDoc,
            confirmedAt: null,
          ),
        ],
      ),
      now: DateTime.utc(2027, 1, 2),
    );
    expect(brief.primaryAction, isNull);
    expect(brief.tripModeState, TripBriefTripModeState.preparing);
    expect(
      brief.pendingExplanation,
      'Deposit received — Operations is confirming your services '
      '(1 of 2 confirmed).',
    );
    expect(brief.statusLabel, contains('Deposit received'));
  });

  test('confirmed booking with parseable draft offers Open Trip Mode', () {
    final brief = buildTripBrief(
      _booking(
        status: 'confirmed',
        constraints: _ubudConstraints(
          exactStart: '2026-12-01T00:00:00.000Z',
          exactEnd: '2026-12-03T00:00:00.000Z',
        ),
        services: [
          DemoBookingService(
            id: _stayId,
            kind: 'stay',
            activitySlug: null,
            status: 'confirmed',
            details: const {
              'property': 'Demo lodge',
              'room': 'Garden',
              'checkInAt': '2026-12-01T14:00:00.000Z',
              'checkOutAt': '2026-12-03T11:00:00.000Z',
              'reservationReference': 'STAY-1',
            },
            attentionNote: null,
            document: _noDoc,
            confirmedAt: '2026-11-28T12:00:00.000Z',
          ),
        ],
      ),
      now: DateTime.utc(2026, 11, 29),
    );
    expect(brief.primaryAction, TripBriefPrimaryAction.openTripMode);
    expect(tripBriefPrimaryActionLabel(brief.primaryAction!), 'Open Trip Mode');
    expect(brief.tripModeState, TripBriefTripModeState.open);
    expect(brief.destinationLabel, 'Ubud');
    expect(brief.datesLabel, contains('Dec'));
    expect(brief.pendingExplanation, isNull);
    expect(brief.services.single.lastUpdatedLabel, isNotNull);
    expect(brief.services.single.detailLines, isNotEmpty);
    expect(
      brief.services.single.detailLines
          .any((line) => line.startsWith('Check-in:')),
      isTrue,
    );
  });

  test('mixed confirmed stay and pending transfer keeps statuses distinct', () {
    final brief = buildTripBrief(
      _booking(
        status: 'pending_confirmation',
        constraints: _ubudConstraints(
          exactStart: '2026-12-10T00:00:00.000Z',
          exactEnd: '2026-12-12T00:00:00.000Z',
        ),
        services: [
          DemoBookingService(
            id: _stayId,
            kind: 'stay',
            activitySlug: null,
            status: 'confirmed',
            details: const {
              'property': 'Swasti Eco Cottages',
              'room': 'Garden room',
              'checkInAt': '2026-12-10T14:00:00.000Z',
              'checkOutAt': '2026-12-12T11:00:00.000Z',
              'reservationReference': 'STAY-OK',
            },
            attentionNote: null,
            document: _noDoc,
            confirmedAt: '2026-11-28T09:00:00.000Z',
          ),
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
      ),
      now: DateTime.utc(2026, 11, 29),
    );

    expect(brief.primaryAction, isNull);
    expect(brief.tripModeState, TripBriefTripModeState.preparing);
    expect(brief.statusLabel, 'Booking in progress · Needs attention');
    expect(brief.pendingExplanation, contains('need your attention'));
    expect(brief.services, hasLength(2));
    expect(brief.services[0].statusLabel, 'Confirmed');
    expect(brief.services[0].showContactHelm, isFalse);
    expect(brief.services[1].statusLabel, 'Needs attention');
    expect(brief.services[1].showContactHelm, isTrue);
    expect(brief.services[1].attentionAction, 'Confirm pickup time');
    expect(brief.services[1].lastUpdatedLabel, isNull);
    expect(
      tripBriefSupportStarter(brief.services[1].service),
      'I need help with my airport transfer.',
    );
  });

  test('attention action shows the saved note once without added punctuation',
      () {
    final withPeriod = DemoBookingService(
      id: _transferId,
      kind: 'transfers',
      activitySlug: null,
      status: 'needs_attention',
      details: const {},
      attentionNote: 'Please send Helm your preferred airport pickup time.',
      document: _noDoc,
      confirmedAt: null,
    );
    expect(
      tripBriefAttentionAction(withPeriod),
      'Please send Helm your preferred airport pickup time.',
    );
    expect(tripBriefAttentionAction(withPeriod), isNot(contains('..')));
  });

  test('attention action falls back when the note is missing', () {
    final missing = DemoBookingService(
      id: _transferId,
      kind: 'transfers',
      activitySlug: null,
      status: 'needs_attention',
      details: const {},
      attentionNote: null,
      document: _noDoc,
      confirmedAt: null,
    );
    final blank = DemoBookingService(
      id: _transferId,
      kind: 'transfers',
      activitySlug: null,
      status: 'needs_attention',
      details: const {},
      attentionNote: '   ',
      document: _noDoc,
      confirmedAt: null,
    );
    expect(
      tripBriefAttentionAction(missing),
      'Helm needs a bit more information for this service. Use Contact '
      'Helm to message the team in the app.',
    );
    expect(tripBriefAttentionAction(blank), tripBriefAttentionAction(missing));
  });

  testWidgets('Trip Brief renders the attention note once with Contact Helm',
      (tester) async {
    const note = 'Please send Helm your preferred airport pickup time.';
    final bookingJson = {
      'id': _bookingId,
      'draftId': _draftId,
      'title': 'Ubud trip · 6 nights',
      'status': 'pending_confirmation',
      'services': [
        {
          'id': _stayId,
          'kind': 'stay',
          'status': 'confirmed',
          'details': {
            'property': 'Swasti Eco Cottages',
            'room': 'Garden room',
          },
          'attentionNote': null,
          'document': {
            'available': false,
            'fileName': null,
            'contentType': null,
          },
          'confirmedAt': '2026-11-28T09:00:00.000Z',
        },
        {
          'id': _transferId,
          'kind': 'transfers',
          'status': 'needs_attention',
          'details': <String, dynamic>{},
          'attentionNote': note,
          'document': {
            'available': false,
            'fileName': null,
            'contentType': null,
          },
          'confirmedAt': null,
        },
      ],
      'quote': {
        'id': _quoteId,
        'draftId': _draftId,
        'currency': 'EGP',
        'source': 'demo',
        'rateVersion': 'ubud-demo-v2',
        'travelerCount': 2,
        'nights': 6,
        'flightTotalEgp': 1000,
        'lodgingTotalEgp': 2000,
        'activitiesTotalEgp': 0,
        'transferTotalEgp': 1500,
        'totalEgp': 4500,
        'createdAt': '2026-11-28T00:00:00.000Z',
        'expiresAt': '2026-11-28T01:00:00.000Z',
      },
      'constraints': _ubudConstraints(
        exactStart: '2026-12-10T00:00:00.000Z',
        exactEnd: '2026-12-16T00:00:00.000Z',
      ),
      'createdAt': '2026-11-28T00:00:00.000Z',
    };

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(
        userId: 'user-1',
        accessToken: 'token',
        email: 'traveler@example.com',
      ),
    );
    addTearDown(auth.dispose);

    final api = HelmApiClient(
      baseUrl: 'https://api.test',
      httpClient: MockClient((request) async {
        final path = request.url.path;
        if (path == '/v1/trips/demo-bookings') {
          return http.Response(
            jsonEncode({
              'items': [bookingJson]
            }),
            200,
            headers: {'content-type': 'application/json; charset=utf-8'},
          );
        }
        if (path == '/v1/trips/requests') {
          return http.Response(
            jsonEncode({'items': <Object>[]}),
            200,
            headers: {'content-type': 'application/json; charset=utf-8'},
          );
        }
        if (path.endsWith('/demo-bookings/$_bookingId')) {
          return http.Response(
            jsonEncode(bookingJson),
            200,
            headers: {'content-type': 'application/json; charset=utf-8'},
          );
        }
        return http.Response('unhandled', 404);
      }),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: TripsTab(auth: auth, apiClient: api),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(Key('trips-demo-booking-$_bookingId')));
    await tester.pumpAndSettle();

    final detailScroll = find.byType(Scrollable).last;
    await tester.scrollUntilVisible(
      find.byKey(Key('trips-attention-action-$_transferId')),
      200,
      scrollable: detailScroll,
    );
    expect(find.text(note), findsOneWidget);
    expect(
      tester
          .widget<Text>(find.byKey(Key('trips-attention-action-$_transferId')))
          .data,
      note,
    );
    expect(find.textContaining('What to do:'), findsNothing);
    expect(find.textContaining('..'), findsNothing);
    await tester.scrollUntilVisible(
      find.byKey(Key('trips-service-get-help-$_transferId')),
      200,
      scrollable: detailScroll,
    );
    expect(
      find.byKey(Key('trips-service-get-help-$_transferId')),
      findsOneWidget,
    );
  });

  testWidgets('closing a booking reloads Trips so a stale status disappears',
      (tester) async {
    final stay = <String, dynamic>{
      'id': _stayId,
      'kind': 'stay',
      'status': 'pending',
      'details': <String, dynamic>{},
      'attentionNote': null,
      'document': {'available': false, 'fileName': null, 'contentType': null},
      'confirmedAt': null,
    };
    final bookingJson = {
      'id': _bookingId,
      'draftId': _draftId,
      'title': 'Ubud trip · 6 nights',
      'status': 'pending_confirmation',
      'services': [stay],
      'quote': {
        'id': _quoteId,
        'draftId': _draftId,
        'currency': 'EGP',
        'source': 'demo',
        'rateVersion': 'ubud-demo-v2',
        'travelerCount': 2,
        'nights': 6,
        'flightTotalEgp': 0,
        'lodgingTotalEgp': 2000,
        'activitiesTotalEgp': 0,
        'transferTotalEgp': 0,
        'totalEgp': 2000,
        'createdAt': '2026-11-28T00:00:00.000Z',
        'expiresAt': '2026-11-28T01:00:00.000Z',
      },
      'constraints': _ubudConstraints(
        exactStart: '2026-12-10T00:00:00.000Z',
        exactEnd: '2026-12-16T00:00:00.000Z',
      ),
      'createdAt': '2026-11-28T00:00:00.000Z',
    };
    var listCalls = 0;
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(
        userId: 'user-1',
        accessToken: 'token',
        email: 'traveler@example.com',
      ),
    );
    addTearDown(auth.dispose);
    final api = HelmApiClient(
      baseUrl: 'https://api.test',
      httpClient: MockClient((request) async {
        final path = request.url.path;
        if (path == '/v1/trips/demo-bookings') listCalls++;
        final body = path == '/v1/trips/demo-bookings'
            ? {'items': [bookingJson]}
            : path == '/v1/trips/requests'
                ? {'items': <Object>[]}
                : path.endsWith('/demo-bookings/$_bookingId')
                    ? bookingJson
                    : null;
        if (body == null) return http.Response('unhandled', 404);
        return http.Response(jsonEncode(body), 200,
            headers: {'content-type': 'application/json; charset=utf-8'});
      }),
    );

    await tester.pumpWidget(MaterialApp(
      home: Scaffold(body: TripsTab(auth: auth, apiClient: api)),
    ));
    await tester.pumpAndSettle();
    expect(find.textContaining('0 of 1 services confirmed'), findsOneWidget);
    await tester.tap(find.byKey(Key('trips-demo-booking-$_bookingId')));
    await tester.pumpAndSettle();

    stay['status'] = 'confirmed';
    bookingJson['status'] = 'confirmed';
    tester.state<NavigatorState>(find.byType(Navigator)).pop();
    await tester.pumpAndSettle();

    expect(listCalls, 2);
    expect(find.textContaining('1 of 1 services confirmed'), findsOneWidget);
    expect(find.textContaining('0 of 1 services confirmed'), findsNothing);
  });

  testWidgets('Trips waits for the staging API to wake', (tester) async {
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-1', accessToken: 'token'),
    );
    addTearDown(auth.dispose);

    final api = HelmApiClient(
      baseUrl: 'https://helm-staging-api-ujqa.onrender.com',
      httpClient: MockClient((request) async {
        if (request.url.path == '/v1/trips/demo-bookings') {
          await Future<void>.delayed(const Duration(seconds: 48));
        }
        return http.Response('{"items":[]}', 200);
      }),
    );
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(body: TripsTab(auth: auth, apiClient: api)),
    ));

    await tester.pump(const Duration(seconds: 11));
    expect(find.byType(LinearProgressIndicator), findsOneWidget);
    expect(find.text('Retry loading trips'), findsNothing);

    await tester.pump(const Duration(seconds: 37));
    await tester.pumpAndSettle();
    expect(find.textContaining('No paid trips yet'), findsOneWidget);
    expect(find.byType(LinearProgressIndicator), findsNothing);
  });

  test('does not fabricate times for incomplete or past itinerary data', () {
    final incomplete = buildTripBrief(
      _booking(
        status: 'pending_confirmation',
        constraints: _ubudConstraints(dateMode: 'nightsOnly'),
        services: [
          DemoBookingService(
            id: _stayId,
            kind: 'stay',
            activitySlug: null,
            status: 'confirmed',
            details: const {'property': 'Demo lodge'},
            attentionNote: null,
            document: _noDoc,
            confirmedAt: null,
          ),
        ],
      ),
      now: DateTime.utc(2026, 11, 29),
    );
    expect(incomplete.datesLabel, '2 nights');
    expect(
      incomplete.services.single.detailLines,
      ['Property: Demo lodge'],
    );
    expect(
      incomplete.services.single.detailLines
          .any((line) => line.toLowerCase().contains('check-in')),
      isFalse,
    );

    final past = buildTripBrief(
      _booking(
        status: 'confirmed',
        constraints: _ubudConstraints(
          exactStart: '2025-01-01T00:00:00.000Z',
          exactEnd: '2025-01-03T00:00:00.000Z',
        ),
        services: [
          DemoBookingService(
            id: _flightId,
            kind: 'flights',
            activitySlug: null,
            status: 'confirmed',
            details: const {
              'airline': 'Demo Air',
              'flightNumber': 'DA100',
              'departureAt': '2025-01-01T08:00:00.000Z',
              'arrivalAt': '2025-01-01T20:00:00.000Z',
              'bookingReference': 'OLD',
            },
            attentionNote: null,
            document: _noDoc,
            confirmedAt: '2025-01-01T01:00:00.000Z',
          ),
        ],
      ),
      now: DateTime.utc(2026, 11, 29),
    );
    expect(past.nextUpcoming, isNull);
  });

  test('formatTripBriefDateTime returns null for invalid input', () {
    expect(formatTripBriefDateTime(null), isNull);
    expect(formatTripBriefDateTime(''), isNull);
    expect(formatTripBriefDateTime('not-a-date'), isNull);
    expect(
        formatTripBriefDateTime('2026-12-01T14:00:00.000Z'), contains('Dec'));
  });

  testWidgets('service statuses remain readable at narrow width and large text',
      (tester) async {
    tester.view.physicalSize = const Size(320, 900);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final bookingJson = {
      'id': _bookingId,
      'draftId': _draftId,
      'title': 'Ubud trip',
      'status': 'pending_confirmation',
      'services': [
        {
          'id': _stayId,
          'kind': 'stay',
          'status': 'confirmed',
          'details': {
            'property': 'Swasti Eco Cottages',
            'room': 'Garden room',
            'checkInAt': '2026-12-10T14:00:00.000Z',
            'checkOutAt': '2026-12-12T11:00:00.000Z',
            'reservationReference': 'STAY-OK',
          },
          'attentionNote': null,
          'document': {
            'available': false,
            'fileName': null,
            'contentType': null,
          },
          'confirmedAt': '2026-11-28T09:00:00.000Z',
        },
        {
          'id': _transferId,
          'kind': 'transfers',
          'status': 'needs_attention',
          'details': <String, dynamic>{},
          'attentionNote': 'Confirm pickup time',
          'document': {
            'available': false,
            'fileName': null,
            'contentType': null,
          },
          'confirmedAt': null,
        },
      ],
      'quote': {
        'id': _quoteId,
        'draftId': _draftId,
        'currency': 'EGP',
        'source': 'demo',
        'rateVersion': 'ubud-demo-v2',
        'travelerCount': 2,
        'nights': 2,
        'flightTotalEgp': 1000,
        'lodgingTotalEgp': 2000,
        'activitiesTotalEgp': 0,
        'transferTotalEgp': 1500,
        'totalEgp': 4500,
        'createdAt': '2026-11-28T00:00:00.000Z',
        'expiresAt': '2026-11-28T01:00:00.000Z',
      },
      'constraints': _ubudConstraints(
        exactStart: '2026-12-10T00:00:00.000Z',
        exactEnd: '2026-12-12T00:00:00.000Z',
      ),
      'createdAt': '2026-11-28T00:00:00.000Z',
    };

    final api = HelmApiClient(
      baseUrl: 'https://api.test',
      httpClient: MockClient((request) async {
        final path = request.url.path;
        if (path == '/v1/trips/demo-bookings') {
          return http.Response(
            jsonEncode({
              'items': [bookingJson]
            }),
            200,
            headers: {'content-type': 'application/json; charset=utf-8'},
          );
        }
        if (path == '/v1/trips/requests') {
          return http.Response(
            jsonEncode({'items': <Map<String, dynamic>>[]}),
            200,
            headers: {'content-type': 'application/json; charset=utf-8'},
          );
        }
        return http.Response('unexpected $path', 500);
      }),
    );
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token'),
    );

    await tester.pumpWidget(
      MaterialApp(
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(context).copyWith(
            size: const Size(320, 900),
            textScaler: const TextScaler.linear(1.6),
          ),
          child: child!,
        ),
        home: Scaffold(
          body: TripsTab(auth: auth, apiClient: api),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(Key('trips-demo-booking-$_bookingId')));
    await tester.pumpAndSettle();

    final detailScroll = find.byType(Scrollable).last;
    await tester.scrollUntilVisible(
      find.byKey(Key('trips-service-status-$_stayId')),
      200,
      scrollable: detailScroll,
    );
    expect(
      tester
          .widget<Text>(find.byKey(Key('trips-service-status-$_stayId')))
          .data,
      'Confirmed',
    );
    await tester.scrollUntilVisible(
      find.byKey(Key('trips-service-status-$_transferId')),
      200,
      scrollable: detailScroll,
    );
    expect(
      tester
          .widget<Text>(find.byKey(Key('trips-service-status-$_transferId')))
          .data,
      'Needs attention',
    );
    expect(tester.takeException(), isNull);

    await tester.pumpWidget(const SizedBox());
    auth.dispose();
  });

  testWidgets(
    'booking detail shows brief header, service statuses, and Contact Helm draft',
    (tester) async {
      final stay = {
        'id': _stayId,
        'kind': 'stay',
        'status': 'confirmed',
        'details': {
          'property': 'Swasti Eco Cottages',
          'room': 'Garden room',
          'checkInAt': '2026-12-10T14:00:00.000Z',
          'checkOutAt': '2026-12-12T11:00:00.000Z',
          'reservationReference': 'STAY-OK',
        },
        'attentionNote': null,
        'document': {
          'available': false,
          'fileName': null,
          'contentType': null,
        },
        'confirmedAt': '2026-11-28T09:00:00.000Z',
      };
      final transfer = {
        'id': _transferId,
        'kind': 'transfers',
        'status': 'needs_attention',
        'details': <String, dynamic>{},
        'attentionNote': 'Confirm pickup time',
        'document': {
          'available': false,
          'fileName': null,
          'contentType': null,
        },
        'confirmedAt': null,
      };
      final bookingJson = {
        'id': _bookingId,
        'draftId': _draftId,
        'title': 'Ubud trip',
        'status': 'pending_confirmation',
        'services': [stay, transfer],
        'quote': {
          'id': _quoteId,
          'draftId': _draftId,
          'currency': 'EGP',
          'source': 'demo',
          'rateVersion': 'ubud-demo-v2',
          'travelerCount': 2,
          'nights': 2,
          'flightTotalEgp': 1000,
          'lodgingTotalEgp': 2000,
          'activitiesTotalEgp': 0,
          'transferTotalEgp': 1500,
          'totalEgp': 4500,
          'createdAt': '2026-11-28T00:00:00.000Z',
          'expiresAt': '2026-11-28T01:00:00.000Z',
        },
        'constraints': _ubudConstraints(
          exactStart: '2026-12-10T00:00:00.000Z',
          exactEnd: '2026-12-12T00:00:00.000Z',
        ),
        'createdAt': '2026-11-28T00:00:00.000Z',
      };

      final api = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: MockClient((request) async {
          final path = request.url.path;
          if (path == '/v1/trips/demo-bookings') {
            return http.Response(
              jsonEncode({
                'items': [bookingJson]
              }),
              200,
              headers: {'content-type': 'application/json; charset=utf-8'},
            );
          }
          if (path == '/v1/trips/requests') {
            return http.Response(
              jsonEncode({'items': <Map<String, dynamic>>[]}),
              200,
              headers: {'content-type': 'application/json; charset=utf-8'},
            );
          }
          if (path == '/v1/support/threads/by-booking/$_bookingId') {
            return http.Response('{"title":"Not found"}', 404);
          }
          return http.Response('unexpected $path', 500);
        }),
      );
      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: 'user-a', accessToken: 'token'),
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: TripsTab(auth: auth, apiClient: api),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(Key('trips-demo-booking-$_bookingId')));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('trips-brief-destination')), findsOneWidget);
      expect(find.text('Ubud'), findsWidgets);
      expect(find.byKey(const Key('trips-brief-dates')), findsOneWidget);
      expect(find.byKey(const Key('trips-booking-status')), findsOneWidget);
      expect(find.textContaining('Needs attention'), findsWidgets);
      expect(find.byKey(const Key('trips-brief-pending')), findsOneWidget);
      expect(
          find.byKey(const Key('trips-trip-mode-companion')), findsOneWidget);
      expect(find.text('The adventure is getting closer.'), findsOneWidget);
      expect(
        find.text('Unlocks after booking confirmation'),
        findsOneWidget,
      );
      expect(find.byKey(const Key('trips-open-trip-mode')), findsNothing);
      expect(find.text('Open Trip Mode'), findsNothing);

      final detailScroll = find.byType(Scrollable).last;
      await tester.scrollUntilVisible(
        find.byKey(Key('trips-service-status-$_stayId')),
        200,
        scrollable: detailScroll,
      );
      expect(
        tester
            .widget<Text>(find.byKey(Key('trips-service-status-$_stayId')))
            .data,
        'Confirmed',
      );
      expect(
        find.byKey(Key('trips-service-updated-$_stayId')),
        findsOneWidget,
      );
      expect(find.textContaining('Swasti Eco Cottages'), findsWidgets);

      await tester.scrollUntilVisible(
        find.byKey(Key('trips-service-status-$_transferId')),
        200,
        scrollable: detailScroll,
      );
      expect(
        tester
            .widget<Text>(find.byKey(Key('trips-service-status-$_transferId')))
            .data,
        'Needs attention',
      );
      expect(find.text('Airport transfers'), findsOneWidget);

      await tester.scrollUntilVisible(
        find.byKey(Key('trips-service-get-help-$_transferId')),
        200,
        scrollable: detailScroll,
      );
      await tester.tap(find.byKey(Key('trips-service-get-help-$_transferId')));
      await tester.pumpAndSettle();

      expect(
        find.text('I need help with my airport transfer.'),
        findsOneWidget,
      );
      expect(
        find.byKey(const Key('support-conversation-booking-ref')),
        findsOneWidget,
      );
      // Opening Contact Helm must not auto-send; composer stays editable.
      expect(
          find.byKey(const Key('support-conversation-send')), findsOneWidget);
      expect(find.text('Send'), findsOneWidget);

      await tester.pumpWidget(const SizedBox());
      auth.dispose();
    },
  );

  testWidgets(
    'confirmed Trip Brief shows Open Trip Mode companion and opens Trip Mode',
    (tester) async {
      final bookingJson = {
        'id': _bookingId,
        'draftId': _draftId,
        'title': 'Ubud trip',
        'status': 'confirmed',
        'services': [
          {
            'id': _stayId,
            'kind': 'stay',
            'status': 'confirmed',
            'details': {
              'property': 'Demo lodge',
              'room': 'Garden',
              'checkInAt': '2026-12-01T14:00:00.000Z',
              'checkOutAt': '2026-12-03T11:00:00.000Z',
              'reservationReference': 'STAY-1',
            },
            'attentionNote': null,
            'document': {
              'available': false,
              'fileName': null,
              'contentType': null,
            },
            'confirmedAt': '2026-11-28T12:00:00.000Z',
          },
        ],
        'quote': {
          'id': _quoteId,
          'draftId': _draftId,
          'currency': 'EGP',
          'source': 'demo',
          'rateVersion': 'ubud-demo-v2',
          'travelerCount': 2,
          'nights': 2,
          'flightTotalEgp': 1000,
          'lodgingTotalEgp': 2000,
          'activitiesTotalEgp': 0,
          'transferTotalEgp': 1500,
          'totalEgp': 4500,
          'createdAt': '2026-11-28T00:00:00.000Z',
          'expiresAt': '2026-11-28T01:00:00.000Z',
        },
        'constraints': _ubudConstraints(
          exactStart: '2026-12-01T00:00:00.000Z',
          exactEnd: '2026-12-03T00:00:00.000Z',
        ),
        'createdAt': '2026-11-28T00:00:00.000Z',
      };

      DemoTripBooking? openedBooking;
      TripPreviewDraftSnapshot? openedSnapshot;
      final api = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: MockClient((request) async {
          final path = request.url.path;
          if (path == '/v1/trips/demo-bookings') {
            return http.Response(
              jsonEncode({
                'items': [bookingJson]
              }),
              200,
              headers: {'content-type': 'application/json; charset=utf-8'},
            );
          }
          if (path == '/v1/trips/requests') {
            return http.Response(
              jsonEncode({'items': <Map<String, dynamic>>[]}),
              200,
              headers: {'content-type': 'application/json; charset=utf-8'},
            );
          }
          return http.Response('unexpected $path', 500);
        }),
      );
      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: 'user-a', accessToken: 'token'),
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: TripsTab(
              auth: auth,
              apiClient: api,
              onOpenTrip: (booking, snapshot) {
                openedBooking = booking;
                openedSnapshot = snapshot;
              },
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(Key('trips-demo-booking-$_bookingId')));
      await tester.pumpAndSettle();

      final detailScroll = find.byType(Scrollable).last;
      await tester.scrollUntilVisible(
        find.byKey(const Key('trips-open-trip-mode')),
        200,
        scrollable: detailScroll,
      );
      expect(
          find.byKey(const Key('trips-trip-mode-companion')), findsOneWidget);
      expect(find.text('Your world awaits.'), findsOneWidget);
      expect(find.byKey(const Key('trips-open-trip-mode')), findsOneWidget);
      expect(find.text('The adventure is getting closer.'), findsNothing);
      expect(find.text('Unlocks after booking confirmation'), findsNothing);

      await tester.ensureVisible(find.byKey(const Key('trips-open-trip-mode')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('trips-open-trip-mode')));
      await tester.pumpAndSettle();
      expect(openedBooking?.id, _bookingId);
      expect(openedBooking?.status, 'confirmed');
      expect(openedSnapshot, isNotNull);

      await tester.pumpWidget(const SizedBox());
      auth.dispose();
    },
  );

  group('flight times in airport local time', () {
    DemoBookingService flight({
      required Map<String, dynamic> details,
      String kind = 'flights',
      String id = _flightId,
    }) =>
        DemoBookingService(
          id: id,
          kind: kind,
          activitySlug: null,
          status: 'confirmed',
          details: details,
          attentionNote: null,
          document: _noDoc,
          confirmedAt: '2027-03-01T00:00:00.000Z',
        );

    test('ordinary MS960 with explicit CAI and BKK codes uses airport-local times', () {
      final booking = _booking(
        status: 'confirmed',
        bookingKind: 'thailand_combo',
        services: [
          flight(details: const {
            'airline': 'Mock Air',
            'flightNumber': 'MS960',
            'departureAirport': 'CAI',
            'arrivalAirport': 'BKK',
            'departureAt': '2027-03-16T08:00:00+02:00',
            'arrivalAt': '2027-03-16T20:30:00+07:00',
            'bookingReference': 'CAIBKK',
          }),
        ],
      );
      final brief = buildTripBrief(booking, now: DateTime.utc(2027, 3, 1));
      expect(
        brief.services.single.detailLines,
        containsAll([
          'Departs: Mar 16, 2027 · 8:00 AM Cairo time',
          'Arrives: Mar 16, 2027 · 8:30 PM Thailand time',
        ]),
      );
      expect(brief.nextUpcoming?.whenLabel, 'Mar 16, 2027 · 8:00 AM Cairo time');
    });

    test('HKT to CAI return uses Phuket departure and Cairo arrival', () {
      final booking = _booking(
        status: 'confirmed',
        bookingKind: 'thailand_combo',
        services: [
          flight(details: const {
            'airline': 'Mock Air',
            'flightNumber': 'MS961',
            'departureAirport': 'HKT',
            'arrivalAirport': 'CAI',
            'departureAt': '2027-03-22T18:00:00+07:00',
            'arrivalAt': '2027-03-23T01:30:00+02:00',
            'bookingReference': 'HKTCAI',
          }),
        ],
      );
      final brief = buildTripBrief(booking, now: DateTime.utc(2027, 3, 1));
      expect(
        brief.services.single.detailLines,
        containsAll([
          'Departs: Mar 22, 2027 · 6:00 PM Thailand time',
          'Arrives: Mar 23, 2027 · 1:30 AM Cairo time',
        ]),
      );
      expect(
        brief.nextUpcoming?.whenLabel,
        'Mar 22, 2027 · 6:00 PM Thailand time',
      );
    });

    test('legacy MS960 without airport codes keeps the recorded offsets', () {
      final booking = _booking(
        status: 'confirmed',
        bookingKind: 'thailand_combo',
        services: [
          flight(details: const {
            'airline': 'Mock Air',
            'flightNumber': 'MS960',
            'departureAt': '2027-03-16T08:00:00+02:00',
            'arrivalAt': '2027-03-16T20:30:00+07:00',
            'bookingReference': 'LEGACY1',
          }),
        ],
      );
      final brief = buildTripBrief(booking, now: DateTime.utc(2027, 3, 1));
      expect(
        brief.services.single.detailLines,
        containsAll([
          'Departs: Mar 16, 2027 · 8:00 AM UTC+02:00',
          'Arrives: Mar 16, 2027 · 8:30 PM UTC+07:00',
        ]),
      );
      expect(
        brief.nextUpcoming?.whenLabel,
        'Mar 16, 2027 · 8:00 AM UTC+02:00',
      );
    });

    test('Cairo to Bangkok keeps departure and arrival offsets', () {
      final booking = _booking(
        status: 'confirmed',
        bookingKind: 'thailand_combo',
        services: [
          flight(details: const {
            'airline': 'Mock Air',
            'flightNumber': 'MS960',
            'departureAirport': 'CAI',
            'arrivalAirport': 'BKK',
            'departureAt': '2027-03-16T08:00:00+02:00',
            'arrivalAt': '2027-03-16T20:30:00+07:00',
            'bookingReference': 'CAIBKK',
          }),
        ],
      );
      final brief = buildTripBrief(booking, now: DateTime.utc(2027, 3, 1));
      expect(
        brief.services.single.detailLines,
        containsAll([
          'Departs: Mar 16, 2027 · 8:00 AM Cairo time',
          'Arrives: Mar 16, 2027 · 8:30 PM Thailand time',
        ]),
      );
      expect(
        brief.services.single.detailLines.join(' '),
        isNot(contains('local')),
      );
    });

    test('Bangkok to Phuket shows both times in Thailand time', () {
      final booking = _booking(
        status: 'confirmed',
        bookingKind: 'thailand_combo',
        services: [
          flight(
            kind: 'domestic_flights',
            details: const {
              'airline': 'Mock Air',
              'flightNumber': 'DD123',
              'departureAirport': 'BKK',
              'arrivalAirport': 'HKT',
              'departureAt': '2027-03-19T09:15:00+07:00',
              'arrivalAt': '2027-03-19T10:40:00+07:00',
              'bookingReference': 'BKKHKT',
            },
          ),
        ],
      );
      final lines =
          buildTripBrief(booking, now: DateTime.utc(2027, 3, 1))
              .services
              .single
              .detailLines;
      expect(lines, contains('Departs: Mar 19, 2027 · 9:15 AM Thailand time'));
      expect(lines, contains('Arrives: Mar 19, 2027 · 10:40 AM Thailand time'));
      expect(
        buildTripBrief(booking, now: DateTime.utc(2027, 3, 1))
            .nextUpcoming
            ?.whenLabel,
        'Mar 19, 2027 · 9:15 AM Thailand time',
      );
    });

    test(
        'confirmed mock flight wins over a grouped itinerary label',
        () {
      final booking = _booking(
        status: 'confirmed',
        bookingKind: 'thailand_combo',
        constraints: const {'departureAirportCode': 'CAI'},
        services: [
          flight(details: const {
            'airline': 'Helm Demo Air (mock)',
            'label': 'Open-jaw flights + domestic BKK→HKT (mock)',
            'flightNumber': 'MOCK-CAI-BKK',
            'departureAt': '2027-01-10T08:00:00+02:00',
            'arrivalAt': '2027-01-10T20:30:00+07:00',
            'bookingReference': 'DEMO-99752C-FLT',
          }),
        ],
      );
      final brief = buildTripBrief(booking, now: DateTime.utc(2027, 1, 1));
      expect(
        brief.services.single.detailLines,
        containsAll([
          'Departs: Jan 10, 2027 · 8:00 AM Cairo time',
          'Arrives: Jan 10, 2027 · 8:30 PM Thailand time',
        ]),
      );
      expect(
        brief.nextUpcoming?.whenLabel,
        'Jan 10, 2027 · 8:00 AM Cairo time',
      );
      expect(
        brief.services.single.detailLines.join(' '),
        isNot(contains('UTC+07:00')),
      );
    });

    test('Thailand combo transfer pickup uses Thailand time', () {
      final booking = _booking(
        status: 'confirmed',
        bookingKind: 'thailand_combo',
        services: [
          DemoBookingService(
            id: _transferId,
            kind: 'transfers',
            activitySlug: null,
            status: 'confirmed',
            details: const {
              'pickup': 'Bangkok Suvarnabhumi (BKK) · demo pickup',
              'dropoff': 'Sukhumvit Planner Stay (demo)',
              'pickupAt': '2027-01-10T17:15:00+07:00',
              'providerContact': 'Helm staging demo only',
              'confirmationReference': 'DEMO-99752C-XFER',
            },
            attentionNote: null,
            document: _noDoc,
            confirmedAt: '2027-01-01T00:00:00.000Z',
          ),
        ],
      );
      final lines = buildTripBrief(booking, now: DateTime.utc(2027, 1, 1))
          .services
          .single
          .detailLines;
      expect(
        lines,
        contains('Pickup time: Jan 10, 2027 · 5:15 PM Thailand time'),
      );
      expect(lines.join(' '), isNot(contains('local')));
      expect(
        buildTripBrief(booking, now: DateTime.utc(2027, 1, 1))
            .services
            .single
            .lastUpdatedLabel,
        'Updated Jan 1, 2027 · 7:00 AM Thailand time',
      );
    });

    test(
        'unknown offset-only flight times keep the recorded wall clock and offset',
        () {
      final booking = _booking(
        status: 'confirmed',
        bookingKind: 'thailand_combo',
        services: [
          flight(details: const {
            'airline': 'Mock Air',
            'flightNumber': 'XX100',
            'departureAt': '2027-03-16T08:00:00+02:00',
            'arrivalAt': '2027-03-16T20:30:00+07:00',
            'bookingReference': 'UNKN1',
          }),
        ],
      );
      final brief = buildTripBrief(booking, now: DateTime.utc(2027, 3, 1));
      expect(
        brief.services.single.detailLines,
        containsAll([
          'Departs: Mar 16, 2027 · 8:00 AM UTC+02:00',
          'Arrives: Mar 16, 2027 · 8:30 PM UTC+07:00',
        ]),
      );
      expect(
        brief.nextUpcoming?.whenLabel,
        'Mar 16, 2027 · 8:00 AM UTC+02:00',
      );
    });

    test(
        'confirmed domestic flight does not inherit Cairo while international is pending',
        () {
      final booking = _booking(
        status: 'pending_confirmation',
        bookingKind: 'thailand_combo',
        constraints: const {
          'departureAirportCode': 'CAI',
          'arrivalAirportCode': 'HKT',
        },
        services: [
          DemoBookingService(
            id: '77777777-7777-4777-8777-777777777777',
            kind: 'flights',
            activitySlug: null,
            status: 'pending',
            details: const {},
            attentionNote: null,
            document: _noDoc,
            confirmedAt: null,
          ),
          flight(
            kind: 'domestic_flights',
            details: const {
              'airline': 'Mock Air',
              'flightNumber': 'DD123',
              'departureAt': '2027-03-19T09:15:00+07:00',
              'arrivalAt': '2027-03-19T10:40:00+07:00',
              'bookingReference': 'BKKHKT',
            },
          ),
        ],
      );
      final brief = buildTripBrief(booking, now: DateTime.utc(2027, 3, 1));
      final domestic = brief.services
          .firstWhere((service) => service.service.kind == 'domestic_flights');
      expect(
        domestic.detailLines,
        containsAll([
          'Departs: Mar 19, 2027 · 9:15 AM UTC+07:00',
          'Arrives: Mar 19, 2027 · 10:40 AM UTC+07:00',
        ]),
      );
      expect(
        brief.nextUpcoming?.whenLabel,
        'Mar 19, 2027 · 9:15 AM UTC+07:00',
      );
      expect(domestic.detailLines.join(' '), isNot(contains('Cairo time')));
    });

    test('known BKK to HKT airports keep Thailand time in details and Up next',
        () {
      final booking = _booking(
        status: 'confirmed',
        bookingKind: 'thailand_combo',
        constraints: const {'departureAirportCode': 'CAI'},
        services: [
          DemoBookingService(
            id: '77777777-7777-4777-8777-777777777777',
            kind: 'flights',
            activitySlug: null,
            status: 'pending',
            details: const {},
            attentionNote: null,
            document: _noDoc,
            confirmedAt: null,
          ),
          flight(
            kind: 'domestic_flights',
            details: const {
              'airline': 'Mock Air',
              'flightNumber': 'DD123',
              'departureAirport': 'BKK',
              'arrivalAirport': 'HKT',
              'departureAt': '2027-03-19T09:15:00+07:00',
              'arrivalAt': '2027-03-19T10:40:00+07:00',
              'bookingReference': 'BKKHKT',
            },
          ),
        ],
      );
      final brief = buildTripBrief(booking, now: DateTime.utc(2027, 3, 1));
      final domestic = brief.services
          .firstWhere((service) => service.service.kind == 'domestic_flights');
      expect(
        domestic.detailLines,
        containsAll([
          'Departs: Mar 19, 2027 · 9:15 AM Thailand time',
          'Arrives: Mar 19, 2027 · 10:40 AM Thailand time',
        ]),
      );
      expect(
        brief.nextUpcoming?.whenLabel,
        'Mar 19, 2027 · 9:15 AM Thailand time',
      );
    });

    test('overnight arrival displays the next calendar day', () {
      final lines = tripBriefServiceDetailLines(
        flight(details: const {
          'airline': 'Mock Air',
          'flightNumber': 'MS960',
          'departureAirport': 'CAI',
          'arrivalAirport': 'BKK',
          'departureAt': '2027-03-16T22:10:00+02:00',
          'arrivalAt': '2027-03-17T11:05:00+07:00',
          'bookingReference': 'NIGHT1',
        }),
      );
      expect(lines, contains('Departs: Mar 16, 2027 · 10:10 PM Cairo time'));
      expect(lines, contains('Arrives: Mar 17, 2027 · 11:05 AM Thailand time'));
    });

    test(
        'Trip Brief and Up next share the departure label regardless of device zone',
        () {
      final booking = _booking(
        status: 'confirmed',
        bookingKind: 'thailand_combo',
        services: [
          flight(details: const {
            'airline': 'Mock Air',
            'flightNumber': 'MS960',
            'departureAirport': 'CAI',
            'arrivalAirport': 'BKK',
            'departureAt': '2027-03-16T08:00:00+02:00',
            'arrivalAt': '2027-03-16T20:30:00+07:00',
            'bookingReference': 'CAIBKK',
          }),
          DemoBookingService(
            id: _stayId,
            kind: 'stay',
            activitySlug: null,
            status: 'confirmed',
            details: const {
              'property': 'Bangkok lodge',
              'room': 'River',
              'checkInAt': '2027-03-16T10:00:00+07:00',
              'checkOutAt': '2027-03-19T11:00:00+07:00',
              'reservationReference': 'STAY-BKK',
            },
            attentionNote: null,
            document: _noDoc,
            confirmedAt: '2027-03-01T00:00:00.000Z',
          ),
        ],
      );
      final brief = buildTripBrief(booking, now: DateTime.utc(2027, 3, 1));
      const departure = 'Mar 16, 2027 · 8:00 AM Cairo time';
      expect(
        brief.services
            .firstWhere((service) => service.service.kind == 'flights')
            .detailLines,
        contains('Departs: $departure'),
      );
      expect(brief.nextUpcoming?.whenLabel, 'Mar 16, 2027 · 10:00 AM Thailand time');
      expect(brief.nextUpcoming?.title, 'Bangkok lodge');
      expect(
        brief.services
            .firstWhere((service) => service.service.kind == 'stay')
            .detailLines,
        contains('Check-in: Mar 16, 2027 · 10:00 AM Thailand time'),
      );

      final laterFlight = buildTripBrief(
        _booking(
          status: 'confirmed',
          bookingKind: 'thailand_combo',
          services: [
            flight(details: const {
              'airline': 'Mock Air',
              'flightNumber': 'MS960',
              'departureAirport': 'CAI',
              'arrivalAirport': 'BKK',
              'departureAt': '2027-03-16T08:00:00+02:00',
              'arrivalAt': '2027-03-16T20:30:00+07:00',
              'bookingReference': 'CAIBKK',
            }),
          ],
        ),
        now: DateTime.utc(2027, 3, 1),
      );
      expect(laterFlight.nextUpcoming?.whenLabel, departure);
    });

    test('legacy, missing, and malformed timestamps stay explicit or omitted',
        () {
      expect(formatTripBriefFlightDateTime(null), isNull);
      expect(formatTripBriefFlightDateTime(''), isNull);
      expect(formatTripBriefFlightDateTime('not-a-date'), isNull);
      expect(
        formatTripBriefFlightDateTime('2027-03-16T08:00:00+02:00'),
        'Mar 16, 2027 · 8:00 AM UTC+02:00',
      );
      expect(
        formatTripBriefFlightDateTime('2027-03-16T20:30:00+07:00'),
        'Mar 16, 2027 · 8:30 PM UTC+07:00',
      );
      expect(
        formatTripBriefFlightDateTime('2027-03-16T06:00:00.000Z'),
        'Mar 16, 2027 · 6:00 AM UTC',
      );
      expect(
        formatTripBriefFlightDateTime(
          '2027-03-16T06:00:00.000Z',
          airportCode: 'CAI',
        ),
        'Mar 16, 2027 · 8:00 AM Cairo time',
      );
      expect(
        formatTripBriefFlightDateTime('2027-03-16T08:00:00'),
        'Mar 16, 2027 · 8:00 AM unspecified time zone',
      );

      final missing = tripBriefServiceDetailLines(
        flight(details: const {
          'airline': 'Mock Air',
          'flightNumber': 'MS960',
          'bookingReference': 'NONE',
        }),
      );
      expect(missing.any((line) => line.startsWith('Departs:')), isFalse);
      expect(missing.any((line) => line.startsWith('Arrives:')), isFalse);

      final malformed = tripBriefServiceDetailLines(
        flight(details: const {
          'airline': 'Mock Air',
          'flightNumber': 'MS960',
          'departureAt': 'soon',
          'arrivalAt': 'later',
          'bookingReference': 'BAD',
        }),
      );
      expect(malformed.any((line) => line.startsWith('Departs:')), isFalse);
      expect(malformed.any((line) => line.startsWith('Arrives:')), isFalse);

      final stay = tripBriefServiceDetailLines(
        DemoBookingService(
          id: _stayId,
          kind: 'stay',
          activitySlug: null,
          status: 'confirmed',
          details: const {
            'property': 'Demo lodge',
            'checkInAt': '2027-03-16T14:00:00+07:00',
            'checkOutAt': '2027-03-19T11:00:00+07:00',
          },
          attentionNote: null,
          document: _noDoc,
          confirmedAt: '2027-03-01T00:00:00.000Z',
        ),
        stayZone: tripBriefStayTimeZone(
          _booking(
            status: 'confirmed',
            bookingKind: 'thailand_combo',
            constraints: const {},
          ),
          null,
        ),
      );
      expect(stay, contains('Check-in: Mar 16, 2027 · 2:00 PM Thailand time'));
      expect(stay, contains('Check-out: Mar 19, 2027 · 11:00 AM Thailand time'));
    });

    testWidgets(
        'patched Trip Brief shows airport-local flights and matching Up next',
        (tester) async {
      final bookingJson = {
        'id': _bookingId,
        'draftId': _draftId,
        'title': 'Cairo Bangkok Phuket',
        'status': 'confirmed',
        'bookingKind': 'thailand_combo',
        'paymentStatus': 'paid_in_full',
        'services': [
          {
            'id': _flightId,
            'kind': 'flights',
            'status': 'confirmed',
            'details': {
              'airline': 'Mock Air',
              'flightNumber': 'MS960',
              'departureAirport': 'CAI',
              'arrivalAirport': 'BKK',
              'departureAt': '2027-03-16T08:00:00+02:00',
              'arrivalAt': '2027-03-16T20:30:00+07:00',
              'bookingReference': 'CAIBKK',
            },
            'attentionNote': null,
            'document': {
              'available': false,
              'fileName': null,
              'contentType': null,
            },
            'confirmedAt': '2027-03-01T00:00:00.000Z',
          },
        ],
        'quote': {
          'id': _quoteId,
          'draftId': _draftId,
          'currency': 'EGP',
          'source': 'demo',
          'rateVersion': 'ubud-demo-v2',
          'travelerCount': 2,
          'nights': 7,
          'flightTotalEgp': 1000,
          'lodgingTotalEgp': 2000,
          'activitiesTotalEgp': 0,
          'transferTotalEgp': 1500,
          'totalEgp': 4500,
          'createdAt': '2026-11-28T00:00:00.000Z',
          'expiresAt': '2026-11-28T01:00:00.000Z',
        },
        'constraints': {
          'kind': 'phuket_planner_request_v1',
          'bookingKind': 'thailand_combo',
          'itinerary': {
            'selectedCheckIn': '2027-03-16',
            'selectedCheckOut': '2027-03-23',
            'schedule': [
              for (var day = 1; day <= 7; day++)
                {
                  'dayNumber': day,
                  'label': day == 4 ? 'BKK → HKT' : 'Day $day stop',
                  'areaSlug': day < 4 ? 'bangkok' : 'phuket',
                },
            ],
          },
        },
        'createdAt': '2026-11-28T00:00:00.000Z',
      };

      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: 'user-a', accessToken: 'token'),
      );
      addTearDown(auth.dispose);
      final api = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: MockClient((request) async {
          final path = request.url.path;
          if (path == '/v1/trips/demo-bookings') {
            return http.Response(
              jsonEncode({
                'items': [bookingJson]
              }),
              200,
              headers: {'content-type': 'application/json; charset=utf-8'},
            );
          }
          if (path == '/v1/trips/requests') {
            return http.Response(
              jsonEncode({'items': <Map<String, dynamic>>[]}),
              200,
              headers: {'content-type': 'application/json; charset=utf-8'},
            );
          }
          if (path.endsWith('/demo-bookings/$_bookingId')) {
            return http.Response(
              jsonEncode(bookingJson),
              200,
              headers: {'content-type': 'application/json; charset=utf-8'},
            );
          }
          return http.Response('unexpected $path', 500);
        }),
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: TripsTab(auth: auth, apiClient: api),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(Key('trips-demo-booking-$_bookingId')));
      await tester.pumpAndSettle();

      final detailScroll = find.byType(Scrollable).last;
      await tester.scrollUntilVisible(
        find.byKey(const Key('trips-brief-up-next')),
        200,
        scrollable: detailScroll,
      );
      expect(find.text('Mar 16, 2027 · 8:00 AM Cairo time'), findsOneWidget);
      await tester.scrollUntilVisible(
        find.byKey(Key('trips-service-details-$_flightId')),
        200,
        scrollable: detailScroll,
      );
      expect(
        find.byKey(Key('trips-service-details-$_flightId')),
        findsOneWidget,
      );
      expect(
        tester
            .widget<Text>(find.byKey(Key('trips-service-details-$_flightId')))
            .data,
        contains('Departs: Mar 16, 2027 · 8:00 AM Cairo time'),
      );
      expect(
        tester
            .widget<Text>(find.byKey(Key('trips-service-details-$_flightId')))
            .data,
        contains('Arrives: Mar 16, 2027 · 8:30 PM Thailand time'),
      );
      expect(find.textContaining('9:00 AM local'), findsNothing);
      expect(find.textContaining('4:30 PM local'), findsNothing);
    });

    testWidgets('Trip Mode fixture walks seven days including BKK to HKT',
        (tester) async {
      final constraints = {
        'kind': 'phuket_planner_request_v1',
        'bookingKind': 'thailand_combo',
        'itinerary': {
          'tripMode': {
            'days': [
              for (var day = 1; day <= 7; day++)
                {
                  'dayNumber': day,
                  'city': day < 4 ? 'bangkok' : 'phuket',
                },
            ],
          },
          'schedule': [
            for (var day = 1; day <= 6; day++)
              {
                'dayNumber': day,
                'label': day == 4 ? 'BKK → HKT' : 'Day $day stop',
                'areaSlug': day < 4 ? 'bangkok' : 'phuket',
              },
          ],
        },
      };
      final withoutFlights = phuketBookingTripModeDays(constraints);
      expect(withoutFlights, hasLength(7));
      expect(withoutFlights.last.title, 'Day 7 in Phuket');
      expect(withoutFlights.last.stops, isEmpty);

      final pendingReturn = DemoBookingService(
        id: '88888888-8888-4888-8888-888888888888',
        kind: 'flights',
        activitySlug: null,
        serviceKey: 'combo-flight-return',
        status: 'pending',
        details: const {},
        attentionNote: null,
        document: _noDoc,
        confirmedAt: null,
      );
      final days = phuketBookingTripModeDays(
        constraints,
        hasInternationalFlights: true,
        services: [
          DemoBookingService(
            id: _flightId,
            kind: 'flights',
            activitySlug: null,
            serviceKey: 'combo-flight-outbound',
            status: 'confirmed',
            details: const {},
            attentionNote: null,
            document: _noDoc,
            confirmedAt: '2027-03-01T00:00:00.000Z',
          ),
          pendingReturn,
        ],
      );
      expect(days.last.stops.last.subtitle, isNull);
      expect(days, hasLength(7));
      expect(days[3].title, 'Day 4 in Phuket');
      expect(days[3].stops.single.name, 'BKK → HKT');

      await tester.pumpWidget(
        MaterialApp(
          home: TripDemoModeScreen(
            destinationName: 'Thailand',
            itinerary: days,
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Day 1 in Bangkok of 7'), findsOneWidget);
      for (var day = 2; day <= 7; day++) {
        await tester.tap(find.text('Next day'));
        await tester.pumpAndSettle();
        final city = day < 4 ? 'Bangkok' : 'Phuket';
        expect(find.text('Day $day in $city of 7'), findsOneWidget);
        if (day == 4) {
          expect(find.text('BKK → HKT'), findsOneWidget);
        }
        if (day == 7) {
          expect(find.text('Return flight details pending'), findsOneWidget);
        }
      }
    });

    testWidgets('confirmed flights replace sample clocks and keep unrelated stops',
        (tester) async {
      final constraints = {
        'kind': 'phuket_planner_request_v1',
        'bookingKind': 'thailand_combo',
        'itinerary': {
          'selectedCheckIn': '2027-04-10',
          'tripMode': {
            'days': [
              for (var day = 1; day <= 7; day++)
                {
                  'dayNumber': day,
                  'date': '2027-04-${(9 + day).toString().padLeft(2, '0')}',
                  'city': day < 4 ? 'bangkok' : 'phuket',
                },
            ],
          },
          'schedule': [
            {
              'dayNumber': 4,
              'role': 'transfer',
              'label': 'Fly BKK → HKT (domestic move)',
              'areaSlug': 'phuket',
              'startLocal': '10:00',
              'endLocal': '13:00',
            },
            {
              'dayNumber': 7,
              'label': 'Return to hotel',
              'areaSlug': 'phuket',
            },
            {
              'dayNumber': 7,
              'label': 'Fly HKT → CAI (open-jaw return)',
              'areaSlug': 'phuket',
              'startLocal': '18:00',
              'endLocal': '00:00',
            },
          ],
        },
      };
      final domesticFlight = DemoBookingService(
        id: '73737373-7373-4737-8737-737373737373',
        kind: 'domestic_flights',
        activitySlug: null,
        serviceKey: 'combo-flight-domestic',
        status: 'confirmed',
        details: const {
          'flightNumber': 'PG271',
          'departureAirport': 'BKK',
          'arrivalAirport': 'HKT',
          'departureAt': '2027-04-13T02:15:00Z',
          'arrivalAt': '2027-04-13T10:40:00+07:00',
        },
        attentionNote: null,
        document: _noDoc,
        confirmedAt: '2027-04-01T00:00:00Z',
      );
      final confirmed = phuketBookingTripModeDays(
        constraints,
        services: [
          domesticFlight,
          DemoBookingService(
            id: _flightId,
            kind: 'flights',
            activitySlug: null,
            serviceKey: 'combo-flight-return',
            status: 'confirmed',
            details: const {
              'departureAirport': 'HKT',
              'arrivalAirport': 'CAI',
              'departureAt': '2027-04-16T18:15:00+07:00',
            },
            attentionNote: null,
            document: _noDoc,
            confirmedAt: '2027-04-01T00:00:00.000Z',
          ),
        ],
      );
      expect(confirmed, hasLength(7));
      final domesticStop = confirmed[3].stops.single;
      expect(domesticStop.name, 'BKK → HKT');
      final brief = buildTripBrief(
        _booking(status: 'confirmed', services: [domesticFlight]),
        now: DateTime.utc(2027, 4, 1),
      );
      final briefClocks = brief.services.single.detailLines
          .where((line) => line.startsWith('Departs:') || line.startsWith('Arrives:'));
      expect(briefClocks, [
        'Departs: Apr 13, 2027 · 9:15 AM Thailand time',
        'Arrives: Apr 13, 2027 · 10:40 AM Thailand time',
      ]);
      expect(domesticStop.subtitle, briefClocks.join('\n'));
      expect(confirmed.last.stops.map((stop) => stop.name), [
        'Return to hotel',
        'HKT → CAI',
      ]);
      expect(confirmed.last.stops.last.subtitle, 'Apr 16, 2027 · 6:15 PM Phuket time');
      expect(
        confirmed.last.stops.any((stop) => stop.name == 'Return flight details pending'),
        isFalse,
      );

      final pending = phuketBookingTripModeDays(
        constraints,
        services: [
          DemoBookingService(
            id: _flightId,
            kind: 'flights',
            activitySlug: null,
            serviceKey: 'combo-flight-return',
            status: 'pending',
            details: const {},
            attentionNote: null,
            document: _noDoc,
            confirmedAt: null,
          ),
        ],
      );
      expect(pending.last.stops.map((stop) => stop.name), [
        'Return to hotel',
        'Return flight details pending',
      ]);
      expect(pending.last.stops.last.subtitle, isNull);
      expect(pending[3].stops.single.subtitle, '10:00 – 13:00');

      final incompleteFlight = DemoBookingService(
        id: domesticFlight.id,
        kind: domesticFlight.kind,
        activitySlug: null,
        serviceKey: domesticFlight.serviceKey,
        status: 'confirmed',
        details: const {'departureAt': '2027-04-13T02:15:00Z'},
        attentionNote: null,
        document: _noDoc,
        confirmedAt: domesticFlight.confirmedAt,
      );
      final incomplete = phuketBookingTripModeDays(
        constraints,
        services: [incompleteFlight],
      );
      expect(incomplete[3].stops.single.subtitle, '10:00 – 13:00');

      final staysOnly = phuketBookingTripModeDays(constraints);
      expect(staysOnly.last.stops.map((stop) => stop.name), ['Return to hotel']);

      await tester.pumpWidget(MaterialApp(
        home: TripDemoModeScreen(
          destinationName: 'Thailand',
          itinerary: confirmed,
        ),
      ));
      await tester.pumpAndSettle();
      expect(find.text('Day 1 in Bangkok of 7'), findsOneWidget);
      for (var day = 2; day <= 7; day++) {
        await tester.tap(find.text('Next day'));
        await tester.pumpAndSettle();
        final city = day < 4 ? 'Bangkok' : 'Phuket';
        expect(find.text('Day $day in $city of 7'), findsOneWidget);
        if (day == 4) {
          expect(find.text(domesticStop.subtitle!), findsOneWidget);
          expect(find.text('10:00 – 13:00'), findsNothing);
        } else if (day == 7) {
          expect(find.text('Apr 16, 2027 · 6:15 PM Phuket time'), findsOneWidget);
          expect(find.text('Return flight details pending'), findsNothing);
        }
      }
    });

    test('legacy grouped booking keeps readable return copy and a pending fallback', () {
      final constraints = {
        'kind': 'phuket_planner_request_v1',
        'bookingKind': 'thailand_combo',
        'itinerary': {
          'tripMode': {
            'days': [
              for (var day = 1; day <= 7; day++)
                {
                  'dayNumber': day,
                  'city': day < 4 ? 'bangkok' : 'phuket',
                },
            ],
          },
          'schedule': [
            {
              'dayNumber': 7,
              'label': 'Fly HKT → CAI (open-jaw return)',
              'areaSlug': 'phuket',
              'startLocal': '18:00',
              'endLocal': '00:00',
            },
          ],
        },
      };
      final days = phuketBookingTripModeDays(
        constraints,
        services: [
          DemoBookingService(
            id: _flightId,
            kind: 'flights',
            activitySlug: null,
            status: 'confirmed',
            details: const {
              'flightNumber': 'MS960',
              'departureAirport': 'CAI',
              'arrivalAirport': 'BKK',
              'departureAt': '2027-03-16T08:00:00+02:00',
            },
            attentionNote: null,
            document: _noDoc,
            confirmedAt: '2027-03-01T00:00:00.000Z',
          ),
        ],
      );
      expect(days.last.stops.map((stop) => stop.name), [
        'Fly HKT → CAI (open-jaw return)',
        'Return flight details pending',
      ]);
    });

    test('Trip Brief and Up next agree on the next confirmed flagship departure', () {
      final booking = _booking(
        status: 'confirmed',
        bookingKind: 'thailand_combo',
        services: [
          DemoBookingService(
            id: _flightId,
            kind: 'flights',
            activitySlug: null,
            serviceKey: 'combo-flight-outbound',
            status: 'confirmed',
            details: const {
              'airline': 'Mock Air',
              'flightNumber': 'MS960',
              'departureAirport': 'CAI',
              'arrivalAirport': 'BKK',
              'departureAt': '2027-04-10T08:00:00+02:00',
              'arrivalAt': '2027-04-10T20:30:00+07:00',
              'bookingReference': 'QA-CAI-BKK',
            },
            attentionNote: null,
            document: _noDoc,
            confirmedAt: '2027-04-01T00:00:00.000Z',
          ),
          DemoBookingService(
            id: '88888888-8888-4888-8888-888888888881',
            kind: 'domestic_flights',
            activitySlug: null,
            serviceKey: 'combo-flight-domestic',
            status: 'confirmed',
            details: const {
              'airline': 'Mock Air',
              'flightNumber': 'PG271',
              'departureAirport': 'BKK',
              'arrivalAirport': 'HKT',
              'departureAt': '2027-04-13T09:15:00+07:00',
              'arrivalAt': '2027-04-13T10:40:00+07:00',
              'bookingReference': 'QA-BKK-HKT',
            },
            attentionNote: null,
            document: _noDoc,
            confirmedAt: '2027-04-01T00:00:00.000Z',
          ),
          DemoBookingService(
            id: '88888888-8888-4888-8888-888888888882',
            kind: 'flights',
            activitySlug: null,
            serviceKey: 'combo-flight-return',
            status: 'confirmed',
            details: const {
              'airline': 'Mock Air',
              'flightNumber': 'MS961',
              'departureAirport': 'HKT',
              'arrivalAirport': 'CAI',
              'departureAt': '2027-04-16T18:15:00+07:00',
              'arrivalAt': '2027-04-17T01:45:00+02:00',
              'bookingReference': 'QA-HKT-CAI',
            },
            attentionNote: null,
            document: _noDoc,
            confirmedAt: '2027-04-01T00:00:00.000Z',
          ),
        ],
      );
      final brief = buildTripBrief(booking, now: DateTime.utc(2027, 4, 1));
      expect(
        brief.services[0].detailLines,
        containsAll([
          'Departs: Apr 10, 2027 · 8:00 AM Cairo time',
          'Arrives: Apr 10, 2027 · 8:30 PM Thailand time',
        ]),
      );
      expect(
        brief.services[1].detailLines,
        containsAll([
          'Departs: Apr 13, 2027 · 9:15 AM Thailand time',
          'Arrives: Apr 13, 2027 · 10:40 AM Thailand time',
        ]),
      );
      expect(
        brief.services[2].detailLines,
        containsAll([
          'Departs: Apr 16, 2027 · 6:15 PM Thailand time',
          'Arrives: Apr 17, 2027 · 1:45 AM Cairo time',
        ]),
      );
      expect(brief.nextUpcoming?.whenLabel, 'Apr 10, 2027 · 8:00 AM Cairo time');
    });
  });
}
