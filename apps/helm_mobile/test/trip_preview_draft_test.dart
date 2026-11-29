import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_planner.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_draft.dart';

void main() {
  test('round-trips Ubud preview snapshot through constraints', () {
    final answers = const TripAnswers(
      budgetEgp: 85000,
      destination: TripDestinationChoice.ubud,
      travelerCount: 2,
      lifestyle: TripLifestyle.culture,
      nights: 2,
      amenities: {'Pool'},
    );
    final plan = planDemoTrip(answers);
    final snapshot = TripPreviewDraftSnapshot.fromPlan(
      plan: plan,
      flightId: 'flexible-example',
      hotelSlug: 'ubud-swasti-eco-cottages',
      includedActivitySlugs: {'ubud-sacred-monkey-forest'},
    );

    final parsed = tryParseUbudTripPreviewDraft(snapshot.toConstraints());
    expect(parsed, isNotNull);
    expect(parsed!.answers.budgetEgp, 85000);
    expect(parsed.answers.amenities, {'Pool'});
    expect(parsed.flightId, 'flexible-example');
    expect(parsed.hotelSlug, 'ubud-swasti-eco-cottages');
    expect(parsed.includedActivitySlugs, {'ubud-sacred-monkey-forest'});
    expect(parsed.dayStopSlugs.length, 2);
    expect(
      parsed.dayStopSlugs.first,
      [for (final stop in plan.days.first.stops) stop.place.slug],
    );

    final restored = planFromUbudTripPreviewDraft(parsed);
    expect(previewDayStopSlugs(restored), previewDayStopSlugs(plan));
    expect(ubudTripPreviewDraftTitle(answers), 'Ubud trip · 2 nights');
  });

  test('preserves structured reservations and unverifiable needs', () {
    final answers = TripAnswers(
      budgetEgp: 90000,
      destination: TripDestinationChoice.ubud,
      travelerCount: 2,
      adultCount: 2,
      lifestyle: TripLifestyle.culture,
      interests: {TripInterest.culture},
      nights: 3,
      departureCity: 'Cairo, Egypt',
      departureCityId: 'c3333333-3333-3333-3333-333333333333',
      nothingSpecific: false,
      dietaryNeeds: 'Halal only',
      reservationItems: const [
        TripFixedReservation(
          name: 'Temple ceremony',
          dayNumber: 2,
          startTimeMinutes: 10 * 60,
          endTimeMinutes: 12 * 60,
        ),
      ],
    );
    final plan = planDemoTrip(answers);
    expect(plan.uncertainties.any((line) => line.contains('Halal only')), isTrue);

    final snapshot = TripPreviewDraftSnapshot.fromPlan(
      plan: plan,
      flightId: 'economy-example',
      hotelSlug: plan.staySuggestion.slug,
      includedActivitySlugs: previewPlaceSlugs(plan),
    );
    final parsed = tryParseUbudTripPreviewDraft(snapshot.toConstraints());
    expect(parsed, isNotNull);
    expect(parsed!.answers.dietaryNeeds, 'Halal only');
    expect(parsed.answers.departureCity, 'Cairo, Egypt');
    expect(
      parsed.answers.departureCityId,
      'c3333333-3333-3333-3333-333333333333',
    );
    expect(parsed.answers.reservationItems, hasLength(1));
    expect(parsed.answers.reservationItems.first.name, 'Temple ceremony');

    final restored = planFromUbudTripPreviewDraft(parsed);
    expect(
      restored.uncertainties.any((line) => line.contains('Halal only')),
      isTrue,
    );
    expect(
      restored.days.any((day) => day.note?.contains('Temple ceremony') == true),
      isTrue,
    );
  });

  test('reads legacy free-text reservations without blocking time', () {
    final constraints = {
      'kind': ubudTripPreviewConstraintKind,
      'version': 1,
      'answers': {
        'budgetEgp': 85000,
        'destination': 'ubud',
        'travelerCount': 2,
        'lifestyle': 'culture',
        'nights': 2,
        'amenities': <String>[],
        'fixedReservations': 'Private driver pickup',
      },
      'selections': {
        'flightId': 'economy-example',
        'hotelSlug': 'ubud-swasti-eco-cottages',
        'includedActivitySlugs': <String>[],
      },
      'itinerary': {
        'days': [
          {
            'dayNumber': 1,
            'stopSlugs': ['ubud-sacred-monkey-forest'],
          },
          {
            'dayNumber': 2,
            'stopSlugs': ['ubud-moksa'],
          },
        ],
      },
    };
    final parsed = tryParseUbudTripPreviewDraft(constraints);
    expect(parsed, isNotNull);
    expect(parsed!.answers.fixedReservations, 'Private driver pickup');
    final plan = planFromUbudTripPreviewDraft(parsed);
    expect(
      plan.uncertainties.any((line) => line.contains('Private driver pickup')),
      isTrue,
    );
  });

  test('legacy max-drive-only draft infers nothingSpecific false', () {
    final constraints = {
      'kind': ubudTripPreviewConstraintKind,
      'version': 1,
      'answers': {
        'budgetEgp': 85000,
        'destination': 'ubud',
        'travelerCount': 2,
        'lifestyle': 'culture',
        'nights': 2,
        'amenities': <String>[],
        'maxDriveTimeHours': 2,
      },
      'selections': {
        'flightId': 'economy-example',
        'hotelSlug': 'ubud-swasti-eco-cottages',
        'includedActivitySlugs': <String>[],
      },
      'itinerary': {
        'days': [
          {
            'dayNumber': 1,
            'stopSlugs': ['ubud-sacred-monkey-forest'],
          },
          {
            'dayNumber': 2,
            'stopSlugs': ['ubud-moksa'],
          },
        ],
      },
    };
    final parsed = tryParseUbudTripPreviewDraft(constraints);
    expect(parsed, isNotNull);
    expect(parsed!.answers.nothingSpecific, isFalse);
    expect(parsed.answers.maxDriveTimeHours, 2);
    final plan = planFromUbudTripPreviewDraft(parsed);
    expect(
      plan.uncertainties.any((line) => line.contains('Maximum drive time')),
      isTrue,
    );
  });

  test('contradictory nothingSpecific true clears firm fields on parse', () {
    final constraints = {
      'kind': ubudTripPreviewConstraintKind,
      'version': 1,
      'answers': {
        'budgetEgp': 85000,
        'destination': 'ubud',
        'travelerCount': 2,
        'lifestyle': 'culture',
        'nights': 2,
        'amenities': <String>[],
        'nothingSpecific': true,
        'dietaryNeeds': 'Halal only',
        'fixedReservations': 'Dinner at Locavore',
        'maxDriveTimeHours': 3,
      },
      'selections': {
        'flightId': 'economy-example',
        'hotelSlug': 'ubud-swasti-eco-cottages',
        'includedActivitySlugs': <String>[],
      },
      'itinerary': {
        'days': [
          {
            'dayNumber': 1,
            'stopSlugs': ['ubud-sacred-monkey-forest'],
          },
          {
            'dayNumber': 2,
            'stopSlugs': ['ubud-moksa'],
          },
        ],
      },
    };
    final parsed = tryParseUbudTripPreviewDraft(constraints);
    expect(parsed, isNotNull);
    expect(parsed!.answers.nothingSpecific, isTrue);
    expect(parsed.answers.dietaryNeeds, isEmpty);
    expect(parsed.answers.fixedReservations, isEmpty);
    expect(parsed.answers.maxDriveTimeHours, isNull);
    final plan = planFromUbudTripPreviewDraft(parsed);
    expect(
      plan.uncertainties.any((line) => line.contains('Halal')),
      isFalse,
    );
  });

  test('ignores non-preview drafts and invalid payloads', () {
    expect(tryParseUbudTripPreviewDraft({'party': 2}), isNull);
    expect(
      tryParseUbudTripPreviewDraft({
        'kind': ubudTripPreviewConstraintKind,
        'version': 1,
        'answers': {'budgetEgp': 100},
      }),
      isNull,
    );

    final draft = TripDraft(
      id: '11111111-1111-1111-1111-111111111111',
      destinationId: null,
      title: 'Untitled',
      constraints: const {'party': 2},
      status: 'draft',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    );
    expect(isUbudTripPreviewDraft(draft), isFalse);
  });
}
