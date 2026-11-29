import 'trip_gen/trip_answers.dart';
import 'trip_gen/trip_preview_draft.dart';

/// Why a guest was sent to Profile before Build can continue.
enum PendingBuildHandoffKind {
  destination,
  package,
  newJourney,
}

/// Destination, package, or fresh questionnaire a guest selected before sign-in.
class PendingBuildHandoff {
  const PendingBuildHandoff.destination(this.destination)
      : packageSnapshot = null,
        kind = PendingBuildHandoffKind.destination;

  const PendingBuildHandoff.package(this.packageSnapshot)
      : destination = null,
        kind = PendingBuildHandoffKind.package;

  const PendingBuildHandoff.newJourney()
      : destination = null,
        packageSnapshot = null,
        kind = PendingBuildHandoffKind.newJourney;

  final PendingBuildHandoffKind kind;
  final TripDestinationChoice? destination;
  final TripPreviewDraftSnapshot? packageSnapshot;
}
