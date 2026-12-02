import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../build/trip_gen/trip_answers.dart';
import '../build/trip_gen/trip_demo_pricing.dart';
import '../build/trip_gen/trip_preview_draft.dart';
import '../discover/destination_list_item.dart';
import '../theme/helm_colors.dart';
import '../theme/helm_tokens.dart';
import '../theme/helm_typography.dart';
import '../widgets/helm_editorial_row.dart';
import 'trip_brief.dart';

/// Segmented Trips dashboard filter.
enum TripsDashboardFilter {
  all,
  ready,
  preparing,
}

bool tripBookingIsReady(DemoTripBooking booking) =>
    booking.status == 'confirmed';

bool tripBookingNeedsAttention(DemoTripBooking booking) =>
    booking.services.any((service) => service.status == 'needs_attention');

int tripBookingConfirmedServiceCount(DemoTripBooking booking) =>
    booking.services.where((service) => service.status == 'confirmed').length;

/// Dashboard status copy — attention uses a distinct label from Trip Brief.
String tripsDashboardStatusLabel(DemoTripBooking booking) {
  if (tripBookingIsReady(booking)) return 'Trip ready';
  if (tripBookingNeedsAttention(booking)) return 'Booking update';
  return 'Booking in progress';
}

String? tripsDashboardNightsLabel(DemoTripBooking booking) {
  final nights = booking.quote.nights;
  if (nights <= 0) return null;
  return nights == 1 ? '1 night' : '$nights nights';
}

String? tripsDashboardDestinationLabel(DemoTripBooking booking) {
  final snapshot = tryParseTripPreviewDraft(booking.constraints);
  final brief = buildTripBrief(booking, snapshot: snapshot);
  if (brief.destinationLabel != null) return brief.destinationLabel;
  if (snapshot != null) {
    return destinationChoiceLabel(snapshot.answers.destination);
  }
  return null;
}

/// Catalog slug used to join published destination photography.
String? tripsDashboardCatalogSlug(DemoTripBooking booking) {
  final snapshot = tryParseTripPreviewDraft(booking.constraints);
  if (snapshot == null) return null;
  try {
    return planFromTripPreviewDraft(snapshot).destinationSlug;
  } catch (_) {
    switch (snapshot.answers.destination) {
      case TripDestinationChoice.ubud:
      case TripDestinationChoice.surprise:
        return 'ubud';
      case TripDestinationChoice.istanbul:
        return 'istanbul';
      case TripDestinationChoice.thailand:
        return 'thailand';
    }
  }
}

/// Ready trip card — cinematic cover when catalog media resolves.
class TripsReadyTripCard extends StatelessWidget {
  const TripsReadyTripCard({
    super.key,
    required this.booking,
    required this.onOpenDetails,
    this.onOpenTripMode,
    this.cover,
  });

  final DemoTripBooking booking;
  final VoidCallback onOpenDetails;
  final VoidCallback? onOpenTripMode;
  final DestinationListItem? cover;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final destination =
        tripsDashboardDestinationLabel(booking) ?? booking.title ?? 'Trip';
    final nights = tripsDashboardNightsLabel(booking);
    final showCover = helmResolvableMediaUrl(cover?.coverImageUrl) &&
        (cover?.availableCoverAlt?.trim().isNotEmpty ?? false);
    final canOpenTripMode = onOpenTripMode != null;

