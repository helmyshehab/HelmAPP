import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_demo_pricing.dart';
import 'package:helm_mobile/build/trip_gen/trip_planner.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_screen.dart';
import 'package:helm_mobile/theme/helm_colors.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:helm_mobile/theme/helm_tokens.dart';
import 'package:helm_mobile/theme/helm_wordmark.dart';
import 'package:http/testing.dart';

import 'published_ubud_fixture.dart';

void main() {
  testWidgets('preview foundation fits phone widths, themes, and RTL',
      (tester) async {
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await _loadPreviewFonts();
    const widths = <double>[320, 390, 430];
    final cases = <({double width, bool dark, TextDirection direction})>[
      for (final width in widths)
        for (final dark in const [false, true])
          for (final direction in const [
            TextDirection.ltr,
            TextDirection.rtl,
          ])
            (width: width, dark: dark, direction: direction),
    ];

    for (final item in cases) {
      await _pump(
        tester,
        width: item.width,
        dark: item.dark,
        direction: item.direction,
      );
      final view = Size(item.width, 800);
      final scheme = item.dark ? HelmTheme.darkScheme : HelmTheme.lightScheme;

      final wordmark = tester.getRect(find.byKey(HelmWordmark.arabicKey));
      final save = tester.getRect(find.byKey(const Key('trip-preview-save')));
      expect(wordmark.top, greaterThanOrEqualTo(0), reason: '$item');
      expect(wordmark.bottom, lessThanOrEqualTo(save.bottom + 16),
          reason: '$item');
      expect(wordmark.overlaps(save), isFalse, reason: '$item');
      expect(tester.getRect(find.byKey(HelmWordmark.englishKey)).overlaps(save),
          isFalse,
          reason: '$item');
      expect(find.byTooltip('Save trip'), findsOneWidget, reason: '$item');
      expect(save.left, greaterThanOrEqualTo(0), reason: '$item');
      expect(save.right, lessThanOrEqualTo(view.width + 0.1), reason: '$item');
      expect(save.top, greaterThanOrEqualTo(0), reason: '$item');
      expect(save.bottom, lessThanOrEqualTo(view.height), reason: '$item');
      expect(save.width, greaterThanOrEqualTo(48), reason: '$item');
      expect(save.height, greaterThanOrEqualTo(48), reason: '$item');
      for (final key in [HelmWordmark.englishKey, HelmWordmark.arabicKey]) {
        final mark = tester.getRect(find.byKey(key));
        expect(mark.left, greaterThanOrEqualTo(0), reason: '$item');
        expect(mark.right, lessThanOrEqualTo(view.width + 0.1), reason: '$item');
        expect(mark.top, greaterThanOrEqualTo(0), reason: '$item');
        expect(mark.bottom, lessThanOrEqualTo(view.height), reason: '$item');
      }
      final editPace =
          tester.getRect(find.byKey(const Key('trip-preview-edit-pace')));
      expect(editPace.width, greaterThanOrEqualTo(48), reason: '$item');
      expect(editPace.height, greaterThanOrEqualTo(48), reason: '$item');
      expect(editPace.left, greaterThanOrEqualTo(0), reason: '$item');
      expect(editPace.right, lessThanOrEqualTo(view.width + 0.1),
          reason: '$item');
      expect(find.byTooltip('Edit pace'), findsOneWidget, reason: '$item');

      final destination =
          tester.getRect(find.byKey(const Key('trip-preview-destination')));
      expect(destination.left, greaterThan(HelmSpacing.screen), reason: '$item');
      expect(destination.right, lessThan(view.width - HelmSpacing.screen),
          reason: '$item');

      expect(find.byKey(const Key('trip-preview-sticky-footer')), findsOneWidget,
          reason: '$item');
      expect(find.byKey(const Key('trip-preview-estimate')), findsOneWidget,
          reason: '$item');
      expect(find.byKey(const Key('trip-preview-estimate-difference')),
          findsOneWidget,
          reason: '$item');
      expect(find.byKey(const Key('trip-preview-estimate-total')), findsOneWidget,
          reason: '$item');
      expect(find.byKey(const Key('trip-preview-estimate-meter')), findsNothing,
          reason: '$item');
      expect(find.widgetWithText(TextButton, 'Trip Mode'), findsOneWidget,
          reason: '$item');
      await _expandBudget(tester);
      expect(find.byKey(const Key('trip-preview-estimate-meter')),
          findsOneWidget,
          reason: '$item');
      expect(find.byKey(const Key('trip-preview-estimate-covered-total')),
          findsOneWidget,
          reason: '$item');
      expect(find.byKey(const Key('trip-preview-estimate-vs-budget')),
          findsOneWidget,
          reason: '$item');
      expect(find.byKey(const Key('trip-preview-edit-budget')), findsOneWidget,
          reason: '$item');
      // Checkout stays on the main surface while the sheet is open.
      expect(find.byKey(const Key('trip-demo-checkout')), findsOneWidget,
          reason: '$item');
      final targetFact = tester.getRect(find.text('Target budget'));
      final coveredFact = tester.getRect(
        find.byKey(const Key('trip-preview-estimate-covered-total')),
      );
      expect(targetFact.overlaps(coveredFact), isFalse, reason: '$item');
      await _collapseBudget(tester);

      final underline = tester.widget<DecoratedBox>(
        find
            .ancestor(
              of: find.widgetWithText(TextButton, 'Itinerary'),
              matching: find.byType(DecoratedBox),
            )
            .first,
      );
      final border = underline.decoration is BoxDecoration
          ? (underline.decoration as BoxDecoration).border
          : null;
      expect(border, isA<Border>(), reason: '$item');
      final side = (border! as Border).bottom;
      expect(side.width, 2, reason: '$item');
      expect(side.color, scheme.primary, reason: '$item');

      final total =
          tester.getRect(find.byKey(const Key('trip-preview-estimate-total')));
      final checkout = tester.getRect(find.byKey(const Key('trip-demo-checkout')));
      expect(checkout.left, greaterThanOrEqualTo(0), reason: '$item');
      expect(checkout.right, lessThanOrEqualTo(view.width + 0.1),
          reason: '$item');
      expect(checkout.top, greaterThanOrEqualTo(0), reason: '$item');
      expect(checkout.bottom, lessThanOrEqualTo(view.height + 0.1),
          reason: '$item');
      expect(checkout.height, greaterThanOrEqualTo(48), reason: '$item');
      final disclaimer = tester.getRect(
        find.text('Demo estimate · Not a confirmed rate'),
      );
      for (final rect in [total, disclaimer, checkout]) {
        expect(rect.left, greaterThanOrEqualTo(0), reason: '$item');
        expect(rect.right, lessThanOrEqualTo(view.width + 0.1), reason: '$item');
        expect(rect.top, greaterThanOrEqualTo(0), reason: '$item');
        expect(rect.bottom, lessThanOrEqualTo(view.height + 0.1),
            reason: '$item');
      }
      // Pricing summary sits above tabs; checkout is in the sticky footer.
      expect(total.bottom, lessThan(checkout.top), reason: '$item');
      expect(total.overlaps(checkout), isFalse, reason: '$item');

      expect(find.byKey(const Key('trip-preview-day-1')), findsOneWidget,
          reason: '$item');
      expect(find.text('Getting there'), findsNothing, reason: '$item');
      expect(find.text('Somewhere to unwind'), findsNothing, reason: '$item');
      expect(find.byKey(const Key('trip-flight-economy-example')), findsNothing,
          reason: '$item');
      expect(
        find.byKey(
          const Key('trip-flight-economy-example'),
          skipOffstage: false,
        ),
        findsOneWidget,
        reason: '$item',
      );
      expect(
        find.byKey(const Key('trip-preview-destination-media')),
        findsOneWidget,
        reason: '$item',
      );

      await _selectTab(tester, 'Flights');
      expect(find.text('Getting there'), findsOneWidget, reason: '$item');
      expect(find.byKey(const Key('trip-preview-day-1')), findsNothing,
          reason: '$item');
      expect(_tabUnderline(tester, 'Flights').color, scheme.primary,
          reason: '$item');

      await _selectTab(tester, 'Details');
      expect(find.text('The finer details'), findsOneWidget, reason: '$item');
      expect(find.text('Your travel preferences'), findsOneWidget,
          reason: '$item');
      expect(find.text("What's included"), findsOneWidget, reason: '$item');
      expect(find.text('Not included'), findsOneWidget, reason: '$item');
      expect(find.text('Edit answers'), findsOneWidget, reason: '$item');
      expect(find.text('Back to Explore'), findsOneWidget, reason: '$item');
      expect(find.text("The journey doesn't end here."), findsNothing,
          reason: '$item');
      expect(find.text('Getting there'), findsNothing, reason: '$item');
      expect(_tabUnderline(tester, 'Details').color, scheme.primary,
          reason: '$item');

      await _selectTab(tester, 'Trip Mode');
      expect(find.text("The journey doesn't end here."), findsOneWidget,
          reason: '$item');
      expect(find.text('BEYOND THE PLANNING'), findsOneWidget, reason: '$item');
      expect(find.byKey(const Key('trip-preview-open-trip-mode')),
          findsOneWidget,
          reason: '$item');
      expect(_tabUnderline(tester, 'Trip Mode').color, scheme.primary,
          reason: '$item');

      await _selectTab(tester, 'Itinerary');
      expect(find.byKey(const Key('trip-preview-day-1')), findsOneWidget,
          reason: '$item');
      expect(find.textContaining('Your days in'), findsOneWidget,
          reason: '$item');
      expect(_tabUnderline(tester, 'Itinerary').color, scheme.primary,
          reason: '$item');
    }
  });

  testWidgets(
      'day tiles expand independently, keep state across tabs, and date only for exact trips',
      (tester) async {
    await _loadPreviewFonts();
    await _pump(
      tester,
      width: 390,
      dark: false,
      direction: TextDirection.ltr,
    );

    expect(find.byKey(const Key('trip-preview-day-number-1')), findsOneWidget);
    expect(find.text('DAY'), findsWidgets);
    expect(find.byKey(const Key('trip-preview-day-1-food')), findsOneWidget);
    expect(find.byKey(const Key('trip-preview-day-2-food')), findsNothing);
    expect(find.byKey(const Key('trip-preview-day-date-1')), findsNothing);

    final day2Toggle = find.byKey(const Key('trip-preview-day-toggle-2'));
    await tester.ensureVisible(day2Toggle);
    await tester.pumpAndSettle();
    await tester.tap(day2Toggle);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('trip-preview-day-2-food')), findsOneWidget);

    await _selectTab(tester, 'Flights');
    await _selectTab(tester, 'Itinerary');
    expect(find.byKey(const Key('trip-preview-day-1-food')), findsOneWidget);
    expect(find.byKey(const Key('trip-preview-day-2-food')), findsOneWidget);

    final day1Toggle = find.byKey(const Key('trip-preview-day-toggle-1'));
    await tester.ensureVisible(day1Toggle);
    await tester.pumpAndSettle();
    await tester.tap(day1Toggle);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('trip-preview-day-1-food')), findsNothing);
    expect(find.byKey(const Key('trip-preview-day-2-food')), findsOneWidget);

    final api = HelmApiClient(
      baseUrl: 'https://api.test',
      httpClient: MockClient((request) async => publishedUbudFixture()),
    );
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    addTearDown(auth.dispose);
    final start = DateTime(2026, 6, 15);
    await tester.pumpWidget(
      MaterialApp(
        theme: HelmTheme.light(),
        home: TripPreviewScreen(
          plan: planDemoTrip(TripAnswers(
            budgetEgp: 85000,
            travelerCount: 2,
            nights: 2,
            dateMode: TripDateMode.exactDates,
            exactStartDate: start,
            exactEndDate: start.add(const Duration(days: 2)),
            interests: {
              TripInterest.culture,
              TripInterest.adventure,
              TripInterest.food,
            },
          )),
          auth: auth,
          apiClient: api,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('trip-preview-day-date-1')), findsOneWidget);
    expect(
      tester
          .widget<Text>(find.byKey(const Key('trip-preview-day-date-1')))
          .data,
      isNotEmpty,
    );

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pumpAndSettle();
    await tester.pumpWidget(
      MaterialApp(
        theme: HelmTheme.light(),
        home: TripPreviewScreen(
          key: const Key('preview-nights-only'),
          plan: planDemoTrip(TripAnswers(
            budgetEgp: 85000,
            travelerCount: 2,
            nights: 2,
            dateMode: TripDateMode.nightsOnly,
            interests: {TripInterest.culture},
          )),
          auth: auth,
          apiClient: api,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('trip-preview-day-date-1')), findsNothing);

    await tester.pumpWidget(
      MaterialApp(
        theme: HelmTheme.light(),
        home: TripPreviewScreen(
          key: const Key('preview-flexible'),
          plan: planDemoTrip(TripAnswers(
            budgetEgp: 85000,
            travelerCount: 2,
            nights: 2,
            dateMode: TripDateMode.flexibleRange,
            flexibleStartDate: start,
            flexibleEndDate: start.add(const Duration(days: 14)),
            interests: {TripInterest.culture},
          )),
          auth: auth,
          apiClient: api,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('trip-preview-day-date-1')), findsNothing);
  });

  testWidgets('panels keep their own scroll positions', (tester) async {
    await _loadPreviewFonts();
    await _pump(
      tester,
      width: 390,
      dark: false,
      direction: TextDirection.ltr,
    );
    final scrollable = _panelScrollable();
    final position = tester.state<ScrollableState>(scrollable).position;
    position.jumpTo(80);
    await tester.pumpAndSettle();
    final saved = position.pixels;
    await _selectTab(tester, 'Stays');
    expect(find.text('Somewhere to unwind'), findsOneWidget);
    expect(find.byKey(const Key('trip-preview-day-1')), findsNothing);
    await _selectTab(tester, 'Itinerary');
    final restored =
        tester.state<ScrollableState>(_panelScrollable()).position.pixels;
    expect(restored, closeTo(saved, 1));
  });

  testWidgets('short viewports collapse the shared header and keep chrome',
      (tester) async {
    await _loadPreviewFonts();
    const cases = <({double width, bool dark, TextDirection direction})>[
      (width: 320, dark: false, direction: TextDirection.ltr),
      (width: 320, dark: true, direction: TextDirection.rtl),
      (width: 390, dark: false, direction: TextDirection.rtl),
      (width: 430, dark: true, direction: TextDirection.ltr),
    ];
    for (final item in cases) {
      await _pump(
        tester,
        width: item.width,
        height: 560,
        dark: item.dark,
        direction: item.direction,
      );
      final view = Size(item.width, 560);
      final save = tester.getRect(find.byKey(const Key('trip-preview-save')));
      final footer = tester.getRect(find.byKey(const Key('trip-demo-checkout')));
      expect(save.top, greaterThanOrEqualTo(0), reason: '$item');
      expect(save.right, lessThanOrEqualTo(view.width + 0.1), reason: '$item');
      expect(footer.bottom, lessThanOrEqualTo(view.height + 0.1),
          reason: '$item');
      expect(footer.right, lessThanOrEqualTo(view.width + 0.1), reason: '$item');

      final position =
          tester.state<ScrollableState>(_panelScrollable()).position;
      final destination =
          tester.getRect(find.byKey(const Key('trip-preview-destination')));
      final tabs = tester.getRect(find.widgetWithText(TextButton, 'Itinerary'));
      final gap = destination.bottom - tabs.top + HelmSpacing.sm;
      if (gap > 0) {
        position.jumpTo(
          (position.pixels + gap).clamp(0, position.maxScrollExtent),
        );
        await tester.pumpAndSettle();
      }
      final collapsedDestination =
          tester.getRect(find.byKey(const Key('trip-preview-destination')));
      final pinnedTabs =
          tester.getRect(find.widgetWithText(TextButton, 'Itinerary'));
      final pinnedFooter =
          tester.getRect(find.byKey(const Key('trip-demo-checkout')));
      expect(collapsedDestination.bottom, lessThanOrEqualTo(pinnedTabs.top + 1),
          reason: '$item');
      expect(pinnedTabs.top, greaterThanOrEqualTo(save.bottom - 1),
          reason: '$item');
      expect(pinnedTabs.bottom, lessThanOrEqualTo(pinnedFooter.top),
          reason: '$item');
      expect(pinnedFooter.bottom, lessThanOrEqualTo(view.height + 0.1),
          reason: '$item');
    }
  });

  testWidgets('budget bar paints target and overrun at full height',
      (tester) async {
    await _loadPreviewFonts();
    for (final dark in const [false, true]) {
      await _pump(
        tester,
        width: 390,
        dark: dark,
        direction: TextDirection.ltr,
        budgetEgp: 7777,
      );
      await _expandBudget(tester);
      final scheme = dark ? HelmTheme.darkScheme : HelmTheme.lightScheme;
      final meter =
          tester.getRect(find.byKey(const Key('trip-preview-estimate-meter')));
      final within = tester.getRect(
        find.byKey(const Key('trip-preview-estimate-meter-within')),
      );
      final over = tester.getRect(
        find.byKey(const Key('trip-preview-estimate-meter-over')),
      );
      final covered = int.parse(
        tester
            .widget<Text>(
              find.byKey(const Key('trip-preview-estimate-covered-total')),
            )
            .data!
            .replaceAll(RegExp(r'[^0-9]'), ''),
      );
      final fractions = budgetMeterFractions(target: 7777, covered: covered);
      expect(within.height, 6, reason: 'dark: $dark');
      expect(over.height, 6, reason: 'dark: $dark');
      expect(within.width, closeTo(meter.width * fractions.within, 1),
          reason: 'dark: $dark');
      expect(over.width, closeTo(meter.width * fractions.over, 1),
          reason: 'dark: $dark');
      expect(
        tester
            .widget<ColoredBox>(
              find.descendant(
                of: find.byKey(const Key('trip-preview-estimate-meter-within')),
                matching: find.byType(ColoredBox),
              ),
            )
            .color,
        scheme.primary,
      );
      expect(
        tester
            .widget<ColoredBox>(
              find.descendant(
                of: find.byKey(const Key('trip-preview-estimate-meter-over')),
                matching: find.byType(ColoredBox),
              ),
            )
            .color,
        budgetOverrunColor(dark ? Brightness.dark : Brightness.light),
      );
      // Over-budget status on the forest summary uses champagne ink.
      expect(
        tester
            .widget<Text>(
              find.byKey(const Key('trip-preview-estimate-difference')),
            )
            .style
            ?.color,
        HelmColors.champagne,
      );
    }
  });

  test('budget meter keeps accurate under, over, and unavailable proportions',
      () {
    final under = budgetMeterFractions(target: 100000, covered: 40000);
    expect(under.within, 0.4);
    expect(under.over, 0);

    final over = budgetMeterFractions(target: 100000, covered: 150000);
    expect(over.within, closeTo(100000 / 150000, 0.000001));
    expect(over.over, closeTo(50000 / 150000, 0.000001));

    final matched = budgetMeterFractions(target: 80000, covered: 80000);
    expect(matched.within, 1);
    expect(matched.over, 0);

    final reviewed = budgetMeterFractions(target: 7777, covered: 23350);
    expect(reviewed.within, closeTo(7777 / 23350, 0.000001));
    expect(reviewed.over, closeTo((23350 - 7777) / 23350, 0.000001));
    expect(reviewed.within, closeTo(1 / 3, 0.001));
    expect(reviewed.over, closeTo(2 / 3, 0.001));

    final unavailable = budgetMeterFractions(target: 80000, covered: null);
    expect(unavailable.within, 0);
    expect(unavailable.over, 0);
    expect(budgetMeterFractions(target: 0, covered: 1000).within, 0);
  });

  test('incomplete known costs do not claim a confirmed budget result', () {
    final incomplete = TripDemoEstimate(
      flightTotalEgp: 1000,
      lodgingTotalEgp: 1000,
      activitiesTotalEgp: 1000,
      totalEgp: 3000,
      budgetEgp: 100000,
      coveredTotalEgp: 40000,
      unpricedCoveredCategories: {TripBudgetCategory.meals},
    );
    expect(budgetDifferenceLabel(incomplete), 'Known costs are incomplete');

    final overrun = TripDemoEstimate(
      flightTotalEgp: 1000,
      lodgingTotalEgp: 1000,
      activitiesTotalEgp: 1000,
      totalEgp: 25573,
      budgetEgp: 10000,
      coveredTotalEgp: 25573,
      unpricedCoveredCategories: {TripBudgetCategory.meals},
    );
    expect(budgetDifferenceLabel(overrun), '15,573 EGP above target');

    final confirmedUnder = TripDemoEstimate(
      flightTotalEgp: 1000,
      lodgingTotalEgp: 1000,
      activitiesTotalEgp: 1000,
      totalEgp: 40000,
      budgetEgp: 100000,
      coveredTotalEgp: 40000,
    );
    expect(budgetDifferenceLabel(confirmedUnder), '60,000 EGP under target');
  });
}

