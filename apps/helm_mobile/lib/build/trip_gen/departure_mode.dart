import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import 'breathtaking_trip.dart';
import 'driver_destination.dart';
import 'trip_wayfinding.dart';

class DepartureBoard extends StatelessWidget {
  const DepartureBoard(
      {super.key,
      required this.date,
      required this.booking,
      required this.onVoucher,
      this.clock = TripClock.thailand});

  final String date;
  final DemoTripBooking booking;
  final Future<void> Function(DemoBookingService) onVoucher;
  final TripClock clock;

  bool _onDate(Object? value) {
    final time = _instant(value);
    return time != null && clock.local(time).startsWith(date);
  }

  DateTime? _instant(Object? value) =>
      value is String ? DateTime.tryParse(value) : null;

  String _time(Object? value) {
    final time = _instant(value);
    return time == null ? 'Time pending' : clock.local(time).substring(11);
  }

  Widget _nextStay(BuildContext context, DemoBookingService stay) {
    final destination = DriverDestination.fromService(stay);
    return ListTile(
      leading: const Icon(Icons.location_on_outlined),
      title:
          Text('Next hotel · ${stay.details['property'] ?? 'Confirmed stay'}'),
      subtitle: Text('Check in from ${_time(stay.details['checkInAt'])}'),
      trailing: destination == null
          ? null
          : IconButton(
              tooltip: 'Show next hotel address',
              icon: const Icon(Icons.local_taxi_outlined),
              onPressed: () => showDriverCard(context, destination)),
    );
  }

  @override
  Widget build(BuildContext context) {
    final confirmed =
        booking.services.where((service) => service.status == 'confirmed');
    final departing = confirmed
        .where((service) =>
            service.kind == 'stay' && _onDate(service.details['checkOutAt']))
        .toList();
    if (departing.isEmpty) return const SizedBox.shrink();
    final arrivals = confirmed.where((service) =>
        service.kind == 'stay' &&
        _onDate(service.details['checkInAt']) &&
        !departing.any((stay) => stay.id == service.id));
    final transport = confirmed.expand((service) {
      final details = service.details;
      final time = switch (service.kind) {
        'transfers' => details['pickupAt'],
        'flights' || 'domestic_flights' => details['departureAt'],
        _ => null,
      };
      if (!_onDate(time)) {
        return <({DemoBookingService service, int order, Object? time})>[];
      }
      return [
        (
          service: service,
          order: _instant(time)!.millisecondsSinceEpoch,
          time: time
        )
      ];
    }).toList()
      ..sort((a, b) => a.order.compareTo(b.order));
    return Card(
        child: ExpansionTile(
      initiallyExpanded: true,
      leading: const Icon(Icons.luggage_outlined),
      title: const Text('Departure Mode'),
      subtitle: Text(
          'Today’s checkout and confirmed transport · ${clock.label}'),
      children: [
        for (final stay in departing)
          ListTile(
              leading: const Icon(Icons.hotel_outlined),
              title: Text('Check out by ${_time(stay.details['checkOutAt'])}'),
              subtitle:
                  Text(stay.details['property'] as String? ?? 'Current hotel')),
        for (final item in transport)
          ListTile(
            leading: Icon(item.service.kind == 'transfers'
                ? Icons.directions_car_outlined
                : Icons.flight_takeoff),
            title: Text(item.service.kind == 'transfers'
                ? 'Pickup · ${_time(item.time)}'
                : '${item.service.details['airline'] ?? 'Flight'} ${item.service.details['flightNumber'] ?? ''} · ${_time(item.time)}'),
            subtitle: item.service.kind == 'transfers'
                ? Text([
                    [
                      item.service.details['pickup'],
                      item.service.details['dropoff'],
                    ].whereType<String>().join(' → '),
                    ...?PickupDriver.fromService(item.service)?.lines,
                  ].join('\n'))
                : null,
            trailing: item.service.document.available
                ? IconButton(
                    tooltip: 'Open departure voucher',
                    icon: const Icon(Icons.confirmation_number_outlined),
                    onPressed: () => onVoucher(item.service))
                : null,
          ),
        for (final stay in arrivals) _nextStay(context, stay),
        if (transport.isEmpty)
          const ListTile(
              title: Text('No confirmed transport details for this date.')),
      ],
    ));
  }
}
