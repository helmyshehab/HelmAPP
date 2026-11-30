import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_questionnaire_constraints_step.dart';
import 'package:helm_mobile/theme/helm_theme.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  for (final (name, theme) in <(String, ThemeData)>[
    ('light', HelmTheme.light()),
    ('dark', HelmTheme.dark()),
  ]) {
    testWidgets('constraints copy and collapsed card in $name', (tester) async {
      await _pump(tester, theme: theme);

      expect(find.text('The little things that matter.'), findsOneWidget);
      expect(find.text('Make this journey feel truly yours.'), findsOneWidget);
      expect(find.text('Personal requirements'), findsOneWidget);
      expect(find.text('Anything we should plan around?'), findsOneWidget);
      expect(find.text('Specific requirements'), findsOneWidget);
      expect(
        find.text('Reservations, dietary needs and more.'),
        findsOneWidget,
      );
      expect(find.text('Your ideal stay'), findsOneWidget);
      expect(
        find.text('Little comforts that make a difference.'),
        findsOneWidget,
      );
      expect(find.text('Getting around'), findsOneWidget);
      expect(
        find.text('Travel at a pace that feels comfortable.'),
        findsOneWidget,
      );
      expect(
        find.text(
          'Firm requirements are treated as constraints. Amenities and '
          'transport notes are optional preferences.',
        ),
        findsOneWidget,
      );
      expect(
        find.text('Requested only — catalog amenities are not verified yet.'),
        findsOneWidget,
      );
      expect(find.byKey(const Key('trip-dietary')), findsNothing);
      expect(find.text('Walking'), findsOneWidget);
      expect(find.text('Short journeys'), findsOneWidget);
      expect(find.text('Private transfers OK'), findsOneWidget);
      expect(find.text('Avoid long drives'), findsOneWidget);
      expect(find.text('Pool'), findsOneWidget);
    });
  }

  testWidgets('expand and collapse do not clear firm answers', (tester) async {
    final dietary = TextEditingController();
    final accessibility = TextEditingController();
    final maxDrive = TextEditingController();
    var answers = const TripAnswers();
    var updates = 0;

    await _pump(
      tester,
      answers: () => answers,
      onChanged: (next) {
        updates += 1;
        answers = next;
      },
      dietary: dietary,
      accessibility: accessibility,
      maxDrive: maxDrive,
    );

    await _tapToggle(tester);
    expect(updates, 0);
    expect(answers.nothingSpecific, isTrue);
    expect(find.byKey(const Key('trip-dietary')), findsOneWidget);

    await tester.enterText(find.byKey(const Key('trip-dietary')), 'Halal');
    await tester.pump();
    expect(answers.nothingSpecific, isFalse);
    expect(answers.dietaryNeeds, 'Halal');

    await _tapToggle(tester);
    expect(find.byKey(const Key('trip-dietary')), findsNothing);
    expect(answers.nothingSpecific, isFalse);
    expect(answers.dietaryNeeds, 'Halal');
    expect(dietary.text, 'Halal');

    await _tapToggle(tester);
    expect(find.text('Halal'), findsOneWidget);
  });

  testWidgets('restored firm requirements start expanded', (tester) async {
    final dietary = TextEditingController(text: 'Vegetarian');
    await _pump(
      tester,
      answers: () => const TripAnswers(
        nothingSpecific: false,
        dietaryNeeds: 'Vegetarian',
        mustSeePlaces: {'Sacred Monkey Forest'},
      ),
      dietary: dietary,
    );

    expect(find.byKey(const Key('trip-dietary')), findsOneWidget);
    expect(
      find.byKey(const Key('trip-must-see-Sacred Monkey Forest')),
      findsOneWidget,
    );
    expect(find.byKey(const Key('trip-reservation-add')), findsOneWidget);
  });

  testWidgets('amenity and transport chips keep stored values', (tester) async {
    var answers = const TripAnswers(
      transportPreferences: {
        TripQuestionnaireConstraintsStep.walkingPreference,
      },
    );
    await _pump(
      tester,
      answers: () => answers,
      onChanged: (next) => answers = next,
    );

    await tester.tap(find.byKey(const Key('trip-amenity-Pool')));
    await tester.pump();
    expect(answers.amenities, {'Pool'});
    expect(answers.nothingSpecific, isTrue);

    await tester.tap(find.byKey(const Key('trip-transport-Short journeys')));
    await tester.pump();
    expect(
      answers.transportPreferences,
      {
        TripQuestionnaireConstraintsStep.walkingPreference,
        'Short journeys',
      },
    );

    final selected = tester.widget<Material>(
      find.byKey(const Key('trip-amenity-Pool')),
    );
    expect(selected.color, HelmTheme.lightScheme.primary);
  });

  testWidgets('narrow width and RTL do not overflow', (tester) async {
    await _pump(
      tester,
      width: 320,
      textDirection: TextDirection.rtl,
      textScale: 1.6,
    );
    await _tapToggle(tester);
    expect(tester.takeException(), isNull);
    expect(find.byKey(const Key('trip-dietary')), findsOneWidget);
    expect(find.text('Breakfast included'), findsOneWidget);
  });
}

Future<void> _pump(
  WidgetTester tester, {
  ThemeData? theme,
  double width = 800,
  TextDirection textDirection = TextDirection.ltr,
  double textScale = 1,
  TripAnswers Function()? answers,
  ValueChanged<TripAnswers>? onChanged,
  TextEditingController? dietary,
  TextEditingController? accessibility,
  TextEditingController? maxDrive,
}) async {
  final dietaryController = dietary ?? TextEditingController();
  final accessibilityController = accessibility ?? TextEditingController();
  final maxDriveController = maxDrive ?? TextEditingController();
  var current = answers?.call() ?? const TripAnswers();

  await tester.binding.setSurfaceSize(Size(width, 1200));
  addTearDown(() => tester.binding.setSurfaceSize(null));

  await tester.pumpWidget(
    MaterialApp(
      theme: theme ?? HelmTheme.light(),
      home: Directionality(
        textDirection: textDirection,
        child: MediaQuery(
          data: MediaQueryData(
            size: Size(width, 900),
            textScaler: TextScaler.linear(textScale),
          ),
          child: Scaffold(
            body: StatefulBuilder(
              builder: (context, setState) {
                return SizedBox(
                  width: width,
                  child: SingleChildScrollView(
                    child: TripQuestionnaireConstraintsStep(
                      answers: current,
                      dietaryController: dietaryController,
                      accessibilityController: accessibilityController,
                      maxDriveController: maxDriveController,
                      nights: 4,
                      onAnswersChanged: (next) {
                        setState(() => current = next);
                        onChanged?.call(next);
                      },
                    ),
                  ),
                );
              },
            ),
          ),
        ),
      ),
    ),
  );
}

Future<void> _tapToggle(WidgetTester tester) async {
  final toggle = find.byKey(
    TripQuestionnaireConstraintsStep.requirementsToggleKey,
  );
  await tester.ensureVisible(toggle);
  await tester.tap(toggle);
  await tester.pumpAndSettle();
}
