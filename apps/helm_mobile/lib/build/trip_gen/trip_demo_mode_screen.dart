import 'package:flutter/material.dart';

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
  Map<String, dynamic> constraints,
) {
  if (constraints['kind'] != 'phuket_planner_request_v1') return const [];
  final itinerary = constraints['itinerary'];
  if (itinerary is! Map || itinerary['schedule'] is! List) return const [];
  final days = <int, List<TripModeStopRead>>{};
  final cities = <int, String>{};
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
  return [
    for (final day in days.keys.toList()..sort())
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
  });

  final String destinationName;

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
