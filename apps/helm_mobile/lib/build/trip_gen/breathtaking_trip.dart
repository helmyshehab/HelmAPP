import 'package:helm_api_client/helm_api_client.dart';

import 'trip_mode_access.dart';

enum TripMood { original, slow, explore, rainy }

typedef TripStop = Map<String, dynamic>;

List<TripStop> tripRows(Object? value) => value is List
    ? value
        .whereType<Map>()
        .map((row) => Map<String, dynamic>.from(row))
        .toList()
    : const [];

/// Trip-local wall time. Neither zone observes daylight saving, so a fixed
/// offset is exact and independent of the viewer's timezone.
class TripClock {
  const TripClock._(this.offset, this.label, this.country, this.cities);

  static const thailand = TripClock._(Duration(hours: 7), 'Thailand time',
      'Thailand', {'bangkok', 'krabi', 'phuket'});

  /// Asia/Makassar.
  static const bali =
      TripClock._(Duration(hours: 8), 'Bali time', 'Indonesia', {'bali'});

  final Duration offset;
  final String label;
  final String country;
  final Set<String> cities;

  String get zone => '+${offset.inHours.toString().padLeft(2, '0')}:00';

  /// `yyyy-MM-dd HH:mm` in trip-local time.
  String local(DateTime time) => time
      .toUtc()
      .add(offset)
      .toIso8601String()
      .substring(0, 16)
      .replaceFirst('T', ' ');

  DateTime at(String date, String hm) => DateTime.parse('${date}T$hm:00$zone');

  /// Reads an ISO time; one without an offset is trip-local.
  DateTime? parse(Object? value) {
    if (value is! String || value.trim().isEmpty) return null;
    final time = value.trim();
    final explicitZone = RegExp(r'(?:Z|[+-]\d\d:\d\d)$').hasMatch(time);
    return DateTime.tryParse(explicitZone ? time : '$time$zone')?.toUtc();
  }
}

String _hm(int minutes) =>
    '${(minutes ~/ 60).toString().padLeft(2, '0')}:${(minutes % 60).toString().padLeft(2, '0')}';

int _minutes(Object? hm) {
  final parts = '$hm'.split(':');
  return (int.tryParse(parts.first) ?? 0) * 60 +
      (parts.length > 1 ? int.tryParse(parts[1]) ?? 0 : 0);
}

/// Trip days for a confirmed Bali stay whose hotel confirmed different
/// check-in or checkout times than the days frozen at checkout. The stay
/// follows the confirmed times in Bali time; the frozen snapshot is left as
/// it was. Confirmed flights, transfers, and activities keep their booked
/// times, so their days remain even when they fall outside the stay. Returns
/// null when the stay is not confirmed or has no readable times.
List<TripStop>? confirmedStayDays(
    DemoTripBooking booking, TripClock clock, List<TripStop> frozen) {
  final stay = booking.services
      .where(
          (service) => service.kind == 'stay' && service.status == 'confirmed')
      .firstOrNull;
  final checkIn = clock.parse(stay?.details['checkInAt']);
  final checkOut = clock.parse(stay?.details['checkOutAt']);
  if (frozen.isEmpty ||
      checkIn == null ||
      checkOut == null ||
      !checkOut.isAfter(checkIn)) {
    return null;
  }
  final arrival = clock.local(checkIn);
  final departure = clock.local(checkOut);
  final first = arrival.substring(0, 10);
  final last = departure.substring(0, 10);
  final booked = [
    for (final service in booking.services)
      if (service.status == 'confirmed' && service.kind != 'stay')
        for (final field in const [
          'time',
          'pickupAt',
          'departureAt',
          'arrivalAt'
        ])
          if (clock.parse(service.details[field]) case final time?)
            clock.local(time).substring(0, 10),
  ];
  final dates = [first, last, ...booked]..sort();
  final start = DateTime.parse('${dates.first}T00:00:00Z');
  final count =
      DateTime.parse('${dates.last}T00:00:00Z').difference(start).inDays + 1;
  if (count > 60) return null;

  bool isFrame(TripStop stop) => stop['prepaid'] != true;
  final frozenByDate = {for (final day in frozen) day['date']: day};
  final restFrame = frozen.length > 2
      ? tripRows(frozen[1]['stops']).where(isFrame).toList()
      : <TripStop>[
          {
            'label': 'Free time near the hotel',
            'role': 'rest',
            'startLocal': '10:00',
            'endLocal': '11:00',
            'durationMinutes': 60,
          }
        ];
  List<TripStop> retimed(Object? stops, {int? startsAt, int? endsAt}) {
    final result = <TripStop>[];
    for (final stop in tripRows(stops).where(isFrame)) {
      if (stop['role'] != 'transfer') {
        result.add(stop);
        continue;
      }
      final length = (stop['durationMinutes'] as int?) ??
          _minutes(stop['endLocal']) - _minutes(stop['startLocal']);
      final from = startsAt ?? (endsAt! - length).clamp(0, 1439);
      result.add({
        ...stop,
        'startLocal': _hm(from),
        'endLocal': _hm(endsAt ?? (from + length).clamp(0, 1439)),
      });
    }
    return result;
  }

  final days = <TripStop>[];
  for (var index = 0; index < count; index++) {
    final date =
        start.add(Duration(days: index)).toIso8601String().substring(0, 10);
    final frame = date == first
        ? retimed(frozen.first['stops'],
            startsAt: _minutes(arrival.substring(11)))
        : date == last
            ? retimed(frozen.last['stops'],
                endsAt: _minutes(departure.substring(11)))
            : date.compareTo(first) > 0 && date.compareTo(last) < 0
                ? restFrame
                : <TripStop>[];
    days.add({
      'dayNumber': index + 1,
      'date': date,
      'city': frozen.first['city'],
      'zone': frozen.first['zone'],
      'stops': [
        ...frame,
        ...tripRows(frozenByDate[date]?['stops'])
            .where((stop) => !isFrame(stop)),
      ],
    });
  }
  return days;
}

