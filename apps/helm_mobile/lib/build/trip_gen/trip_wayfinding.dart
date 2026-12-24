import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'breathtaking_trip.dart';
import 'driver_destination.dart';
import 'trip_mode_theme.dart';

typedef DirectionsLauncher = Future<bool> Function(Uri);

Future<bool> openTripDirections(Uri url) =>
    launchUrl(url, mode: LaunchMode.externalApplication);

String? _text(Object? value) =>
    value is String && value.trim().isNotEmpty ? value.trim() : null;

Uri? _dialNumber(String? contact) {
  final phone = contact?.replaceAll(RegExp(r'[\s().-]'), '');
  return phone != null && RegExp(r'^\+?\d{7,15}$').hasMatch(phone)
      ? Uri(scheme: 'tel', path: phone)
      : null;
}

class PickupDriver {
  const PickupDriver._(this.name, this.phone, this.vehicle, this.licensePlate);
  final String? name;
  final String? phone;
  final String? vehicle;
  final String? licensePlate;

  static PickupDriver? fromService(DemoBookingService? service) {
    if (service == null ||
        service.kind != 'transfers' ||
        service.status != 'confirmed') {
      return null;
    }
    final details = service.details;
    final driver = PickupDriver._(
        _text(details['driverName']),
        _text(details['driverPhone']),
        _text(details['vehicleDetails']),
        _text(details['licensePlate']));
    return driver.lines.isEmpty ? null : driver;
  }

  List<String> get lines => [
        if (name != null) 'Driver · $name',
        if (phone != null) 'Driver phone · $phone',
        if (vehicle != null) 'Vehicle · $vehicle',
        if (licensePlate != null) 'License plate · $licensePlate',
      ];
}

String thailandLabel(DateTime time) => TripClock.thailand.local(time);

String? _namedMeetingPoint(String? place) {
  if (place == null ||
      RegExp(r'^(?:(?:your|sample|mock|main|the)\s+)*(?:hotel|lobby|pier|airport|terminal|(?:meeting|pickup|drop.?off) point|gate|door|exit|counter)(?:\s+(?:lobby|entrance|arrival|arrivals|area|desk|\d+))*$',
              caseSensitive: false)
          .hasMatch(place)) {
    return null;
  }
  return place;
}

class GuidedStop {
  const GuidedStop(
      {required this.title,
      required this.time,
      this.meetingPoint,
      this.address,
      this.dropoff,
      this.operator,
      this.service,
      this.query,
      this.clock = TripClock.thailand});

  final String title;
  final DateTime time;
  final TripClock clock;
  final String? meetingPoint;
  final String? address;
  final String? dropoff;
  final String? operator;
  final DemoBookingService? service;
  final String? query;

  Uri? get directions => query == null
      ? null
      : Uri.https(
          'www.google.com',
          '/maps/dir/',
          {'api': '1', 'destination': query},
        );

  static GuidedStop? fromTransfer(DemoBookingService service,
      [TripClock clock = TripClock.thailand]) {
    if (service.status != 'confirmed' || service.kind != 'transfers') {
      return null;
    }
    final details = service.details;
    final time = clock.parse(details['pickupAt']);
    final pickup = _text(details['pickup']);
    if (time == null || pickup == null) return null;
    final address = _text(details['pickupAddress']);
    final dropoff = _text(details['dropoff']);
    final destination = address ?? _namedMeetingPoint(pickup);
    return GuidedStop(
      title: dropoff == null ? 'Confirmed pickup' : 'Transfer to $dropoff',
      time: time,
      meetingPoint: pickup,
      address: address,
      dropoff: dropoff,
      operator: _text(details['providerContact']),
      service: service,
      query: destination == null ? null : '$destination, ${clock.country}',
      clock: clock,
    );
  }

  static GuidedStop? fromStop(
    BreathtakingDay day,
    TripStop stop,
    List<DemoBookingService> services,
  ) {
    final label = _text(stop['label']);
    if (label == null || !const {'experience', 'meal'}.contains(stop['role'])) {
      return null;
    }
    if (stop['prepaid'] == true) {
      final booked = services
          .where((item) =>
              item.kind == 'activity' &&
              item.status == 'confirmed' &&
              item.details['activityName'] == label)
          .firstOrNull;
      final time = day.clock.parse(booked?.details['time']);
      if (time == null) return null;
      final meetingPoint = _text(booked?.details['meetingPoint']);
      final address = _text(booked?.details['meetingAddress']);
      final destination = address ?? _namedMeetingPoint(meetingPoint);
      return GuidedStop(
        title: label,
        time: time,
        meetingPoint: meetingPoint,
        address: address,
        operator: _text(booked?.details['provider']),
        service: booked,
        query: destination == null
            ? null
            : '$destination, ${day.cityLabel}, ${day.clock.country}',
        clock: day.clock,
      );
    }
    final time = day.clock.parse('${day.date}T${stop['startLocal']}:00');
    if (time == null) return null;
    final catalogStop =
        _text(stop['placeId']) != null || stop['gateAdmissionMinor'] != null;
    return GuidedStop(
        title: label,
        time: time,
        meetingPoint: label,
        query: catalogStop
            ? '$label, ${day.cityLabel}, ${day.clock.country}'
            : null,
        clock: day.clock);
  }
}

