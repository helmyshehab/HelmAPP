import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

/// Persisted booking progress for paid demo bookings.
enum BookingTimelineStep {
  paymentReceived,
  bookingInProgress,
  tripReady,
}

extension BookingTimelineStepX on BookingTimelineStep {
  String get label {
    switch (this) {
      case BookingTimelineStep.paymentReceived:
        return 'Payment received';
      case BookingTimelineStep.bookingInProgress:
        return 'Booking in progress';
      case BookingTimelineStep.tripReady:
        return 'Trip ready';
    }
  }
}

/// Demo checkout creates the booking without collecting a payment.
bool tripBookingIsDemoCheckout(DemoTripBooking booking) =>
    booking.bookingKind == 'ubud_demo';

String bookingTimelineStepLabel(
  BookingTimelineStep step,
  DemoTripBooking booking,
) =>
    step == BookingTimelineStep.paymentReceived &&
            tripBookingIsDemoCheckout(booking)
        ? 'Demo checkout complete'
        : step.label;

/// Maps a paid demo booking to timeline completion.
///
/// Ubud demo rows are fully paid on create. Phuket planner rows may show
/// deposit → Operations → balance → paid in full.
List<({BookingTimelineStep step, bool complete, bool current})>
    bookingTimelineSteps(DemoTripBooking booking) {
  final tripReady = booking.status == 'confirmed';
  final paymentStatus = booking.paymentStatus;
  final paidInFull =
      paymentStatus == null || paymentStatus == 'paid_in_full';
  final depositPaid =
      paidInFull || paymentStatus == 'deposit_paid';
  return [
    (
      step: BookingTimelineStep.paymentReceived,
      complete: depositPaid,
      current: !depositPaid,
    ),
    (
      step: BookingTimelineStep.bookingInProgress,
      complete: tripReady,
      current: depositPaid && !tripReady,
    ),
    (
      step: BookingTimelineStep.tripReady,
      complete: tripReady && paidInFull,
      current: tripReady,
    ),
  ];
}

String bookingPhaseLabel(DemoTripBooking booking) {
  if (tripBookingIsDemoCheckout(booking)) {
    return 'Demo checkout · No payment collected';
  }
  if (booking.paymentStatus == 'paid_in_full') {
    return 'Paid in full';
  }
  if (booking.paymentStatus == 'deposit_paid') {
    if ((booking.refundPendingMinor ?? 0) > 0) return 'Refund pending';
    if ((booking.amountRefundedMinor ?? 0) > 0) return 'Refunded';
    if (booking.services.any((service) => service.cancelled)) {
      return 'Booking in progress · Needs attention';
    }
  }
  if (booking.paymentStatus == 'deposit_paid' &&
      booking.status == 'confirmed') {
    return 'Confirmed · Balance due';
  }
  if (booking.paymentStatus == 'deposit_paid') {
    final confirmed = booking.services
        .where((service) => service.status == 'confirmed')
        .length;
    return 'Deposit received — Operations is confirming your services '
        '($confirmed of ${booking.services.length})';
  }
  if (booking.status == 'confirmed') return 'Trip ready';
  final needsAttention =
      booking.services.any((service) => service.status == 'needs_attention');
  if (needsAttention) return 'Booking in progress · Needs attention';
  return 'Booking in progress';
}

class BookingTimeline extends StatelessWidget {
  const BookingTimeline({super.key, required this.booking});

  final DemoTripBooking booking;

  @override
  Widget build(BuildContext context) {
    final steps = bookingTimelineSteps(booking);
    final theme = Theme.of(context);
    return Column(
      key: const Key('trips-booking-timeline'),
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (var i = 0; i < steps.length; i++) ...[
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(
                steps[i].complete || steps[i].current
                    ? Icons.check_circle
                    : Icons.radio_button_unchecked,
                key: Key('trips-timeline-${steps[i].step.name}'),
                color: steps[i].complete || steps[i].current
                    ? theme.colorScheme.primary
                    : theme.colorScheme.outline,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  bookingTimelineStepLabel(steps[i].step, booking),
                  style: steps[i].current
                      ? theme.textTheme.titleMedium
                      : theme.textTheme.bodyLarge,
                ),
              ),
            ],
          ),
          if (i < steps.length - 1)
            Padding(
              padding: const EdgeInsets.only(left: 11, top: 2, bottom: 2),
              child: Container(
                width: 2,
                height: 16,
                color: theme.colorScheme.outlineVariant,
              ),
            ),
        ],
      ],
    );
  }
}
