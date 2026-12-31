import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../tabs/booking_document.dart';
import 'flight_local_time.dart';
import 'trip_mode_vouchers.dart';
import 'trip_planner.dart';

/// Destination-independent day shown in Trip Mode.
class TripModeStopRead {
  const TripModeStopRead({required this.name, this.subtitle});

  final String name;
  final String? subtitle;
}

class TripModeDayRead {
  const TripModeDayRead({
    required this.title,
    required this.stops,
    this.emptyLabel,
  });

  final String title;
  final List<TripModeStopRead> stops;

  /// Replaces the open-time line when the day has no stops.
  final String? emptyLabel;

  factory TripModeDayRead.fromPreviewDay(TripPreviewDay day) {
    return TripModeDayRead(
      title: day.title,
      stops: [
        for (final stop in day.stops)
          TripModeStopRead(
            name: stop.place.nameEn,
            subtitle: [
              if (stop.roleLabel != TripPreviewStop.unscheduledRole)
                stop.roleLabel,
              if (stop.place.area case final area?) area,
              stop.place.shortDescriptionEn,
            ].where((part) => part.trim().isNotEmpty).join(' · '),
          ),
      ],
    );
  }
}

const _comboSampleMoveLabel = 'Fly BKK → HKT (domestic move)';
const _comboSampleReturnLabel = 'Fly HKT → CAI (open-jaw return)';
const _comboReturnPendingLabel = 'Return flight details pending';

bool _isComboSampleReturn(String label) =>
    label == _comboSampleReturnLabel ||
    label.toLowerCase() == 'fly hkt → cai (open-jaw return)';

String? _serviceAirport(DemoBookingService service, {required bool departure}) {
  final keys = departure
      ? const ['departureAirport', 'from']
      : const ['arrivalAirport', 'to'];
  for (final key in keys) {
    final value = service.details[key];
    if (value is String && RegExp(r'^[A-Za-z]{3}$').hasMatch(value.trim())) {
      return value.trim().toUpperCase();
    }
  }
  return null;
}

bool _isPerLegComboFlights(List<DemoBookingService> services) => services.any(
      (service) =>
          service.serviceKey == 'combo-flight-outbound' ||
          service.serviceKey == 'combo-flight-domestic' ||
          service.serviceKey == 'combo-flight-return',
    );

DemoBookingService? _comboReturnService(List<DemoBookingService> services) {
  for (final service in services) {
    if (service.serviceKey == 'combo-flight-return') return service;
  }
  for (final service in services) {
    if (service.kind != 'flights') continue;
    if (_serviceAirport(service, departure: true) == 'HKT' &&
        _serviceAirport(service, departure: false) != null &&
        _serviceAirport(service, departure: false) != 'HKT') {
      return service;
    }
  }
  return null;
}

bool _comboHasInternationalFlights(
  List<DemoBookingService> services,
  bool hasInternationalFlights,
) {
  if (services.any((service) => service.kind == 'flights')) return true;
  return services.isEmpty && hasInternationalFlights;
}

bool _comboIncludesReturnLeg(
  List<DemoBookingService> services,
  bool hasInternationalFlights,
) {
  if (services.any((service) => service.serviceKey == 'combo-flight-return')) {
    return true;
  }
  if (_isPerLegComboFlights(services)) return false;
  // Older grouped bookings stored every flight on one row. If that row exists,
  // keep a conservative return fallback when the return leg cannot be split out.
  return _comboHasInternationalFlights(services, hasInternationalFlights);
}

