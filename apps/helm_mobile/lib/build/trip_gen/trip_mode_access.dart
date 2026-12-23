import 'package:helm_api_client/helm_api_client.dart';

/// Whether the traveler can enter Trip Mode for [booking].
///
/// Open when every service is confirmed, or when a service was cancelled with
/// its supplier and at least one confirmed service remains; other services
/// may still be pending. Any other attention service keeps Trip Mode locked.
bool tripModeAccessible(DemoTripBooking booking) {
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
