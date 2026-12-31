/// Curated pilot map from departure city labels / geo ids to IATA codes.
/// Used when flights are included; not a live airport master.
const Map<String, String> kDepartureCityAirportCodes = {
  'cairo': 'CAI',
  'القاهرة': 'CAI',
  'abu dhabi': 'AUH',
  'أبوظبي': 'AUH',
  'abudhabi': 'AUH',
};

String? normalizeDepartureAirportCode(Object? value) {
  if (value is! String) return null;
  final code = value.trim().toUpperCase();
  return RegExp(r'^[A-Z]{3}$').hasMatch(code) ? code : null;
}

/// Resolves an IATA origin for the all-in mock planner from questionnaire city.
String? resolveDepartureAirportCode({
  String? departureCity,
  String? departureCityId,
}) {
  final label = departureCity?.trim().toLowerCase() ?? '';
  if (label.isNotEmpty) {
    final direct = kDepartureCityAirportCodes[label];
    if (direct != null) return direct;
    for (final entry in kDepartureCityAirportCodes.entries) {
      if (label.contains(entry.key) || entry.key.contains(label)) {
        return entry.value;
      }
    }
  }
  final id = departureCityId?.trim().toLowerCase() ?? '';
  if (id.isNotEmpty) {
    for (final entry in kDepartureCityAirportCodes.entries) {
      if (id.contains(entry.key.replaceAll(' ', ''))) return entry.value;
    }
  }
  return null;
}
