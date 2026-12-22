import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:helm_api_client/helm_api_client.dart';

class DriverDestination {
  const DriverDestination(
      {required this.title, this.address, this.thaiAddress, this.landmark});

  final String title;
  final String? address;
  final String? thaiAddress;
  final String? landmark;

  static String? _text(Object? value) =>
      value is String && value.trim().isNotEmpty ? value.trim() : null;

  static DriverDestination? fromService(DemoBookingService service) {
    if (service.status != 'confirmed') return null;
    final details = service.details;
    final (title, address, thaiAddress, landmark) = switch (service.kind) {
      'stay' => (
          details['property'],
          details['address'],
          details['localAddress'],
          null
        ),
      'transfers' => (
          'Pickup · ${details['pickup'] ?? ''}',
          details['pickupAddress'],
          details['pickupLocalAddress'],
          details['pickup']
        ),
      'activity' => (
          details['activityName'],
          details['meetingAddress'],
          details['meetingLocalAddress'],
          details['meetingPoint']
        ),
      _ => (null, null, null, null),
    };
    return read({
      'title': title,
      'address': address,
      'thaiAddress': thaiAddress,
      'landmark': landmark
    });
  }

  static DriverDestination? read(Object? value) {
    if (value is! Map) return null;
    final title = _text(value['title']);
    final address = _text(value['address']);
    final thai = _text(value['thaiAddress']);
    if (title == null || (address == null && thai == null)) return null;
    return DriverDestination(
        title: title,
        address: address,
        thaiAddress: thai,
        landmark: _text(value['landmark']));
  }

  Map<String, dynamic> toJson() => {
        'title': title,
        'address': address,
        'thaiAddress': thaiAddress,
        'landmark': landmark,
      };
}

Future<void> showDriverCard(
    BuildContext context, DriverDestination destination) {
  // Pushed routes sit beside the caller, so they do not inherit a local Theme
  // such as Trip Mode. Capture the caller theme and apply it on the new route.
  final callerTheme = Theme.of(context);
  return Navigator.of(context).push(MaterialPageRoute<void>(
    builder: (_) => Theme(
      data: callerTheme,
      child: Builder(builder: (themeContext) {
        final textTheme = Theme.of(themeContext).textTheme;
        return Scaffold(
          appBar: AppBar(title: const Text('Show My Driver')),
          body: SafeArea(
            child: ListView(
              padding: const EdgeInsets.all(24),
              children: [
                Text(destination.title, style: textTheme.headlineSmall),
                const SizedBox(height: 20),
                if (destination.thaiAddress != null) ...[
                  const Text('โปรดพาไปที่นี่'),
                  SelectableText(destination.thaiAddress!,
                      style: textTheme.headlineMedium),
                ] else
                  const Text('Thai address pending confirmation'),
                const SizedBox(height: 20),
                if (destination.address != null) ...[
                  const Text('English address'),
                  SelectableText(destination.address!,
                      style: textTheme.titleLarge),
                ] else
                  const Text('English address pending confirmation'),
                if (destination.landmark != null) ...[
                  const SizedBox(height: 12),
                  Text(destination.landmark!),
                ],
                const SizedBox(height: 24),
                OutlinedButton.icon(
                  icon: const Icon(Icons.copy_outlined),
                  label: const Text('Copy addresses'),
                  onPressed: () => Clipboard.setData(ClipboardData(
                    text: [
                      destination.title,
                      if (destination.thaiAddress != null)
                        destination.thaiAddress!,
                      if (destination.address != null) destination.address!,
                    ].join('\n'),
                  )),
                ),
              ],
            ),
          ),
        );
      }),
    ),
  ));
}
