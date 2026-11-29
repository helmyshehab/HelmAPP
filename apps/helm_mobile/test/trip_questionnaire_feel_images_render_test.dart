import 'dart:async';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_questionnaire_feel_step.dart';
import 'package:helm_mobile/theme/helm_theme.dart';

Future<ui.Image> _decodeAsset(String path) async {
  final stream = AssetImage(path).resolve(ImageConfiguration.empty);
  final completer = Completer<ui.Image>();
  late ImageStreamListener listener;
  listener = ImageStreamListener(
    (info, _) {
      completer.complete(info.image);
      stream.removeListener(listener);
    },
    onError: (error, stack) {
      completer.completeError(error, stack);
      stream.removeListener(listener);
    },
  );
  stream.addListener(listener);
  return completer.future.timeout(const Duration(seconds: 5));
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('AssetImage decodes all four interest JPEGs', () async {
    for (final path
        in TripQuestionnaireFeelStep.interestAssetPaths.values) {
      final image = await _decodeAsset(path);
      expect(image.width, greaterThan(100), reason: path);
      expect(image.height, greaterThan(100), reason: path);
    }
  });

  testWidgets('feel step paints photographic cards (golden)', (tester) async {
    await tester.binding.setSurfaceSize(const Size(390, 920));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    await tester.pumpWidget(
      MaterialApp(
        theme: HelmTheme.light(),
        home: const Scaffold(
          body: SingleChildScrollView(
            child: Padding(
              padding: EdgeInsets.all(20),
              child: TripQuestionnaireFeelStep(
                answers: TripAnswers(
                  interests: {TripInterest.culture, TripInterest.adventure},
                  pace: TripPace.balanced,
                ),
                onAnswersChanged: _noop,
              ),
            ),
          ),
        ),
      ),
    );

    // Allow Image.asset streams to resolve.
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pumpAndSettle();

    expect(tester.takeException(), isNull);

    await expectLater(
      find.byType(TripQuestionnaireFeelStep),
      matchesGoldenFile('goldens/feel_step_interest_photos.png'),
    );
  });
}

void _noop(TripAnswers _) {}
