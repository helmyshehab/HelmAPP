import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import 'trip_demo_mode_screen.dart';
import 'trip_demo_pricing.dart';
import 'trip_planner.dart';

class TripDemoCheckoutScreen extends StatefulWidget {
  const TripDemoCheckoutScreen({
    super.key,
    required this.tripLabel,
    required this.quote,
    required this.destinationName,
    required this.days,
    required this.createBooking,
    this.confirmDemoService,
    this.onExitToExplore,
    this.onViewBookingInTrips,
  });

  final String tripLabel;
  final TripDraftQuote quote;
  final String destinationName;
  final List<TripPreviewDay> days;
  final Future<DemoTripBooking?> Function() createBooking;
  final Future<DemoTripBooking> Function(
    String bookingId,
    DemoBookingService service,
  )? confirmDemoService;

  /// Shell: leave Build overlays and select Explore (before payment completes).
  final VoidCallback? onExitToExplore;

  /// Shell: clear checkout stack, open Trips Trip Brief for this booking.
  final ValueChanged<DemoTripBooking>? onViewBookingInTrips;

  @override
  State<TripDemoCheckoutScreen> createState() => _TripDemoCheckoutScreenState();
}

class _TripDemoCheckoutScreenState extends State<TripDemoCheckoutScreen> {
  DemoTripBooking? _booking;
  bool _showTripMode = false;
  bool _checkingQuote = false;
  String? _quoteError;
  bool _confirming = false;
  String? _confirmationError;

  Future<void> _simulatePayment() async {
    if (_checkingQuote || _booking != null) return;
    setState(() {
      _checkingQuote = true;
      _quoteError = null;
    });
    DemoTripBooking? booking;
    try {
      booking = await widget.createBooking();
    } catch (_) {
      // The traveler can retry verification or return to request a new quote.
    }
    if (!mounted) return;
    setState(() {
      _checkingQuote = false;
      _booking = booking;
      if (booking == null) {
        _quoteError =
            'Could not complete simulated payment. The quote may be missing a required rate or expired — go back to edit the draft and request a new quote.';
      }
    });
  }

  Future<void> _confirm(String bookingId, DemoBookingService service) async {
    final confirm = widget.confirmDemoService;
    if (confirm == null || _confirming || service.status == 'confirmed') return;
    setState(() {
      _confirming = true;
      _confirmationError = null;
    });
    try {
      final booking = await confirm(bookingId, service);
      if (mounted) setState(() => _booking = booking);
    } catch (_) {
      if (mounted) {
        setState(() =>
            _confirmationError = 'Could not confirm this service. Try again.');
      }
    } finally {
      if (mounted) setState(() => _confirming = false);
    }
  }

  void _backToExplore() {
    if (_checkingQuote || _booking != null) return;
    final exit = widget.onExitToExplore;
    if (exit != null) {
      exit();
      return;
    }
    Navigator.of(context).popUntil((route) => route.isFirst);
  }

  void _viewInTrips() {
    final booking = _booking;
    if (booking == null) return;
    final open = widget.onViewBookingInTrips;
    if (open != null) {
      open(booking);
      return;
    }
    Navigator.of(context).pop(booking);
  }

