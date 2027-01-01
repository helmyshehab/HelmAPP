import 'dart:convert';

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
        packageSlug = null,
        kind = PendingBuildHandoffKind.destination;

  const PendingBuildHandoff.package(this.packageSnapshot, {this.packageSlug})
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
        packageSlug = null,
        interests = const {},
        originatingAreaSlug = null,
        destinationGroupId = null,
        routeIntent = null,
        selectedAreaSlugs = const [],
        kind = PendingBuildHandoffKind.newJourney;

  const PendingBuildHandoff.moneyTakesYou()
      : destination = null,
        packageSnapshot = null,
        packageSlug = null,
        interests = const {},
        originatingAreaSlug = null,
        destinationGroupId = null,
        routeIntent = null,
        selectedAreaSlugs = const [],
        kind = PendingBuildHandoffKind.moneyTakesYou;

  final PendingBuildHandoffKind kind;
  final TripDestinationChoice? destination;
  final TripPreviewDraftSnapshot? packageSnapshot;
  final String? packageSlug;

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

  static const _lifetime = Duration(hours: 1);
  static final _publicSlug = RegExp(r'^[a-z0-9]+(?:-[a-z0-9]+)*$');

  /// Store public identifiers and pre-sign-in choices only. In particular,
  /// the package preview is fetched afresh after a browser restart.
  String? encodeForRefresh({DateTime? now}) {
    if (kind == PendingBuildHandoffKind.package && packageSlug == null) {
      return null;
    }
    return jsonEncode({
      'kind': kind.name,
      'createdAt': (now ?? DateTime.now()).millisecondsSinceEpoch,
      if (kind == PendingBuildHandoffKind.destination) ...{
        'destination': destination?.name,
        'area': originatingAreaSlug,
        'group': destinationGroupId,
        'interests': interests.map((interest) => interest.name).toList(),
      },
      if (kind == PendingBuildHandoffKind.package) 'package': packageSlug,
    });
  }

  static PendingBuildHandoff? decodeForRefresh(String? value, {DateTime? now}) {
    if (value == null) return null;
    try {
      final json = jsonDecode(value) as Map<String, dynamic>;
      final createdAt = json['createdAt'] as int;
      final elapsed =
          (now ?? DateTime.now()).millisecondsSinceEpoch - createdAt;
      if (elapsed < 0 || elapsed >= _lifetime.inMilliseconds) return null;
      switch (PendingBuildHandoffKind.values.byName(json['kind'] as String)) {
        case PendingBuildHandoffKind.destination:
          final area = json['area'] as String;
          final group = json['group'] as String;
          if (!_validSlug(area) || !_validSlug(group)) return null;
          return PendingBuildHandoff.destination(
            TripDestinationChoice.values.byName(json['destination'] as String),
            originatingAreaSlug: area,
            destinationGroupId: group,
            interests: (json['interests'] as List<dynamic>)
                .map((interest) =>
                    TripInterest.values.byName(interest as String))
                .toSet(),
          );
        case PendingBuildHandoffKind.package:
          final slug = json['package'] as String;
          return _validSlug(slug)
              ? PendingBuildHandoff.package(null, packageSlug: slug)
              : null;
        case PendingBuildHandoffKind.newJourney:
          return const PendingBuildHandoff.newJourney();
        case PendingBuildHandoffKind.moneyTakesYou:
          return const PendingBuildHandoff.moneyTakesYou();
      }
    } on FormatException {
      return null;
    } on TypeError {
      return null;
    } on ArgumentError {
      return null;
    }
  }

  static bool _validSlug(String value) =>
      value.length <= 128 && _publicSlug.hasMatch(value);
}
