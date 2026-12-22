import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/build/trip_gen/breathtaking_screen.dart';
import 'package:helm_mobile/build/trip_gen/breathtaking_services.dart';
import 'package:helm_mobile/build/trip_gen/breathtaking_trip.dart';
import 'package:helm_mobile/build/trip_gen/trip_mode_ask_helm.dart';
import 'package:helm_mobile/build/trip_gen/trip_mode_theme.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _quote = TripDraftQuote(
  id: 'quote',
  draftId: 'draft',
  currency: 'EGP',
  source: 'mock',
  rateVersion: 'test',
  travelerCount: 2,
  nights: 9,
  flightTotalEgp: 0,
  lodgingTotalEgp: 0,
  activitiesTotalEgp: 0,
  transferTotalEgp: 0,
  totalEgp: 110000,
  createdAt: '',
  expiresAt: '',
);

DemoTripBooking _booking() => DemoTripBooking(
      id: 'test-booking',
      draftId: 'draft',
      title: 'Bangkok–Krabi–Phuket',
      status: 'confirmed',
      bookingKind: 'thailand_combo',
      paymentStatus: 'paid_in_full',
      mockPayment: true,
      quote: _quote,
      createdAt: '',
      constraints: {
        'expansionDemo': true,
        'itinerary': {
          'answers': {'adults': 2},
          'tripMode': {
            'days': [
              {
                'date': '2027-03-17',
                'city': 'bangkok',
                'stops': [
                  {
                    'label': 'Golden Mount',
                    'role': 'experience',
                    'startLocal': '10:00',
                    'endLocal': '11:00'
                  },
                ]
              },
            ]
          },
        },
      },
      services: const [],
    );