  @override
  Widget build(BuildContext context) {
    if (_showTripMode) {
      return TripDemoModeScreen(
        destinationName: widget.destinationName,
        days: widget.days,
        onBack: () => setState(() => _showTripMode = false),
      );
    }
    final textTheme = Theme.of(context).textTheme;
    final quote = widget.quote;
    final booking = _booking;
    return PopScope(
      canPop: !_checkingQuote,
      child: Scaffold(
        appBar: AppBar(title: const Text('Payment')),
        body: booking != null
            ? _buildBookingProgress(context, booking)
            : ListView(
                padding: const EdgeInsets.all(24),
                children: [
                  Text(widget.tripLabel, style: textTheme.titleLarge),
                  const SizedBox(height: 8),
                  Text(
                    '${quote.nights} ${quote.nights == 1 ? 'night' : 'nights'} · '
                    '${quote.travelerCount} ${quote.travelerCount == 1 ? 'traveler' : 'travelers'}',
                    key: const Key('trip-demo-checkout-summary'),
                  ),
                  const SizedBox(height: 16),
                  Text('Itemized total', style: textTheme.labelLarge),
                  Text(
                    formatDemoEgp(quote.totalEgp),
                    key: const Key('trip-demo-checkout-total'),
                    style: textTheme.headlineSmall,
                  ),
                  const SizedBox(height: 12),
                  Text('Flights · ${formatDemoEgp(quote.flightTotalEgp)}'),
                  if (quote.lodgingLineItems.isNotEmpty) ...[
                    for (final line in quote.lodgingLineItems)
                      Text(
                        '${line.propertyName}'
                        '${line.areaLabel == null ? '' : ' (${line.areaLabel})'}'
                        ' · nights ${line.fromNight}–${line.toNight}'
                        ' · ${formatDemoEgp(line.amountEgp)}',
                        key: Key('trip-demo-checkout-stay-${line.overnightStopId}'),
                      ),
                    Text(
                      'Stay total · ${formatDemoEgp(quote.lodgingTotalEgp)}',
                      key: const Key('trip-demo-checkout-stay-total'),
                    ),
                  ] else
                    Text(
                      'Stay · ${formatDemoEgp(quote.lodgingTotalEgp)}',
                      key: const Key('trip-demo-checkout-stay-total'),
                    ),
                  Text(
                      'Activities · ${formatDemoEgp(quote.activitiesTotalEgp)}'),
                  if (quote.transferTotalEgp > 0)
                    Text(
                      'Airport transfers · ${formatDemoEgp(quote.transferTotalEgp)}',
                      key: const Key('trip-demo-checkout-transfers'),
                    )
                  else
                    const Text(
                      'Itinerary move between stays has no transfer service arranged yet.',
                      key: Key('trip-demo-checkout-move-no-transfer'),
                    ),
                  const SizedBox(height: 16),
                  const Text(
                    'Simulated payment saves a staff booking snapshot. No card details or charge are involved. Your draft stays editable if payment fails or is canceled.',
                  ),
                  const SizedBox(height: 24),
                  if (_quoteError != null)
                    Text(_quoteError!,
                        key: const Key('trip-checkout-quote-error')),
                  FilledButton(
                    onPressed: _checkingQuote ? null : _simulatePayment,
                    child: Text(_checkingQuote
                        ? 'Processing…'
                        : 'Simulate payment'),
                  ),
                  const SizedBox(height: 8),
                  OutlinedButton(
                    key: const Key('trip-checkout-back-to-explore'),
                    onPressed: _checkingQuote ? null : _backToExplore,
                    child: const Text('Back to Explore'),
                  ),
                ],
              ),
      ),
    );
  }

  Widget _buildBookingProgress(BuildContext context, DemoTripBooking booking) {
    final textTheme = Theme.of(context).textTheme;
    final services = booking.services;
    final confirmedCount =
        services.where((service) => service.status == 'confirmed').length;
    final tripReady = booking.status == 'confirmed';
    return ListView(
      padding: const EdgeInsets.all(24),
      children: [
        Text('Payment complete', style: textTheme.headlineSmall),
        const SizedBox(height: 8),
        Text(widget.tripLabel),
        Text('Paid total · ${formatDemoEgp(booking.quote.totalEgp)}'),
        const SizedBox(height: 20),
        Text(
          tripReady ? 'Trip ready' : 'Booking in progress',
          style: textTheme.titleLarge,
        ),
        Text('$confirmedCount of ${services.length} services confirmed'),
        const SizedBox(height: 8),
        Text(widget.confirmDemoService == null
            ? 'Open Trips to see tickets as staff confirm each service. Trip Mode unlocks when every service is confirmed.'
            : 'Simulate staff confirming each service in this demo.'),
        const SizedBox(height: 8),
        for (final service in services)
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(_serviceLabel(service)),
            subtitle: Text(_serviceStatusLabel(service)),
            trailing: widget.confirmDemoService == null
                ? null
                : TextButton(
                    key: Key('trip-demo-confirm-${service.id}'),
                    onPressed: _confirming || service.status == 'confirmed'
                        ? null
                        : () => _confirm(booking.id, service),
                    child: const Text('Confirm'),
                  ),
          ),
        if (_confirmationError != null) Text(_confirmationError!),
        const SizedBox(height: 16),
        FilledButton(
          key: const Key('trip-checkout-view-in-trips'),
          onPressed: _viewInTrips,
          child: const Text('View in Trips'),
        ),
        const SizedBox(height: 8),
        FilledButton(
          key: const Key('trip-checkout-open-trip-mode'),
          onPressed:
              tripReady ? () => setState(() => _showTripMode = true) : null,
          child: const Text('Open Trip Mode'),
        ),
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Back to trip'),
        ),
      ],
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

String _serviceStatusLabel(DemoBookingService service) {
  switch (service.status) {
    case 'confirmed':
      return 'Confirmed';
    case 'needs_attention':
      return service.attentionNote == null || service.attentionNote!.isEmpty
          ? 'Needs attention'
          : 'Needs attention · ${service.attentionNote}';
    default:
      return 'Pending';
  }
}
