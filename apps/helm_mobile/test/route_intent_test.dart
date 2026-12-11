import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/route_intent.dart';
import 'package:helm_mobile/build/trip_gen/route_intent_screen.dart';
import 'package:helm_mobile/build/trip_gen/suggested_route.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/geo/geo_city_fixtures.dart';
import 'package:helm_mobile/theme/helm_theme.dart';

TripAnswers _base() => TripAnswers(
      budgetEgp: 120000,
      destination: TripDestinationChoice.ubud,
      travelerCount: 2,
      adultCount: 2,
      nights: 6,
      interests: const {TripInterest.culture},
      pace: TripPace.balanced,
      departureCity: 'Cairo',
      departureCityId: seedCairoCityId,
      nothingSpecific: true,
      destinationGroupId: 'bali',
      originatingAreaSlug: 'ubud',
    );

void main() {
  test('normalizeSelectedAreaSlugs honors stayOne and chooseAreas', () {
    expect(
      normalizeSelectedAreaSlugs(
        intent: TripRouteIntent.stayOne,
        originatingAreaSlug: 'ubud',
        selected: const ['uluwatu'],
        eligibleSlugs: const ['ubud', 'uluwatu'],
      ),
      ['ubud'],
    );
    expect(
      normalizeSelectedAreaSlugs(
        intent: TripRouteIntent.chooseAreas,
        originatingAreaSlug: 'ubud',
        selected: const ['ubud', 'uluwatu', 'canggu'],
        eligibleSlugs: const ['ubud', 'uluwatu', 'canggu'],
      ),
      ['ubud', 'uluwatu', 'canggu'],
    );
    expect(
      normalizeSelectedAreaSlugs(
        intent: TripRouteIntent.helpMeChoose,
        originatingAreaSlug: 'ubud',
        selected: const ['ubud'],
        eligibleSlugs: const ['ubud'],
      ),
      isEmpty,
    );
  });

  test('chooseAreas Ubud+Uluwatu yields 3+3 split when lodging published', () {
    final proposal = buildSuggestedRoute(
      answers: _base().copyWith(
        routeIntent: TripRouteIntent.chooseAreas,
        selectedAreaSlugs: const ['ubud', 'uluwatu'],
      ),
      publishedSlugs: {
        'ubud-village-hotel',
        'uluwatu-alila-villas',
        'canggu-echo-beach',
      },
      primaryLodgingSlug: 'ubud-village-hotel',
    );
    expect(proposal.splitStay, isTrue);
    expect(proposal.overnightStops.first.nightCount, 3);
    expect(proposal.overnightStops.last.areaLabel, 'Uluwatu');
    expect(proposal.overnightStops.last.fromNight, 4);
  });

  test('stayOne never splits even on six nights', () {
    final proposal = buildSuggestedRoute(
      answers: _base().copyWith(
        routeIntent: TripRouteIntent.stayOne,
        selectedAreaSlugs: const ['ubud'],
      ),
      publishedSlugs: {
        'ubud-village-hotel',
        'uluwatu-alila-villas',
      },
    );
    expect(proposal.splitStay, isFalse);
    expect(proposal.overnightStops, hasLength(1));
    expect(proposal.overnightStops.single.areaLabel, 'Ubud');
  });

  test('stayOne Uluwatu uses Uluwatu overnight when lodging is published', () {
    final proposal = buildSuggestedRoute(
      answers: _base().copyWith(
        routeIntent: TripRouteIntent.stayOne,
        originatingAreaSlug: 'uluwatu',
        selectedAreaSlugs: const ['uluwatu'],
      ),
      publishedSlugs: {
        'ubud-village-hotel',
        'uluwatu-alila-villas',
      },
    );
    expect(proposal.splitStay, isFalse);
    expect(proposal.overnightStops, hasLength(1));
    expect(proposal.overnightStops.single.areaLabel, 'Uluwatu');
    expect(proposal.overnightStops.single.lodgingSlug, 'uluwatu-alila-villas');
    expect(proposal.adjustmentNote, isNull);
  });

  test('stayOne Canggu blocks preview instead of substituting Ubud', () {
    final proposal = buildSuggestedRoute(
      answers: _base().copyWith(
        routeIntent: TripRouteIntent.stayOne,
        originatingAreaSlug: 'canggu',
        selectedAreaSlugs: const ['canggu'],
      ),
      publishedSlugs: {
        'ubud-village-hotel',
        'canggu-echo-beach',
        'uluwatu-alila-villas',
      },
    );
    expect(proposal.isBlocked, isTrue);
    expect(proposal.overnightStops, isEmpty);
    expect(proposal.blockedReason, contains('Canggu'));
    expect(proposal.blockedReason, contains('overnight'));
    expect(proposal.blockedReason, isNot(contains('Ubud is the overnight')));
  });

  test('chooseAreas explains day-visit-only Canggu', () {
    final proposal = buildSuggestedRoute(
      answers: _base().copyWith(
        routeIntent: TripRouteIntent.chooseAreas,
        selectedAreaSlugs: const ['ubud', 'canggu'],
      ),
      publishedSlugs: {
        'ubud-village-hotel',
        'canggu-echo-beach',
        'uluwatu-alila-villas',
      },
    );
    expect(proposal.splitStay, isFalse);
    expect(proposal.adjustmentNote, contains('Canggu'));
    expect(
      proposal.dayVisits.any((v) => v.areaLabel == 'Canggu'),
      isTrue,
    );
  });

  testWidgets('RouteIntentScreen preselects Ubud and returns chooseAreas',
      (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(390, 844);
    addTearDown(tester.view.reset);

    TripAnswers? result;
    await tester.pumpWidget(
      MaterialApp(
        theme: HelmTheme.light(),
        home: Builder(
          builder: (context) => Scaffold(
            body: FilledButton(
              onPressed: () async {
                result = await Navigator.of(context).push<TripAnswers>(
                  MaterialPageRoute(
                    builder: (_) => RouteIntentScreen(
                      initialAnswers: _base(),
                      eligibleAreaSlugs: const [
                        'ubud',
                        'uluwatu',
                        'canggu',
                        'seminyak',
                      ],
                    ),
                  ),
                );
              },
              child: const Text('open'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('route-intent-screen')), findsOneWidget);
    expect(find.textContaining('Where in Bali'), findsOneWidget);
    final ubud = find.byKey(const Key('route-intent-area-ubud'));
    await tester.scrollUntilVisible(ubud, 120);
    expect(tester.widget<FilterChip>(ubud).selected, isTrue);

    final chooseAreas = find.byKey(const Key('route-intent-option-chooseAreas'));
    await tester.ensureVisible(chooseAreas);
    await tester.tap(chooseAreas);
    await tester.pumpAndSettle();
    final uluwatu = find.byKey(const Key('route-intent-area-uluwatu'));
    await tester.scrollUntilVisible(uluwatu, 120);
    await tester.tap(uluwatu);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('route-intent-continue')));
    await tester.pumpAndSettle();

    expect(result, isNotNull);
    expect(result!.routeIntent, TripRouteIntent.chooseAreas);
    expect(result!.selectedAreaSlugs, containsAll(['ubud', 'uluwatu']));
    expect(result!.originatingAreaSlug, 'ubud');
  });
}
