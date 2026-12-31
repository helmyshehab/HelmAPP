import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../tabs/booking_document.dart';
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

List<TripModeDayRead> phuketBookingTripModeDays(
  Map<String, dynamic> constraints, {
  bool hasInternationalFlights = false,
}) {
  if (constraints['kind'] != 'phuket_planner_request_v1') return const [];
  final itinerary = constraints['itinerary'];
  if (itinerary is! Map || itinerary['schedule'] is! List) return const [];
  final days = <int, List<TripModeStopRead>>{};
  final cities = <int, String>{};
  // The booking itinerary includes calendar days even when they have no stops.
  final tripMode = itinerary['tripMode'];
  if (constraints['bookingKind'] == 'thailand_combo' &&
      tripMode is Map &&
      tripMode['days'] is List) {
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
    final area = stop['areaSlug'];
    if (area is String && const {'bangkok', 'krabi', 'phuket'}.contains(area)) {
      cities[day] = area[0].toUpperCase() + area.substring(1);
    }
    final start = stop['startLocal'];
    final end = stop['endLocal'];
    days.putIfAbsent(day, () => []).add(TripModeStopRead(
          name: label,
          subtitle: start is String && end is String ? '$start – $end' : null,
        ));
  }
  final orderedDays = days.keys.toList()..sort();
  if (hasInternationalFlights &&
      constraints['bookingKind'] == 'thailand_combo' &&
      orderedDays.isNotEmpty) {
    final lastDay = orderedDays.last;
    final hasReturn = days[lastDay]!.any((stop) {
      final label = stop.name.toLowerCase();
      return label.contains('return') ||
          (label.contains('hkt') && label.contains('cai'));
    });
    if (!hasReturn) {
      days[lastDay] = [
        ...days[lastDay]!,
        const TripModeStopRead(name: 'Return flight details pending'),
      ];
    }
  }
  return [
    for (final day in orderedDays)
      TripModeDayRead(
        title: 'Day $day in ${cities[day] ?? (constraints['bookingKind'] == 'thailand_combo' ? 'Thailand' : 'Phuket')}',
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
