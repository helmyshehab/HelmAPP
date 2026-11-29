import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/build/build_draft_card_meta.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_draft.dart';

TripDraft _draft({
  String title = 'Saved trip',
  Map<String, dynamic>? constraints,
  String updatedAt = '2026-01-02T00:00:00.000Z',
}) {
  return TripDraft(
    id: '11111111-1111-1111-1111-111111111111',
    title: title,
    constraints: constraints ?? const {},
    status: 'draft',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: updatedAt,
  );
}

void main() {
  test('formats updatedAt as a UTC calendar date', () {
    expect(
      formatDraftUpdatedLabel('2026-01-02T00:00:00.000Z'),
      'Updated 2 Jan 2026',
    );
    expect(formatDraftUpdatedLabel('not-a-date'), isNull);
  });

  test('blank constraints yield no travel meta', () {
    expect(formatDraftTravelMeta(_draft()), isNull);
  });

  test('nights-only preview shows destination and nights only', () {
    final snapshot = TripPreviewDraftSnapshot(
      answers: const TripAnswers(
        budgetEgp: 40000,
        travelerCount: 2,
        nights: 5,
        dateMode: TripDateMode.nightsOnly,
      ),
      flightId: 'flight-a',
      hotelSlug: 'hotel-a',
      includedActivitySlugs: const {},
      dayStopSlugs: const [],
    );
    final draft = _draft(constraints: snapshot.toConstraints());
    expect(formatDraftTravelMeta(draft), 'Ubud · 5 nights');
  });

  test('exact dates and preferred month use verified answer fields only', () {
    final exact = TripPreviewDraftSnapshot(
      answers: TripAnswers(
        budgetEgp: 40000,
        travelerCount: 2,
        nights: 4,
        destination: TripDestinationChoice.istanbul,
        dateMode: TripDateMode.exactDates,
        exactStartDate: DateTime.utc(2026, 3, 10),
        exactEndDate: DateTime.utc(2026, 3, 14),
      ),
      flightId: 'flight-a',
      hotelSlug: 'hotel-a',
      includedActivitySlugs: const {},
      dayStopSlugs: const [],
      constraintKind: tripPreviewConstraintKind,
    );
    expect(
      formatDraftTravelMeta(_draft(constraints: exact.toConstraints())),
      'Istanbul · 4 nights · 10 Mar 2026 – 14 Mar 2026',
    );

    final month = TripPreviewDraftSnapshot(
      answers: const TripAnswers(
        budgetEgp: 40000,
        travelerCount: 2,
        nights: 3,
        dateMode: TripDateMode.preferredMonth,
        preferredMonth: 9,
      ),
      flightId: 'flight-a',
      hotelSlug: 'hotel-a',
      includedActivitySlugs: const {},
      dayStopSlugs: const [],
    );
    expect(
      formatDraftTravelMeta(_draft(constraints: month.toConstraints())),
      'Ubud · 3 nights · Sep',
    );
  });
}
