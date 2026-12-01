import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/tabs/trip_brief.dart';
import 'package:helm_mobile/tabs/trip_mode_companion_card.dart';
import 'package:helm_mobile/theme/helm_theme.dart';

void main() {
  Future<void> pumpCard(
    WidgetTester tester, {
    required TripBriefTripModeState state,
    bool reduceMotion = false,
    VoidCallback? onOpen,
  }) async {
    await tester.pumpWidget(
      MediaQuery(
        data: MediaQueryData(
          disableAnimations: reduceMotion,
          size: const Size(390, 844),
        ),
        child: MaterialApp(
          theme: HelmTheme.light(),
          home: Scaffold(
            body: Padding(
              padding: const EdgeInsets.all(20),
              child: TripModeCompanionCard(
                state: state,
                onOpenTripMode: onOpen,
              ),
            ),
          ),
        ),
      ),
    );
    await tester.pump();
  }

  testWidgets('locked fixture shows padlock footer and no CTA', (tester) async {
    await pumpCard(tester, state: TripBriefTripModeState.preparing);
    expect(find.text('YOUR TRAVEL COMPANION'), findsOneWidget);
    expect(find.text('The adventure is getting closer.'), findsOneWidget);
    expect(
      find.textContaining('Trip Mode will be ready once your bookings'),
      findsOneWidget,
    );
    expect(find.text('Unlocks after booking confirmation'), findsOneWidget);
    expect(find.byIcon(Icons.lock_outline), findsWidgets);
    expect(find.byIcon(Icons.lock_open_outlined), findsNothing);
    expect(find.byKey(const Key('trips-open-trip-mode')), findsNothing);
    expect(find.text('Open Trip Mode'), findsNothing);
  });

  testWidgets('unlocked fixture shows open padlock and Open Trip Mode CTA',
      (tester) async {
    var opened = false;
    await pumpCard(
      tester,
      state: TripBriefTripModeState.open,
      onOpen: () => opened = true,
    );
    expect(find.text('Your world awaits.'), findsOneWidget);
    expect(find.text('Open Trip Mode'), findsOneWidget);
    expect(find.byIcon(Icons.lock_open_outlined), findsOneWidget);
    expect(find.text('Unlocks after booking confirmation'), findsNothing);
    await tester.tap(find.byKey(const Key('trips-open-trip-mode')));
    await tester.pump();
    expect(opened, isTrue);
  });

  testWidgets('eligibility change unlocks with reduced-motion jump',
      (tester) async {
    await pumpCard(
      tester,
      state: TripBriefTripModeState.preparing,
      reduceMotion: true,
    );
    expect(find.text('Unlocks after booking confirmation'), findsOneWidget);

    await pumpCard(
      tester,
      state: TripBriefTripModeState.open,
      reduceMotion: true,
    );
    await tester.pump();
    expect(find.text('Your world awaits.'), findsOneWidget);
    expect(find.byKey(const Key('trips-open-trip-mode')), findsOneWidget);
    expect(find.text('Unlocks after booking confirmation'), findsNothing);
  });

  testWidgets('eligibility change unlocks with motion when allowed',
      (tester) async {
    await pumpCard(tester, state: TripBriefTripModeState.preparing);
    expect(find.text('The adventure is getting closer.'), findsOneWidget);

    await pumpCard(tester, state: TripBriefTripModeState.open);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 220));
    expect(find.text('Your world awaits.'), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 250));
    expect(find.byKey(const Key('trips-open-trip-mode')), findsOneWidget);
  });
}
