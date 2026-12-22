import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/driver_destination.dart';
import 'package:helm_mobile/build/trip_gen/trip_mode_theme.dart';
import 'package:helm_mobile/theme/helm_theme.dart';

const _destination = DriverDestination(
  title: 'Peranakan Boutique Hotel',
  address: '89/1 Phuket Road, Phuket',
  thaiAddress: '89/1 ถนนภูเก็ต ภูเก็ต',
);

const _longDestination = DriverDestination(
  title: 'Peranakan Boutique Hotel Riverside Wing And Garden Pavilion',
  address:
      '89/1 Phuket Road, Talat Yai, Mueang Phuket District, Phuket 83000, Thailand',
  thaiAddress:
      '89/1 ถนนภูเก็ต ตำบลตลาดใหญ่ อำเภอเมืองภูเก็ต จังหวัดภูเก็ต 83000',
  landmark: 'Opposite the old post office courtyard',
);

void main() {
  Future<void> openCard(
    WidgetTester tester, {
    required ThemeData theme,
    required DriverDestination destination,
    Size size = const Size(402, 874),
  }) async {
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(MaterialApp(
      theme: HelmTheme.light(),
      home: Theme(
        data: theme,
        child: Builder(
          builder: (context) => Scaffold(
            body: TextButton(
              onPressed: () => showDriverCard(context, destination),
              child: const Text('Open driver card'),
            ),
          ),
        ),
      ),
    ));
    await tester.tap(find.text('Open driver card'));
    await tester.pumpAndSettle();
  }

  testWidgets(
      'Trip Mode driver card keeps destination title and addresses readable',
      (tester) async {
    await openCard(
      tester,
      theme: TripModeTheme.data(),
      destination: _destination,
    );

    expect(find.text('Show My Driver'), findsOneWidget);
    expect(find.text('Peranakan Boutique Hotel'), findsOneWidget);
    expect(find.text('โปรดพาไปที่นี่'), findsOneWidget);
    expect(find.text('89/1 ถนนภูเก็ต ภูเก็ต'), findsOneWidget);
    expect(find.text('English address'), findsOneWidget);
    expect(find.text('89/1 Phuket Road, Phuket'), findsOneWidget);
    expect(find.text('Copy addresses'), findsOneWidget);

    final title = tester.widget<Text>(find.text('Peranakan Boutique Hotel'));
    final thai = tester.widget<SelectableText>(
        find.widgetWithText(SelectableText, '89/1 ถนนภูเก็ต ภูเก็ต'));
    final english = tester.widget<SelectableText>(
        find.widgetWithText(SelectableText, '89/1 Phuket Road, Phuket'));
    expect(title.style?.color, TripModeTheme.ivory);
    expect(thai.style?.color, TripModeTheme.ivory);
    expect(english.style?.color, TripModeTheme.ivory);

    final scaffold = tester.widget<Scaffold>(find.byType(Scaffold).last);
    expect(
      Theme.of(tester.element(find.byWidget(scaffold))).scaffoldBackgroundColor,
      TripModeTheme.midnight,
    );
  });

  testWidgets('Copy addresses still copies the existing driver card payload',
      (tester) async {
    final copied = <String>[];
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      SystemChannels.platform,
      (call) async {
        if (call.method == 'Clipboard.setData') {
          copied.add((call.arguments as Map)['text'] as String);
        }
        return null;
      },
    );
    addTearDown(() {
      tester.binding.defaultBinaryMessenger
          .setMockMethodCallHandler(SystemChannels.platform, null);
    });

    await openCard(
      tester,
      theme: TripModeTheme.data(),
      destination: _destination,
    );
    await tester.tap(find.text('Copy addresses'));
    await tester.pump();
    expect(
      copied.single,
      'Peranakan Boutique Hotel\n89/1 ถนนภูเก็ต ภูเก็ต\n89/1 Phuket Road, Phuket',
    );
  });

  testWidgets('Trips driver card keeps the surrounding app theme',
      (tester) async {
    await openCard(
      tester,
      theme: HelmTheme.light(),
      destination: _destination,
    );

    final title = tester.widget<Text>(find.text('Peranakan Boutique Hotel'));
    expect(title.style?.color, isNot(TripModeTheme.ivory));
    expect(find.text('89/1 Phuket Road, Phuket'), findsOneWidget);
    expect(find.text('Copy addresses'), findsOneWidget);
    final scaffoldContext = tester.element(find.byType(Scaffold).last);
    expect(
      Theme.of(scaffoldContext).scaffoldBackgroundColor,
      HelmTheme.light().scaffoldBackgroundColor,
    );
  });

  testWidgets('long driver addresses wrap on compact mobile widths',
      (tester) async {
    for (final size in const [Size(402, 874), Size(320, 568)]) {
      await openCard(
        tester,
        theme: TripModeTheme.data(),
        destination: _longDestination,
        size: size,
      );
      expect(tester.takeException(), isNull);
      expect(find.text(_longDestination.title), findsOneWidget);
      await tester.dragUntilVisible(
        find.text(_longDestination.address!),
        find.byType(ListView),
        const Offset(0, -80),
      );
      expect(find.text(_longDestination.thaiAddress!), findsOneWidget);
      expect(find.text(_longDestination.address!), findsOneWidget);
      await tester.dragUntilVisible(
        find.text('Copy addresses'),
        find.byType(ListView),
        const Offset(0, -80),
      );
      expect(find.text(_longDestination.landmark!), findsOneWidget);
      expect(find.text('Copy addresses'), findsOneWidget);
      await tester.pageBack();
      await tester.pumpAndSettle();
    }
  });
}
