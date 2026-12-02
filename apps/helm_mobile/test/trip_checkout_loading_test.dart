import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/build/trip_gen/trip_demo_checkout_screen.dart';
import 'package:helm_mobile/build/trip_gen/trip_demo_pricing.dart';
import 'package:helm_mobile/theme/helm_motion.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:helm_mobile/widgets/helm_loading_experience.dart';

TripDraftQuote _quote() => TripDraftQuote(
      id: 'quote-1',
      draftId: 'draft-1',
      currency: 'EGP',
      source: 'demo',
      rateVersion: 'ubud-demo-v2',
      totalEgp: 10000,
      flightTotalEgp: 4000,
      lodgingTotalEgp: 4000,
      activitiesTotalEgp: 1500,
      transferTotalEgp: 500,
      nights: 3,
      travelerCount: 2,
      createdAt: '2026-12-02T00:00:00.000Z',
      expiresAt: '2026-12-02T01:00:00.000Z',
      lodgingLineItems: const [],
    );

DemoTripBooking _booking() => DemoTripBooking(
      id: 'booking-1',
      draftId: 'draft-1',
      title: 'Ubud trip',
      status: 'preparing',
      services: const [],
      quote: _quote(),
      constraints: const {},
      createdAt: DateTime.now().toUtc().toIso8601String(),
    );

void main() {
  testWidgets('duplicate simulate payment taps stay single-flight',
      (tester) async {
    var createCalls = 0;
    final completer = Completer<DemoTripBooking?>();
    await tester.pumpWidget(
      MaterialApp(
        theme: HelmTheme.light(),
        home: TripDemoCheckoutScreen(
          tripLabel: 'Ubud trip',
          quote: _quote(),
          destinationName: 'Ubud, Bali',
          days: const [],
          createBooking: () {
            createCalls++;
            return completer.future;
          },
        ),
      ),
    );

    await tester.tap(find.text('Simulate payment'));
    await tester.pump();
    await tester.tap(find.text('Processing…'));
    await tester.pump();
    expect(createCalls, 1);

    completer.complete(_booking());
    await tester.pump();
    await tester.pump(HelmMotion.stampImpact + const Duration(milliseconds: 50));
    expect(find.byKey(const Key('trip-payment-success')), findsOneWidget);
  });

  testWidgets('payment timeout reconciles before allowing retry',
      (tester) async {
    var createCalls = 0;
    var reconcileCalls = 0;
    final reconcileGate = Completer<void>();
    await tester.pumpWidget(
      MaterialApp(
        theme: HelmTheme.light(),
        home: TripDemoCheckoutScreen(
          tripLabel: 'Ubud trip',
          quote: _quote(),
          destinationName: 'Ubud, Bali',
          days: const [],
          paymentTimeout: const Duration(milliseconds: 20),
          createBooking: () async {
            createCalls++;
            await Future<void>.delayed(const Duration(milliseconds: 80));
            return null;
          },
          reconcileBooking: () async {
            reconcileCalls++;
            if (reconcileCalls == 1) {
              await reconcileGate.future;
              return null;
            }
            return _booking();
          },
        ),
      ),
    );

    await tester.tap(find.text('Simulate payment'));
    await tester.pump();
    // Soft timeout fires; first reconcile waits on the gate.
    await tester.pump(const Duration(milliseconds: 30));
    expect(createCalls, 1);
    expect(reconcileCalls, 1);
    expect(find.text('Processing…'), findsOneWidget);
    expect(
      tester
          .widget<FilledButton>(
            find.widgetWithText(FilledButton, 'Processing…'),
          )
          .onPressed,
      isNull,
    );

    reconcileGate.complete();
    await tester.pump();
    await tester.pump(HelmMotion.stampImpact + const Duration(milliseconds: 80));
    expect(createCalls, 1);
    expect(reconcileCalls, greaterThanOrEqualTo(2));
    expect(find.byKey(const Key('trip-payment-success')), findsOneWidget);
  });

  testWidgets('immersive flight appears after 400ms pending payment',
      (tester) async {
    final completer = Completer<DemoTripBooking?>();
    await tester.pumpWidget(
      MaterialApp(
        theme: HelmTheme.light(),
        home: TripDemoCheckoutScreen(
          tripLabel: 'Ubud trip',
          quote: _quote(),
          destinationName: 'Ubud, Bali',
          days: const [],
          createBooking: () => completer.future,
        ),
      ),
    );

    await tester.tap(find.text('Simulate payment'));
    await tester.pump();
    expect(find.byKey(const Key('trip-checkout-payment-flight')), findsNothing);

    await tester.pump(HelmMotion.immersiveRevealDelay);
    expect(find.byKey(const Key('trip-checkout-payment-flight')), findsOneWidget);
    expect(find.byKey(HelmLoadingExperience.flightKey), findsOneWidget);

    completer.complete(_booking());
    await tester.pump();
    expect(find.byKey(const Key('trip-checkout-payment-stamp')), findsOneWidget);
    await tester.pump(HelmMotion.stampImpact + const Duration(milliseconds: 50));
    expect(find.byKey(const Key('trip-payment-success')), findsOneWidget);
  });
}