void main() {
  Future<void> pumpTrip(
    WidgetTester tester, {
    required MockClient network,
    Size size = const Size(402, 874),
    EdgeInsets viewInsets = EdgeInsets.zero,
  }) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1;
    tester.view.viewInsets = FakeViewPadding(
      bottom: viewInsets.bottom,
    );
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetViewInsets);
    final trip = BreathtakingTrip.fromBooking(_booking())!;
    await tester.pumpWidget(MaterialApp(
      home: BreathtakingScreen(
        trip: trip,
        account: 'traveler',
        services: BreathtakingServices(
          HelmApiClient(baseUrl: 'https://example.test', httpClient: network),
          'mock',
          client: network,
        ),
        now: () => DateTime.utc(2027, 3, 17, 2),
      ),
    ));
    await tester.pumpAndSettle();
  }

  MockClient chatClient({
    List<Map<String, String>> choices = const [
      {'name': 'Curated café', 'area': 'asok-nana'},
      {'name': 'Riverside coffee room', 'area': 'charoen-krung'},
    ],
    String note = 'Check opening hours and travel time before leaving.',
    Completer<void>? hold,
    bool fail = false,
  }) {
    return MockClient((request) async {
      if (request.url.path.contains('/weather/')) {
        return http.Response(
          jsonEncode({'status': 'forecast', 'low': 24, 'high': 30, 'rain': 40}),
          200,
        );
      }
      if (request.url.path.endsWith('/chat')) {
        if (hold != null) await hold.future;
        if (fail) throw StateError('offline');
        return http.Response(
          jsonEncode({
            'source': 'ollama',
            'choices': choices,
            'note': note,
          }),
          201,
        );
      }
      return http.Response('{}', 404);
    });
  }

  Future<void> openAsk(WidgetTester tester) async {
    await tester.tap(find.byTooltip('Ask HELM'));
    await tester.pumpAndSettle();
  }

  testWidgets('empty Ask HELM keeps compact prompts and readable heading',
      (tester) async {
    await pumpTrip(tester, network: chatClient());
    await openAsk(tester);

    final heading = tester.widget<Text>(find.text('Ask HELM in Bangkok'));
    expect(heading.style?.color, TripModeTheme.ivory);
    expect(find.text('Coffee nearby'), findsOneWidget);
    expect(find.text('Dinner nearby'), findsOneWidget);
    expect(find.text(TripModeAskHelm.emptyLabel), findsOneWidget);
    expect(find.text('Ask about this city'), findsOneWidget);
    expect(find.text('Send'), findsOneWidget);
    expect(find.text('Ollama · HELM catalog'), findsNothing);
  });

  testWidgets('suggested prompt and typed question keep structured HELM rows',
      (tester) async {
    await pumpTrip(tester, network: chatClient());
    await openAsk(tester);
    await tester.tap(find.text('Coffee nearby'));
    await tester.pumpAndSettle();

    expect(find.text('Coffee nearby'), findsWidgets);
    expect(find.text('Curated café'), findsOneWidget);
    expect(find.text('asok nana'), findsOneWidget);
    expect(find.text('Riverside coffee room'), findsOneWidget);
    expect(find.text('charoen krung'), findsOneWidget);
    expect(
      find.text('Check opening hours and travel time before leaving.'),
      findsOneWidget,
    );
    expect(find.text('HELM'), findsWidgets);
    expect(find.text('Ollama · HELM catalog'), findsNothing);

    await tester.enterText(
        find.byType(TextField), 'A quiet dinner after the temple');
    await tester.tap(find.text('Send'));
    await tester.pumpAndSettle();
    expect(find.text('A quiet dinner after the temple'), findsOneWidget);
  });

  testWidgets('loading, connection error and retry stay usable',
      (tester) async {
    final hold = Completer<void>();
    var failNext = true;
    final network = MockClient((request) async {
      if (request.url.path.contains('/weather/')) {
        return http.Response(
          jsonEncode({'status': 'forecast', 'low': 24, 'high': 30, 'rain': 40}),
          200,
        );
      }
      if (request.url.path.endsWith('/chat')) {
        await hold.future;
        if (failNext) {
          failNext = false;
          throw StateError('offline');
        }
        return http.Response(
          jsonEncode({
            'source': 'catalog',
            'choices': [
              {'name': 'Curated café', 'area': 'asok-nana'}
            ],
            'note': 'Check hours.',
          }),
          201,
        );
      }
      return http.Response('{}', 404);
    });

    await pumpTrip(tester, network: network);
    await openAsk(tester);
    await tester.tap(find.text('Coffee nearby'));
    await tester.pump();
    expect(find.byType(LinearProgressIndicator), findsOneWidget);

    hold.complete();
    await tester.pumpAndSettle();
    expect(
      find.text('Chat is unavailable. Check your connection and try again.'),
      findsOneWidget,
    );

    await tester.enterText(find.byType(TextField), 'Coffee nearby');
    await tester.tap(find.text('Send'));
    await tester.pumpAndSettle();
    expect(find.text('Curated café'), findsOneWidget);
    expect(find.text('Check hours.'), findsOneWidget);
  });

  testWidgets('long questions, long responses and later turns stay scrollable',
      (tester) async {
    const longQuestion =
        'Could you suggest a quiet café near the river that still leaves time before the evening temple visit?';
    const longPlace =
        'The Long Room Coffee House Beside The Old River Warehouse And Garden Court';
    await pumpTrip(
      tester,
      size: const Size(320, 568),
      network: chatClient(
        choices: [
          {'name': longPlace, 'area': 'charoen-krung'},
          {
            'name': 'Second courtyard coffee room with a long published name',
            'area': 'asok-nana'
          },
        ],
        note:
            'Check opening hours and travel time before leaving, and keep the prepaid pickup unchanged.',
      ),
    );
    await openAsk(tester);
    await tester.enterText(find.byType(TextField), longQuestion);
    await tester.tap(find.text('Send'));
    await tester.pumpAndSettle();
    expect(find.text(longQuestion, skipOffstage: false), findsOneWidget);
    expect(find.text(longPlace, skipOffstage: false), findsOneWidget);

    await tester.enterText(find.byType(TextField), 'Dinner nearby');
    await tester.tap(find.text('Send'));
    await tester.pumpAndSettle();
    expect(find.text('Dinner nearby', skipOffstage: false), findsWidgets);
    expect(
      find.text(
        'Check opening hours and travel time before leaving, and keep the prepaid pickup unchanged.',
        skipOffstage: false,
      ),
      findsWidgets,
    );
    expect(tester.takeException(), isNull);
  });

  testWidgets(
      'composer stays visible above the keyboard and back restores Today',
      (tester) async {
    await pumpTrip(
      tester,
      network: chatClient(),
      viewInsets: const EdgeInsets.only(bottom: 280),
    );
    await openAsk(tester);
    expect(find.text('Send'), findsOneWidget);
    expect(tester.getBottomLeft(find.text('Send')).dy, lessThan(874 - 280));

    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();
    expect(find.text('Bangkok'), findsOneWidget);
    expect(find.text('Golden Mount'), findsWidgets);
    expect(find.byTooltip('Ask HELM'), findsOneWidget);
  });
}
