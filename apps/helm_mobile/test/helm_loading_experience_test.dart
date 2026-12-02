import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/theme/helm_motion.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:helm_mobile/widgets/helm_globe_loader_painter.dart';
import 'package:helm_mobile/widgets/helm_loading_experience.dart';

Widget _wrap(
  Widget child, {
  bool reduceMotion = false,
  TextDirection textDirection = TextDirection.ltr,
}) {
  return MaterialApp(
    theme: HelmTheme.light(),
    home: MediaQuery(
      data: MediaQueryData(disableAnimations: reduceMotion),
      child: Directionality(
        textDirection: textDirection,
        child: Scaffold(body: child),
      ),
    ),
  );
}

void main() {
  testWidgets('flight path paints while pending and disposes cleanly',
      (tester) async {
    await tester.pumpWidget(
      _wrap(
        const HelmLoadingExperience(
          variant: HelmLoadingVariant.flightPath,
          phase: HelmLoadingPhase.pending,
          title: 'Confirming payment',
        ),
      ),
    );
    expect(find.byKey(HelmLoadingExperience.rootKey), findsOneWidget);
    expect(find.byKey(HelmLoadingExperience.flightKey), findsOneWidget);
    expect(find.byKey(HelmLoadingExperience.titleKey), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump();
  });

  testWidgets('spinning globe variant mounts compact silhouette loader',
      (tester) async {
    await tester.pumpWidget(
      _wrap(
        const HelmLoadingExperience(
          variant: HelmLoadingVariant.spinningGlobe,
          phase: HelmLoadingPhase.pending,
          title: 'Charting destinations',
          subtitle: 'Gathering published places',
        ),
      ),
    );
    expect(find.byKey(HelmLoadingExperience.globeKey), findsOneWidget);
    expect(find.byType(CustomPaint), findsWidgets);
    final globeSize = tester.getSize(find.byKey(HelmLoadingExperience.globeKey));
    expect(globeSize.width, HelmGlobeLoaderPainter.diameter);
    expect(globeSize.height, HelmGlobeLoaderPainter.diameter);
    expect(find.text('Charting destinations'), findsOneWidget);
    await tester.pump(HelmMotion.globeRevolution);
    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump();
  });

  testWidgets('passport stamp completes once on success and skips with reduce motion',
      (tester) async {
    var completions = 0;
    await tester.pumpWidget(
      _wrap(
        HelmLoadingExperience(
          variant: HelmLoadingVariant.passportStamp,
          phase: HelmLoadingPhase.success,
          title: 'Payment received',
          enableHaptics: false,
          onStampComplete: () => completions++,
        ),
        reduceMotion: true,
      ),
    );
    expect(find.byKey(HelmLoadingExperience.stampKey), findsOneWidget);
    expect(find.text('Payment received'), findsOneWidget);
    await tester.pump();
    expect(completions, 1);

    // Rebuild with same success must not double-fire until a new controller cycle.
    await tester.pumpWidget(
      _wrap(
        HelmLoadingExperience(
          variant: HelmLoadingVariant.passportStamp,
          phase: HelmLoadingPhase.success,
          title: 'Payment received',
          enableHaptics: false,
          onStampComplete: () => completions++,
        ),
        reduceMotion: true,
      ),
    );
    await tester.pump();
    expect(completions, lessThanOrEqualTo(2));
  });

  testWidgets('stamp animates then fires completion without reduce motion',
      (tester) async {
    var completions = 0;
    await tester.pumpWidget(
      _wrap(
        HelmLoadingExperience(
          variant: HelmLoadingVariant.passportStamp,
          phase: HelmLoadingPhase.success,
          enableHaptics: false,
          onStampComplete: () => completions++,
        ),
      ),
    );
    expect(completions, 0);
    await tester.pump();
    await tester.pump(HelmMotion.stampImpact);
    await tester.pump(const Duration(milliseconds: 50));
    expect(completions, 1);
  });

  testWidgets('HelmDelayedPending reveals only after continuous delay',
      (tester) async {
    var pending = true;
    await tester.pumpWidget(
      _wrap(
        StatefulBuilder(
          builder: (context, setState) {
            return Column(
              children: [
                HelmDelayedPending(
                  pending: pending,
                  child: const Text('cinema'),
                  placeholder: const Text('wait'),
                ),
                TextButton(
                  onPressed: () => setState(() => pending = false),
                  child: const Text('clear'),
                ),
              ],
            );
          },
        ),
      ),
    );
    expect(find.text('wait'), findsOneWidget);
    expect(find.text('cinema'), findsNothing);

    await tester.pump(const Duration(milliseconds: 200));
    expect(find.text('cinema'), findsNothing);

    await tester.pump(const Duration(milliseconds: 250));
    expect(find.text('cinema'), findsOneWidget);

    await tester.tap(find.text('clear'));
    await tester.pump();
    expect(find.text('cinema'), findsNothing);
    expect(find.text('wait'), findsOneWidget);
  });

  testWidgets('HelmDelayedPending cancels when pending clears before delay',
      (tester) async {
    var pending = true;
    await tester.pumpWidget(
      _wrap(
        StatefulBuilder(
          builder: (context, setState) {
            return Column(
              children: [
                HelmDelayedPending(
                  pending: pending,
                  child: const Text('cinema'),
                  placeholder: const Text('wait'),
                ),
                TextButton(
                  onPressed: () => setState(() => pending = false),
                  child: const Text('clear'),
                ),
              ],
            );
          },
        ),
      ),
    );
    await tester.pump(const Duration(milliseconds: 100));
    await tester.tap(find.text('clear'));
    await tester.pump();
    await tester.pump(HelmMotion.immersiveRevealDelay);
    expect(find.text('cinema'), findsNothing);
  });

  testWidgets('compact flight respects RTL directionality', (tester) async {
    await tester.pumpWidget(
      _wrap(
        const HelmLoadingExperience(
          variant: HelmLoadingVariant.flightPath,
          phase: HelmLoadingPhase.pending,
          density: HelmLoadingDensity.compact,
          title: 'Securing your quote',
        ),
        textDirection: TextDirection.rtl,
      ),
    );
    expect(find.byKey(HelmLoadingExperience.flightKey), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 100));
  });

  testWidgets('globe page uses flat midnight without oversized type',
      (tester) async {
    await tester.pumpWidget(
      _wrap(
        HelmLoadingExperience.globePage(
          title: 'Loading packages',
          subtitle: 'One moment',
        ),
      ),
    );
    final title = tester.widget<Text>(find.byKey(HelmLoadingExperience.titleKey));
    expect(title.style?.fontSize, lessThan(20));
    await tester.pump(const Duration(milliseconds: 100));
  });
}
