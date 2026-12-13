import 'trip_gen/planner_rollout.dart';
import 'trip_gen/thailand_expansion_demo_screen.dart';
import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../auth/traveler_session.dart';
import 'draft_editor_screen.dart';
import 'trip_gen/phuket_planner_draft_answers.dart';
import 'trip_gen/phuket_planner_eligibility.dart';
import 'trip_gen/phuket_trip_preview.dart';
import 'trip_gen/thailand_trip_preview.dart';
import 'trip_gen/trip_answers.dart';
import 'trip_gen/trip_flow_routes.dart';
import 'trip_gen/trip_preview_draft.dart';
import 'trip_gen/trip_preview_screen.dart';

/// Reopens an exact private draft through the existing Build preview or editor.
Future<void> openTripDraft({
  required BuildContext context,
  required TripDraft draft,
  required TravelerAuth auth,
  required HelmApiClient apiClient,
  required String ownerUserId,
  bool allowDemoStaffConfirmation = false,
  VoidCallback? onExitToExplore,
  VoidCallback? onOpenTrips,
  ValueChanged<DemoTripBooking>? onViewBookingInTrips,
  VoidCallback? onDraftsChanged,
  ValueChanged<TripAnswers>? onAnswersChanged,
}) async {
  if (draft.constraints['kind'] == thailandExpansionDemoDraftKind) {
    final request = draft.constraints['request'];
    if (!PlannerRollout.isThailandExpansionDemoEnabled || request is! Map) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('This sample trip is available in the Thailand test build.')),
      );
      return;
    }
    await Navigator.of(context).push<void>(MaterialPageRoute(
      settings: const RouteSettings(name: tripPreviewRouteName),
      builder: (_) => ThailandExpansionDemoScreen(
        apiClient: apiClient, auth: auth, draftId: draft.id,
        request: Map<String, dynamic>.from(request),
        onOpenTrips: onOpenTrips,
        onDraftsChanged: onDraftsChanged,
      ),
    ));
    return;
  }
  if (isPhuketPlannerDraftConstraints(draft.constraints)) {
    final snapshot = tryParseUbudTripPreviewDraft(draft.constraints);
    final restored = tripAnswersFromPlannerDraftContent(
      draft.constraints['phuket'] is Map
          ? Map<String, dynamic>.from(draft.constraints['phuket'] as Map)
          : Map<String, dynamic>.from(draft.constraints),
      base: snapshot?.answers ??
          const TripAnswers(destination: TripDestinationChoice.thailand),
    );
    await Navigator.of(context).push<void>(MaterialPageRoute(
      settings: const RouteSettings(name: tripPreviewRouteName),
      builder: (_) => PhuketTripPreview(
        answers: restored,
        apiClient: apiClient,
        auth: auth,
        draftId: draft.id,
        onExitToExplore: onExitToExplore,
        onOpenTrips: onOpenTrips,
        onDraftsChanged: onDraftsChanged,
      ),
    ));
    return;
  }
  final snapshot = tryParseUbudTripPreviewDraft(draft.constraints);
  if (snapshot?.answers.destination == TripDestinationChoice.thailand) {
    await Navigator.of(context).push<void>(MaterialPageRoute(
      settings: const RouteSettings(name: tripPreviewRouteName),
      builder: (_) => ThailandTripPreview(
        answers: snapshot!.answers,
        apiClient: apiClient,
        auth: auth,
        draftId: draft.id,
        snapshot: snapshot,
        onExitToExplore: onExitToExplore,
        onOpenTrips: onOpenTrips,
        onViewBookingInTrips: onViewBookingInTrips,
        onDraftsChanged: onDraftsChanged,
      ),
    ));
    return;
  }
  if (snapshot != null) {
    final plan = planFromUbudTripPreviewDraft(snapshot);
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        settings: const RouteSettings(name: tripPreviewRouteName),
        builder: (_) => TripPreviewScreen(
          plan: plan,
          auth: auth,
          apiClient: apiClient,
          draftId: draft.id,
          initialFlightId: snapshot.flightId,
          initialHotelSlug: snapshot.hotelSlug,
          initialIncludedActivitySlugs: snapshot.includedActivitySlugs,
          initialOvernightStops: snapshot.overnightStops,
          allowDemoStaffConfirmation: allowDemoStaffConfirmation,
          onExitToExplore: onExitToExplore,
          onOpenTrips: onOpenTrips,
          onViewBookingInTrips: onViewBookingInTrips,
          onDraftsChanged: onDraftsChanged,
          onAnswersChanged: onAnswersChanged,
        ),
      ),
    );
    return;
  }

  await Navigator.of(context).push(
    MaterialPageRoute<void>(
      builder: (_) => DraftEditorScreen(
        apiClient: apiClient,
        auth: auth,
        draftId: draft.id,
        ownerUserId: ownerUserId,
      ),
    ),
  );
}
