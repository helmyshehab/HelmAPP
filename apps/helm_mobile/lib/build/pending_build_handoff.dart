import 'trip_gen/route_intent.dart';
import 'trip_gen/trip_answers.dart';
import 'trip_gen/trip_preview_draft.dart';

/// Why a guest was sent to Profile before Build can continue.
enum PendingBuildHandoffKind {
  destination,
  package,
  newJourney,
  moneyTakesYou,
}

/// Destination, package, or fresh questionnaire a guest selected before sign-in.
class PendingBuildHandoff {
  const PendingBuildHandoff.destination(
    this.destination, {
    this.interests = const {},
    this.originatingAreaSlug,
    this.destinationGroupId,
    this.routeIntent,
    this.selectedAreaSlugs = const [],
  })  : packageSnapshot = null,
        kind = PendingBuildHandoffKind.destination;

  const PendingBuildHandoff.package(this.packageSnapshot)
      : destination = null,
        interests = const {},
        originatingAreaSlug = null,
        destinationGroupId = null,
        routeIntent = null,
        selectedAreaSlugs = const [],
        kind = PendingBuildHandoffKind.package;

  const PendingBuildHandoff.newJourney()
      : destination = null,
        packageSnapshot = null,
        interests = const {},
        originatingAreaSlug = null,
        destinationGroupId = null,
        routeIntent = null,
        selectedAreaSlugs = const [],
        kind = PendingBuildHandoffKind.newJourney;

  const PendingBuildHandoff.moneyTakesYou()
      : destination = null,
        packageSnapshot = null,
        interests = const {},
        originatingAreaSlug = null,
        destinationGroupId = null,
        routeIntent = null,
        selectedAreaSlugs = const [],
        kind = PendingBuildHandoffKind.moneyTakesYou;

  final PendingBuildHandoffKind kind;
  final TripDestinationChoice? destination;
  final TripPreviewDraftSnapshot? packageSnapshot;

  /// Explore interest chips carried into Build after Profile sign-in.
  final Set<TripInterest> interests;

  /// Area the traveler tapped Build from (e.g. ubud).
  final String? originatingAreaSlug;

  /// Explore group id when entering from a grouped destination.
  final String? destinationGroupId;

  /// Optional route intent already chosen before Profile (rare).
  final TripRouteIntent? routeIntent;

  /// Areas chosen before Profile when resuming mid-route-intent.
  final List<String> selectedAreaSlugs;
}