TripModeStopRead? _confirmedComboDomesticStop(List<DemoBookingService> services) {
  for (final service in services) {
    if (service.serviceKey != 'combo-flight-domestic' ||
        service.status != 'confirmed' ||
        service.cancelled) {
      continue;
    }
    final from = _serviceAirport(service, departure: true) ?? 'BKK';
    final to = _serviceAirport(service, departure: false) ?? 'HKT';
    final departureAt = service.details['departureAt'];
    final arrivalAt = service.details['arrivalAt'];
    final departs = formatTripBriefFlightDateTime(
      departureAt is String ? departureAt : null,
      airportCode: from,
    );
    final arrives = formatTripBriefFlightDateTime(
      arrivalAt is String ? arrivalAt : null,
      airportCode: to,
    );
    if (departs == null || arrives == null) return null;
    return TripModeStopRead(
      name: '$from → $to',
      subtitle: 'Departs: $departs\nArrives: $arrives',
    );
  }
  return null;
}

String? _phuketLocalDeparture(String? raw) {
  if (raw == null || raw.trim().isEmpty) return null;
  final parsed = DateTime.tryParse(raw);
  if (parsed == null) return null;
  final wall = parsed.toUtc().add(const Duration(hours: 7));
  return '${formatTravelDate(wall)} · ${formatTravelTime(wall)} Phuket time';
}

int? _comboDepartureDay({
  required Map itinerary,
  required String departureAt,
}) {
  final parsed = DateTime.tryParse(departureAt);
  if (parsed == null) return null;
  final wall = parsed.toUtc().add(const Duration(hours: 7));
  final tripMode = itinerary['tripMode'];
  if (tripMode is Map && tripMode['days'] is List) {
    for (final entry in tripMode['days'] as List) {
      if (entry is! Map) continue;
      final date = entry['date'];
      final day = entry['dayNumber'];
      if (date is! String || day is! int) continue;
      if (date ==
          '${wall.year.toString().padLeft(4, '0')}-'
          '${wall.month.toString().padLeft(2, '0')}-'
          '${wall.day.toString().padLeft(2, '0')}') {
        return day;
      }
    }
  }
  final checkIn = itinerary['selectedCheckIn'];
  if (checkIn is! String) return null;
  final start = DateTime.tryParse(checkIn);
  if (start == null) return null;
  final startDate = DateTime.utc(start.year, start.month, start.day);
  final departureDate = DateTime.utc(wall.year, wall.month, wall.day);
  return departureDate.difference(startDate).inDays + 1;
}

