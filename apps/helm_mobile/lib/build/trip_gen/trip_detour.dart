import 'dart:convert';

import 'package:helm_api_client/helm_api_client.dart';

import 'breathtaking_trip.dart';

class TripDetour {
  const TripDetour(this.data);
  final Map<String, dynamic> data;

  static TripDetour? read(Object? raw) {
    if (raw is! Map) return null;
    final data = Map<String, dynamic>.from(raw);
    for (final field in [
      'venueId',
      'name',
      'fixedId',
      'fixedLabel',
      'fixedAt',
      'anchorName',
      'startLocal',
      'endLocal',
      'leaveBy'
    ]) {
      if (data[field] is! String || (data[field] as String).isEmpty) {
        return null;
      }
    }
    if (DateTime.tryParse(data['fixedAt'] as String) == null) return null;
    final clock = RegExp(r'^(?:[01]\d|2[0-3]):[0-5]\d$');
    if (['startLocal', 'endLocal', 'leaveBy']
        .any((key) => !clock.hasMatch(data[key] as String))) {
      return null;
    }
    if (['lowMinor', 'highMinor', 'walkMinutes', 'bufferMinutes']
        .any((key) => data[key] is! int || (data[key] as int) <= 0)) {
      return null;
    }
    if ((data['lowMinor'] as int) > (data['highMinor'] as int) ||
        (data['startLocal'] as String).compareTo(data['endLocal'] as String) >=
            0 ||
        (data['endLocal'] as String).compareTo(data['leaveBy'] as String) > 0) {
      return null;
    }
    return TripDetour(data);
  }

  String get name => data['name'] as String;
  String get leaveBy => data['leaveBy'] as String;
  String get fixedLabel => data['fixedLabel'] as String;
  String get anchorName => data['anchorName'] as String;
  int get walkMinutes => data['walkMinutes'] as int;
  int get bufferMinutes => data['bufferMinutes'] as int;
  List<String> get removed =>
      (data['removed'] as List?)?.whereType<String>().toList() ?? [];

  TripStop get stop => {
        'label': name,
        'role': 'meal',
        'placeId': data['venueId'],
        'startLocal': data['startLocal'],
        'endLocal': data['endLocal'],
        'detourLowMinor': data['lowMinor'],
        'detourHighMinor': data['highMinor'],
      };

  static String bookingSignature(DemoTripBooking booking) {
    final fixed = booking.services
        .where((service) =>
            service.kind == 'activity' || service.kind == 'transfers')
        .toList()
      ..sort((a, b) => a.id.compareTo(b.id));
    return jsonEncode([
      for (final service in fixed)
        [
          service.id,
          service.status,
          service.details['pickupAt'] ?? service.details['time'],
          service.details['pickup'] ?? service.details['meetingPoint'],
          service.details['pickupAddress'] ?? service.details['meetingAddress'],
        ],
    ]);
  }

  TripDetour forBooking(DemoTripBooking booking) =>
      TripDetour({...data, 'bookingSignature': bookingSignature(booking)});

  bool matchesBooking(DemoTripBooking booking) {
    final target = booking.services
        .where(
            (item) => item.id == data['fixedId'] && item.status == 'confirmed')
        .firstOrNull;
    final time = target?.details['pickupAt'] ?? target?.details['time'];
    final point = target?.details['pickup'] ?? target?.details['meetingPoint'];
    final instant = time is String ? DateTime.tryParse(time) : null;
    return booking.status == 'confirmed' &&
        instant != null &&
        instant.isAtSameMomentAs(DateTime.parse(data['fixedAt'] as String)) &&
        point == anchorName &&
        (data['bookingSignature'] == null ||
            data['bookingSignature'] == bookingSignature(booking));
  }

  List<TripStop>? apply(List<TripStop> stops, String date,
      {required bool Function(TripStop) visited}) {
    final start = DateTime.parse('${date}T${data['startLocal']}:00+07:00')
        .subtract(Duration(minutes: walkMinutes));
    final end = DateTime.parse('${date}T${data['endLocal']}:00+07:00')
        .add(Duration(minutes: walkMinutes));
    if (end
        .add(Duration(minutes: bufferMinutes))
        .isAfter(DateTime.parse(data['fixedAt'] as String))) {
      return null;
    }
    final proposed = <TripStop>[];
    for (final item in stops) {
      final itemStart =
          DateTime.tryParse('${date}T${item['startLocal']}:00+07:00');
      final itemEnd = DateTime.tryParse('${date}T${item['endLocal']}:00+07:00');
      if (item['role'] == 'rest' ||
          itemStart == null ||
          itemEnd == null ||
          !itemStart.isBefore(end) ||
          !itemEnd.isAfter(start)) {
        proposed.add(item);
        continue;
      }
      if (BreathtakingDay.locked(item) ||
          visited(item) ||
          !removed.contains(item['label'])) {
        return null;
      }
    }
    proposed.add(stop);
    return proposed
      ..sort((a, b) =>
          (a['startLocal'] as String).compareTo(b['startLocal'] as String));
  }
}
