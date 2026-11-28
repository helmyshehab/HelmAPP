import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:http/http.dart' as http;

import '../auth/traveler_session.dart';
import '../build/trip_gen/trip_demo_pricing.dart';
import '../build/trip_gen/trip_preview_draft.dart';
import '../config/api_config.dart';
import '../config/support_config.dart';
import 'booking_timeline.dart';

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
        builder: (_) => _BookingDetailScreen(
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

class _BookingDetailScreen extends StatefulWidget {
  const _BookingDetailScreen({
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
  State<_BookingDetailScreen> createState() => _BookingDetailScreenState();
}

class _BookingDetailScreenState extends State<_BookingDetailScreen> {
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

  Future<void> _getHelp() async {
    final reference = _booking.id;
    final supportUri = SupportConfig.supportUriForBooking(reference);
    if (!mounted) return;
    await showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (sheetContext) {
        return Padding(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Get help',
                key: const Key('trips-get-help-title'),
                style: Theme.of(sheetContext).textTheme.titleLarge,
              ),
              const SizedBox(height: 8),
              Text(
                'Booking reference',
                style: Theme.of(sheetContext).textTheme.labelLarge,
              ),
              SelectableText(
                reference,
                key: const Key('trips-get-help-booking-ref'),
              ),
              const SizedBox(height: 16),
              if (supportUri != null) ...[
                Text(
                  'Share this reference when you contact Helm support.',
                  style: Theme.of(sheetContext).textTheme.bodyMedium,
                ),
                const SizedBox(height: 12),
                FilledButton(
                  key: const Key('trips-get-help-copy-link'),
                  onPressed: () async {
                    try {
                      await Clipboard.setData(
                        ClipboardData(text: supportUri.toString()),
                      );
                    } catch (_) {
                      if (sheetContext.mounted) {
                        ScaffoldMessenger.maybeOf(sheetContext)?.showSnackBar(
                          const SnackBar(
                            content: Text('Could not copy the support link.'),
                          ),
                        );
                      }
                      return;
                    }
                    if (!sheetContext.mounted) return;
                    final messenger = ScaffoldMessenger.maybeOf(sheetContext);
                    Navigator.of(sheetContext).pop();
                    messenger?.showSnackBar(
                      const SnackBar(content: Text('Support link copied.')),
                    );
                  },
                  child: const Text('Copy support link'),
                ),
              ] else ...[
                Text(
                  key: const Key('trips-get-help-missing-channel'),
                  'A support channel is not configured for this build. '
                  'Keep this booking reference and contact Helm another way.',
                  style: Theme.of(sheetContext).textTheme.bodyMedium,
                ),
                const SizedBox(height: 12),
                OutlinedButton(
                  key: const Key('trips-get-help-copy-ref'),
                  onPressed: () async {
                    try {
                      await Clipboard.setData(ClipboardData(text: reference));
                    } catch (_) {
                      if (sheetContext.mounted) {
                        ScaffoldMessenger.maybeOf(sheetContext)?.showSnackBar(
                          const SnackBar(
                            content: Text('Could not copy the booking reference.'),
                          ),
                        );
                      }
                      return;
                    }
                    if (!sheetContext.mounted) return;
                    final messenger = ScaffoldMessenger.maybeOf(sheetContext);
                    Navigator.of(sheetContext).pop();
                    messenger?.showSnackBar(
                      const SnackBar(content: Text('Booking reference copied.')),
                    );
                  },
                  child: const Text('Copy booking reference'),
                ),
              ],
            ],
          ),
        );
      },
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
    final tripReady = _booking.status == 'confirmed';
    final snapshot = tryParseUbudTripPreviewDraft(_booking.constraints);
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
        padding: const EdgeInsets.all(16),
        children: [
          Text(
            bookingPhaseLabel(_booking),
            key: const Key('trips-booking-status'),
            style: Theme.of(context).textTheme.titleLarge,
          ),
          Text(formatDemoEgp(_booking.quote.totalEgp)),
          const SizedBox(height: 16),
          BookingTimeline(booking: _booking),
          const SizedBox(height: 24),
          Text('Services', style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 8),
          for (final service in _booking.services) ...[
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(_serviceLabel(service)),
              subtitle: Text(
                _serviceSubtitle(service),
                key: Key('trips-service-status-${service.id}'),
              ),
              trailing: service.status == 'confirmed' &&
                      service.document.available
                  ? TextButton(
                      key: Key('trips-open-doc-${service.id}'),
                      onPressed: _openingDoc ? null : () => _openDocument(service),
                      child: const Text('Open ticket'),
                    )
                  : null,
            ),
            if (service.status == 'needs_attention')
              Padding(
                padding: const EdgeInsets.only(left: 16, bottom: 12),
                child: Text(
                  _attentionAction(service),
                  key: Key('trips-attention-action-${service.id}'),
                  style: Theme.of(context).textTheme.bodyMedium,
                ),
              ),
            if (service.status == 'confirmed' && service.details.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(left: 16, bottom: 12),
                child: Text(
                  service.details.entries
                      .map((e) => '${e.key}: ${e.value}')
                      .join('\n'),
                  key: Key('trips-service-details-${service.id}'),
                ),
              ),
          ],
          if (_docError != null) Text(_docError!),
          const SizedBox(height: 16),
          OutlinedButton(
            key: const Key('trips-get-help'),
            onPressed: _getHelp,
            child: const Text('Get help'),
          ),
          const SizedBox(height: 8),
          FilledButton(
            key: const Key('trips-open-trip-mode'),
            onPressed: tripReady && snapshot != null
                ? () => widget.onOpenTrip?.call(snapshot)
                : null,
            child: const Text('Open Trip Mode'),
          ),
        ],
      ),
    );
  }
}

String _serviceLabel(DemoBookingService service) {
  switch (service.kind) {
    case 'flights':
      return 'Flights';
    case 'domestic_flights':
      return 'Domestic flights';
    case 'stay':
      return 'Accommodation';
    case 'activity':
      final name = service.details['activityName'] as String? ??
          service.activitySlug ??
          'Activity';
      return 'Activity · $name';
    case 'transfers':
      return 'Airport transfers';
    default:
      return service.kind;
  }
}

String _serviceSubtitle(DemoBookingService service) {
  switch (service.status) {
    case 'confirmed':
      return 'Confirmed';
    case 'needs_attention':
      final note = service.attentionNote;
      return note == null || note.isEmpty
          ? 'Needs attention'
          : 'Needs attention\n$note';
    default:
      return 'Pending';
  }
}

String _attentionAction(DemoBookingService service) {
  final note = service.attentionNote?.trim();
  if (note == null || note.isEmpty) {
    return 'Helm needs a bit more information for this service. Use Get help with your booking reference.';
  }
  return 'What to do: follow the update above, then use Get help if you still need Helm.';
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
