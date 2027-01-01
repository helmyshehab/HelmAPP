import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/pending_build_handoff.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';

void main() {
  test('expires and rejects malformed pending guest intent', () {
    final now = DateTime.utc(2027);
    const original = PendingBuildHandoff.destination(
      TripDestinationChoice.thailand,
      originatingAreaSlug: 'phuket',
      destinationGroupId: 'thailand',
      interests: {TripInterest.food},
    );
    final encoded = original.encodeForRefresh(now: now);
    final restored = PendingBuildHandoff.decodeForRefresh(
      encoded,
      now: now.add(const Duration(minutes: 10)),
    );
    expect(restored?.originatingAreaSlug, 'phuket');
    expect(restored?.interests, {TripInterest.food});
    expect(
        PendingBuildHandoff.decodeForRefresh(
          encoded,
          now: now.add(const Duration(hours: 1)),
        ),
        isNull);
    expect(PendingBuildHandoff.decodeForRefresh('{invalid', now: now), isNull);
  });
}