    return Material(
      color: scheme.surface,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HelmRadius.lg),
        side: BorderSide(color: scheme.outlineVariant),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          InkWell(
            key: Key('trips-demo-booking-${booking.id}'),
            onTap: onOpenDetails,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (showCover)
                  AspectRatio(
                    aspectRatio: 16 / 9,
                    child: Image.network(
                      cover!.coverImageUrl!.trim(),
                      key: Key('trips-ready-cover-${booking.id}'),
                      fit: BoxFit.cover,
                      semanticLabel: cover!.availableCoverAlt,
                      errorBuilder: (context, error, stackTrace) =>
                          const SizedBox.shrink(),
                    ),
                  ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(
                    HelmSpacing.lg,
                    HelmSpacing.lg,
                    HelmSpacing.lg,
                    HelmSpacing.md,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        children: [
                          Icon(
                            Icons.check_circle_outline,
                            size: 18,
                            color: scheme.primary,
                          ),
                          const SizedBox(width: HelmSpacing.sm),
                          Expanded(
                            child: Text(
                              'Trip ready',
                              key: Key('trips-confirmed-demo-${booking.id}'),
                              style: TextStyle(
                                color: scheme.primary,
                                fontFamily: HelmFonts.outfit,
                                fontSize: HelmTypeSize.meta,
                                fontWeight: FontWeight.w600,
                                height: 1.35,
                              ),
                            ),
                          ),
                          if (nights != null)
                            Text(
                              nights,
                              style: TextStyle(
                                color: scheme.onSurfaceVariant,
                                fontFamily: HelmFonts.outfit,
                                fontSize: HelmTypeSize.meta,
                                height: 1.35,
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: HelmSpacing.sm),
                      Text(
                        destination,
                        style: TextStyle(
                          color: scheme.onSurface,
                          fontFamily: HelmFonts.fraunces,
                          fontSize: HelmTypeSize.card,
                          fontWeight: FontWeight.w600,
                          height: 1.25,
                        ),
                      ),
                      const SizedBox(height: HelmSpacing.xs),
                      Text(
                        'All your bookings are confirmed.',
                        style: TextStyle(
                          color: scheme.onSurfaceVariant,
                          fontFamily: HelmFonts.outfit,
                          fontSize: HelmTypeSize.bodySmall,
                          height: 1.35,
                        ),
                      ),
                      const SizedBox(height: HelmSpacing.md),
                      Center(
                        child: Text(
                          key: Key('trips-view-details-${booking.id}'),
                          'View trip details',
                          style: TextStyle(
                            color: scheme.primary,
                            fontFamily: HelmFonts.outfit,
                            fontSize: HelmTypeSize.action,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          if (canOpenTripMode)
            Padding(
              padding: const EdgeInsets.fromLTRB(
                HelmSpacing.lg,
                0,
                HelmSpacing.lg,
                HelmSpacing.lg,
              ),
              child: _OpenTripModeBanner(
                bookingId: booking.id,
                onPressed: onOpenTripMode!,
              ),
            ),
        ],
      ),
    );
  }
}

class _OpenTripModeBanner extends StatelessWidget {
  const _OpenTripModeBanner({
    required this.bookingId,
    required this.onPressed,
  });

  final String bookingId;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Material(
      color: scheme.primary,
      borderRadius: BorderRadius.circular(HelmRadius.md),
      child: InkWell(
        key: Key('trips-open-trip-mode-dashboard-$bookingId'),
        onTap: onPressed,
        borderRadius: BorderRadius.circular(HelmRadius.md),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: HelmSpacing.lg,
            vertical: HelmSpacing.md,
          ),
          child: Row(
            children: [
              Icon(
                Icons.lock_open_outlined,
                size: 20,
                color: scheme.onPrimary,
              ),
              const SizedBox(width: HelmSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Open Trip Mode',
                      style: TextStyle(
                        color: scheme.onPrimary,
                        fontFamily: HelmFonts.outfit,
                        fontSize: HelmTypeSize.action,
                        fontWeight: FontWeight.w600,
                        height: 1.25,
                      ),
                    ),
                    Text(
                      'Your personal travel companion',
                      style: TextStyle(
                        color: scheme.onPrimary.withValues(alpha: 0.85),
                        fontFamily: HelmFonts.outfit,
                        fontSize: HelmTypeSize.meta,
                        height: 1.35,
                      ),
                    ),
                  ],
                ),
              ),
              Icon(Icons.arrow_forward, size: 18, color: scheme.onPrimary),
            ],
          ),
        ),
      ),
    );
  }
}

/// Compact preparing trip card with segmented service confirmation progress.
class TripsPreparingTripCard extends StatelessWidget {
  const TripsPreparingTripCard({
    super.key,
    required this.booking,
    required this.onOpenDetails,
  });

  final DemoTripBooking booking;
  final VoidCallback onOpenDetails;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final destination =
        tripsDashboardDestinationLabel(booking) ?? booking.title ?? 'Trip';
    final nights = tripsDashboardNightsLabel(booking);
    final needsAttention = tripBookingNeedsAttention(booking);
    final status = tripsDashboardStatusLabel(booking);
    final confirmed = tripBookingConfirmedServiceCount(booking);
    final total = booking.services.length;
    final statusColor =
        needsAttention ? scheme.primary : scheme.onSurfaceVariant;