List<TripModeDayRead> phuketBookingTripModeDays(
  Map<String, dynamic> constraints, {
  bool hasInternationalFlights = false,
  List<DemoBookingService> services = const [],
}) {
  if (constraints['kind'] != 'phuket_planner_request_v1') return const [];
  final itinerary = constraints['itinerary'];
  if (itinerary is! Map || itinerary['schedule'] is! List) return const [];
  final days = <int, List<TripModeStopRead>>{};
  final cities = <int, String>{};
  final combo = constraints['bookingKind'] == 'thailand_combo';
  final international = combo &&
      _comboHasInternationalFlights(services, hasInternationalFlights);
  final perLeg = _isPerLegComboFlights(services);
  final domesticFlight = combo ? _confirmedComboDomesticStop(services) : null;
  var domesticFlightShown = false;
  // The booking itinerary includes calendar days even when they have no stops.
  final tripMode = itinerary['tripMode'];
  if (combo && tripMode is Map && tripMode['days'] is List) {
    for (final entry in tripMode['days'] as List) {
      if (entry is! Map) continue;
      final day = entry['dayNumber'];
      if (day is! int || day < 1) continue;
      days.putIfAbsent(day, () => []);
      final city = entry['city'];
      if (city == 'bangkok' || city == 'phuket') {
        cities[day] = city == 'bangkok' ? 'Bangkok' : 'Phuket';
      }
    }
  }
  for (final stop in itinerary['schedule'] as List) {
    if (stop is! Map) continue;
    final day = stop['dayNumber'];
    final label = stop['label'];
    if (day is! int || day < 1 || label is! String || label.isEmpty) continue;
    // Sample return copy is itinerary decoration. Booked-leg confirmation owns
    // return status, including when a stop is named "Return to hotel".
    if (combo && _isComboSampleReturn(label) && (!international || perLeg)) {
      continue;
    }
    final area = stop['areaSlug'];
    if (area is String && const {'bangkok', 'krabi', 'phuket'}.contains(area)) {
      cities[day] = area[0].toUpperCase() + area.substring(1);
    }
    final dayStops = days.putIfAbsent(day, () => []);
    if (domesticFlight != null &&
        (label == _comboSampleMoveLabel || label == 'BKK → HKT')) {
      if (!domesticFlightShown) dayStops.add(domesticFlight);
      domesticFlightShown = true;
      continue;
    }
    final start = stop['startLocal'];
    final end = stop['endLocal'];
    dayStops.add(TripModeStopRead(
          name: label,
          subtitle: start is String && end is String ? '$start – $end' : null,
        ));
  }
  final orderedDays = days.keys.toList()..sort();
  if (combo && orderedDays.isNotEmpty && _comboIncludesReturnLeg(services, hasInternationalFlights)) {
    final returnService = _comboReturnService(services);
    final departureAt = returnService?.status == 'confirmed'
        ? returnService!.details['departureAt']
        : null;
    final confirmedDeparture = departureAt is String ? departureAt : null;
    final from = returnService == null
        ? null
        : _serviceAirport(returnService, departure: true);
    final to = returnService == null
        ? null
        : _serviceAirport(returnService, departure: false);
    final clock = _phuketLocalDeparture(confirmedDeparture);
    if (returnService?.status == 'confirmed' &&
        confirmedDeparture != null &&
        clock != null &&
        from != null &&
        to != null) {
      final matchedDay = _comboDepartureDay(
        itinerary: itinerary,
        departureAt: confirmedDeparture,
      );
      final departureDay =
          matchedDay != null && days.containsKey(matchedDay)
              ? matchedDay
              : orderedDays.last;
      days[departureDay] = [
        ...days[departureDay]!.where((stop) => !_isComboSampleReturn(stop.name)),
        TripModeStopRead(name: '$from → $to', subtitle: clock),
      ];
    } else {
      final lastDay = orderedDays.last;
      days[lastDay] = [
        ...days[lastDay]!,
        const TripModeStopRead(name: _comboReturnPendingLabel),
      ];
    }
  }
  return [
    for (final day in orderedDays)
      TripModeDayRead(
        title: 'Day $day in ${cities[day] ?? (combo ? 'Thailand' : 'Phuket')}',
        stops: days[day]!,
      ),
  ];
}

class TripDemoModeScreen extends StatefulWidget {
  const TripDemoModeScreen({
    super.key,
    required this.destinationName,
    this.days = const [],
    this.itinerary,
    this.onBack,
    this.fromBuildPreview = false,
    this.services = const [],
    this.onOpenDocument,
  });

  final String destinationName;

  /// Booked services. Those with an openable document are listed as vouchers.
  final List<DemoBookingService> services;

  /// Opens a service document with the booking detail's dialog.
  final Future<void> Function(DemoBookingService service)? onOpenDocument;

  /// Planner days. Used when [itinerary] is null.
  final List<TripPreviewDay> days;

  /// Normalized days for planners that do not use [TripPreviewDay].
  final List<TripModeDayRead>? itinerary;
  final VoidCallback? onBack;

  /// When true, copy describes a Build itinerary preview and marks Trip alerts /
  /// Travel chat as planned. Checkout and Trips keep the demo presentation.
  final bool fromBuildPreview;

  @override
  State<TripDemoModeScreen> createState() => _TripDemoModeScreenState();
}

class _TripDemoModeScreenState extends State<TripDemoModeScreen> {
  int _dayIndex = 0;
  bool _openingDoc = false;
  String? _docError;

