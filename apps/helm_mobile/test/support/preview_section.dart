import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// Selects a Trip Preview panel. Itinerary is already selected when the
/// preview opens, so callers only need this for Flights, Stays, or Details.
Future<void> showPreviewSection(WidgetTester tester, String label) async {
  final tab = find.widgetWithText(TextButton, label);
  expect(tab, findsOneWidget);
  await tester.ensureVisible(tab);
  await tester.pumpAndSettle();
  await tester.tap(tab);
  await tester.pumpAndSettle();
}

/// The panel that owns a preview control, when it is not on Itinerary.
String? previewSectionForKey(Key key) {
  if (key is! ValueKey<String>) return null;
  final value = key.value;
  if (value.startsWith('trip-flight-')) return 'Flights';
  if (value.startsWith('trip-hotel-') ||
      value == 'trip-add-another-stay' ||
      value.startsWith('trip-overnight-stop-') ||
      value == 'trip-preview-move-day') {
    return 'Stays';
  }
  if (value == 'trip-preview-open-trip-mode') return 'Trip Mode';
  if (value == 'trip-preview-edit' ||
      value == 'trip-preview-edit-reservations' ||
      value == 'trip-preview-back-to-explore' ||
      value == 'trip-preview-coverage' ||
      value == 'trip-preview-request-status' ||
      value == 'trip-review' ||
      value.startsWith('trip-review-')) {
    return 'Details';
  }
  if (value.startsWith('trip-stop-') ||
      value.startsWith('trip-activity-') ||
      value.startsWith('trip-day-') ||
      value.startsWith('trip-preview-day-') ||
      value.startsWith('trip-catalog-activity-')) {
    return 'Itinerary';
  }
  return null;
}

Future<void> showPreviewSectionForKey(WidgetTester tester, Key key) async {
  final section = previewSectionForKey(key);
  if (section == null) return;
  await showPreviewSection(tester, section);
}

/// Expands an itinerary day when its body is collapsed.
Future<void> expandPreviewDay(WidgetTester tester, int dayNumber) async {
  await showPreviewSection(tester, 'Itinerary');
  final food = find.byKey(Key('trip-preview-day-$dayNumber-food'));
  if (food.evaluate().isNotEmpty) return;
  final toggle = find.byKey(Key('trip-preview-day-toggle-$dayNumber'));
  expect(toggle, findsOneWidget);
  await tester.ensureVisible(toggle);
  await tester.pumpAndSettle();
  await tester.tap(toggle);
  await tester.pumpAndSettle();
}

/// Opens the experience three-dot menu for [slug], then taps [actionKey].
Future<void> tapStopMenuAction(
  WidgetTester tester,
  String slug,
  Key actionKey,
) async {
  await showPreviewSection(tester, 'Itinerary');
  var menu = find.byKey(Key('trip-stop-menu-$slug'));
  if (menu.evaluate().isEmpty) {
    // Collapsed later days hide stop menus until expanded.
    for (var day = 2; day <= 8; day++) {
      await expandPreviewDay(tester, day);
      menu = find.byKey(Key('trip-stop-menu-$slug'));
      if (menu.evaluate().isNotEmpty) break;
    }
  }
  expect(menu, findsOneWidget);
  await tester.ensureVisible(menu);
  await tester.tap(menu);
  await tester.pumpAndSettle();
  final action = find.byKey(actionKey);
  expect(action, findsOneWidget);
  await tester.tap(action);
  await tester.pumpAndSettle();
}
