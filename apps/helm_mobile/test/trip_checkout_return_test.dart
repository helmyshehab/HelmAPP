import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/build/trip_gen/trip_demo_checkout_screen.dart';
import 'package:helm_mobile/build/trip_gen/trip_planner.dart';
import 'package:helm_mobile/theme/helm_colors.dart';
import 'package:helm_mobile/theme/helm_motion.dart';
import 'package:helm_mobile/theme/helm_theme.dart';

Future<void> _pumpThroughPaymentSuccess(WidgetTester tester) async {
  // Allow createBooking microtask → stamp mount → stamp settle → success.
  await tester.pump();
  await tester.pump();
  if (find.byKey(const Key('trip-checkout-payment-stamp')).evaluate().isNotEmpty) {
    await tester.pump(HelmMotion.stampImpact);
    await tester.pump(const Duration(milliseconds: 50));
  }
}

const _quote = {
  'id': '55555555-5555-4555-8555-555555555555',
  'draftId': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'currency': 'EGP',
  'source': 'demo',
  'rateVersion': 'ubud-demo-v2',
  'travelerCount': 1,
  'nights': 2,
  'flightTotalEgp': 1000,
  'lodgingTotalEgp': 2000,
  'activitiesTotalEgp': 0,
  'transferTotalEgp': 0,
  'totalEgp': 3000,
  'createdAt': '2026-11-28T00:00:00.000Z',
  'expiresAt': '2026-11-28T01:00:00.000Z',
};

DemoTripBooking _booking() => DemoTripBooking.fromJson({
      'id': 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'draftId': _quote['draftId'],
      'title': 'Ubud trip',
      'status': 'pending_confirmation',
      'services': <Map<String, dynamic>>[],
      'quote': _quote,
      'constraints': <String, dynamic>{},
      'createdAt': '2026-11-28T00:00:00.000Z',
    });

Future<void> _openCheckout(
  WidgetTester tester, {
  required Future<DemoTripBooking?> Function() createBooking,
  required List<DemoTripBooking> opened,
}) async {
  await tester.pumpWidget(MaterialApp(
    home: Scaffold(
      body: Builder(
        builder: (context) => TextButton(
          onPressed: () {
            Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (routeContext) => TripDemoCheckoutScreen(
                  tripLabel: 'Ubud trip',
                  quote: TripDraftQuote.fromJson(_quote),
                  destinationName: 'Ubud',
                  days: const <TripPreviewDay>[],
                  createBooking: createBooking,
                  onExitToExplore: () {
                    Navigator.of(routeContext).popUntil(
                      (route) => route.isFirst,
                    );
                  },
                  onViewBookingInTrips: opened.add,
                ),
              ),
            );
          },
          child: const Text('Open checkout'),
        ),
      ),
    ),
  ));
  await tester.tap(find.text('Open checkout'));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('abandoned checkout returns without opening Trips',
      (tester) async {
    final opened = <DemoTripBooking>[];
    await _openCheckout(
      tester,
      createBooking: () async => _booking(),
      opened: opened,
    );

    await tester.tap(find.byKey(const Key('trip-checkout-back-to-explore')));
    await tester.pumpAndSettle();

    expect(opened, isEmpty);
    expect(find.text('Open checkout'), findsOneWidget);
    expect(find.text('Payment complete'), findsNothing);
  });

  testWidgets('failed payment stays out of Trips and can return',
      (tester) async {
    final opened = <DemoTripBooking>[];
    await _openCheckout(
      tester,
      createBooking: () async => null,
      opened: opened,
    );

    await tester.tap(find.text('Simulate payment'));
    await _pumpThroughPaymentSuccess(tester);

    expect(find.byKey(const Key('trip-checkout-quote-error')), findsOneWidget);
    expect(find.text('Your journey awaits.'), findsNothing);
    expect(opened, isEmpty);

    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(find.text('Open checkout'), findsOneWidget);
    expect(opened, isEmpty);
  });

  testWidgets('post-payment return actions open the paid booking',
      (tester) async {
    final opened = <DemoTripBooking>[];
    await _openCheckout(
      tester,
      createBooking: () async => _booking(),
      opened: opened,
    );

    await tester.tap(find.text('Simulate payment'));
    await _pumpThroughPaymentSuccess(tester);
    expect(find.text('Your journey awaits.'), findsOneWidget);
    expect(find.text('Open Trip Mode'), findsNothing);
    expect(find.text('Back to Trips'), findsNothing);
    expect(opened, isEmpty);

    await tester.scrollUntilVisible(
      find.byKey(const Key('trip-checkout-view-in-trips')),
      100,
    );
    await tester.tap(find.byKey(const Key('trip-checkout-view-in-trips')));
    await tester.pump();
    expect(opened, hasLength(1));

    opened.clear();
    await tester.pageBack();
    await tester.pump();
    expect(opened, hasLength(1));
  });

  testWidgets('success summary uses the booking in light and dark',
      (tester) async {
    Future<void> expectSummary(ThemeData theme, Color markColor) async {
      await tester.pumpWidget(MaterialApp(
        theme: theme,
        home: TripDemoCheckoutScreen(
          tripLabel: 'Ubud trip · 2 nights',
          quote: TripDraftQuote.fromJson(_quote),
          destinationName: 'Ubud',
          days: const <TripPreviewDay>[],
          createBooking: () async => _booking(),
        ),
      ));
      await tester.tap(find.text('Simulate payment'));
      await _pumpThroughPaymentSuccess(tester);
      expect(find.text('Your journey awaits.'), findsOneWidget);
      expect(find.text('Ubud'), findsOneWidget);
      expect(find.text('2 nights · 1 traveler'), findsOneWidget);
      expect(find.text('3000 EGP'), findsOneWidget);
      expect(find.text('Payment received'), findsOneWidget);
      expect(find.text('Awaiting booking confirmation'), findsOneWidget);
      expect(find.text('Open Trip Mode'), findsNothing);
      expect(
        find.text(
          'Follow your journey and manage your bookings from Trips.',
        ),
        findsOneWidget,
      );
      expect(find.byKey(const Key('trip-payment-demo-disclosure')),
          findsOneWidget);
      final mark = tester.widget<Container>(
        find.byKey(const Key('trip-payment-success-mark')),
      );
      expect(
        (mark.decoration as BoxDecoration).color,
        markColor,
      );
    }

    await expectSummary(
      HelmTheme.light(),
      HelmSuccessColors.lightSuccessContainer,
    );
    await tester.pumpWidget(const SizedBox.shrink());
    await expectSummary(
      HelmTheme.dark(),
      HelmSuccessColors.darkSuccessContainer,
    );
  });
}