  Future<void> _openDocument(DemoBookingService service) async {
    final open = widget.onOpenDocument;
    if (open == null || _openingDoc) return;
    setState(() {
      _openingDoc = true;
      _docError = null;
    });
    try {
      await open(service);
    } catch (_) {
      if (mounted) setState(() => _docError = 'Could not open this document.');
    } finally {
      if (mounted) setState(() => _openingDoc = false);
    }
  }

  List<TripModeDayRead> get _days =>
      widget.itinerary ??
      [for (final day in widget.days) TripModeDayRead.fromPreviewDay(day)];

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final days = _days;
    final day = days[_dayIndex];
    final dayCount = days.length;
    final fromBuild = widget.fromBuildPreview;
    final documents = fromBuild || widget.onOpenDocument == null
        ? const <DemoBookingService>[]
        : [
            for (final service in widget.services)
              if (bookingDocumentOpenable(service)) service,
          ];
    return PopScope<void>(
      canPop: widget.onBack == null,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) widget.onBack?.call();
      },
      child: Scaffold(
        appBar: AppBar(
          leading: widget.onBack == null
              ? null
              : BackButton(onPressed: widget.onBack),
          title: Text(fromBuild ? 'Trip Mode preview' : 'Demo Trip Mode'),
        ),
        body: ListView(
          key: ValueKey(_dayIndex),
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
          children: [
            Card(
              margin: EdgeInsets.zero,
              color: theme.colorScheme.primaryContainer,
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(widget.destinationName,
                        style: theme.textTheme.headlineMedium),
                    Text('${day.title} of $dayCount',
                        style: theme.textTheme.titleMedium),
                    const SizedBox(height: 8),
                    Text(
                      fromBuild
                          ? 'Preview of your current Build itinerary. Nothing '
                              'is booked yet.'
                          : 'Sample itinerary from demo checkout',
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                TextButton(
                  onPressed:
                      _dayIndex == 0 ? null : () => setState(() => _dayIndex--),
                  child: const Text('Previous day'),
                ),
                TextButton(
                  onPressed: _dayIndex == dayCount - 1
                      ? null
                      : () => setState(() => _dayIndex++),
                  child: const Text('Next day'),
                ),
              ],
            ),
            const Divider(),
            if (day.stops.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 16),
                child: Text(
                  day.emptyLabel ?? 'Open time to explore at your pace.',
                ),
              ),
            for (final stop in day.stops)
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.place_outlined),
                isThreeLine: stop.subtitle?.contains('\n') ?? false,
                title: Text(stop.name),
                subtitle: stop.subtitle == null || stop.subtitle!.isEmpty
                    ? null
                    : Text(stop.subtitle!),
              ),
            if (documents.isNotEmpty) ...[
              const SizedBox(height: 16),
              Text(TripModeVouchers.heading, style: theme.textTheme.titleSmall),
              const SizedBox(height: 4),
              for (final service in documents)
                ListTile(
                  key: Key('trip-demo-voucher-${service.id}'),
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.confirmation_number_outlined),
                  title: Text(tripModeVoucherServiceLabel(service)),
                  subtitle: service.document.fileName == null
                      ? null
                      : Text(
                          service.document.fileName!,
                          style: theme.textTheme.bodySmall,
                        ),
                  trailing: TextButton(
                    key: Key('trip-demo-open-doc-${service.id}'),
                    onPressed:
                        _openingDoc ? null : () => _openDocument(service),
                    child: Text(bookingDocumentActionLabel(service)),
                  ),
                ),
              if (_docError != null) Text(_docError!),
            ],
            if (fromBuild) ...[
              const SizedBox(height: 16),
              Text('Also in Trip Mode', style: theme.textTheme.titleSmall),
              const SizedBox(height: 4),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.notifications_outlined),
                title: const Text('Trip alerts'),
                subtitle: Text(
                  'Planned feature',
                  style: theme.textTheme.bodySmall,
                ),
              ),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.chat_bubble_outline),
                title: const Text('Travel chat'),
                subtitle: Text(
                  'Planned feature',
                  style: theme.textTheme.bodySmall,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