    return Material(
      key: Key('trips-demo-booking-${booking.id}'),
      color: scheme.surface,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HelmRadius.lg),
        side: BorderSide(
          color: needsAttention
              ? HelmColors.champagne.withValues(alpha: 0.9)
              : scheme.outlineVariant,
        ),
      ),
      child: InkWell(
        onTap: onOpenDetails,
        borderRadius: BorderRadius.circular(HelmRadius.lg),
        child: Padding(
          padding: const EdgeInsets.all(HelmSpacing.lg),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  DecoratedBox(
                    decoration: BoxDecoration(
                      color: scheme.surfaceContainerHighest,
                      borderRadius: BorderRadius.circular(HelmRadius.sm),
                    ),
                    child: SizedBox(
                      width: 40,
                      height: 40,
                      child: Icon(
                        Icons.map_outlined,
                        size: 20,
                        color: scheme.primary,
                      ),
                    ),
                  ),
                  const SizedBox(width: HelmSpacing.md),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          destination,
                          style: TextStyle(
                            color: scheme.onSurface,
                            fontFamily: HelmFonts.fraunces,
                            fontSize: HelmTypeSize.body,
                            fontWeight: FontWeight.w600,
                            height: 1.25,
                          ),
                        ),
                        if (nights != null) ...[
                          const SizedBox(height: HelmSpacing.xs),
                          Text(
                            nights,
                            style: TextStyle(
                              color: scheme.onSurfaceVariant,
                              fontFamily: HelmFonts.outfit,
                              fontSize: HelmTypeSize.meta,
                              height: 1.35,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                  Icon(
                    Icons.chevron_right,
                    color: scheme.onSurfaceVariant,
                    size: 20,
                  ),
                ],
              ),
              const SizedBox(height: HelmSpacing.md),
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(
                        needsAttention
                            ? Icons.priority_high
                            : Icons.info_outline,
                        size: 16,
                        color: needsAttention
                            ? HelmColors.champagne
                            : scheme.onSurfaceVariant,
                      ),
                      const SizedBox(width: HelmSpacing.sm),
                      Expanded(
                        child: Text(
                          status,
                          key: needsAttention
                              ? Key('trips-attention-${booking.id}')
                              : null,
                          style: TextStyle(
                            color: statusColor,
                            fontFamily: HelmFonts.outfit,
                            fontSize: HelmTypeSize.meta,
                            fontWeight: needsAttention
                                ? FontWeight.w600
                                : FontWeight.w400,
                            height: 1.35,
                          ),
                        ),
                      ),
                    ],
                  ),
                  if (total > 0) ...[
                    const SizedBox(height: HelmSpacing.xs),
                    Text(
                      '$confirmed of $total confirmed',
                      style: TextStyle(
                        color: scheme.onSurfaceVariant,
                        fontFamily: HelmFonts.outfit,
                        fontSize: HelmTypeSize.meta,
                        height: 1.35,
                      ),
                    ),
                  ],
                ],
              ),
              if (total > 0) ...[
                const SizedBox(height: HelmSpacing.md),
                _ServiceConfirmationSegments(
                  bookingId: booking.id,
                  confirmed: confirmed,
                  total: total,
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _ServiceConfirmationSegments extends StatelessWidget {
  const _ServiceConfirmationSegments({
    required this.bookingId,
    required this.confirmed,
    required this.total,
  });

  final String bookingId;
  final int confirmed;
  final int total;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Semantics(
      label: '$confirmed of $total services confirmed',
      child: Row(
        key: Key('trips-service-progress-$bookingId'),
        children: [
          for (var i = 0; i < total; i++) ...[
            if (i > 0) const SizedBox(width: HelmSpacing.xs),
            Expanded(
              child: Container(
                height: 4,
                decoration: BoxDecoration(
                  color: i < confirmed
                      ? scheme.primary
                      : scheme.outlineVariant,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// Unpaid trip request row kept in its own dashboard section.
class TripsRequestCard extends StatelessWidget {
  const TripsRequestCard({
    super.key,
    required this.request,
    this.onOpen,
  });

  final TripRequest request;
  final VoidCallback? onOpen;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Material(
      key: Key('trips-request-${request.id}'),
      color: scheme.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HelmRadius.md),
        side: BorderSide(color: scheme.outlineVariant),
      ),
      child: ListTile(
        contentPadding: const EdgeInsets.symmetric(
          horizontal: HelmSpacing.lg,
          vertical: HelmSpacing.sm,
        ),
        leading: Icon(Icons.assignment_outlined, color: scheme.primary),
        title: Text(
          request.title ?? 'Trip request',
          style: TextStyle(
            fontFamily: HelmFonts.fraunces,
            fontSize: HelmTypeSize.body,
            fontWeight: FontWeight.w600,
            color: scheme.onSurface,
          ),
        ),
        subtitle: Text(
          '${_requestStatusLabel(request.status)} · ${request.destinationSlug}\n'
          'Submitted itinerary is fixed; edit continues in Build.',
          style: TextStyle(
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.meta,
            color: scheme.onSurfaceVariant,
            height: 1.35,
          ),
        ),
        trailing: onOpen == null
            ? null
            : Icon(Icons.chevron_right, color: scheme.onSurfaceVariant),
        onTap: onOpen,
      ),
    );
  }
}

String _requestStatusLabel(String status) {
  switch (status) {
    case 'submitted':
      return 'Submitted';
    case 'under_review':
      return 'Under review';
    case 'declined':
      return 'Declined';
    default:
      return status;
  }
}

/// Editorial page heading for the Trips dashboard.
class TripsDashboardHeader extends StatelessWidget {
  const TripsDashboardHeader({super.key, required this.onRefresh});

  final VoidCallback onRefresh;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Your adventures.',
                key: const Key('trips-dashboard-heading'),
                style: TextStyle(
                  color: scheme.onSurface,
                  fontFamily: HelmFonts.fraunces,
                  fontSize: HelmTypeSize.page,
                  fontWeight: FontWeight.w600,
                  height: 1.2,
                ),
              ),
              const SizedBox(height: HelmSpacing.sm),
              Text(
                'Every journey, one place.',
                key: const Key('trips-dashboard-subtitle'),
                style: TextStyle(
                  color: scheme.onSurfaceVariant,
                  fontFamily: HelmFonts.outfit,
                  fontSize: HelmTypeSize.body,
                  height: 1.35,
                ),
              ),
            ],
          ),
        ),
        IconButton(
          key: const Key('trips-refresh'),
          tooltip: 'Refresh trips',
          onPressed: onRefresh,
          icon: const Icon(Icons.refresh),
        ),
      ],
    );
  }
}

