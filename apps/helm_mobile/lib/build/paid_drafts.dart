import 'package:helm_api_client/helm_api_client.dart';

/// Draft ids that already have a traveler booking.
///
/// Any booking row counts as paid, including `pending_confirmation` and
/// `confirmed`. The draft record itself stays in place.
Set<String> paidDraftIds(Iterable<DemoTripBooking> bookings) {
  return {
    for (final booking in bookings)
      if (booking.draftId.trim().isNotEmpty) booking.draftId.trim(),
  };
}

/// Drafts that do not yet have a matching booking.
List<TripDraft> unpaidTripDrafts({
  required List<TripDraft> drafts,
  required Iterable<DemoTripBooking> bookings,
}) {
  final paid = paidDraftIds(bookings);
  return [
    for (final draft in drafts)
      if (!paid.contains(draft.id.trim())) draft,
  ];
}