GuidedStop? nextGuidedStop({
  required BreathtakingTrip trip,
  required BreathtakingDay day,
  required List<TripStop> stops,
  required DateTime now,
  required bool Function(TripStop) visited,
}) {
  final candidates = [
    ...stops
        .where((stop) => !visited(stop))
        .map((stop) => GuidedStop.fromStop(day, stop, trip.booking.services))
        .whereType<GuidedStop>(),
    ...trip.booking.services
        .map((service) => GuidedStop.fromTransfer(service, trip.clock))
        .whereType<GuidedStop>(),
  ]
      .where((candidate) =>
          trip.clock.local(candidate.time).startsWith(day.date) &&
          !candidate.time.isBefore(now))
      .toList();
  candidates.sort((a, b) => a.time.compareTo(b.time));
  return candidates.firstOrNull;
}

Map<String, String> confirmedPickupSummary(BreathtakingTrip trip) => {
      for (final service in trip.booking.services
          .where((service) => service.status == 'confirmed'))
        if (service.kind == 'transfers' || service.kind == 'activity')
          service.id: [
            if (_text(service.details['dropoff'] ??
                    service.details['activityName'])
                case final name?)
              name,
            if (trip.clock.parse(
                    service.details['pickupAt'] ?? service.details['time'])
                case final time?)
              trip.clock.local(time),
            if (_text(service.details['pickup'] ??
                    service.details['meetingPoint'])
                case final point?)
              point,
            if (_text(service.details['pickupAddress'] ??
                    service.details['meetingAddress'])
                case final address?)
              address,
            if (_text(service.details['providerContact'] ??
                    service.details['provider'])
                case final operator?)
              operator,
          ].join(' · '),
    };

Map<String, String> confirmedDriverSummary(BreathtakingTrip trip) => {
      for (final service in trip.booking.services)
        if (PickupDriver.fromService(service) case final driver?)
          service.id: [
            if (_text(service.details['dropoff']) case final destination?)
              'Transfer to $destination',
            ...driver.lines,
          ].join('\n'),
    };

List<Map<String, Object>> bookedStopReminders(
        BreathtakingTrip trip, DateTime now, String account) =>
    [
      ...trip.reminders(now, account),
      for (final pickup in trip.booking.services
          .map((service) => GuidedStop.fromTransfer(service, trip.clock))
          .whereType<GuidedStop>())
        if (pickup.time.subtract(const Duration(hours: 1)).isAfter(now))
          {
            'id': '$account|${trip.booking.id}|pickup|${pickup.service!.id}',
            'at': pickup.time
                .subtract(const Duration(hours: 1))
                .millisecondsSinceEpoch,
            'title': 'HELM pickup reminder',
            'body':
                'A confirmed pickup is due in about one hour. Open Trips for your pickup details.',
          },
    ];

