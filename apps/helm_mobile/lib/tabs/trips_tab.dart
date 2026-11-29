import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:http/http.dart' as http;

import '../auth/traveler_session.dart';
import '../build/trip_gen/trip_demo_pricing.dart';
import '../build/trip_gen/trip_preview_draft.dart';
import '../config/api_config.dart';
import '../support/support_conversation_page.dart';
import '../theme/helm_tokens.dart';
import 'booking_timeline.dart';
import 'trip_brief.dart';

class TripsTab extends StatefulWidget {
  const TripsTab(
      {super.key, required this.auth, this.apiClient, this.onOpenTrip});

  final TravelerAuth auth;
  final HelmApiClient? apiClient;
  final ValueChanged<TripPreviewDraftSnapshot>? onOpenTrip;

  @override
  State<TripsTab> createState() => _TripsTabState();
}

class _TripsTabState extends State<TripsTab> {
  http.Client? _ownedClient;
  late final HelmApiClient _api;
  List<DemoTripBooking> _bookings = const [];
  List<TripRequest> _requests = const [];
  bool _loading = false;
  bool _failed = false;
  late int _generation;

  @override
  void initState() {
    super.initState();
    _generation = widget.auth.authGeneration;
    _api = widget.apiClient ??
        HelmApiClient(
          baseUrl: ApiConfig.apiBaseUrl,
          httpClient: _ownedClient = http.Client(),
        );
    widget.auth.sessionListenable.addListener(_onSessionChanged);
    _load();
  }

  void _onSessionChanged() {
    if (_generation == widget.auth.authGeneration) return;
    _generation = widget.auth.authGeneration;
    _load();
  }

  Future<void> _load() async {
    final session = widget.auth.session;
    final generation = _generation;
    setState(() {
      _bookings = const [];
      _requests = const [];
      _loading = session != null;
      _failed = false;
    });
    if (session == null) return;
    try {
      final bookings =
          await _api.listDemoTripBookings(accessToken: session.accessToken);
      final requests =
          await _api.listTripRequests(accessToken: session.accessToken);
      if (!mounted || generation != _generation) return;
      setState(() {
        _bookings = bookings;
        _requests = requests;
        _loading = false;
      });
    } catch (_) {
      if (!mounted || generation != _generation) return;
      setState(() {
        _failed = true;
        _loading = false;
      });
    }
  }

  @override
  void dispose() {
    widget.auth.sessionListenable.removeListener(_onSessionChanged);
    _ownedClient?.close();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (widget.auth.session == null) {
      return const Center(child: Text('Sign in from Build to see your trips.'));
    }
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_failed) {
      return Center(
          child: OutlinedButton(
              onPressed: _load, child: const Text('Retry loading trips')));
    }
    if (_bookings.isEmpty && _requests.isEmpty) {
      return const Center(child: Text('No trips or requests yet'));
    }

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Align(
          alignment: Alignment.centerRight,
          child: TextButton.icon(
              onPressed: _load,
              icon: const Icon(Icons.refresh),
              label: const Text('Refresh trips')),
        ),
        for (final request in _requests) _requestCard(request),
        for (final booking in _bookings) _bookingCard(booking),
      ],
    );
  }

  Widget _requestCard(TripRequest request) {
    final snapshot = tryParseTripPreviewDraft(request.constraints);
    return Card(
      key: Key('trips-request-${request.id}'),
      child: ListTile(
        leading: const Icon(Icons.assignment_outlined),
        title: Text(request.title ?? 'Trip request'),
        subtitle: Text(
          '${_requestStatusLabel(request.status)} · ${request.destinationSlug}\n'
          'Submitted itinerary is fixed; edit continues in Build.',
        ),
        trailing: snapshot != null ? const Icon(Icons.chevron_right) : null,
        onTap: snapshot == null
            ? null
            : () => _openSubmittedItinerary(context, request, snapshot),
      ),
    );
  }

  Future<void> _openSubmittedItinerary(
    BuildContext context,
    TripRequest request,
    TripPreviewDraftSnapshot snapshot,
  ) async {
    final plan = planFromTripPreviewDraft(snapshot);
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => Scaffold(
          appBar: AppBar(title: Text(request.title ?? 'Submitted itinerary')),
          body: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Text(
                _requestStatusLabel(request.status),
                key: const Key('trips-request-status'),
                style: Theme.of(context).textTheme.titleMedium,
              ),
              const SizedBox(height: 8),
              Text('Destination: ${request.destinationSlug}'),
              Text('Hotel: ${snapshot.hotelSlug}'),
              Text(
                'Included: ${snapshot.includedActivitySlugs.isEmpty ? '—' : snapshot.includedActivitySlugs.join(', ')}',
              ),
              const SizedBox(height: 16),
              for (final day in plan.days) ...[
                Text(day.title, style: Theme.of(context).textTheme.titleSmall),
                if (day.stops.isEmpty) const Text('Open time'),
                for (final stop in day.stops) Text(stop.place.nameEn),
                const SizedBox(height: 12),
              ],
              const Text(
                'This is the submitted copy. Keep editing your private draft in Build.',
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _bookingCard(DemoTripBooking booking) {
    final tripReady = booking.status == 'confirmed';
    final confirmedCount =
        booking.services.where((service) => service.status == 'confirmed').length;
    return Card(
      key: Key('trips-demo-booking-${booking.id}'),
      child: ListTile(
        key: tripReady ? const Key('trips-confirmed-demo') : null,
        leading: const Icon(Icons.map_outlined),
        title: Text(booking.title ?? 'Ubud demo trip'),
        subtitle: Text(
          '${bookingPhaseLabel(booking)} · '
          '$confirmedCount of ${booking.services.length} services confirmed\n'
          '${formatDemoEgp(booking.quote.totalEgp)}',
        ),
        trailing: const Icon(Icons.chevron_right),
        onTap: () => _openBookingDetail(context, booking),
      ),
    );
  }

  Future<void> _openBookingDetail(
    BuildContext context,
    DemoTripBooking booking,
  ) async {
    final session = widget.auth.session;
    if (session == null) return;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => BookingDetailScreen(
          booking: booking,
          api: _api,
          auth: widget.auth,
          accessToken: session.accessToken,
          onOpenTrip: widget.onOpenTrip,
        ),
      ),
    );
  }
}

