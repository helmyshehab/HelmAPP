import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../theme/helm_colors.dart';
import '../../theme/helm_tokens.dart';
import '../../theme/helm_wordmark.dart';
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
  bool _checkingQuote = false;
  String? _quoteError;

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
    final textTheme = Theme.of(context).textTheme;
    final quote = widget.quote;
    final booking = _booking;
    final paid = booking != null;
    return PopScope(
      canPop: !_checkingQuote && !paid,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && paid) _viewInTrips();
      },
      child: Scaffold(
        appBar: AppBar(
          title: paid ? null : const Text('Payment'),
          automaticallyImplyLeading: !paid,
          leading: paid
              ? BackButton(
                  key: const Key('trip-checkout-back-to-trips'),
                  onPressed: _viewInTrips,
                )
              : null,
        ),
        body: booking != null
            ? _PaymentReceived(
                booking: booking,
                destinationName: widget.destinationName,
                onViewInTrips: _viewInTrips,
              )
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
                        key: Key(
                            'trip-demo-checkout-stay-${line.overnightStopId}'),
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
                    child: Text(
                        _checkingQuote ? 'Processing…' : 'Simulate payment'),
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
}

/// Traveler-facing receipt after a booking row exists.
class _PaymentReceived extends StatelessWidget {
  const _PaymentReceived({
    required this.booking,
    required this.destinationName,
    required this.onViewInTrips,
  });

  final DemoTripBooking booking;
  final String destinationName;
  final VoidCallback onViewInTrips;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final dark = theme.brightness == Brightness.dark;
    final success =
        dark ? HelmSuccessColors.darkSuccess : HelmSuccessColors.lightSuccess;
    final successContainer = dark
        ? HelmSuccessColors.darkSuccessContainer
        : HelmSuccessColors.lightSuccessContainer;
    final quote = booking.quote;
    final destination = destinationName.trim().isEmpty
        ? 'Your journey'
        : destinationName.trim();
    final confirmation = _confirmationStatus(booking);
    final confirmationIcon =
        confirmation.complete ? Icons.check_circle : Icons.schedule;
    final confirmationColor =
        confirmation.needsAttention ? scheme.error : scheme.onSurfaceVariant;

    return SafeArea(
      child: LayoutBuilder(
        builder: (context, constraints) {
          return SingleChildScrollView(
            key: const Key('trip-payment-success'),
            child: ConstrainedBox(
              constraints: BoxConstraints(minHeight: constraints.maxHeight),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(
                  HelmSpacing.screen,
                  HelmSpacing.lg,
                  HelmSpacing.screen,
                  HelmSpacing.xxl,
                ),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Center(
                      child: DefaultTextStyle(
                        style: TextStyle(fontSize: 22),
                        child: HelmWordmark(),
                      ),
                    ),
                    const SizedBox(height: HelmSpacing.xl),
                    Center(
                      child: Container(
                        key: const Key('trip-payment-success-mark'),
                        width: 64,
                        height: 64,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: successContainer,
                          shape: BoxShape.circle,
                        ),
                        child: Icon(Icons.check, color: success, size: 32),
                      ),
                    ),
                    const SizedBox(height: HelmSpacing.lg),
                    Text(
                      'Your journey awaits.',
                      key: const Key('trip-payment-success-heading'),
                      textAlign: TextAlign.center,
                      style: theme.textTheme.headlineMedium,
                    ),
                    const SizedBox(height: HelmSpacing.sm),
                    Text(
                      "Your demo checkout is complete and no payment was collected. We're taking care of the finer details.",
                      textAlign: TextAlign.center,
                      style: theme.textTheme.bodyMedium?.copyWith(
                        color: scheme.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(height: HelmSpacing.xl),
                    DecoratedBox(
                      decoration: BoxDecoration(
                        color: scheme.surface,
                        borderRadius: BorderRadius.circular(HelmRadius.lg),
                        border: Border.all(color: scheme.outlineVariant),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(HelmSpacing.lg),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(destination,
                                style: theme.textTheme.titleLarge),
                            const SizedBox(height: HelmSpacing.xs),
                            Text(
                              '${_countLabel(quote.nights, 'night', 'nights')} · '
                              '${_countLabel(quote.travelerCount, 'traveler', 'travelers')}',
                              key: const Key('trip-payment-success-party'),
                              style: theme.textTheme.bodyMedium?.copyWith(
                                color: scheme.onSurfaceVariant,
                              ),
                            ),
                            const SizedBox(height: HelmSpacing.sm),
                            Text(
                              formatDemoEgp(quote.totalEgp),
                              key: const Key('trip-payment-paid-total'),
                              style: theme.textTheme.titleMedium,
                            ),
                            const SizedBox(height: HelmSpacing.lg),
                            _StatusRow(
                              icon: Icons.check_circle,
                              color: success,
                              label: 'Demo checkout · No payment collected',
                            ),
                            const SizedBox(height: HelmSpacing.sm),
                            _StatusRow(
                              key:
                                  const Key('trip-payment-confirmation-status'),
                              icon: confirmationIcon,
                              color: confirmationColor,
                              label: confirmation.label,
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: HelmSpacing.xl),
                    Text(
                      'Follow your journey and manage your bookings from Trips.',
                      textAlign: TextAlign.center,
                      style: theme.textTheme.bodyMedium?.copyWith(
                        color: scheme.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(height: HelmSpacing.sm),
                    Text(
                      'Simulated payment. No card details or charge are involved.',
                      key: const Key('trip-payment-demo-disclosure'),
                      textAlign: TextAlign.center,
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: scheme.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(height: HelmSpacing.xl),
                    FilledButton(
                      key: const Key('trip-checkout-view-in-trips'),
                      onPressed: onViewInTrips,
                      child: const Text('View in Trips'),
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

class _StatusRow extends StatelessWidget {
  const _StatusRow({
    super.key,
    required this.icon,
    required this.color,
    required this.label,
  });

  final IconData icon;
  final Color color;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Icon(icon, size: 20, color: color),
        const SizedBox(width: HelmSpacing.sm),
        Expanded(
          child: Text(label, style: Theme.of(context).textTheme.bodyMedium),
        ),
      ],
    );
  }
}

({String label, bool complete, bool needsAttention}) _confirmationStatus(
  DemoTripBooking booking,
) {
  if (booking.status == 'confirmed') {
    return (
      label: 'Booking confirmed',
      complete: true,
      needsAttention: false,
    );
  }
  final needsAttention =
      booking.services.any((service) => service.status == 'needs_attention');
  if (needsAttention) {
    return (
      label: 'Needs attention',
      complete: false,
      needsAttention: true,
    );
  }
  return (
    label: 'Awaiting booking confirmation',
    complete: false,
    needsAttention: false,
  );
}

String _countLabel(int count, String singular, String plural) {
  return '$count ${count == 1 ? singular : plural}';
}