class BreathtakingTrip {
  BreathtakingTrip._(this.booking, this.days, this.adults, this.clock);

  final DemoTripBooking booking;
  final List<BreathtakingDay> days;
  final int adults;
  final TripClock clock;

  /// Bali stays have no THB spending, weather, local ideas, or chat.
  bool get isBali => booking.bookingKind == 'bali_stay_mock';

  static BreathtakingTrip? fromBooking(DemoTripBooking booking) {
    final bali = booking.bookingKind == 'bali_stay_mock';
    if (!tripModeAccessible(booking) ||
        (!bali && booking.constraints['expansionDemo'] != true) ||
        !const {'deposit_paid', 'paid_in_full'}
            .contains(booking.paymentStatus)) {
      return null;
    }
    final clock = bali ? TripClock.bali : TripClock.thailand;
    final itinerary = booking.constraints['itinerary'];
    if (itinerary is! Map) return null;
    final tripMode = itinerary['tripMode'];
    if (tripMode is! Map) return null;
    final choices = tripRows(tripMode['flexibleDays']);
    final frozen = tripRows(tripMode['days']);
    final days = <BreathtakingDay>[];
    for (final day
        in (bali ? confirmedStayDays(booking, clock, frozen) : null) ??
            frozen) {
      final date = day['date'];
      final city = day['city'];
      if (date is! String ||
          DateTime.tryParse(date) == null ||
          !clock.cities.contains(city)) {
        continue;
      }
      final original = tripRows(day['stops']).map((stop) {
        if (stop['prepaid'] != true) return stop;
        final service = booking.services
            .where((service) =>
                service.kind == 'activity' &&
                service.status == 'confirmed' &&
                service.details['activityName'] == stop['label'])
            .firstOrNull;
        final details = service?.details;
        final confirmed = DateTime.tryParse(details?['time'] as String? ?? '');
        if (confirmed == null) return stop;
        return {
          ...stop,
          'confirmedStart': confirmed.toUtc().toIso8601String(),
          'confirmedLocal': clock.local(confirmed),
          if (details?['meetingPoint'] is String)
            'meetingPoint': details!['meetingPoint'],
        };
      }).toList();
      days.add(BreathtakingDay(
          date,
          city as String,
          original,
          [
            for (final item in choices.where((row) => row['date'] == date))
              for (final choice in tripRows(item['choices']))
                tripRows(choice['stops']),
          ],
          clock: clock));
    }
    final adults = (itinerary['answers'] as Map?)?['adults'];
    return days.isEmpty
        ? null
        : BreathtakingTrip._(
            booking,
            List.unmodifiable(days),
            adults is int && adults > 0 ? adults : 2,
            clock,
          );
  }

