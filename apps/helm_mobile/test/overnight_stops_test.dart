import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/overnight_stops.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_draft.dart';

void main() {
  group('overnightStops validation', () {
    test('accepts contiguous Ubud then Uluwatu allocation', () {
      final stops = ubudThenUluwatuSixNightStops();
      expect(
        overnightStopsAreValid(
          stops,
          nights: 6,
          hotelSlug: 'ubud-village-hotel',
        ),
        isTrue,
      );
      expect(stops.map((s) => s.nightCount).toList(), [3, 3]);
      expect(overnightStopForDay(stops, 2)?.areaLabel, 'Ubud');
      expect(overnightStopForDay(stops, 5)?.areaLabel, 'Uluwatu');
      expect(isOvernightMoveDay(stops, 4), isTrue);
      expect(isOvernightMoveDay(stops, 3), isFalse);
      expect(
        overnightDayTitle(dayNumber: 4, overnightStops: stops),
        'Day 4 · Move to Uluwatu',
      );
      expect(
        overnightDayTitle(dayNumber: 1, overnightStops: stops),
        'Day 1 · Base: Ubud',
      );
    });

    test('splitTwoOvernightStays defaults six nights to three and three', () {
      expect(defaultFirstStayNightCount(6), 3);
      final stops = splitTwoOvernightStays(
        nights: 6,
        firstLodgingSlug: 'ubud-village-hotel',
        firstAreaLabel: 'Ubud',
        firstNightCount: defaultFirstStayNightCount(6),
        secondLodgingSlug: 'uluwatu-alila-villas',
        secondAreaLabel: 'Uluwatu',
        firstId: 'seg-ubud',
        secondId: 'seg-uluwatu',
      );
      expect(stops, hasLength(2));
      expect(stops.first.toNight, 3);
      expect(stops.last.fromNight, 4);
      expect(isOvernightMoveDay(stops, 4), isTrue);
    });

    test('splitTwoOvernightStays rejects empty second stay', () {
      expect(
        splitTwoOvernightStays(
          nights: 6,
          firstLodgingSlug: 'ubud-village-hotel',
          firstAreaLabel: 'Ubud',
          firstNightCount: 6,
          secondLodgingSlug: 'uluwatu-alila-villas',
          secondAreaLabel: 'Uluwatu',
        ),
        isEmpty,
      );
    });

    test('rejects gaps, overlaps, and hotelSlug mismatch', () {
      final gap = [
        const OvernightStop(
          id: 'a',
          lodgingSlug: 'ubud-village-hotel',
          fromNight: 1,
          toNight: 2,
          areaLabel: 'Ubud',
        ),
        const OvernightStop(
          id: 'b',
          lodgingSlug: 'uluwatu-alila-villas',
          fromNight: 4,
          toNight: 6,
          areaLabel: 'Uluwatu',
        ),
      ];
      expect(overnightStopsAreValid(gap, nights: 6), isFalse);

      final mismatch = ubudThenUluwatuSixNightStops();
      expect(
        overnightStopsAreValid(
          mismatch,
          nights: 6,
          hotelSlug: 'ubud-capella-ubud',
        ),
        isFalse,
      );
    });
  });

  group('draft round-trip', () {
    test('saves and reopens six-night Ubud→Uluwatu with day visit', () {
      final answers = const TripAnswers(
        budgetEgp: 120000,
        destination: TripDestinationChoice.ubud,
        travelerCount: 2,
        lifestyle: TripLifestyle.culture,
        nights: 6,
      );
      final overnight = ubudThenUluwatuSixNightStops();
      final dayStopSlugs = [
        <String>['ubud-sacred-monkey-forest'],
        <String>['canggu-echo-beach'],
        <String>['ubud-moksa'],
        <String>['uluwatu-alila-villas'], // lodging slug must not become overnight
        <String>['seminyak-petitenget-beach'],
        <String>[],
      ];
      // Day visits only in itinerary — lodging lives in overnightStops.
      dayStopSlugs[3] = <String>[];

      final snapshot = TripPreviewDraftSnapshot(
        answers: answers,
        flightId: 'economy-example',
        hotelSlug: 'ubud-village-hotel',
        includedActivitySlugs: const {'ubud-sacred-monkey-forest'},
        dayStopSlugs: dayStopSlugs,
        overnightStops: overnight,
      );

      final constraints = snapshot.toConstraints();
      expect(constraints['selections']['overnightStops'], hasLength(2));
      expect(snapshot.supportsDemoQuote, isFalse);
      expect(snapshot.isMultiOvernight, isTrue);

      final parsed = tryParseTripPreviewDraft(constraints);
      expect(parsed, isNotNull);
      expect(parsed!.overnightStops, hasLength(2));
      expect(parsed.overnightStops.first.toNight, 3);
      expect(parsed.overnightStops.last.fromNight, 4);
      expect(parsed.hotelSlug, 'ubud-village-hotel');
      expect(parsed.dayStopSlugs[1], ['canggu-echo-beach']);
      expect(parsed.dayStopSlugs[4], ['seminyak-petitenget-beach']);
      // Day visit did not invent a third overnight stop.
      expect(parsed.overnightStops.length, 2);

      final plan = planFromTripPreviewDraft(parsed);
      expect(plan.days, hasLength(6));
      expect(plan.days[0].title, contains('Base: Ubud'));
      expect(plan.days[3].title, contains('Move to Uluwatu'));
      expect(plan.days[3].note, contains('Change of overnight base'));
      expect(
        plan.days[1].stops.map((s) => s.place.slug),
        ['canggu-echo-beach'],
      );
      expect(
        plan.days[4].stops.map((s) => s.place.slug),
        ['seminyak-petitenget-beach'],
      );
    });

    test('single-stop drafts omit overnightStops and stay quote-compatible', () {
      final answers = const TripAnswers(
        budgetEgp: 85000,
        destination: TripDestinationChoice.ubud,
        travelerCount: 2,
        lifestyle: TripLifestyle.culture,
        nights: 2,
      );
      final snapshot = TripPreviewDraftSnapshot(
        answers: answers,
        flightId: 'flexible-example',
        hotelSlug: 'ubud-swasti-eco-cottages',
        includedActivitySlugs: const {'ubud-sacred-monkey-forest'},
        dayStopSlugs: const [
          ['ubud-sacred-monkey-forest'],
          ['ubud-moksa'],
        ],
      );

      final constraints = snapshot.toConstraints();
      expect(constraints['selections'].containsKey('overnightStops'), isFalse);
      expect(snapshot.supportsDemoQuote, isTrue);

      final parsed = tryParseTripPreviewDraft(constraints);
      expect(parsed, isNotNull);
      expect(parsed!.overnightStops, isEmpty);
      expect(parsed.hotelSlug, 'ubud-swasti-eco-cottages');
      expect(parsed.supportsDemoQuote, isTrue);
    });
  });
}