/// Trip Brief for a paid demo booking — shared by Trips and Explore resume.
class BookingDetailScreen extends StatefulWidget {
  const BookingDetailScreen({
    super.key,
    required this.booking,
    required this.api,
    required this.auth,
    required this.accessToken,
    this.onOpenTrip,
  });

  final DemoTripBooking booking;
  final HelmApiClient api;
  final TravelerAuth auth;
  final String accessToken;
  final ValueChanged<TripPreviewDraftSnapshot>? onOpenTrip;

  @override
  State<BookingDetailScreen> createState() => _BookingDetailScreenState();
}

class _BookingDetailScreenState extends State<BookingDetailScreen> {
  late DemoTripBooking _booking;
  String? _docError;
  bool _openingDoc = false;
  late int _generation;
  DialogRoute<void>? _documentRoute;

  @override
  void initState() {
    super.initState();
    _booking = widget.booking;
    _generation = widget.auth.authGeneration;
    widget.auth.sessionListenable.addListener(_onAuthChanged);
  }

  void _onAuthChanged() {
    if (!mounted || _generation == widget.auth.authGeneration) return;
    _generation = widget.auth.authGeneration;
    final navigator = Navigator.of(context);
    final document = _documentRoute;
    if (document != null && document.isActive) {
      document.navigator?.removeRoute(document);
    }
    final booking = ModalRoute.of(context);
    if (booking != null && booking.isActive) navigator.removeRoute(booking);
  }

  @override
  void dispose() {
    widget.auth.sessionListenable.removeListener(_onAuthChanged);
    super.dispose();
  }

  Future<void> _refresh() async {
    final booking = await widget.api.getDemoTripBooking(
      accessToken: widget.accessToken,
      bookingId: _booking.id,
    );
    if (!mounted) return;
    setState(() => _booking = booking);
  }

