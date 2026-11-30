/// Ordered overnight stay segments for a multi-stop Bali (or future) trip draft.
///
/// Day visits stay in `itinerary.days[].stopSlugs` and never create overnight rows.
library;

/// One contiguous overnight lodging segment within a trip.
class OvernightStop {
  const OvernightStop({
    required this.id,
    required this.lodgingSlug,
    required this.fromNight,
    required this.toNight,
    this.areaLabel,
  });

  final String id;

  /// Catalog accommodation place slug.
  final String lodgingSlug;

  /// Inclusive 1-based first night sleeping here.
  final int fromNight;

  /// Inclusive 1-based last night sleeping here.
  final int toNight;

  /// Display-only area label (e.g. Ubud, Uluwatu).
  final String? areaLabel;

  int get nightCount => toNight - fromNight + 1;

  Map<String, dynamic> toJson() => {
        'id': id,
        'lodgingSlug': lodgingSlug,
        'fromNight': fromNight,
        'toNight': toNight,
        if (areaLabel != null && areaLabel!.trim().isNotEmpty)
          'areaLabel': areaLabel!.trim(),
      };

  static OvernightStop? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final map = Map<String, dynamic>.from(raw);
    final id = map['id'];
    final lodgingSlug = map['lodgingSlug'];
    final fromNight = map['fromNight'];
    final toNight = map['toNight'];
    if (id is! String || id.isEmpty) return null;
    if (lodgingSlug is! String || lodgingSlug.isEmpty) return null;
    if (fromNight is! int || toNight is! int) return null;
    if (fromNight < 1 || toNight < fromNight) return null;
    final areaLabel = map['areaLabel'];
    return OvernightStop(
      id: id,
      lodgingSlug: lodgingSlug,
      fromNight: fromNight,
      toNight: toNight,
      areaLabel: areaLabel is String && areaLabel.trim().isNotEmpty
          ? areaLabel.trim()
          : null,
    );
  }
}

/// True when more than one overnight lodging segment is present.
bool isMultiOvernightTrip(List<OvernightStop> stops) => stops.length > 1;

/// Validates ordered overnight stops cover `1..nights` without gaps or overlaps.
///
/// When [hotelSlug] is non-null, it must equal the first stop's lodging slug.
bool overnightStopsAreValid(
  List<OvernightStop> stops, {
  required int nights,
  String? hotelSlug,
}) {
  if (stops.isEmpty || nights < 1) return false;
  if (stops.first.fromNight != 1) return false;
  if (stops.last.toNight != nights) return false;
  if (hotelSlug != null &&
      hotelSlug.isNotEmpty &&
      stops.first.lodgingSlug != hotelSlug) {
    return false;
  }
  for (var i = 0; i < stops.length; i++) {
    final stop = stops[i];
    if (stop.fromNight < 1 || stop.toNight < stop.fromNight) return false;
    if (i > 0 && stop.fromNight != stops[i - 1].toNight + 1) return false;
  }
  return true;
}

/// Overnight stop covering [dayNumber], or null if none.
OvernightStop? overnightStopForDay(List<OvernightStop> stops, int dayNumber) {
  for (final stop in stops) {
    if (dayNumber >= stop.fromNight && dayNumber <= stop.toNight) {
      return stop;
    }
  }
  return null;
}

/// True when [dayNumber] is the first night of a stop after the first.
bool isOvernightMoveDay(List<OvernightStop> stops, int dayNumber) {
  if (stops.length < 2) return false;
  for (var i = 1; i < stops.length; i++) {
    if (stops[i].fromNight == dayNumber) return true;
  }
  return false;
}