Future<void> _expandBudget(WidgetTester tester) async {
  if (find.byKey(const Key('trip-preview-estimate-meter')).evaluate().isEmpty) {
    await tester.tap(find.byKey(const Key('trip-preview-estimate-breakdown')));
    await tester.pumpAndSettle();
  }
}

Future<void> _collapseBudget(WidgetTester tester) async {
  if (find.byKey(const Key('trip-preview-estimate-meter')).evaluate().isEmpty) {
    return;
  }
  final close = find.byKey(const Key('trip-preview-budget-sheet-close'));
  if (close.evaluate().isEmpty) return;
  await tester.tap(close);
  await tester.pumpAndSettle();
}

BorderSide _tabUnderline(WidgetTester tester, String label) {
  final box = tester.widget<DecoratedBox>(
    find
        .ancestor(
          of: find.widgetWithText(TextButton, label),
          matching: find.byType(DecoratedBox),
        )
        .first,
  );
  return ((box.decoration as BoxDecoration).border! as Border).bottom;
}

Future<void> _selectTab(WidgetTester tester, String label) async {
  final tab = find.widgetWithText(TextButton, label);
  await tester.ensureVisible(tab);
  await tester.pumpAndSettle();
  await tester.tap(tab);
  await tester.pumpAndSettle();
}