  Future<void> _contactHelm({DemoBookingService? service}) async {
    if (!mounted) return;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => SupportConversationPage(
          api: widget.api,
          accessToken: widget.accessToken,
          bookingId: _booking.id,
          bookingTitle: _booking.title,
          initialDraft:
              service == null ? '' : tripBriefSupportStarter(service),
        ),
      ),
    );
  }

  Future<void> _openDocument(DemoBookingService service) async {
    if (_openingDoc ||
        service.status != 'confirmed' ||
        !service.document.available) {
      return;
    }
    final generation = _generation;
    setState(() {
      _openingDoc = true;
      _docError = null;
    });
    try {
      final download = await widget.api.getDemoBookingServiceDocument(
        accessToken: widget.accessToken,
        bookingId: _booking.id,
        serviceId: service.id,
      );
      if (!mounted || generation != _generation) return;
      final image = download.contentType.startsWith('image/')
          ? NetworkImage(download.url)
          : null;
      final navigator = Navigator.of(context, rootNavigator: true);
      final route = DialogRoute<void>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          key: Key('trips-doc-dialog-${service.id}'),
          title: Text(download.fileName),
          content: image == null
              ? const Text('Copy the link to open this document in your browser.')
              : SizedBox(
                  width: 520,
                  height: MediaQuery.sizeOf(dialogContext).height * 0.55,
                  child: InteractiveViewer(
                    child: Image(
                      key: Key('trips-doc-image-${service.id}'),
                      image: image,
                      fit: BoxFit.contain,
                      semanticLabel: download.fileName,
                      frameBuilder: (context, child, frame, synchronous) =>
                          synchronous || frame != null
                              ? child
                              : const Center(child: CircularProgressIndicator()),
                      errorBuilder: (context, error, stackTrace) => const Center(
                        child: Text('Could not display this image. Close and try again.'),
                      ),
                    ),
                  ),
                ),
          actions: [
            TextButton(
              onPressed: () async {
                try {
                  await Clipboard.setData(ClipboardData(text: download.url));
                } catch (_) {
                  if (dialogContext.mounted) {
                    ScaffoldMessenger.maybeOf(dialogContext)?.showSnackBar(
                      const SnackBar(content: Text('Could not copy the document link.')),
                    );
                  }
                  return;
                }
                if (!dialogContext.mounted) return;
                final messenger = ScaffoldMessenger.maybeOf(dialogContext);
                Navigator.of(dialogContext).pop();
                messenger?.showSnackBar(
                  const SnackBar(content: Text('Document link copied.')),
                );
              },
              child: const Text('Copy link'),
            ),
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(),
              child: const Text('Close'),
            ),
          ],
        ),
      );
      _documentRoute = route;
      try {
        await navigator.push(route);
      } finally {
        _documentRoute = null;
        if (image != null) await image.evict();
      }
    } catch (_) {
      if (mounted) {
        setState(() => _docError = 'Could not open this document.');
      }
    } finally {
      if (mounted) setState(() => _openingDoc = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final snapshot = tryParseTripPreviewDraft(_booking.constraints);
    final brief = buildTripBrief(_booking, snapshot: snapshot);
    final theme = Theme.of(context);
    final textTheme = theme.textTheme;

    return Scaffold(
      appBar: AppBar(
        title: Text(_booking.title ?? 'Trip booking'),
        actions: [
          IconButton(
            onPressed: _refresh,
            icon: const Icon(Icons.refresh),
            tooltip: 'Refresh booking',
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(HelmSpacing.screen),
        children: [
          if (brief.destinationLabel != null) ...[
            Text(
              brief.destinationLabel!,
              key: const Key('trips-brief-destination'),
              style: textTheme.headlineSmall,
            ),
            const SizedBox(height: HelmSpacing.xs),
          ],
          if (brief.datesLabel != null) ...[
            Text(
              brief.datesLabel!,
              key: const Key('trips-brief-dates'),
              style: textTheme.bodyLarge?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
            const SizedBox(height: HelmSpacing.sm),
          ],
          Text(
            brief.statusLabel,
            key: const Key('trips-booking-status'),
            style: textTheme.titleLarge,
          ),
          const SizedBox(height: HelmSpacing.xs),
          Text(
            formatDemoEgp(_booking.quote.totalEgp),
            style: textTheme.bodyMedium?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
          if (brief.pendingExplanation != null) ...[
            const SizedBox(height: HelmSpacing.md),
            Text(
              brief.pendingExplanation!,
              key: const Key('trips-brief-pending'),
              style: textTheme.bodyMedium,
            ),
          ],
          if (brief.primaryAction != null) ...[
            const SizedBox(height: HelmSpacing.lg),
            FilledButton(
              key: const Key('trips-open-trip-mode'),
              onPressed: snapshot == null
                  ? null
                  : () => widget.onOpenTrip?.call(snapshot),
              child: Text(
                tripBriefPrimaryActionLabel(brief.primaryAction!),
              ),
            ),
          ],
          const SizedBox(height: HelmSpacing.xl),
          BookingTimeline(booking: _booking),
          if (brief.nextUpcoming != null) ...[
            const SizedBox(height: HelmSpacing.xl),
            Text('Up next', style: textTheme.titleMedium),
            const SizedBox(height: HelmSpacing.sm),
            _UpcomingCard(item: brief.nextUpcoming!),
          ],
          if (brief.itineraryDays.isNotEmpty) ...[
            const SizedBox(height: HelmSpacing.lg),
            ExpansionTile(
              key: const Key('trips-brief-full-itinerary'),
              tilePadding: EdgeInsets.zero,
              childrenPadding: const EdgeInsets.only(bottom: HelmSpacing.md),
              title: Text('Full itinerary', style: textTheme.titleMedium),
              children: [
                for (final day in brief.itineraryDays) ...[
                  Align(
                    alignment: Alignment.centerLeft,
                    child: Text(
                      day.title,
                      style: textTheme.titleSmall,
                    ),
                  ),
                  if (day.stops.isEmpty)
                    const Align(
                      alignment: Alignment.centerLeft,
                      child: Text('Open time'),
                    ),
                  for (final stop in day.stops)
                    Align(
                      alignment: Alignment.centerLeft,
                      child: Text(stop.place.nameEn),
                    ),
                  const SizedBox(height: HelmSpacing.md),
                ],
              ],
            ),
          ],
          const SizedBox(height: HelmSpacing.xl),
          Text('Services', style: textTheme.titleMedium),
          const SizedBox(height: HelmSpacing.sm),
          for (final item in brief.services) ...[
            _ServiceBriefTile(
              item: item,
              openingDoc: _openingDoc,
              onOpenDocument: () => _openDocument(item.service),
              onContactHelm: () => _contactHelm(service: item.service),
            ),
            const SizedBox(height: HelmSpacing.md),
          ],
          if (_docError != null) Text(_docError!),
          const SizedBox(height: HelmSpacing.lg),
          OutlinedButton(
            key: const Key('trips-get-help'),
            onPressed: () => _contactHelm(),
            child: const Text('Contact Helm'),
          ),
        ],
      ),
    );
  }
}

class _UpcomingCard extends StatelessWidget {
  const _UpcomingCard({required this.item});

  final TripBriefUpcomingItem item;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Semantics(
      container: true,
      label: [
        item.title,
        if (item.whenLabel != null) item.whenLabel!,
        if (item.locationLabel != null) item.locationLabel!,
      ].join(', '),
      child: Container(
        key: const Key('trips-brief-up-next'),
        width: double.infinity,
        padding: const EdgeInsets.all(HelmSpacing.lg),
        decoration: BoxDecoration(
          color: theme.colorScheme.surface,
          borderRadius: BorderRadius.circular(HelmRadius.md),
          border: Border.all(color: theme.colorScheme.outlineVariant),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(item.title, style: theme.textTheme.titleSmall),
            if (item.whenLabel != null) ...[
              const SizedBox(height: HelmSpacing.xs),
              Text(
                item.whenLabel!,
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ],
            if (item.locationLabel != null &&
                item.locationLabel != item.title) ...[
              const SizedBox(height: HelmSpacing.xs),
              Text(
                item.locationLabel!,
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _ServiceBriefTile extends StatelessWidget {
  const _ServiceBriefTile({
    required this.item,
    required this.openingDoc,
    required this.onOpenDocument,
    required this.onContactHelm,
  });

  final TripBriefService item;
  final bool openingDoc;
  final VoidCallback onOpenDocument;
  final VoidCallback onContactHelm;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final service = item.service;
    final statusStyle = theme.textTheme.labelLarge?.copyWith(
      color: theme.colorScheme.onSurface,
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        LayoutBuilder(
          builder: (context, constraints) {
            final stacked = constraints.maxWidth < 360 ||
                MediaQuery.textScalerOf(context).scale(14) > 18;
            final status = Text(
              item.statusLabel,
              key: Key('trips-service-status-${service.id}'),
              textAlign: stacked ? TextAlign.start : TextAlign.end,
              style: statusStyle,
            );
            final label = Text(
              item.label,
              style: theme.textTheme.titleSmall,
            );
            if (stacked) {
              return Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  label,
                  const SizedBox(height: HelmSpacing.xs),
                  status,
                ],
              );
            }
            return Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(child: label),
                const SizedBox(width: HelmSpacing.sm),
                Flexible(child: status),
              ],
            );
          },
        ),
        if (service.attentionNote != null &&
            service.attentionNote!.trim().isNotEmpty &&
            service.status == 'needs_attention') ...[
          const SizedBox(height: HelmSpacing.xs),
          Text(
            service.attentionNote!.trim(),
            style: theme.textTheme.bodyMedium?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
        if (item.attentionAction != null) ...[
          const SizedBox(height: HelmSpacing.xs),
          Text(
            item.attentionAction!,
            key: Key('trips-attention-action-${service.id}'),
            style: theme.textTheme.bodyMedium,
          ),
        ],
        if (item.detailLines.isNotEmpty) ...[
          const SizedBox(height: HelmSpacing.sm),
          Text(
            item.detailLines.join('\n'),
            key: Key('trips-service-details-${service.id}'),
            style: theme.textTheme.bodyMedium?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
        if (item.lastUpdatedLabel != null) ...[
          const SizedBox(height: HelmSpacing.xs),
          Text(
            item.lastUpdatedLabel!,
            key: Key('trips-service-updated-${service.id}'),
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
        if (service.status == 'confirmed' && service.document.available) ...[
          const SizedBox(height: HelmSpacing.sm),
          TextButton(
            key: Key('trips-open-doc-${service.id}'),
            onPressed: openingDoc ? null : onOpenDocument,
            child: const Text('Open ticket'),
          ),
        ],
        if (item.showContactHelm) ...[
          const SizedBox(height: HelmSpacing.sm),
          OutlinedButton(
            key: Key('trips-service-get-help-${service.id}'),
            onPressed: onContactHelm,
            child: const Text('Contact Helm'),
          ),
        ],
      ],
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
