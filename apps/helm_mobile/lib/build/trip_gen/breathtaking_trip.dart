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

class BreathtakingTrip {
  BreathtakingTrip._(this.booking, this.days, this.adults);

  final DemoTripBooking booking;
  final List<BreathtakingDay> days;
  final int adults;

  static BreathtakingTrip? fromBooking(DemoTripBooking booking) {
    if (!tripModeAccessible(booking) ||
        booking.constraints['expansionDemo'] != true ||
        !const {'deposit_paid', 'paid_in_full'}
            .contains(booking.paymentStatus)) {
      return null;
    }
    final itinerary = booking.constraints['itinerary'];
    if (itinerary is! Map) return null;
    final tripMode = itinerary['tripMode'];
    if (tripMode is! Map) return null;
    final choices = tripRows(tripMode['flexibleDays']);
    final days = <BreathtakingDay>[];
    for (final day in tripRows(tripMode['days'])) {
      final date = day['date'];
      final city = day['city'];
      if (date is! String ||
          DateTime.tryParse(date) == null ||
          !const {'bangkok', 'krabi', 'phuket'}.contains(city)) {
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
        final thailandTime =
            confirmed.toUtc().add(const Duration(hours: 7)).toIso8601String();
        return {
          ...stop,
          'confirmedStart': confirmed.toUtc().toIso8601String(),
          'confirmedLocal':
              thailandTime.substring(0, 16).replaceFirst('T', ' '),
          if (details?['meetingPoint'] is String)
            'meetingPoint': details!['meetingPoint'],
        };
      }).toList();
      days.add(BreathtakingDay(date, city as String, original, [
        for (final item in choices.where((row) => row['date'] == date))
          for (final choice in tripRows(item['choices']))
            tripRows(choice['stops']),
      ]));
    }
    final adults = (itinerary['answers'] as Map?)?['adults'];
    return days.isEmpty
        ? null
        : BreathtakingTrip._(
            booking,
            List.unmodifiable(days),
            adults is int && adults > 0 ? adults : 2,
          );
  }

  int todayIndex(DateTime now) {
    final date = now
        .toUtc()
        .add(const Duration(hours: 7))
        .toIso8601String()
        .substring(0, 10);
    final index = days.indexWhere((day) => day.date.compareTo(date) >= 0);
    return index < 0 ? days.length - 1 : index;
  }

  List<Map<String, Object>> reminders(DateTime now, String accountScope) {
    final alerts = <Map<String, Object>>[];
    for (final day in days) {
      for (final stop
          in day.original.where((stop) => stop['prepaid'] == true)) {
        final start = DateTime.tryParse(stop['confirmedStart'] as String? ??
            '${day.date}T${stop['startLocal']}:00+07:00');
        if (start == null || !start.isAfter(now)) continue;
        final localDate = start
            .toUtc()
            .add(const Duration(hours: 7))
            .toIso8601String()
            .substring(0, 10);
        final previousEvening = DateTime.parse('${localDate}T18:00:00+07:00')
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
  BreathtakingDay(this.date, this.city, this.original, this.choices);
  final String date;
  final String city;
  final List<TripStop> original;
  final List<List<TripStop>> choices;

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
