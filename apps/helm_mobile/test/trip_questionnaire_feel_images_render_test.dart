import 'dart:async';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_questionnaire_feel_step.dart';
import 'package:helm_mobile/theme/helm_theme.dart';

/// Exact pixel master for the host OS. macOS, Linux, and Windows each keep
/// their own file. A missing master fails the test.
String get _feelStepGoldenPath =>
    'goldens/${Platform.operatingSystem}/feel_step_interest_photos.png';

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

  test('AssetImage decodes all interest JPEGs', () async {
    for (final path
        in TripQuestionnaireFeelStep.interestAssetPaths.values) {
      final image = await _decodeAsset(path);
      expect(image.width, greaterThan(100), reason: path);
      expect(image.height, greaterThan(100), reason: path);
    }
  });

  testWidgets('feel step paints photographic cards (golden)', (tester) async {
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetDevicePixelRatio);
    // Five interest cards wrap to three rows; keep pace options in frame.
    await tester.binding.setSurfaceSize(const Size(390, 1180));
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

    final goldenFile = File('test/$_feelStepGoldenPath');
    if (!autoUpdateGoldenFiles && !goldenFile.existsSync()) {
      fail(
        'No feel-step golden for ${Platform.operatingSystem} at '
        '${goldenFile.path}. Exact comparison is required, so this test '
        'does not skip. Generate it on this OS with Flutter 3.27.4 and '
        'commit that file after review:\n'
        '  flutter test --update-goldens --no-pub '
        'test/trip_questionnaire_feel_images_render_test.dart\n'
        'Linux baselines come from the manual "Generate feel-step Linux '
        'golden" workflow. Windows uses the same command locally. Do not '
        'copy another platform\'s PNG.',
      );
    }

    await expectLater(
      find.byType(TripQuestionnaireFeelStep),
      matchesGoldenFile(_feelStepGoldenPath),
    );
  });
}

void _noop(TripAnswers _) {}
