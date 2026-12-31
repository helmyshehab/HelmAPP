import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/money_takes_you/money_budget.dart';
import 'package:helm_mobile/build/money_takes_you/money_takes_you_option.dart';
import 'package:helm_mobile/build/money_takes_you/money_takes_you_planner.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';

TripAnswers _demoAnswers({
  int entered = 100000,
  MoneyBudgetEntryMode mode = MoneyBudgetEntryMode.groupTotal,
  int adults = 2,
  int nights = 6,
  TripBudgetKind kind = TripBudgetKind.target,
  Set<TripBudgetCategory> categories = const {
    TripBudgetCategory.flights,
    TripBudgetCategory.stays,
    TripBudgetCategory.activities,
  },
  Set<TripInterest> interests = const {TripInterest.culture, TripInterest.food},
}) {
  return syncGroupBudgetFromEntry(
    TripAnswers(
      budgetEnteredEgp: entered,
      budgetEntryMode: mode,
      adultCount: adults,
      travelerCount: adults,
      nights: nights,
      budgetKind: kind,
      budgetCategories: categories,
      interests: interests,
      pace: TripPace.balanced,
      departureCity: 'Cairo, Egypt',
      departureCityId: 'c3333333-3333-3333-3333-333333333333',
      dateMode: TripDateMode.nightsOnly,
    ),
  );
}

