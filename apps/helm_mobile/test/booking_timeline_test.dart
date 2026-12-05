import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/config/support_config.dart';
import 'package:helm_mobile/tabs/booking_timeline.dart';

DemoTripBooking _booking({
  required String status,
  List<DemoBookingService>? services,
  String? bookingKind,
  String? paymentStatus,
  int? totalMinor,
  int? amountPaidMinor,
  int? balanceMinor,
}) {
  return DemoTripBooking(
    id: '11111111-1111-4111-8111-111111111111',
    draftId: '44444444-4444-4444-8444-444444444444',
    title: 'Ubud trip',
    status: status,
    services: services ??
        [
          DemoBookingService(
            id: '22222222-2222-4222-8222-222222222222',
            kind: 'stay',
            activitySlug: null,
            status: status == 'confirmed' ? 'confirmed' : 'pending',
            details: const {},
            attentionNote: null,
            document: const DemoBookingServiceDocument(
              available: false,
              fileName: null,
              contentType: null,
            ),
            confirmedAt: null,
          ),
        ],
    quote: const TripDraftQuote(
      id: '33333333-3333-4333-8333-333333333333',
      draftId: '44444444-4444-4444-8444-444444444444',
      currency: 'EGP',
      source: 'demo',
      rateVersion: 'ubud-demo-v2',
      travelerCount: 1,
      nights: 3,
      flightTotalEgp: 1000,
      lodgingTotalEgp: 2000,
      activitiesTotalEgp: 0,
      transferTotalEgp: 1500,
      totalEgp: 4500,
      createdAt: '2026-11-28T00:00:00.000Z',
      expiresAt: '2026-11-28T01:00:00.000Z',
    ),
    constraints: const {},
    createdAt: '2026-11-28T00:00:00.000Z',
    bookingKind: bookingKind,
    paymentStatus: paymentStatus,
    totalMinor: totalMinor,
    amountPaidMinor: amountPaidMinor,
    balanceMinor: balanceMinor,
  );
}

void main() {
  test('timeline marks payment received and booking in progress before trip ready', () {
    final steps = bookingTimelineSteps(_booking(status: 'pending_confirmation'));
    expect(steps.map((s) => s.step).toList(), [
      BookingTimelineStep.paymentReceived,
      BookingTimelineStep.bookingInProgress,
      BookingTimelineStep.tripReady,
    ]);
    expect(steps[0].complete, isTrue);
    expect(steps[1].current, isTrue);
    expect(steps[2].complete, isFalse);
    expect(bookingPhaseLabel(_booking(status: 'pending_confirmation')), 'Booking in progress');
  });

  test('timeline reaches trip ready when booking is confirmed', () {
    final steps = bookingTimelineSteps(_booking(status: 'confirmed'));
    expect(steps.every((s) => s.complete), isTrue);
    expect(steps[2].current, isTrue);
    expect(bookingPhaseLabel(_booking(status: 'confirmed')), 'Trip ready');
  });

  test('phase label surfaces needs attention while booking stays in progress', () {
    final booking = _booking(
      status: 'pending_confirmation',
      services: [
        DemoBookingService(
          id: '22222222-2222-4222-8222-222222222222',
          kind: 'transfers',
          activitySlug: null,
          status: 'needs_attention',
          details: const {},
          attentionNote: 'Confirm pickup time',
          document: const DemoBookingServiceDocument(
            available: false,
            fileName: null,
            contentType: null,
          ),
          confirmedAt: null,
        ),
      ],
    );
    expect(bookingPhaseLabel(booking), 'Booking in progress · Needs attention');
  });

  testWidgets('renders timeline steps for a paid booking', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: BookingTimeline(
            booking: _booking(status: 'pending_confirmation'),
          ),
        ),
      ),
    );
    expect(find.byKey(const Key('trips-booking-timeline')), findsOneWidget);
    expect(find.text('Payment received'), findsOneWidget);
    expect(find.text('Booking in progress'), findsOneWidget);
    expect(find.text('Trip ready'), findsOneWidget);
  });

  test('support channel is unset without dart-define', () {
    expect(SupportConfig.isConfigured, isFalse);
    expect(
      SupportConfig.supportUriForBooking('11111111-1111-4111-8111-111111111111'),
      isNull,
    );
  });

  test('Phuket deposit booking awaits Operations until confirmed', () {
    final booking = _booking(
      status: 'pending_confirmation',
      bookingKind: 'phuket_planner',
      paymentStatus: 'deposit_paid',
      totalMinor: 10000,
      amountPaidMinor: 5000,
      balanceMinor: 5000,
    );
    expect(
      bookingPhaseLabel(booking),
      'Deposit received — Operations is confirming your services (0 of 1)',
    );
    final steps = bookingTimelineSteps(booking);
    expect(steps[0].complete, isTrue);
    expect(steps[1].complete, isFalse);
    expect(steps[1].current, isTrue);
  });

  test('confirmed deposit booking shows balance due then paid in full', () {
    final due = _booking(
      status: 'confirmed',
      bookingKind: 'phuket_planner',
      paymentStatus: 'deposit_paid',
      totalMinor: 10000,
      amountPaidMinor: 5000,
      balanceMinor: 5000,
    );
    expect(bookingPhaseLabel(due), 'Confirmed · Balance due');
    final paid = _booking(
      status: 'confirmed',
      bookingKind: 'phuket_planner',
      paymentStatus: 'paid_in_full',
      totalMinor: 10000,
      amountPaidMinor: 10000,
      balanceMinor: 5000,
    );
    expect(bookingPhaseLabel(paid), 'Paid in full');
  });
}
