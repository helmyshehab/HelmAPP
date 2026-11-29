import 'geo_cities_fixture.dart';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_questionnaire_screen.dart';
import 'package:helm_mobile/build/trip_gen/trip_questionnaire_who_step.dart';
import 'package:helm_mobile/geo/geo_city_fixtures.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  Future<List<TripAnswers?>> pumpWhoStep(
    WidgetTester tester, {
    required TripAnswers initial,
    bool returnAnswersOnSubmit = false,
    ValueChanged<TripAnswers>? onAnswersChanged,
  }) async {
    tester.view.physicalSize = const Size(800, 1400);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    addTearDown(auth.dispose);
    final client = HelmApiClient(
      baseUrl: 'https://api.test',
      httpClient: MockClient((request) async {
        final geo = maybeGeoFixtureResponse(request);
        if (geo != null) return geo;
        return http.Response('unexpected', 500);
      }),
    );

    final popped = <TripAnswers?>[null];
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) {
            return Scaffold(
              body: TextButton(
                onPressed: () async {
                  popped[0] = await Navigator.of(context).push<TripAnswers>(
                    MaterialPageRoute(
                      builder: (_) => TripQuestionnaireScreen(
                        auth: auth,
                        apiClient: client,
                        initialAnswers: initial,
                        initialStep: 2,
                        returnAnswersOnSubmit: returnAnswersOnSubmit,
                        onAnswersChanged: onAnswersChanged ?? (_) {},
                      ),
                    ),
                  );
                },
                child: const Text('open'),
              ),
            );
          },
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    return popped;
  }

  String counterText(WidgetTester tester, Key key) {
    return tester.widget<Text>(find.byKey(key)).data ?? '';
  }

  testWidgets('fresh questionnaire continues with one adult', (tester) async {
    TripAnswers? saved;
    await pumpWhoStep(
      tester,
      initial: const TripAnswers(),
      onAnswersChanged: (next) => saved = next,
    );

    expect(
      counterText(tester, TripQuestionnaireWhoStep.adultsValueKey),
      '1',
    );
    expect(
      counterText(tester, TripQuestionnaireWhoStep.childrenValueKey),
      '0',
    );
    expect(find.byKey(const Key('trip-questionnaire-step-error')), findsNothing);

    await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
    await tester.pumpAndSettle();

    expect(find.text('Question 4 of 6'), findsOneWidget);
    expect(find.byKey(const Key('trip-questionnaire-step-error')), findsNothing);
    expect(saved?.adultCount, 1);
    expect(saved?.travelerCount, 1);
    expect(saved?.childCount, 0);
  });

  testWidgets('restored solo draft continues without changing the party',
      (tester) async {
    TripAnswers? saved;
    await pumpWhoStep(
      tester,
      initial: const TripAnswers(
        adultCount: 1,
        travelerCount: 1,
        childCount: 0,
        nights: 4,
        pace: TripPace.packed,
        budgetEgp: 50000,
        departureCity: 'Cairo',
      ),
      onAnswersChanged: (next) => saved = next,
    );

    expect(
      counterText(tester, TripQuestionnaireWhoStep.adultsValueKey),
      '1',
    );

    await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
    await tester.pumpAndSettle();

    expect(find.text('Question 4 of 6'), findsOneWidget);
    expect(saved?.adultCount, 1);
    expect(saved?.travelerCount, 1);
    expect(saved?.childCount, 0);
    expect(saved?.pace, TripPace.packed);
  });

  testWidgets('two-adult direct edit keeps two adults', (tester) async {
    final popped = await pumpWhoStep(
      tester,
      returnAnswersOnSubmit: true,
      initial: const TripAnswers(
        budgetEgp: 80000,
        destination: TripDestinationChoice.ubud,
        travelerCount: 2,
        adultCount: 2,
        childCount: 0,
        nights: 3,
        departureCity: 'Cairo',
        departureCityId: seedCairoCityId,
        interests: {TripInterest.culture},
        pace: TripPace.balanced,
      ),
    );

    expect(
      counterText(tester, TripQuestionnaireWhoStep.adultsValueKey),
      '2',
    );

    await tester.tap(find.byKey(const Key('trip-preview-submit')));
    await tester.pumpAndSettle();

    expect(find.text('open'), findsOneWidget);
    expect(find.byKey(const Key('trip-questionnaire')), findsNothing);
    expect(popped.single?.adultCount, 2);
    expect(popped.single?.travelerCount, 2);
    expect(popped.single?.childCount, 0);
  });

  testWidgets('restored children stay on the party when continuing',
      (tester) async {
    TripAnswers? saved;
    await pumpWhoStep(
      tester,
      initial: const TripAnswers(
        adultCount: 1,
        travelerCount: 3,
        childCount: 2,
        childAges: [4, 9],
        nights: 5,
        pace: TripPace.relaxed,
        budgetEgp: 90000,
        departureCity: 'Cairo',
      ),
      onAnswersChanged: (next) => saved = next,
    );

    expect(
      counterText(tester, TripQuestionnaireWhoStep.adultsValueKey),
      '1',
    );
    expect(
      counterText(tester, TripQuestionnaireWhoStep.childrenValueKey),
      '2',
    );
    expect(counterText(tester, const Key('trip-child-age-0')), '4');
    expect(counterText(tester, const Key('trip-child-age-1')), '9');

    await tester.ensureVisible(find.byKey(const Key('trip-questionnaire-next')));
    await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
    await tester.pumpAndSettle();

    expect(find.text('Question 4 of 6'), findsOneWidget);
    expect(saved?.adultCount, 1);
    expect(saved?.childCount, 2);
    expect(saved?.childAges, [4, 9]);
    expect(saved?.travelerCount, 3);
    expect(saved?.pace, TripPace.relaxed);
  });
}
