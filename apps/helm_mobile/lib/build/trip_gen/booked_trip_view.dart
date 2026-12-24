import 'overnight_stops.dart';
import 'trip_planner.dart';
import 'trip_preview_draft.dart';
import 'ubud_demo_catalog.dart';

/// Route label from saved overnight stays, e.g. `Uluwatu` or `Ubud → Uluwatu`.
///
/// Null when no stay carries an area label.
String? stayDestinationLabel(List<OvernightStop> stops) {
  final areas = <String>[];
  for (final stop in stops) {
    final area = stop.areaLabel?.trim();
    if (area == null || area.isEmpty) continue;
    if (areas.isEmpty || areas.last != area) areas.add(area);
  }
  return areas.isEmpty ? null : areas.join(' → ');
}

/// Destination shown for a booked trip.
String bookedTripDestinationLabel(
  TripPreviewDraftSnapshot snapshot,
  TripPreviewPlan plan,
) =>
    stayDestinationLabel(snapshot.overnightStops) ?? plan.destinationName;

/// Itinerary days for a booked trip.
///
/// The demo planner fills every day from the Ubud catalog. Days whose
/// overnight base is another area drop those stops unless the traveler booked
/// them as included activities.
List<TripPreviewDay> bookedTripDays(
  TripPreviewDraftSnapshot snapshot,
  TripPreviewPlan plan,
) {
  final included = snapshot.includedActivitySlugs;
  final days = demoBookingDays(plan, included);
  final stays = snapshot.overnightStops;
  if (stays.isEmpty) return days;
  return [
    for (final day in days)
      if (_basedOutsideUbud(_stayForDay(stays, day.dayNumber)))
        TripPreviewDay(
          dayNumber: day.dayNumber,
          title: day.title,
          stops: List.unmodifiable([
            for (final stop in day.stops)
              if (ubudPlaceBySlug(stop.place.slug) == null ||
                  included.contains(stop.place.slug))
                stop,
          ]),
          note: day.note,
        )
      else
        day,
  ];
}

OvernightStop? _stayForDay(List<OvernightStop> stays, int dayNumber) =>
    overnightStopForDay(stays, dayNumber) ??
    (dayNumber > stays.last.toNight ? stays.last : null);

bool _basedOutsideUbud(OvernightStop? stay) {
  final area = stay?.areaLabel?.trim().toLowerCase();
  return area != null && area.isNotEmpty && area != 'ubud';
}