Future<void> showNextStop(
        BuildContext context, GuidedStop next, DirectionsLauncher launch,
        {VoidCallback? onSupport, Future<void> Function()? onVoucher}) =>
    showModalBottomSheet<void>(
        context: context,
        showDragHandle: true,
        backgroundColor: TripModeTheme.deepTeal,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(
            top: Radius.circular(HelmRadius.sheet),
          ),
          side: BorderSide(color: TripModeTheme.border),
        ),
        builder: (context) {
          final messenger = ScaffoldMessenger.of(context);
          final map = next.directions;
          final driver = PickupDriver.fromService(next.service);
          final dialDriver = _dialNumber(driver?.phone);
          final dial = _dialNumber(next.operator);
          final details = [
            next.title,
            '${next.clock.local(next.time)} · ${next.clock.label}',
            if (next.meetingPoint != null) 'Meet at ${next.meetingPoint}',
            if (next.address != null) next.address!,
            if (next.dropoff != null) 'Drop-off · ${next.dropoff}',
            if (next.operator != null) 'Operator · ${next.operator}',
            ...?driver?.lines,
          ];
          return Theme(
            data: TripModeTheme.data(),
            child: SafeArea(
              child: ListView(
                shrinkWrap: true,
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
                children: [
                  Text(
                    details.first,
                    style: const TextStyle(
                      color: TripModeTheme.ivory,
                      fontFamily: HelmFonts.fraunces,
                      fontFamilyFallback: HelmFonts.arabicFallback,
                      fontSize: HelmTypeSize.section,
                      height: 1.15,
                    ),
                  ),
                  for (final line in details.skip(1))
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: SelectableText(
                        line,
                        style: const TextStyle(
                          color: TripModeTheme.sage,
                          fontFamily: HelmFonts.outfit,
                          fontFamilyFallback: HelmFonts.arabicFallback,
                          fontSize: HelmTypeSize.bodySmall,
                          height: 1.4,
                        ),
                      ),
                    ),
                  const SizedBox(height: 16),
                  if (map != null)
                    FilledButton.icon(
                      icon: const Icon(Icons.directions_outlined),
                      label: const Text('Open directions'),
                      onPressed: () async {
                        var opened = false;
                        try {
                          opened = await launch(map);
                        } catch (_) {
                          // The traveler can still copy the saved instructions.
                        }
                        if (!opened && context.mounted) {
                          messenger.showSnackBar(const SnackBar(
                              content: Text(
                                  'Maps could not open. You can copy the details.')));
                        }
                      },
                    )
                  else
                    const Text(
                      'A map destination isn’t available for this stop.',
                      style: TextStyle(
                        color: TripModeTheme.sage,
                        fontFamily: HelmFonts.outfit,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.bodySmall,
                        height: 1.4,
                      ),
                    ),
                  const SizedBox(height: 8),
                  OutlinedButton.icon(
                      icon: const Icon(Icons.copy_outlined),
                      label: const Text('Copy stop details'),
                      onPressed: () async {
                        await Clipboard.setData(
                            ClipboardData(text: details.join('\n')));
                        if (context.mounted) {
                          messenger.showSnackBar(const SnackBar(
                              content: Text('Stop details copied.')));
                        }
                      }),
                  if (next.service != null &&
                      (onVoucher != null ||
                          onSupport != null ||
                          dial != null ||
                          dialDriver != null))
                    ExpansionTile(
                        title: const Text('I need help with my next stop'),
                        children: [
                          if (onVoucher != null)
                            ListTile(
                                leading: const Icon(
                                    Icons.confirmation_number_outlined),
                                title: const Text('Show voucher'),
                                onTap: onVoucher),
                          for (final (number, label) in [
                            (dialDriver, 'Call driver'),
                            (dial, 'Call operator')
                          ])
                            if (number != null)
                              ListTile(
                                  leading: const Icon(Icons.call_outlined),
                                  title: Text(label),
                                  onTap: () async {
                                    var opened = false;
                                    try {
                                      opened = await launch(number);
                                    } catch (_) {}
                                    if (!opened && context.mounted) {
                                      messenger.showSnackBar(const SnackBar(
                                          content: Text(
                                              'The phone app could not open. You can copy the contact details.')));
                                    }
                                  }),
                          if (onSupport != null)
                            ListTile(
                                leading: const Icon(Icons.support_agent),
                                title: const Text('Contact HELM'),
                                onTap: onSupport),
                        ]),
                ],
              ),
            ),
          );
        });

class OfflineTripCard {
  const OfflineTripCard(
      {required this.id,
      required this.title,
      required this.sections,
      this.driverDestinations = const []});
  final String id;
  final String title;
  final List<({String title, List<String> lines})> sections;
  final List<DriverDestination> driverDestinations;

  static String _prefix(String account) =>
      'trip-card.${Uri.encodeComponent(account)}|';