  int todayIndex(DateTime now) {
    final date = clock.local(now).substring(0, 10);
    final index = days.indexWhere((day) => day.date.compareTo(date) >= 0);
    return index < 0 ? days.length - 1 : index;
  }

  List<Map<String, Object>> reminders(DateTime now, String accountScope) {
    final alerts = <Map<String, Object>>[];
    for (final day in days) {
      for (final stop
          in day.original.where((stop) => stop['prepaid'] == true)) {
        final start = DateTime.tryParse(stop['confirmedStart'] as String? ??
            '${day.date}T${stop['startLocal']}:00${clock.zone}');
        if (start == null || !start.isAfter(now)) continue;
        final localDate = clock.local(start).substring(0, 10);
        final previousEvening = clock
            .at(localDate, '18:00')
            .subtract(const Duration(days: 1));
        final oneHourBefore = start.subtract(const Duration(hours: 1));
        for (final (time, message) in [
          (previousEvening, 'A prepaid activity is coming up tomorrow.'),
          (oneHourBefore, 'A prepaid activity starts in about one hour.'),
        ]) {
          if (!time.isAfter(now)) continue;
          alerts.add({
            'id':
                '$accountScope|${booking.id}|$localDate|${stop['label'].hashCode}|${time.millisecondsSinceEpoch}',
            'at': time.millisecondsSinceEpoch,
            'title': 'HELM trip reminder',
            'body': message,
          });
        }
      }
    }
    return alerts;
  }
}

class BreathtakingDay {
  BreathtakingDay(this.date, this.city, this.original, this.choices,
      {this.clock = TripClock.thailand});
  final String date;
  final String city;
  final List<TripStop> original;
  final List<List<TripStop>> choices;
  final TripClock clock;

  String get cityLabel => city[0].toUpperCase() + city.substring(1);

  static bool locked(TripStop stop) =>
      stop['prepaid'] == true || stop['role'] == 'transfer';

  List<TripStop> stops(TripMood mood) {
    if (mood == TripMood.original) return original;
    final fixed = original.where(locked);
    final flexible = choices.isEmpty
        ? original
        : choices.reduce((a, b) => b.length > a.length ? b : a);
    final source = mood == TripMood.explore ? flexible : original;
    final optional = source.where((stop) {
      if (locked(stop)) return false;
      return mood == TripMood.explore || stop['role'] == 'meal';
    });
    final selected = [
      ...fixed,
      ...(mood == TripMood.slow ? optional.take(1) : optional),
    ];
    selected.sort((a, b) =>
        (a['startLocal'] as String).compareTo(b['startLocal'] as String));
    return selected;
  }

  List<({String label, int low, int high})> spending(
      TripMood mood, int adults) {
    return spendingFor(stops(mood), adults);
  }

  List<({String label, int low, int high})> spendingFor(
      List<TripStop> itinerary, int adults) {
    final meals = itinerary
        .where(
            (stop) => stop['role'] == 'meal' && stop['detourLowMinor'] == null)
        .length;
    final optionalOutings = itinerary
        .where((stop) => !locked(stop) && stop['role'] == 'experience')
        .length;
    final admission = itinerary.fold(
        0, (value, stop) => value + (stop['gateAdmissionMinor'] as int? ?? 0));
    return [
      (
        label: 'Food and cafés for $adults',
        low: (250 + 100 * meals) * adults,
        high: (500 + 250 * meals) * adults
      ),
      (
        label: 'Personal rides',
        low: 150 + 100 * optionalOutings,
        high: 350 + 200 * optionalOutings
      ),
      if (admission > 0)
        (
          label: 'Pay-at-the-gate admission',
          low: admission ~/ 100,
          high: admission ~/ 100
        ),
      for (final stop in itinerary)
        if (stop['detourLowMinor'] case final int low)
          (
            label: stop['label'] as String,
            low: low ~/ 100,
            high: ((stop['detourHighMinor'] as int) + 99) ~/ 100
          ),
    ];
  }
}
