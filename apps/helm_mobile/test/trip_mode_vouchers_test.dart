import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/build/trip_gen/trip_mode_theme.dart';
import 'package:helm_mobile/build/trip_gen/trip_mode_vouchers.dart';

void main() {
  testWidgets('empty vouchers shows the existing empty copy', (tester) async {
    await tester.pumpWidget(MaterialApp(
      theme: TripModeTheme.data(),
      home: Scaffold(
        body: TripModeVouchers(
          services: const [],
          savedIds: const {},
          busyId: null,
          onOpenOrSave: (_) {},
        ),
      ),
    ));
    expect(find.text('Trip vouchers'), findsOneWidget);
    expect(
      find.text('No vouchers have been uploaded for this trip.'),
      findsOneWidget,
    );
  });

  testWidgets('mixed saved and unsaved voucher rows keep save/open tooltips',
      (tester) async {
    final saved = DemoBookingService(
      id: 'saved',
      kind: 'activity',
      status: 'confirmed',
      details: const {'activityName': 'Saved activity'},
      activitySlug: null,
      attentionNote: null,
      confirmedAt: null,
      document: const DemoBookingServiceDocument(
        available: true,
        fileName: 'saved.pdf',
        contentType: 'application/pdf',
      ),
    );
    final unsaved = DemoBookingService(
      id: 'unsaved',
      kind: 'transfers',
      status: 'confirmed',
      details: const {},
      activitySlug: null,
      attentionNote: null,
      confirmedAt: null,
      document: const DemoBookingServiceDocument(
        available: true,
        fileName: 'unsaved.pdf',
        contentType: 'application/pdf',
      ),
    );
    await tester.pumpWidget(MaterialApp(
      theme: TripModeTheme.data(),
      home: Scaffold(
        body: TripModeVouchers(
          services: [saved, unsaved],
          savedIds: {'saved'},
          busyId: null,
          onOpenOrSave: (_) {},
        ),
      ),
    ));
    expect(find.text('Saved on this device'), findsOneWidget);
    expect(find.text('Download while connected'), findsOneWidget);
    expect(find.byTooltip('Open offline voucher'), findsOneWidget);
    expect(find.byTooltip('Save voucher offline'), findsOneWidget);
    expect(find.text('saved.pdf'), findsOneWidget);
    expect(find.text('Saved activity'), findsOneWidget);
    expect(find.text('unsaved.pdf'), findsOneWidget);
    expect(find.text('Transfer'), findsOneWidget);
  });
}