void main() {
  group('groupBudgetEgp', () {
    test('preserves group total as entered', () {
      expect(
        groupBudgetEgp(
          enteredEgp: 80000,
          mode: MoneyBudgetEntryMode.groupTotal,
          travelerCount: 2,
        ),
        80000,
      );
    });

    test('scales per-person amount by traveler count', () {
      expect(
        groupBudgetEgp(
          enteredEgp: 50000,
          mode: MoneyBudgetEntryMode.perPerson,
          travelerCount: 2,
        ),
        100000,
      );
    });

    test('syncGroupBudgetFromEntry updates when party changes', () {
      final perPerson = _demoAnswers(
        entered: 40000,
        mode: MoneyBudgetEntryMode.perPerson,
        adults: 2,
      );
      expect(perPerson.budgetEgp, 80000);
      final larger = syncGroupBudgetFromEntry(
        perPerson.copyWith(adultCount: 3, travelerCount: 3),
      );
      expect(larger.budgetEgp, 120000);
    });
  });

  group('generateMoneyTakesYouOptions', () {
    test('returns verified within-budget matches only for a suitable budget',
        () {
      final result = generateMoneyTakesYouOptions(
        _demoAnswers(entered: 250000),
        publishedSlugs: {
          'ubud-village-hotel',
          'uluwatu-alila-villas',
          'ubud-sacred-monkey-forest',
        },
      );
      expect(result.errorMessage, isNull);
      expect(result.options.length, greaterThanOrEqualTo(2));
      expect(result.alternatives, isEmpty);
      final ids = result.options.map((o) => o.id).toSet();
      expect(ids.contains(MoneyTakesYouCandidateId.ubudSingleStay), isTrue);
      expect(ids.contains(MoneyTakesYouCandidateId.ubudUluwatuSplit), isTrue);
      expect(
        result.options.every(
          (o) =>
              o.pricingStatus ==
              MoneyTakesYouPricingStatus.verifiedWithinBudget,
        ),
        isTrue,
      );
      expect(
        result.options.first.routeLabel != result.options[1].routeLabel,
        isTrue,
      );
    });

    test('drops over-budget candidates from matches when a fit exists', () {
      final result = generateMoneyTakesYouOptions(_demoAnswers(entered: 100000));
      expect(result.options, isNotEmpty);
      expect(
        result.options.every(
          (o) =>
              o.pricingStatus ==
              MoneyTakesYouPricingStatus.verifiedWithinBudget,
        ),
        isTrue,
      );
      expect(result.alternatives, isEmpty);
    });

    test('never presents over-budget options as budget matches', () {
      final result = generateMoneyTakesYouOptions(
        _demoAnswers(entered: 9990, nights: 1, adults: 1),
      );
      expect(result.options, isEmpty);
      expect(result.hasBudgetMatches, isFalse);
      expect(result.alternatives, isNotEmpty);
      expect(
        result.alternatives.every(
          (o) =>
              o.pricingStatus == MoneyTakesYouPricingStatus.verifiedOverBudget,
        ),
        isTrue,
      );
      expect(
        result.alternatives.first.displayTotalEgp,
        greaterThan(9990),
      );
    });

    test('ranks verified within-budget options first', () {
      final result = generateMoneyTakesYouOptions(_demoAnswers());
      expect(result.options, isNotEmpty);
      expect(
        result.options.first.pricingStatus,
        MoneyTakesYouPricingStatus.verifiedWithinBudget,
      );
    });

    test('firm requirements exclude over-budget options and alternatives', () {
      final result = generateMoneyTakesYouOptions(
        _demoAnswers(
          entered: 20000,
          kind: TripBudgetKind.firmCap,
        ),
      );
      expect(result.options, isEmpty);
      expect(
        result.alternatives.every(
          (o) =>
              o.pricingStatus != MoneyTakesYouPricingStatus.verifiedOverBudget,
        ),
        isTrue,
      );
    });

    test('shows fewer than three when fewer qualify', () {
      final result = generateMoneyTakesYouOptions(
        _demoAnswers(nights: 3),
      );
      // Split needs 4+ nights — only single stay candidate.
      expect(result.options.length, lessThanOrEqualTo(1));
      if (result.options.isNotEmpty) {
        expect(result.options.single.id, MoneyTakesYouCandidateId.ubudSingleStay);
      }
    });

    test('marks missing meal prices as unverified alternatives when none match',
        () {
      final result = generateMoneyTakesYouOptions(
        _demoAnswers(
          categories: {
            TripBudgetCategory.flights,
            TripBudgetCategory.stays,
            TripBudgetCategory.activities,
            TripBudgetCategory.meals,
          },
        ),
      );
      expect(result.options, isEmpty);
      expect(result.alternatives, isNotEmpty);
      expect(
        result.alternatives.every(
          (o) =>
              o.pricingStatus ==
                  MoneyTakesYouPricingStatus.unverifiedMissingPrice &&
              o.unpricedComponentLabel != null,
        ),
        isTrue,
      );
    });

    test('no-match recovery leaves answers intact for retry', () {
      final answers = _demoAnswers(
        entered: 5000,
        kind: TripBudgetKind.firmCap,
      );
      final result = generateMoneyTakesYouOptions(answers);
      expect(result.options, isEmpty);
      expect(result.alternatives, isEmpty);
      expect(answers.budgetEnteredEgp, 5000);
      expect(answers.nights, 6);
    });

    test('incomplete answers keep traveler-safe generation copy', () {
      final answers = _demoAnswers(entered: 0, nights: 0);
      final result = generateMoneyTakesYouOptions(answers);
      expect(result.options, isEmpty);
      expect(result.errorMessage, isNotNull);
      expect(result.errorMessage, isNot(contains('Exception')));
      expect(result.errorMessage, isNot(contains('failed:')));
      expect(result.errorMessage, isNot(contains('#0')));
      expect(answers.budgetEnteredEgp, 0);
      expect(answers.nights, 0);
    });

    test('day-4 move appears on split option itinerary', () {
      final result = generateMoneyTakesYouOptions(_demoAnswers(entered: 250000));
      final split = result.options
          .where((o) => o.id == MoneyTakesYouCandidateId.ubudUluwatuSplit)
          .single;
      final day4 = split.plan.days.where((d) => d.dayNumber == 4).single;
      expect(day4.title.toLowerCase(), contains('uluwatu'));
    });
  });
}