Finder _panelScrollable() => find
    .descendant(
      of: find.byKey(const Key('trip-preview')),
      matching: find.byType(Scrollable),
    )
    .first;

Future<void> _loadPreviewFonts() async {
  Future<void> load(String family, List<String> assets) async {
    final loader = FontLoader(family);
    for (final asset in assets) {
      loader.addFont(rootBundle.load(asset));
    }
    await loader.load();
  }

  await load('Outfit', const [
    'fonts/Outfit-Regular.ttf',
    'fonts/Outfit-Medium.ttf',
  ]);
  await load('Fraunces', const [
    'fonts/Fraunces9pt-Regular.ttf',
    'fonts/Fraunces9pt-SemiBold.ttf',
  ]);
}

Future<void> _pump(
  WidgetTester tester, {
  required double width,
  required bool dark,
  required TextDirection direction,
  int budgetEgp = 85000,
  double height = 800,
}) async {
  await tester.binding.setSurfaceSize(Size(width, height));
  final api = HelmApiClient(
    baseUrl: 'https://api.test',
    httpClient: MockClient((request) async => publishedUbudFixture()),
  );
  final auth = FakeTravelerAuth(
    initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
  );
  addTearDown(auth.dispose);
  addTearDown(() async {
    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump(const Duration(milliseconds: 100));
  });
  await tester.pumpWidget(
    MaterialApp(
      theme: dark ? HelmTheme.dark() : HelmTheme.light(),
      builder: (context, child) => Directionality(
        textDirection: direction,
        child: child ?? const SizedBox.shrink(),
      ),
      home: TripPreviewScreen(
        key: ValueKey('$width-$height-$dark-$direction-$budgetEgp'),
        plan: planDemoTrip(TripAnswers(
          budgetEgp: budgetEgp,
          travelerCount: 2,
          nights: 2,
          interests: {
            TripInterest.culture,
            TripInterest.adventure,
            TripInterest.food,
          },
        )),
        auth: auth,
        apiClient: api,
      ),
    ),
  );
  await tester.pumpAndSettle();
}
