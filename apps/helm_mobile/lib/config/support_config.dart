/// Traveler support channel configuration.
///
/// Set at launch with:
/// `flutter run --dart-define=HELM_SUPPORT_CHANNEL_URL=https://example.com/help`
class SupportConfig {
  const SupportConfig._();

  /// Absolute URL for Helm traveler support (email deep-link, WhatsApp, form).
  static const String channelUrl = String.fromEnvironment(
    'HELM_SUPPORT_CHANNEL_URL',
  );

  static bool get isConfigured => channelUrl.trim().isNotEmpty;

  /// Builds a support URL that includes the booking reference for staff triage.
  static Uri? supportUriForBooking(String bookingId) {
    if (!isConfigured) return null;
    final base = Uri.tryParse(channelUrl.trim());
    if (base == null || !(base.isScheme('http') || base.isScheme('https') || base.isScheme('mailto'))) {
      return null;
    }
    if (base.isScheme('mailto')) {
      final existing = base.queryParameters;
      return base.replace(queryParameters: {
        ...existing,
        'subject': existing['subject'] ?? 'Helm booking help',
        'body': 'Booking reference: $bookingId',
      });
    }
    return base.replace(queryParameters: {
      ...base.queryParameters,
      'bookingRef': bookingId,
    });
  }
}