  factory OfflineTripCard.fromTrip(BreathtakingTrip trip) {
    final clock = trip.clock;
    final confirmed =
        trip.booking.services.where((service) => service.status == 'confirmed');
    final pickups = confirmed
        .map((service) => GuidedStop.fromTransfer(service, clock))
        .whereType<GuidedStop>()
        .toList()
      ..sort((a, b) => a.time.compareTo(b.time));
    return OfflineTripCard(
        id: trip.booking.id,
        title: trip.booking.title ?? 'Bangkok–Krabi–Phuket',
        driverDestinations: confirmed
            .map(DriverDestination.fromService)
            .whereType<DriverDestination>()
            .toList(),
        sections: [
          (
            title: 'Trip dates',
            lines: [
              '${trip.days.first.date} to ${trip.days.last.date} · ${clock.label}'
            ]
          ),
          for (final stay
              in confirmed.where((service) => service.kind == 'stay'))
            if (_text(stay.details['property']) case final property?)
              (
                title: property,
                lines: [
                  if (_text(stay.details['address']) case final address?)
                    address,
                  if (_text(stay.details['localAddress']) case final address?)
                    address,
                  if (clock.parse(stay.details['checkInAt'])
                      case final arrival?)
                    'Check-in · ${clock.local(arrival)}',
                  if (clock.parse(stay.details['checkOutAt'])
                      case final departure?)
                    'Check-out · ${clock.local(departure)}',
                ]
              ),
          for (final pickup in pickups)
            (
              title: pickup.title,
              lines: [
                'Pickup · ${clock.local(pickup.time)}',
                if (pickup.meetingPoint != null) pickup.meetingPoint!,
                if (pickup.address != null) pickup.address!,
                if (pickup.operator != null) 'Operator · ${pickup.operator}',
                ...?PickupDriver.fromService(pickup.service)?.lines,
              ]
            ),
          for (final activity
              in confirmed.where((service) => service.kind == 'activity'))
            if (_text(activity.details['activityName']) case final title?)
              (
                title: title,
                lines: [
                  if (clock.parse(activity.details['time']) case final start?)
                    'Starts · ${clock.local(start)}',
                  if (_text(activity.details['meetingPoint']) case final point?)
                    'Meet at $point',
                  if (_text(activity.details['meetingAddress'])
                      case final address?)
                    address,
                  if (_text(activity.details['provider']) case final provider?)
                    'Operator · $provider',
                ]
              ),
        ]);
  }

  Future<void> save(String account) async {
    final preferences = await SharedPreferences.getInstance();
    final stored = await preferences.setString(
        '${_prefix(account)}$id',
        jsonEncode({
          'id': id,
          'title': title,
          'driverDestinations': driverDestinations,
          'sections': [
            for (final section in sections)
              {'title': section.title, 'lines': section.lines}
          ],
        }));
    if (!stored) throw StateError('Trip card was not stored');
  }

  static Future<List<OfflineTripCard>> load(String account) async {
    final preferences = await SharedPreferences.getInstance();
    final cards = <OfflineTripCard>[];
    for (final key in preferences
        .getKeys()
        .where((key) => key.startsWith(_prefix(account)))) {
      try {
        final json = jsonDecode(preferences.getString(key) ?? '');
        if (json is! Map || json['id'] is! String || json['title'] is! String) {
          continue;
        }
        cards.add(OfflineTripCard(
            id: json['id'] as String,
            title: json['title'] as String,
            driverDestinations: tripRows(json['driverDestinations'])
                .map(DriverDestination.read)
                .whereType<DriverDestination>()
                .toList(),
            sections: [
              for (final section in tripRows(json['sections']))
                if (section['title'] is String && section['lines'] is List)
                  (
                    title: section['title'] as String,
                    lines:
                        (section['lines'] as List).whereType<String>().toList()
                  ),
            ]));
      } on FormatException {
        continue;
      } on TypeError {
        continue;
      }
    }
    return cards;
  }
}

class TripCardPage extends StatelessWidget {
  const TripCardPage(
      {super.key,
      required this.card,
      required this.account,
      this.saved = false});
  final OfflineTripCard card;
  final String account;
  final bool saved;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Trip card')),
        body: ListView(padding: const EdgeInsets.all(16), children: [
          Text(card.title, style: Theme.of(context).textTheme.headlineSmall),
          const SizedBox(height: 8),
          if (saved)
            const Text('Saved on this device · booking details may change')
          else
            FilledButton.icon(
                icon: const Icon(Icons.download_outlined),
                label: const Text('Save trip card offline'),
                onPressed: () async {
                  final messenger = ScaffoldMessenger.of(context);
                  try {
                    await card.save(account);
                    if (context.mounted) {
                      messenger.showSnackBar(const SnackBar(
                          content: Text('Trip card saved to Trips.')));
                    }
                  } catch (_) {
                    if (context.mounted) {
                      messenger.showSnackBar(const SnackBar(
                          content: Text('Trip card could not be saved.')));
                    }
                  }
                }),
          if (card.driverDestinations.isNotEmpty)
            ExpansionTile(
              leading: const Icon(Icons.local_taxi_outlined),
              title: const Text('Show My Driver'),
              children: [
                for (final destination in card.driverDestinations)
                  ListTile(
                      title: Text(destination.title),
                      onTap: () => showDriverCard(context, destination)),
              ],
            ),
          for (final section in card.sections)
            Card(
                child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(section.title,
                            style: Theme.of(context).textTheme.titleMedium),
                        for (final line in section.lines) SelectableText(line),
                      ],
                    ))),
          const Text(
              'Downloaded vouchers are available in Trips under Saved vouchers.'),
        ]),
      );
}