/// Preview day title with base and optional move label.
String overnightDayTitle({
  required int dayNumber,
  required List<OvernightStop> overnightStops,
}) {
  final stop = overnightStopForDay(overnightStops, dayNumber);
  final base = stop?.areaLabel?.trim();
  final basePart =
      (base != null && base.isNotEmpty) ? ' · Base: $base' : '';
  if (isOvernightMoveDay(overnightStops, dayNumber)) {
    final label = base != null && base.isNotEmpty ? base : 'next stay';
    return 'Day $dayNumber · Move to $label';
  }
  return 'Day $dayNumber$basePart';
}

/// Optional note for a move day (no invented travel duration).
String? overnightMoveDayNote({
  required int dayNumber,
  required List<OvernightStop> overnightStops,
}) {
  if (!isOvernightMoveDay(overnightStops, dayNumber)) return null;
  final stop = overnightStopForDay(overnightStops, dayNumber);
  final label = stop?.areaLabel?.trim();
  if (label != null && label.isNotEmpty) {
    return 'Change of overnight base to $label.';
  }
  return 'Change of overnight base.';
}

/// Parse overnightStops from selections JSON; empty when absent or invalid.
List<OvernightStop> parseOvernightStops(
  Object? raw, {
  required int nights,
  required String hotelSlug,
}) {
  if (raw is! List || raw.isEmpty) return const [];
  final stops = <OvernightStop>[];
  for (final item in raw) {
    final parsed = OvernightStop.tryParse(item);
    if (parsed == null) return const [];
    stops.add(parsed);
  }
  if (!overnightStopsAreValid(
    stops,
    nights: nights,
    hotelSlug: hotelSlug,
  )) {
    return const [];
  }
  return List.unmodifiable(stops);
}

/// Default first-stay nights when splitting evenly (second gets the remainder).
int defaultFirstStayNightCount(int nights) {
  if (nights < 2) return 0;
  return nights ~/ 2;
}

/// Builds a two-segment overnight allocation covering `1..nights`.
///
/// Returns an empty list when [firstNightCount] cannot leave at least one night
/// for the second stay or the result fails [overnightStopsAreValid].
List<OvernightStop> splitTwoOvernightStays({
  required int nights,
  required String firstLodgingSlug,
  required String firstAreaLabel,
  required int firstNightCount,
  required String secondLodgingSlug,
  required String secondAreaLabel,
  String firstId = 'seg-1',
  String secondId = 'seg-2',
}) {
  if (nights < 2) return const [];
  if (firstNightCount < 1 || firstNightCount >= nights) return const [];
  if (firstLodgingSlug.isEmpty || secondLodgingSlug.isEmpty) return const [];
  final stops = <OvernightStop>[
    OvernightStop(
      id: firstId,
      lodgingSlug: firstLodgingSlug,
      fromNight: 1,
      toNight: firstNightCount,
      areaLabel: firstAreaLabel.trim().isEmpty ? null : firstAreaLabel.trim(),
    ),
    OvernightStop(
      id: secondId,
      lodgingSlug: secondLodgingSlug,
      fromNight: firstNightCount + 1,
      toNight: nights,
      areaLabel:
          secondAreaLabel.trim().isEmpty ? null : secondAreaLabel.trim(),
    ),
  ];
  if (!overnightStopsAreValid(
    stops,
    nights: nights,
    hotelSlug: firstLodgingSlug,
  )) {
    return const [];
  }
  return List.unmodifiable(stops);
}

/// Acceptance fixture: 3 nights Ubud then 3 nights Uluwatu.
List<OvernightStop> ubudThenUluwatuSixNightStops({
  String ubudLodgingSlug = 'ubud-village-hotel',
  String uluwatuLodgingSlug = 'uluwatu-alila-villas',
}) {
  return splitTwoOvernightStays(
    nights: 6,
    firstLodgingSlug: ubudLodgingSlug,
    firstAreaLabel: 'Ubud',
    firstNightCount: 3,
    secondLodgingSlug: uluwatuLodgingSlug,
    secondAreaLabel: 'Uluwatu',
    firstId: 'seg-ubud',
    secondId: 'seg-uluwatu',
  );
}
