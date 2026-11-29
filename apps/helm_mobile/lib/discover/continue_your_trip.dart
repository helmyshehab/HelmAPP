import 'package:helm_api_client/helm_api_client.dart';

import '../build/draft_title_patch.dart';
import '../tabs/trip_brief.dart';

/// Why Explore surfaces a single “Continue your trip” card.
enum ContinueTripKind {
  /// Booking with at least one service in `needs_attention`.
  needsAttention,

  /// Paid booking still waiting on Helm (`pending_confirmation`).
  awaitingConfirmation,

  /// Editable private draft (`status == draft`).
  draft,
}

/// One actionable resume target for the signed-in traveler.
class ContinueYourTripItem {
  const ContinueYourTripItem._({
    required this.kind,
    required this.title,
    required this.body,
    required this.actionLabel,
    this.booking,
    this.draft,
  });

  factory ContinueYourTripItem.needsAttention(DemoTripBooking booking) {
    final attention = booking.services
        .where((service) => service.status == 'needs_attention')
        .toList(growable: false);
    final serviceLabels = [
      for (final service in attention) tripBriefServiceLabel(service),
    ];
    final String body;
    if (serviceLabels.length == 1) {
      body = attention.first.kind == 'transfers'
          ? 'Your airport transfer needs attention.'
          : 'Needs your attention: ${serviceLabels.first}.';
    } else if (serviceLabels.length > 1) {
      body = 'Needs your attention: ${serviceLabels.join(', ')}.';
    } else {
      body = 'A service on this trip needs your attention.';
    }
    return ContinueYourTripItem._(
      kind: ContinueTripKind.needsAttention,
      title: _bookingTitle(booking),
      body: body,
      actionLabel: 'Review trip',
      booking: booking,
    );
  }

  factory ContinueYourTripItem.awaitingConfirmation(DemoTripBooking booking) {
    final explanation = buildTripBrief(booking).pendingExplanation;
    return ContinueYourTripItem._(
      kind: ContinueTripKind.awaitingConfirmation,
      title: _bookingTitle(booking),
      body: explanation ??
          'Helm is confirming your remaining services. There is nothing you '
              'need to do right now — this trip will update when confirmations '
              'are ready.',
      actionLabel: 'View trip',
      booking: booking,
    );
  }

  factory ContinueYourTripItem.draft(TripDraft draft) {
    return ContinueYourTripItem._(
      kind: ContinueTripKind.draft,
      title: draftListLabel(draft),
      body: 'Pick up your saved plan where you left off.',
      actionLabel: 'Continue planning',
      draft: draft,
    );
  }

  final ContinueTripKind kind;
  final String title;
  final String body;
  final String actionLabel;
  final DemoTripBooking? booking;
  final TripDraft? draft;

  /// Booking id when the action opens Trip Brief; otherwise null.
  String? get bookingId => booking?.id;

  /// Draft id when the action reopens Build; otherwise null.
  String? get draftId => draft?.id;

  /// True when the CTA has a concrete navigation target.
  bool get hasValidDestination {
    switch (kind) {
      case ContinueTripKind.needsAttention:
      case ContinueTripKind.awaitingConfirmation:
        final id = booking?.id.trim();
        return id != null && id.isNotEmpty;
      case ContinueTripKind.draft:
        final id = draft?.id.trim();
        return id != null && id.isNotEmpty;
    }
  }
}

String _bookingTitle(DemoTripBooking booking) {
  final title = booking.title?.trim();
  if (title != null && title.isNotEmpty) return title;
  return 'Your trip';
}

bool _bookingNeedsAttention(DemoTripBooking booking) {
  return booking.services.any((service) => service.status == 'needs_attention');
}

int _compareIsoNewestFirst(String a, String b) => b.compareTo(a);

/// Picks at most one resume target using Explore priority + timestamp ties.
///
/// Priority:
/// 1. Booking with a service that needs attention (newest [DemoTripBooking.createdAt])
/// 2. Booking awaiting Helm confirmation (newest [DemoTripBooking.createdAt])
/// 3. Editable saved draft (newest [TripDraft.updatedAt])
///
/// Returns null when nothing is eligible or the winner lacks a valid destination.
ContinueYourTripItem? selectContinueYourTrip({
  required List<DemoTripBooking> bookings,
  required List<TripDraft> drafts,
}) {
  final attentionBookings = bookings
      .where(_bookingNeedsAttention)
      .where((booking) => booking.id.trim().isNotEmpty)
      .toList(growable: false);
  if (attentionBookings.isNotEmpty) {
    final sorted = [...attentionBookings]
      ..sort((a, b) => _compareIsoNewestFirst(a.createdAt, b.createdAt));
    final item = ContinueYourTripItem.needsAttention(sorted.first);
    return item.hasValidDestination ? item : null;
  }

  final awaitingBookings = bookings
      .where((booking) => booking.status == 'pending_confirmation')
      .where((booking) => !_bookingNeedsAttention(booking))
      .where((booking) => booking.id.trim().isNotEmpty)
      .toList(growable: false);
  if (awaitingBookings.isNotEmpty) {
    final sorted = [...awaitingBookings]
      ..sort((a, b) => _compareIsoNewestFirst(a.createdAt, b.createdAt));
    final item = ContinueYourTripItem.awaitingConfirmation(sorted.first);
    return item.hasValidDestination ? item : null;
  }

  final editableDrafts = drafts
      .where((draft) => draft.status == 'draft')
      .where((draft) => draft.id.trim().isNotEmpty)
      .toList(growable: false);
  if (editableDrafts.isNotEmpty) {
    final sorted = [...editableDrafts]
      ..sort((a, b) => _compareIsoNewestFirst(a.updatedAt, b.updatedAt));
    final item = ContinueYourTripItem.draft(sorted.first);
    return item.hasValidDestination ? item : null;
  }

  return null;
}
