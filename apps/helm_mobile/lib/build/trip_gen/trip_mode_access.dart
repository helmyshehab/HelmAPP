import 'package:helm_api_client/helm_api_client.dart';

/// Whether the traveler can enter Trip Mode for [booking].
///
/// Prefer the server's payment and fulfillment decision. Legacy responses may
/// omit it, so retain their service-based behavior while they are still served.
bool tripModeAccessible(DemoTripBooking booking) {
  final serverDecision = booking.tripModeAvailable;
  if (serverDecision != null) return serverDecision;
  if (booking.paymentStatus == 'awaiting_payment') return false;
  if (booking.status == 'confirmed') return true;
  final services = booking.services;
  return services.any((service) => service.status == 'confirmed') &&
      services.any((service) => service.cancelled) &&
      services.every((service) =>
          service.status == 'confirmed' ||
          service.status == 'pending' ||
          service.cancelled);
}

/// Traveler-facing notes for services the supplier cancelled.
List<String> tripModeCancellationNotes(DemoTripBooking booking) => [
      for (final service in booking.services)
        if (service.cancelled && service.status != 'confirmed')
          service.attentionNote?.trim().isNotEmpty == true
              ? service.attentionNote!.trim()
              : 'One of your bookings was cancelled. HELM will contact you '
                  'about next steps.',
    ];
