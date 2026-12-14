import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import 'breathtaking_trip.dart';
import 'driver_destination.dart';
import 'trip_wayfinding.dart';

Future<void> openNightEdit(
  BuildContext context, {
  required Future<Map<String, dynamic>> options,
  required DemoTripBooking booking,
  required DirectionsLauncher launch,
}) =>
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (context) => SafeArea(
          child: FractionallySizedBox(
        heightFactor: .78,
        child: FutureBuilder<Map<String, dynamic>>(
            future: options,
            builder: (context, snapshot) {
              final result = snapshot.data;
              final choices = tripRows(result?['choices'])
                  .where((row) =>
                      row['name'] is String &&
                      row['address'] is String &&
                      row['lowMinor'] is int &&
                      row['highMinor'] is int &&
                      row['walkMinutes'] is int &&
                      row['startLocal'] is String &&
                      row['returnLocal'] is String)
                  .toList();
              final hotel = booking.services
                  .where((service) =>
                      service.kind == 'stay' &&
                      service.details['property'] == result?['hotel'])
                  .map(DriverDestination.fromService)
                  .whereType<DriverDestination>()
                  .firstOrNull;
              return ListView(
                  padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
                  children: [
                    Text('The Night Edit',
                        style: Theme.of(context).textTheme.headlineSmall),
                    if (snapshot.connectionState ==
                        ConnectionState.waiting) ...[
                      const SizedBox(height: 16),
                      const LinearProgressIndicator(),
                    ] else if (choices.isEmpty)
                      ListTile(
                          title: Text(result?['reason'] as String? ??
                              'Evening options are unavailable right now.')),
                    for (final row in choices)
                      Card(
                          child: Padding(
                              padding: const EdgeInsets.all(16),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                      row['kind'] == 'nightlife'
                                          ? 'Night out'
                                          : 'Quiet dinner',
                                      style: Theme.of(context)
                                          .textTheme
                                          .labelLarge),
                                  Text(row['name'] as String,
                                      style: Theme.of(context)
                                          .textTheme
                                          .titleLarge),
                                  Text(
                                      'THB ${(row['lowMinor'] as int) ~/ 100}–${((row['highMinor'] as int) + 99) ~/ 100} estimated for the group'),
                                  Text(
                                      'Arrive at ${row['startLocal']} · about ${row['walkMinutes']} min each way'),
                                  Text(
                                      'Back to hotel around ${row['returnLocal']} · Thailand time'),
                                  if (row['dressCode'] is String)
                                    Text('Dress code · ${row['dressCode']}'),
                                  if (row['kind'] == 'nightlife')
                                    const Text(
                                        'Check the venue’s entry requirements before leaving.'),
                                  TextButton.icon(
                                    icon: const Icon(Icons.directions_outlined),
                                    label: const Text('Directions to venue'),
                                    onPressed: () async {
                                      final url = Uri.https(
                                          'www.google.com', '/maps/dir/', {
                                        'api': '1',
                                        'destination':
                                            '${row['address']}, Thailand',
                                      });
                                      var opened = false;
                                      try {
                                        opened = await launch(url);
                                      } catch (_) {}
                                      if (!opened && context.mounted) {
                                        ScaffoldMessenger.of(context)
                                            .showSnackBar(const SnackBar(
                                                content: Text(
                                                    'Maps could not open.')));
                                      }
                                    },
                                  ),
                                ],
                              ))),
                    if (hotel != null)
                      OutlinedButton.icon(
                          icon: const Icon(Icons.local_taxi_outlined),
                          label: const Text('Show return hotel address'),
                          onPressed: () => showDriverCard(context, hotel)),
                  ]);
            }),
      )),
    );
