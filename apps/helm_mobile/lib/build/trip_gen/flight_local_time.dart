/// Display label and offset for a local travel time.
typedef TravelTimeZone = ({String label, Duration offset});

const baliTimeZone = (label: 'Bali time', offset: Duration(hours: 8));
const thailandTimeZone = (label: 'Thailand time', offset: Duration(hours: 7));
const istanbulTimeZone = (label: 'Istanbul time', offset: Duration(hours: 3));

/// Formats a flight timestamp in the airport's local time.
///
/// Uses [airportCode] or [timeZoneId] when they identify a known airport zone.
/// Otherwise uses the offset recorded on [raw]. Legacy timestamps whose zone
/// cannot be determined keep their written clock and label that zone
/// explicitly. Returns null when [raw] is missing or malformed.
String? formatTripBriefFlightDateTime(
  String? raw, {
  String? airportCode,
  String? timeZoneId,
}) {
  final parsed = _parseFlightInstant(raw);
  if (parsed == null) return null;
  final zone = _airportTimeZone(
    airportCode ?? airportCodeForTimeZone(timeZoneId),
    parsed.utc,
  );
  if (zone != null) {
    final wall =
        parsed.explicitZone ? parsed.utc.add(zone.offset) : parsed.wall;
    return '${formatTravelDate(wall)} · ${formatTravelTime(wall)} ${zone.label}';
  }
  if (parsed.explicitZone) {
    return '${formatTravelDate(parsed.wall)} · ${formatTravelTime(parsed.wall)} '
        '${_explicitZoneLabel(parsed.recordedOffset!)}';
  }
  return '${formatTravelDate(parsed.wall)} · ${formatTravelTime(parsed.wall)} '
      'unspecified time zone';
}

class _FlightInstant {
  const _FlightInstant({
    required this.utc,
    required this.wall,
    required this.explicitZone,
    this.recordedOffset,
  });

  final DateTime utc;
  final DateTime wall;
  final bool explicitZone;
  final Duration? recordedOffset;
}

final _isoZoneSuffix = RegExp(r'(Z|[+-]\d{2}:?\d{2})$');

_FlightInstant? _parseFlightInstant(String? raw) {
  if (raw == null || raw.trim().isEmpty) return null;
  final text = raw.trim();
  final parsed = DateTime.tryParse(text);
  if (parsed == null) return null;
  final match = _isoZoneSuffix.firstMatch(text);
  if (match == null) {
    return _FlightInstant(
      utc: parsed.toUtc(),
      wall: DateTime(
        parsed.year,
        parsed.month,
        parsed.day,
        parsed.hour,
        parsed.minute,
        parsed.second,
      ),
      explicitZone: false,
    );
  }
  final offset = _offsetFromSuffix(match.group(1)!);
  if (offset == null) return null;
  final utc = parsed.toUtc();
  return _FlightInstant(
    utc: utc,
    wall: utc.add(offset),
    explicitZone: true,
    recordedOffset: offset,
  );
}

Duration? _offsetFromSuffix(String suffix) {
  if (suffix == 'Z') return Duration.zero;
  final sign = suffix.startsWith('-') ? -1 : 1;
  final digits = suffix.substring(1).replaceAll(':', '');
  if (digits.length != 4) return null;
  final hours = int.tryParse(digits.substring(0, 2));
  final minutes = int.tryParse(digits.substring(2, 4));
  if (hours == null || minutes == null) return null;
  return Duration(hours: sign * hours, minutes: sign * minutes);
}

/// Zone for a known HELM airport. Cairo uses Egypt daylight saving; the
/// Thailand, Bali, and Istanbul airports in this map do not.
TravelTimeZone? _airportTimeZone(String? code, DateTime utc) {
  switch (code?.trim().toUpperCase()) {
    case 'CAI':
      return (label: 'Cairo time', offset: _cairoOffset(utc));
    case 'BKK':
    case 'DMK':
    case 'HKT':
      return thailandTimeZone;
    case 'DPS':
      return baliTimeZone;
    case 'IST':
      return istanbulTimeZone;
  }
  return null;
}

String? airportCodeForTimeZone(String? timeZoneId) {
  switch (timeZoneId?.trim()) {
    case 'Africa/Cairo':
      return 'CAI';
    case 'Asia/Bangkok':
      return 'BKK';
    case 'Asia/Makassar':
      return 'DPS';
    case 'Europe/Istanbul':
      return 'IST';
  }
  return null;
}

/// Egypt daylight saving: last Friday of April through last Thursday of October.
Duration _cairoOffset(DateTime utc) {
  final year = utc.year;
  final dstStartDay = _lastWeekdayOfMonth(year, 4, DateTime.friday);
  final dstEndDay = _lastWeekdayOfMonth(year, 10, DateTime.thursday);
  final startUtc = DateTime.utc(year, 4, dstStartDay).subtract(
    const Duration(hours: 2),
  );
  final endUtc = DateTime.utc(year, 10, dstEndDay, 21);
  if (!utc.isBefore(startUtc) && utc.isBefore(endUtc)) {
    return const Duration(hours: 3);
  }
  return const Duration(hours: 2);
}

int _lastWeekdayOfMonth(int year, int month, int weekday) {
  final lastDay = DateTime.utc(year, month + 1, 0).day;
  for (var day = lastDay; day >= 1; day--) {
    if (DateTime.utc(year, month, day).weekday == weekday) return day;
  }
  return lastDay;
}

String _explicitZoneLabel(Duration offset) {
  if (offset == Duration.zero) return 'UTC';
  final sign = offset.isNegative ? '-' : '+';
  final total = offset.inMinutes.abs();
  final hours = (total ~/ 60).toString().padLeft(2, '0');
  final minutes = (total % 60).toString().padLeft(2, '0');
  return 'UTC$sign$hours:$minutes';
}

String formatTravelDate(DateTime date) {
  const months = <String>[
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return '${months[date.month - 1]} ${date.day}, ${date.year}';
}

String formatTravelTime(DateTime date) {
  final hour = date.hour;
  final minute = date.minute.toString().padLeft(2, '0');
  final period = hour >= 12 ? 'PM' : 'AM';
  final hour12 = hour % 12 == 0 ? 12 : hour % 12;
  return '$hour12:$minute $period';
}