class TripsDashboardFilterBar extends StatelessWidget {
  const TripsDashboardFilterBar({
    super.key,
    required this.value,
    required this.onChanged,
  });

  final TripsDashboardFilter value;
  final ValueChanged<TripsDashboardFilter> onChanged;

  @override
  Widget build(BuildContext context) {
    Widget chip(TripsDashboardFilter filter, String label, Key key) {
      final selected = value == filter;
      return FilterChip(
        key: key,
        label: Text(label),
        selected: selected,
        showCheckmark: false,
        onSelected: (isSelected) {
          if (isSelected) onChanged(filter);
        },
      );
    }

    return Semantics(
      label: 'Trip filters',
      child: Wrap(
        key: const Key('trips-filter-bar'),
        spacing: HelmSpacing.sm,
        runSpacing: HelmSpacing.sm,
        children: [
          chip(TripsDashboardFilter.all, 'All trips',
              const Key('trips-filter-all')),
          chip(TripsDashboardFilter.ready, 'Ready',
              const Key('trips-filter-ready')),
          chip(TripsDashboardFilter.preparing, 'Preparing',
              const Key('trips-filter-preparing')),
        ],
      ),
    );
  }
}

class TripsDashboardSectionTitle extends StatelessWidget {
  const TripsDashboardSectionTitle({
    super.key,
    required this.title,
  });

  final String title;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Text(
      title,
      style: TextStyle(
        color: scheme.onSurface,
        fontFamily: HelmFonts.fraunces,
        fontSize: HelmTypeSize.section,
        fontWeight: FontWeight.w600,
        height: 1.25,
      ),
    );
  }
}

/// Formats the paid total for Trip Brief (not the dashboard cards).
String tripsBriefPaidTotalLabel(DemoTripBooking booking) =>
    formatDemoEgp(booking.quote.totalEgp);
