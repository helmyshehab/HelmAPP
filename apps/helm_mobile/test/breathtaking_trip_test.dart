import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/arrival_moments.dart';
import 'package:helm_mobile/build/trip_gen/breathtaking_screen.dart';
import 'package:helm_mobile/build/trip_gen/breathtaking_services.dart';
import 'package:helm_mobile/build/trip_gen/breathtaking_trip.dart';
import 'package:helm_mobile/build/trip_gen/trip_mode_access.dart';
import 'package:helm_mobile/build/trip_gen/trip_wayfinding.dart';
import 'package:helm_mobile/tabs/trips_tab.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

Future<void> _scrollAndTap(WidgetTester tester, Finder target) async {
  final scrollable = find.descendant(
    of: find.byType(RefreshIndicator),
    matching: find.byType(Scrollable),
  );
  await tester.dragUntilVisible(target, scrollable, const Offset(0, -280));
  await tester.pumpAndSettle();
  await tester.tap(target);
  await tester.pumpAndSettle();
}

const quote = TripDraftQuote(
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
    expiresAt: '');

const cityDays = [
  {
    'date': '2027-03-17',
    'city': 'bangkok',
    'stops': [
      {
        'label': 'Golden Mount',
        'role': 'experience',
        'startLocal': '10:00',
        'endLocal': '11:00',
        'gateAdmissionMinor': 20000
      },
      {
        'label': 'Lunch near the hotel',
        'role': 'meal',
        'startLocal': '13:00',
        'endLocal': '14:00'
      },
      {
        'label': 'Rajadamnern Muay Thai',
        'role': 'experience',
        'prepaid': true,
        'startLocal': '18:00',
        'endLocal': '21:30'
      },
    ]
  },
  {
    'date': '2027-03-20',
    'city': 'krabi',
    'stops': [
      {
        'label': 'Emerald Pool tour',
        'role': 'experience',
        'prepaid': true,
        'startLocal': '08:00',
        'endLocal': '15:00'
      },
    ]
  },
  {
    'date': '2027-03-23',
    'city': 'phuket',
    'stops': [
      {
        'label': 'Hong Island tour',
        'role': 'experience',
        'prepaid': true,
        'startLocal': '09:00',
        'endLocal': '17:00'
      },
    ]
  },
];

DemoTripBooking booking(
        {String status = 'confirmed',
        String payment = 'paid_in_full',
        bool? tripModeAvailable,
        List<DemoBookingService>? services,
        List<Map<String, dynamic>> days = cityDays}) =>
    DemoTripBooking(
      id: 'test-booking',
      draftId: 'draft',
      title: 'Bangkok–Krabi–Phuket',
      status: status,
      bookingKind: 'thailand_combo',
      paymentStatus: payment,
      tripModeAvailable: tripModeAvailable,
      mockPayment: true,
      quote: quote,
      createdAt: '',
      constraints: {
        'expansionDemo': true,
        'itinerary': {
          'answers': {'adults': 2},
          'tripMode': {'days': days}
        },
      },
      services: services ??
          const [
            DemoBookingService(
                id: 'activity',
                kind: 'activity',
                activitySlug: null,
                status: 'confirmed',
                details: {},
                attentionNote: null,
                confirmedAt: null,
                document: DemoBookingServiceDocument(
                    available: true,
                    fileName: 'Mock voucher.pdf',
                    contentType: 'application/pdf'))
          ],
    );

void main() {
  testWidgets(
      'Thailand postcard previews only chosen photos and shares only an image on demand',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.physicalSize = const Size(1000, 1600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    const channel = MethodChannel('helm/breathtaking');
    final shares = <Uint8List>[];
    final pixel = base64Decode(
      'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEUlEQVR4nGPwbp//H4QZYAwAU2oJwfcX/uUAAAAASUVORK5CYII=',
    );
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(channel,
        (call) async {
      if (call.method == 'loadArrivalPhoto') return pixel;
      if (call.method == 'shareTripPostcard') {
        shares.add(call.arguments as Uint8List);
      }
      return null;
    });
    final confirmed = booking();
    await ArrivalMoments('traveler', confirmed.id, channel).save(const [
      ArrivalMoment(
          id: 'bkk-one',
          city: 'bangkok',
          date: '2027-03-17',
          place: 'Golden Mount',
          photoKey: 'bangkok-first'),
      ArrivalMoment(
          id: 'bkk-two',
          city: 'bangkok',
          date: '2027-03-17',
          place: 'Bangkok café',
          photoKey: 'bangkok-second'),
      ArrivalMoment(
          id: 'krabi',
          city: 'krabi',
          date: '2027-03-20',
          place: 'Krabi Seabass private pickup point',
          photoKey: 'krabi-photo'),
      ArrivalMoment(
          id: 'phuket',
          city: 'phuket',
          date: '2027-03-23',
          place: 'Hong Island',
          photoKey: 'phuket-photo'),
    ]);
    final network = MockClient((_) async =>
        http.Response('{"status":"outside_forecast_window"}', 200));
    final api =
        HelmApiClient(baseUrl: 'https://example.test', httpClient: network);
    final services =
        _RefreshableTripServices(api, network, channel, () => confirmed);
    await tester.pumpWidget(MaterialApp(
        home: BreathtakingScreen(
      trip: BreathtakingTrip.fromBooking(confirmed)!,
      account: 'traveler',
      services: services,
      now: () => DateTime.utc(2027, 3, 17, 2),
    )));
    await tester.pumpAndSettle();
    await _scrollAndTap(tester, find.text('Your living journey'));
    await tester.scrollUntilVisible(find.text('Create a Trip Postcard'), 300);
    await tester.tap(find.text('Create a Trip Postcard'));
    await tester.pumpAndSettle();
    final previewButton = find.widgetWithText(FilledButton, 'Preview postcard');
    expect(tester.widget<FilledButton>(previewButton).onPressed, isNull);

    Future<void> select(String id) async {
      final tile = find.byKey(ValueKey('postcard-photo-$id'));
      await tester.ensureVisible(tile);
      await tester.tap(tile);
      await tester.pumpAndSettle();
    }

    Future<void> waitForImage(bool Function() ready) async {
      for (var frame = 0; frame < 60 && !ready(); frame++) {
        await tester.runAsync(
            () => Future<void>.delayed(const Duration(milliseconds: 20)));
        await tester.pump(const Duration(milliseconds: 20));
      }
      expect(ready(), isTrue);
    }

    Future<void> preview() async {
      await tester.ensureVisible(previewButton);
      await tester.tap(previewButton);
      await waitForImage(() =>
          find.byKey(const Key('postcard-preview')).evaluate().isNotEmpty);
      await tester.pumpAndSettle();
    }

    await select('bkk-one');
    await select('bkk-two');
    expect(
        tester
            .widget<ListTile>(
                find.byKey(const ValueKey('postcard-photo-bkk-one')))
            .selected,
        isFalse);
    expect(
        tester
            .widget<ListTile>(
                find.byKey(const ValueKey('postcard-photo-bkk-two')))
            .selected,
        isTrue);
    await select('krabi');
    await preview();
    final previewScreen = find.byKey(const Key('postcard-preview'));
    expect(find.descendant(of: previewScreen, matching: find.byType(RawImage)),
        findsNWidgets(2));
    expect(find.text('Phuket'), findsNothing);
    expect(find.textContaining('private pickup point'), findsNothing);
    expect(find.text('test-booking'), findsNothing);
    expect(shares, isEmpty);
    await tester.tap(find.text('Keep private'));
    await tester.pumpAndSettle();
    expect(find.text('Your living journey'), findsWidgets);
    expect(find.text('Private · saved on this device'), findsOneWidget);
    expect(shares, isEmpty);

    await tester.scrollUntilVisible(find.text('Create a Trip Postcard'), 300);
    await tester.tap(find.text('Create a Trip Postcard'));
    await tester.pumpAndSettle();
    await select('bkk-two');
    await select('krabi');
    await select('phuket');
    await preview();
    expect(find.descendant(of: previewScreen, matching: find.byType(RawImage)),
        findsNWidgets(3));
    for (final city in ['Bangkok', 'Krabi', 'Phuket']) {
      expect(find.descendant(of: previewScreen, matching: find.text(city)),
          findsOneWidget);
    }
    final share = find.text('Share postcard');
    await tester.scrollUntilVisible(share, 250,
        scrollable: find.descendant(
            of: previewScreen, matching: find.byType(Scrollable)));
    await tester.tap(share);
    await waitForImage(() => shares.isNotEmpty);
    await tester.pumpAndSettle();
    final png = shares.single;
    expect(png.take(8), [137, 80, 78, 71, 13, 10, 26, 10]);
    expect(
        ByteData.sublistView(png).getUint32(16), inInclusiveRange(1200, 1201));
    final data = latin1.decode(png);
    expect(data, isNot(contains('private pickup point')));
    expect(data, isNot(contains('test-booking')));
  });

  testWidgets(
      'VIP trip moves from Krabi to Phuket with an offline bilingual driver card and Night Edit',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.physicalSize = const Size(1100, 1800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    const channel = MethodChannel('helm/breathtaking');
    final platformCalls = <MethodCall>[];
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(channel,
        (call) async {
      platformCalls.add(call);
      return call.method == 'hasVoucher' ? true : null;
    });
    DemoBookingService service(
            String id, String kind, Map<String, dynamic> details,
            {bool voucher = false}) =>
        DemoBookingService(
            id: id,
            kind: kind,
            status: 'confirmed',
            details: details,
            activitySlug: null,
            attentionNote: null,
            confirmedAt: null,
            document: DemoBookingServiceDocument(
                available: voucher,
                fileName: voucher ? 'Ferry.pdf' : null,
                contentType: voucher ? 'application/pdf' : null));
    final confirmed = booking(days: [
      ...cityDays.take(2),
      {'date': '2027-03-22', 'city': 'phuket', 'stops': []},
      cityDays.last,
    ], services: [
      service('old', 'stay', {
        'property': 'Krabi Seabass Hotel',
        'checkOutAt': '2027-03-22T09:00:00+07:00',
        'address': '273 Utarakit Road, Krabi',
        'localAddress': '273 ถนนอุตรกิจ กระบี่'
      }),
      service(
          'ferry',
          'transfers',
          {
            'pickup': 'Krabi Seabass side entrance',
            'pickupAt': '2027-03-22T10:15:00+07:00',
            'pickupAddress': '273 Utarakit Road, Krabi',
            'pickupLocalAddress': '273 ถนนอุตรกิจ กระบี่',
            'dropoff': 'Peranakan Boutique Hotel'
          },
          voucher: true),
      service('new', 'stay', {
        'property': 'Peranakan Boutique Hotel',
        'checkInAt': '2027-03-22T14:00:00+07:00',
        'checkOutAt': '2027-03-25T11:00:00+07:00',
        'address': '89/1 Phuket Road, Phuket',
        'localAddress': '89/1 ถนนภูเก็ต ภูเก็ต'
      }),
    ]);
    final network = MockClient((request) async {
      if (request.url.path.endsWith('/night-edit/2027-03-22')) {
        return http.Response(
            jsonEncode({
              'hotel': 'Peranakan Boutique Hotel',
              'choices': [
                {
                  'name': 'Mock Old Town Supper',
                  'kind': 'dinner',
                  'address': '1 Mock Old Town Lane',
                  'walkMinutes': 5,
                  'startLocal': '18:35',
                  'returnLocal': '19:40',
                  'lowMinor': 64000,
                  'highMinor': 110000
                },
                {
                  'name': 'Mock Rooftop',
                  'kind': 'nightlife',
                  'address': '2 Mock Old Town Lane',
                  'walkMinutes': 5,
                  'startLocal': '19:50',
                  'returnLocal': '20:40',
                  'lowMinor': 90000,
                  'highMinor': 150000
                },
              ]
            }),
            200);
      }
      return http.Response('{"status":"outside_forecast_window"}', 200);
    });
    final api =
        HelmApiClient(baseUrl: 'https://example.test', httpClient: network);
    final services =
        _RefreshableTripServices(api, network, channel, () => confirmed);
    final trip = BreathtakingTrip.fromBooking(confirmed)!;
    await tester.pumpWidget(MaterialApp(
        home: BreathtakingScreen(
            trip: trip,
            services: services,
            account: 'traveler',
            now: () => DateTime.utc(2027, 3, 22))));
    await tester.pumpAndSettle();
    expect(find.text('Departure Mode'), findsOneWidget);
    expect(find.text('Check out by 09:00'), findsOneWidget);
    expect(find.text('Pickup · 10:15'), findsOneWidget);
    expect(find.text('Next hotel · Peranakan Boutique Hotel'), findsOneWidget);
    await tester.tap(find.byTooltip('Open departure voucher'));
    await tester.pumpAndSettle();
    expect(platformCalls.any((call) => call.method == 'openVoucher'), isTrue);
    await tester.tap(find.text('Show My Driver'));
    await tester.pumpAndSettle();
    expect(find.text('273 ถนนอุตรกิจ กระบี่'), findsOneWidget);
    expect(find.text('273 Utarakit Road, Krabi'), findsOneWidget);
    tester.state<NavigatorState>(find.byType(Navigator)).pop();
    await tester.pumpAndSettle();
    await tester.tap(find.text('The Night Edit'));
    await tester.pumpAndSettle();
    expect(find.text('Mock Old Town Supper'), findsOneWidget);
    expect(find.text('THB 640–1100 estimated for the group'), findsOneWidget);
    expect(find.text('Back to hotel around 20:40 · Thailand time'),
        findsOneWidget);
    await tester.tap(find.text('Show return hotel address'));
    await tester.pumpAndSettle();
    expect(find.text('89/1 ถนนภูเก็ต ภูเก็ต'), findsOneWidget);
    tester.state<NavigatorState>(find.byType(Navigator)).pop();
    await tester.pumpAndSettle();
    tester.state<NavigatorState>(find.byType(Navigator)).pop();
    await tester.pumpAndSettle();
    await _scrollAndTap(tester, find.text('Open trip card'));
    await tester.tap(find.text('Save trip card offline'));
    await tester.pumpAndSettle();
    expect(
        (await OfflineTripCard.load('traveler'))
            .single
            .driverDestinations
            .length,
        3);
    await tester.pumpWidget(const SizedBox.shrink());

    final blockedNetwork = Completer<http.Response>();
    final offlineApi = HelmApiClient(
        baseUrl: 'https://example.test',
        httpClient: MockClient((_) => blockedNetwork.future));
    final auth = FakeTravelerAuth(
        initial:
            const TravelerSession(userId: 'traveler', accessToken: 'offline'));
    await tester.pumpWidget(MaterialApp(
        home: Scaffold(body: TripsTab(auth: auth, apiClient: offlineApi))));
    await tester.pump();
    await tester.tap(find.text('Offline trip card'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 350));
    await tester.ensureVisible(find.text('Show My Driver'));
    await tester.tap(find.text('Show My Driver'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 250));
    final driverPick =
        find.widgetWithText(ListTile, 'Peranakan Boutique Hotel');
    await tester.ensureVisible(driverPick);
    await tester.tap(driverPick.hitTestable());
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 750));
    expect(find.text('โปรดพาไปที่นี่'), findsOneWidget);
    expect(find.text('89/1 Phuket Road, Phuket'), findsOneWidget);
    expect(find.text('89/1 ถนนภูเก็ต ภูเก็ต'), findsOneWidget);
    expect(blockedNetwork.isCompleted, isFalse);
    blockedNetwork.complete(http.Response('{}', 503));
    await tester.pumpAndSettle();
    await tester.pumpWidget(const SizedBox.shrink());
    auth.dispose();
  });

  testWidgets(
      'rain in Krabi previews cost and leave-by before applying around the paid pickup',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.physicalSize = const Size(1000, 1800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    const channel = MethodChannel('helm/breathtaking');
    final current = booking(days: [
      cityDays.first,
      {
        'date': '2027-03-20',
        'city': 'krabi',
        'stops': [
          {
            'label': 'Riverside walk',
            'role': 'experience',
            'startLocal': '09:00',
            'endLocal': '09:30'
          },
          {
            'label': 'Emerald Pool tour',
            'role': 'experience',
            'prepaid': true,
            'startLocal': '10:00',
            'endLocal': '15:00'
          },
        ]
      },
      cityDays.last,
    ], services: [
      const DemoBookingService(
          id: 'paid-pickup',
          kind: 'activity',
          activitySlug: null,
          status: 'confirmed',
          details: {
            'activityName': 'Emerald Pool tour',
            'time': '2027-03-20T10:00:00+07:00',
            'meetingPoint': 'Krabi Seabass Hotel lobby'
          },
          attentionNote: null,
          confirmedAt: null,
          document: DemoBookingServiceDocument(
              available: false, fileName: null, contentType: null)),
    ]);
    final now = DateTime.utc(2027, 3, 20, 1, 50);
    final requests = <String>[];
    final network = MockClient((request) async {
      if (request.url.path.contains('/weather/')) {
        return http.Response(
            jsonEncode(
                {'status': 'forecast', 'low': 24, 'high': 29, 'rain': 85}),
            200);
      }
      final body = jsonDecode(request.body) as Map;
      expect(request.url.path, endsWith('/day-detour'));
      expect(body['date'], '2027-03-20');
      final mode = body['mode'] as String;
      requests.add(mode);
      if (mode == 'detour') {
        return http.Response(
            jsonEncode({
              'status': 'no_fit',
              'reason': 'There is no room without moving an existing stop.',
            }),
            201);
      }
      return http.Response(
          jsonEncode({
            'status': 'ready',
            'proposal': {
              'venueId': 'mock-krabi-cafe',
              'name': 'Mock indoor Krabi café',
              'fixedId': 'paid-pickup',
              'fixedLabel': 'Emerald Pool tour',
              'fixedAt': '2027-03-20T03:00:00.000Z',
              'anchorName': 'Krabi Seabass Hotel lobby',
              'walkMinutes': 7,
              'bufferMinutes': 15,
              'startLocal': '09:02',
              'endLocal': '09:27',
              'leaveBy': '09:38',
              'removed': ['Riverside walk'],
              'lowMinor': 18000,
              'highMinor': 26000,
            }
          }),
          201);
    });
    final api =
        HelmApiClient(baseUrl: 'https://example.test', httpClient: network);
    final services =
        _RefreshableTripServices(api, network, channel, () => current);
    final trip = BreathtakingTrip.fromBooking(current)!;
    Widget app() => MaterialApp(
        home: BreathtakingScreen(
            trip: trip,
            services: services,
            account: 'traveler',
            now: () => now));
    await tester.pumpWidget(app());
    await tester.pumpAndSettle();
    expect(find.text('Krabi'), findsOneWidget);
    expect(find.textContaining('85% chance of rain'), findsOneWidget);
    await tester.tap(find.text('One Good Detour'));
    await tester.pumpAndSettle();
    expect(find.text('There is no room without moving an existing stop.'),
        findsOneWidget);
    expect(find.text('Riverside walk'), findsWidgets);
    await tester.tap(find.text('Save My Day'));
    await tester.pumpAndSettle();
    expect(find.text('Before · THB 750–1550'), findsOneWidget);
    expect(find.text('With this change · THB 830–1610'), findsOneWidget);
    expect(find.text('Leave by 09:38 (Thailand time)'), findsOneWidget);
    await tester.tap(find.text('Keep my plan'));
    await tester.pumpAndSettle();
    expect(find.text('Riverside walk'), findsWidgets);
    await tester.tap(find.text('Save My Day'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Use this plan'));
    await tester.pumpAndSettle();
    expect(requests, ['detour', 'rescue', 'rescue']);
    expect(find.text('Riverside walk'), findsNothing);
    expect(find.text('THB 830–1610 for 2'), findsOneWidget);
    expect(find.text('Leave by 09:38'), findsOneWidget);
    expect(find.text('Prepaid · fixed time'), findsWidgets);
    expect(find.text('10:00'), findsWidgets);
    expect(
        current.services.single.details['time'], '2027-03-20T10:00:00+07:00');
    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pumpWidget(app());
    await tester.pumpAndSettle();
    expect(find.text('Leave by 09:38'), findsOneWidget);
  });

  test('Trip Mode requests use the renewed token and stop after sign-out',
      () async {
    String? token = 'renewed';
    final requests = <http.Request>[];
    final client = MockClient((request) async {
      requests.add(request);
      return http.Response('{}', 200);
    });
    final services = BreathtakingServices(
        HelmApiClient(baseUrl: 'https://example.test'), 'original',
        client: client, currentToken: () => token);
    await services.weather('booking', '2027-03-22');
    expect(requests.single.headers['authorization'], 'Bearer renewed');
    token = null;
    await expectLater(
        services.weather('booking', '2027-03-22'), throwsStateError);
    expect(requests.length, 1);
  });

  testWidgets(
      'pickup update replaces booked reminders and the saved card, with help and a separate test alert',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.physicalSize = const Size(1000, 1800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final calls = <MethodCall>[];
    var allowScheduling = true;
    const channel = MethodChannel('helm/breathtaking');
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(channel,
        (call) async {
      calls.add(call);
      if (call.method == 'hasVoucher') return true;
      if (call.method == 'scheduleAlerts') return allowScheduling;
      return null;
    });
    DemoTripBooking ferry(
            {required bool changed, bool driverChanged = false}) =>
        booking(days: [
          ...cityDays.take(2),
          {'date': '2027-03-22', 'city': 'phuket', 'stops': []},
          cityDays.last,
        ], services: [
          DemoBookingService(
              id: 'ferry',
              kind: 'transfers',
              activitySlug: null,
              status: 'confirmed',
              confirmedAt: null,
              attentionNote: null,
              document: const DemoBookingServiceDocument(
                  available: true,
                  fileName: 'Ferry voucher.pdf',
                  contentType: 'application/pdf'),
              details: {
                'pickup': changed
                    ? 'Krabi Seabass side entrance'
                    : 'Krabi Seabass lobby',
                'pickupAddress': '273 Utarakit Road, Krabi',
                'dropoff': 'Peranakan Boutique Hotel',
                'providerContact': '+66 75 637 152',
                'driverName': driverChanged ? 'Mock Driver B' : 'Mock Driver A',
                'driverPhone':
                    driverChanged ? '+1 202-555-0102' : '+1 202-555-0101',
                'vehicleDetails':
                    driverChanged ? 'Silver Toyota van' : 'White Toyota van',
                'licensePlate': driverChanged ? 'TEST-B' : 'TEST-A',
                'pickupAt': changed
                    ? '2027-03-22T10:15:00+07:00'
                    : '2027-03-22T09:00:00+07:00',
              }),
        ]);
    final network = MockClient((request) async {
      expect(request.method,
          'GET'); // Opening Contact HELM must never send the prefilled message.
      return request.url.path.contains('/weather/')
          ? http.Response('{"status":"outside_forecast_window"}', 200)
          : http.Response('{}', 404);
    });
    final api =
        HelmApiClient(baseUrl: 'https://example.test', httpClient: network);
    var current = ferry(changed: false);
    final services =
        _RefreshableTripServices(api, network, channel, () => current);
    final start = DateTime.utc(2027, 3, 22, 0, 30);
    final initial = BreathtakingTrip.fromBooking(current)!;
    await OfflineTripCard.fromTrip(initial).save('traveler');
    final launched = <Uri>[];
    await tester.pumpWidget(MaterialApp(
        home: BreathtakingScreen(
            trip: initial,
            account: 'traveler',
            now: () => start,
            services: services,
            launchDirections: (url) async {
              launched.add(url);
              return true;
            })));
    await tester.pumpAndSettle();
    expect(
        find.descendant(
            of: find.byKey(const Key('trip-mode-next-moment')),
            matching: find.text('09:00')),
        findsOneWidget);
    await tester.tap(find.text('Take me there'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('I need help with my next stop'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Show voucher'));
    await tester.pumpAndSettle();
    expect(calls.any((call) => call.method == 'openVoucher'), isTrue);
    await tester.tap(find.text('Call operator'));
    await tester.pumpAndSettle();
    expect(launched.single.toString(), 'tel:+6675637152');
    await tester.tap(find.text('Call driver'));
    await tester.pumpAndSettle();
    expect(launched.last.toString(), 'tel:+12025550101');
    await tester.tap(find.text('Contact HELM'));
    await tester.pumpAndSettle();
    expect(
        find.textContaining(
            'I need help with Transfer to Peranakan Boutique Hotel'),
        findsOneWidget);
    final navigator = tester.state<NavigatorState>(find.byType(Navigator));
    navigator.pop();
    await tester.pumpAndSettle();
    navigator.pop();
    await tester.pumpAndSettle();

    final enable = find.text('Enable paid activity reminders');
    await tester.ensureVisible(enable);
    await tester.tap(enable);
    await tester.pumpAndSettle();
    final first = calls
        .where((call) => call.method == 'scheduleAlerts')
        .single
        .arguments as Map;
    final pickup = (first['alerts'] as List)
        .cast<Map>()
        .singleWhere((alert) => (alert['id'] as String).contains('|pickup|'));
    expect(pickup['at'], DateTime.utc(2027, 3, 22, 1).millisecondsSinceEpoch);

    current = ferry(changed: true);
    allowScheduling = false;
    await tester.tap(find.byTooltip('Refresh booking details'));
    await tester.pumpAndSettle();
    expect(find.text('Pickup updated'), findsOneWidget);
    expect(find.textContaining('Krabi Seabass side entrance'), findsWidgets);
    expect(
        find.descendant(
            of: find.byKey(const Key('trip-mode-next-moment')),
            matching: find.text('10:15')),
        findsOneWidget);
    final replacement = calls
        .where((call) => call.method == 'scheduleAlerts')
        .last
        .arguments as Map;
    expect(replacement['replacePrefix'], 'traveler|test-booking|');
    final latest = (replacement['alerts'] as List)
        .cast<Map>()
        .singleWhere((alert) => (alert['id'] as String).contains('|pickup|'));
    expect(latest['id'], pickup['id']);
    expect(
        latest['at'], DateTime.utc(2027, 3, 22, 2, 15).millisecondsSinceEpoch);
    final card = (await OfflineTripCard.load('traveler')).single;
    expect(card.sections.expand((section) => section.lines),
        contains('Krabi Seabass side entrance'));
    expect(card.sections.expand((section) => section.lines),
        isNot(contains('Krabi Seabass lobby')));

    allowScheduling = true;
    await tester.tap(find.byTooltip('Refresh booking details'));
    await tester.pumpAndSettle();
    final attempts =
        calls.where((call) => call.method == 'scheduleAlerts').toList();
    expect(attempts.length, 3);
    expect(attempts.last.arguments, replacement);
    await tester.tap(find.byTooltip('Refresh booking details'));
    await tester.pumpAndSettle();
    expect(calls.where((call) => call.method == 'scheduleAlerts').length, 3);

    current = ferry(changed: true, driverChanged: true);
    await tester.tap(find.byTooltip('Refresh booking details'));
    await tester.pumpAndSettle();
    expect(find.text('Driver updated'), findsOneWidget);
    expect(find.textContaining('License plate · TEST-B'), findsWidgets);
    expect(find.textContaining('Mock Driver A'), findsNothing);
    expect(
        find.descendant(
            of: find.byKey(const Key('trip-mode-next-moment')),
            matching: find.text('10:15')),
        findsOneWidget);
    expect(calls.where((call) => call.method == 'scheduleAlerts').length, 3);
    final updatedCard = (await OfflineTripCard.load('traveler')).single;
    final cardLines = updatedCard.sections.expand((section) => section.lines);
    expect(
        cardLines,
        containsAll([
          'Krabi Seabass side entrance',
          'Driver · Mock Driver B',
          'Driver phone · +1 202-555-0102',
          'Vehicle · Silver Toyota van',
          'License plate · TEST-B',
        ]));
    expect(cardLines, isNot(contains('Driver · Mock Driver A')));

    final testButton = find.text('Send test reminder');
    await tester.ensureVisible(testButton);
    await tester.tap(testButton);
    await tester.pumpAndSettle();
    final testAlert = calls
        .where((call) => call.method == 'scheduleAlerts')
        .last
        .arguments as Map;
    expect(testAlert.containsKey('replacePrefix'), isFalse);
    final alert = (testAlert['alerts'] as List).single as Map;
    expect(alert['id'], 'traveler|test|test-booking');
    expect(alert['at'],
        start.add(const Duration(minutes: 2)).millisecondsSinceEpoch);
    expect(alert['title'], 'HELM test reminder');
    expect(current.services.single.details['pickupAt'],
        '2027-03-22T10:15:00+07:00');
  });

  testWidgets(
      'next-stop directions and offline trip card work on the confirmed three-city trip',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.physicalSize = const Size(1000, 1600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    DemoBookingService service(
            String id, String kind, Map<String, dynamic> details,
            {String status = 'confirmed'}) =>
        DemoBookingService(
            id: id,
            kind: kind,
            status: status,
            details: details,
            activitySlug: null,
            attentionNote: null,
            confirmedAt: null,
            document: const DemoBookingServiceDocument(
                available: false, fileName: null, contentType: null));
    final trip = BreathtakingTrip.fromBooking(booking(days: [
      ...cityDays.take(2),
      {
        'date': '2027-03-22',
        'city': 'phuket',
        'stops': [
          {
            'label': 'Arrival and hotel check-in',
            'role': 'transfer',
            'startLocal': '15:00',
            'endLocal': '17:00'
          },
        ]
      },
      cityDays.last,
    ], services: [
      service('stay-bkk', 'stay', {
        'property': 'S Box Sukhumvit',
        'address': '4 Sukhumvit 31',
        'localAddress': 'สุขุมวิท 31',
        'checkInAt': '2027-03-16T15:00:00+07:00'
      }),
      service('stay-kbv', 'stay',
          {'property': 'Krabi Seabass Hotel', 'address': '273 Utarakit Road'}),
      service('stay-hkt', 'stay', {
        'property': 'Peranakan Boutique Hotel',
        'address': '89/1 Phuket Road'
      }),
      service('ferry', 'transfers', {
        'pickup': 'Krabi Seabass Hotel lobby',
        'pickupAddress': '273 Utarakit Road, Krabi',
        'pickupAt': '2027-03-22T02:00:00Z',
        'dropoff': 'Peranakan Boutique Hotel',
        'providerContact': 'Mock ferry desk'
      }),
      service('pending-transfer', 'transfers',
          {'pickup': 'Unconfirmed driver', 'pickupAt': '2027-03-22T01:00:00Z'},
          status: 'pending'),
      service('activity', 'activity', {
        'activityName': 'Hong Island tour',
        'time': '2027-03-23T09:00:00+07:00',
        'meetingPoint': 'Hotel lobby',
        'provider': 'Mock tour desk'
      }),
    ]))!;
    final network = MockClient((_) async =>
        http.Response('{"status":"outside_forecast_window"}', 200));
    final api =
        HelmApiClient(baseUrl: 'https://example.test', httpClient: network);
    final launched = <Uri>[];
    await tester.pumpWidget(MaterialApp(
        home: BreathtakingScreen(
      trip: trip,
      account: 'traveler',
      now: () => DateTime.utc(2027, 3, 17, 2),
      services: BreathtakingServices(api, 'mock', client: network),
      launchDirections: (url) async {
        launched.add(url);
        return true;
      },
    )));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Take me there'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Open directions'));
    await tester.pumpAndSettle();
    expect(launched.single.queryParameters['destination'],
        'Golden Mount, Bangkok, Thailand');
    tester.state<NavigatorState>(find.byType(Navigator)).pop();
    await tester.pumpAndSettle();
    for (var i = 0; i < 2; i++) {
      await tester.tap(find.text('Next day'));
      await tester.pumpAndSettle();
    }
    expect(
        find.descendant(
            of: find.byKey(const Key('trip-mode-next-moment')),
            matching: find.text('09:00')),
        findsOneWidget);
    await tester.tap(find.text('Take me there'));
    await tester.pumpAndSettle();
    expect(find.text('Meet at Krabi Seabass Hotel lobby'), findsOneWidget);
    expect(find.text('Operator · Mock ferry desk'), findsOneWidget);
    await tester.tap(find.text('Open directions'));
    await tester.pumpAndSettle();
    expect(launched.last.queryParameters['destination'],
        '273 Utarakit Road, Krabi, Thailand');
    tester.state<NavigatorState>(find.byType(Navigator)).pop();
    await tester.pumpAndSettle();
    await tester.tap(find.text('Next day'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Take me there'));
    await tester.pumpAndSettle();
    expect(find.text('Meet at Hotel lobby'), findsOneWidget);
    expect(find.text('Open directions'), findsNothing);
    tester.state<NavigatorState>(find.byType(Navigator)).pop();
    await tester.pumpAndSettle();
    await _scrollAndTap(tester, find.text('Open trip card'));
    await tester.tap(find.text('Save trip card offline'));
    await tester.pumpAndSettle();
    expect((await OfflineTripCard.load('traveler')).single.id, trip.booking.id);
    expect(await OfflineTripCard.load('another-account'), isEmpty);
    await tester.pumpWidget(const SizedBox.shrink());

    final pending = Completer<http.Response>();
    final offlineApi = HelmApiClient(
        baseUrl: 'https://example.test',
        httpClient: MockClient((_) => pending.future));
    final auth = FakeTravelerAuth(
        initial:
            const TravelerSession(userId: 'traveler', accessToken: 'offline'));
    await tester.pumpWidget(MaterialApp(
        home: Scaffold(body: TripsTab(auth: auth, apiClient: offlineApi))));
    await tester.pump();
    expect(find.text('Offline trip card'), findsOneWidget);
    await tester.tap(find.text('Offline trip card'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 350));
    expect(pending.isCompleted, isFalse);
    expect(find.text('สุขุมวิท 31'), findsOneWidget);
    expect(find.text('Operator · Mock ferry desk'), findsOneWidget);
    expect(find.textContaining('Unconfirmed driver'), findsNothing);
    pending.complete(http.Response('{}', 503));
    await tester.pumpAndSettle();
    await tester.pumpWidget(const SizedBox.shrink());
    auth.dispose();
  });

  testWidgets(
      'Arrival Moments records the three cities and restores the private recap',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.physicalSize = const Size(1000, 1600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    const channel = MethodChannel('helm/breathtaking');
    final files = <String, Uint8List>{};
    var cameraOpens = 0;
    final pixel = base64Decode(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAA1JREFUGFdjYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==',
    );
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(channel,
        (call) async {
      final args = call.arguments as Map?;
      switch (call.method) {
        case 'takeArrivalPhoto':
          cameraOpens++;
          if (cameraOpens == 1) return pixel;
          throw PlatformException(code: 'arrival_camera_permission');
        case 'saveArrivalPhoto':
          files[args!['key'] as String] = args['bytes'] as Uint8List;
          return null;
        case 'loadArrivalPhoto':
          return files[args!['key']];
        case 'deleteArrivalPhoto':
          files.remove(args!['key']);
          return null;
        case 'hasVoucher':
          return false;
        default:
          fail('Unexpected platform call: ${call.method}');
      }
    });
    final network = MockClient((_) async =>
        http.Response('{"status":"outside_forecast_window"}', 200));
    final api =
        HelmApiClient(baseUrl: 'https://example.test', httpClient: network);
    final services =
        BreathtakingServices(api, 'mock', client: network, platform: channel);
    final trip = BreathtakingTrip.fromBooking(booking())!;
    Widget app(String account) => MaterialApp(
            home: BreathtakingScreen(
          trip: trip,
          services: services,
          account: account,
          now: () => DateTime.utc(2027, 3, 17, 2),
        ));
    Future<void> arrive(String time, String name) async {
      final stop = find.byKey(ValueKey('trip-stop-$time-$name'));
      final button = find.descendant(of: stop, matching: find.text('I’m here'));
      await tester.ensureVisible(button);
      await tester.tap(button);
      await tester.pumpAndSettle();
    }

    await tester.pumpWidget(app('traveler'));
    await tester.pumpAndSettle();
    await arrive('10:00', 'Golden Mount');
    expect(find.text('You were here.'), findsOneWidget);
    expect(find.text('هُنا عِشنا الحُلم'), findsOneWidget);
    expect(find.text('Some moments deserve to stay.'), findsOneWidget);
    expect(find.text('Golden Mount'), findsWidgets);
    expect(find.text('Bangkok'), findsWidgets);
    expect(find.text('Capture a moment'), findsOneWidget);
    expect(find.text('Maybe later'), findsOneWidget);
    await tester.tap(find.text('Capture a moment'));
    await tester.pumpAndSettle();
    expect(files.length, 1);
    expect(find.text('A little piece of forever.'), findsOneWidget);
    expect(find.text('Golden Mount'), findsWidgets);
    expect(find.textContaining('Bangkok'), findsWidgets);
    expect(find.textContaining('17 March'), findsWidgets);
    expect(
        find.bySemanticsLabel('Arrival photo at Golden Mount'), findsOneWidget);
    await tester.tap(find.text('Continue the dream'));
    await tester.pumpAndSettle();
    expect(
        find.descendant(
            of: find.byKey(const Key('trip-mode-next-moment')),
            matching: find.text('13:00')),
        findsOneWidget);
    await arrive('18:00', 'Rajadamnern Muay Thai');
    expect(find.text('You were here.'), findsOneWidget);
    expect(find.text('Rajadamnern Muay Thai'), findsWidgets);
    await tester.tap(find.text('Maybe later'));
    await tester.pumpAndSettle();
    expect(cameraOpens, 1);
    expect(find.text('18:00–21:30'), findsOneWidget);
    expect(find.text('Prepaid · fixed time'), findsWidgets);
    await tester.tap(find.text('Next day'));
    await tester.pumpAndSettle();
    await arrive('08:00', 'Emerald Pool tour');
    expect(find.text('You were here.'), findsOneWidget);
    expect(find.text('Krabi'), findsWidgets);
    await tester.tap(find.text('Maybe later'));
    await tester.pumpAndSettle();
    expect(cameraOpens, 1);
    await tester.tap(find.text('Next day'));
    await tester.pumpAndSettle();
    await arrive('09:00', 'Hong Island tour');
    expect(find.text('You were here.'), findsOneWidget);
    expect(find.text('Phuket'), findsWidgets);
    await tester.tap(find.text('Capture a moment'));
    await tester.pumpAndSettle();
    expect(cameraOpens, 2);
    expect(files.length, 1);
    expect(
        find.text('Arrival saved. To take photos, allow Camera in Settings.'),
        findsOneWidget);

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pumpWidget(app('traveler'));
    await tester.pumpAndSettle();
    await _scrollAndTap(tester, find.text('Your living journey'));
    expect(find.text('Private · saved on this device'), findsOneWidget);
    for (final label in [
      'Golden Mount',
      'Rajadamnern Muay Thai',
      'Emerald Pool tour',
      'Hong Island tour'
    ]) {
      expect(find.text(label), findsOneWidget);
    }
    expect(
        find.bySemanticsLabel('Arrival photo at Golden Mount'), findsOneWidget);
    await tester.tap(find.byTooltip('Remove photo from recap'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Remove photo'));
    await tester.pumpAndSettle();
    expect(files, isEmpty);
    expect(find.text('Golden Mount'), findsOneWidget);

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pumpWidget(app('another-traveler'));
    await tester.pumpAndSettle();
    await _scrollAndTap(tester, find.text('Your living journey'));
    expect(find.text('Golden Mount'), findsNothing);
  });

  testWidgets(
      'cold launch opens the saved voucher while Trips is still waiting for the network',
      (tester) async {
    SharedPreferences.setMockInitialValues({
      'trip-voucher.traveler.trip-document': jsonEncode({
        'key': 'trip-document',
        'name': 'Bangkok–Krabi–Phuket voucher.pdf',
        'type': 'application/pdf',
      }),
      'trip-voucher.traveler.bad-entry': '{',
      'trip-voucher.other.private-voucher': jsonEncode({
        'key': 'private-voucher',
        'name': 'Another account voucher.pdf',
        'type': 'application/pdf',
      }),
    });
    final bookingRequest = Completer<http.Response>();
    final api = HelmApiClient(
        baseUrl: 'https://example.test',
        httpClient: MockClient((_) => bookingRequest.future));
    final auth = FakeTravelerAuth(
        initial: const TravelerSession(
            userId: 'traveler', accessToken: 'offline-test'));
    final calls = <MethodCall>[];
    const channel = MethodChannel('helm/breathtaking');
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(channel,
        (call) async {
      calls.add(call);
      return null;
    });
    await tester.pumpWidget(MaterialApp(
        home: Scaffold(body: TripsTab(auth: auth, apiClient: api))));
    await tester.pump();
    await tester.pump();
    expect(find.byType(LinearProgressIndicator), findsOneWidget);
    expect(find.text('Another account voucher.pdf'), findsNothing);
    await tester.tap(find.text('Bangkok–Krabi–Phuket voucher.pdf'));
    await tester.pump();
    expect(calls.single.method, 'openVoucher');
    expect(calls.single.arguments['key'], 'trip-document');
    expect(bookingRequest.isCompleted, isFalse);
    bookingRequest.complete(http.Response('{}', 503));
    await tester.pumpAndSettle();
    expect(find.text('Bangkok–Krabi–Phuket voucher.pdf'), findsOneWidget);
    await tester.pumpWidget(const SizedBox.shrink());
    auth.dispose();
  });

  test('Trip Mode prefers the server decision over legacy booking status', () {
    expect(tripModeAccessible(booking(tripModeAvailable: false)), isFalse);
    expect(
      tripModeAccessible(booking(
        status: 'pending_confirmation',
        tripModeAvailable: true,
      )),
      isTrue,
    );
  });

  test('a supplier-cancelled stay does not lock a confirmed activity', () {
    const activity = DemoBookingService(
        id: 'activity',
        kind: 'activity',
        activitySlug: null,
        status: 'confirmed',
        details: {},
        attentionNote: null,
        confirmedAt: null,
        document: DemoBookingServiceDocument(
            available: true,
            fileName: 'Mock voucher.pdf',
            contentType: 'application/pdf'));
    const cancelledStay = DemoBookingService(
        id: 'stay',
        kind: 'stay',
        activitySlug: null,
        status: 'needs_attention',
        details: {},
        attentionNote: 'This stay was cancelled with the hotel.',
        confirmedAt: null,
        cancelled: true,
        document: DemoBookingServiceDocument(
            available: false, fileName: null, contentType: null));
    final open = BreathtakingTrip.fromBooking(booking(
        status: 'pending_confirmation',
        services: const [cancelledStay, activity]));
    expect(open, isNotNull);
    expect(tripModeCancellationNotes(open!.booking),
        ['This stay was cancelled with the hotel.']);
    const pendingTransfer = DemoBookingService(
        id: 'transfer',
        kind: 'transfers',
        activitySlug: null,
        status: 'pending',
        details: {},
        attentionNote: null,
        confirmedAt: null,
        document: DemoBookingServiceDocument(
            available: false, fileName: null, contentType: null));
    final mixed = BreathtakingTrip.fromBooking(booking(
        status: 'pending_confirmation',
        services: const [cancelledStay, activity, pendingTransfer]));
    expect(mixed, isNotNull);
    expect(
        mixed!.booking.services
            .where((s) => s.status == 'confirmed' && s.document.available)
            .map((s) => s.id),
        ['activity']);
    expect(
        BreathtakingTrip.fromBooking(booking(
            status: 'pending_confirmation',
            services: const [cancelledStay, pendingTransfer])),
        isNull);
    expect(
        BreathtakingTrip.fromBooking(booking(
            status: 'pending_confirmation', services: const [cancelledStay])),
        isNull);
    expect(
        BreathtakingTrip.fromBooking(booking(
            status: 'pending_confirmation',
            services: const [
              DemoBookingService(
                  id: 'stay',
                  kind: 'stay',
                  activitySlug: null,
                  status: 'needs_attention',
                  details: {},
                  attentionNote: 'Passport details needed.',
                  confirmedAt: null,
                  document: DemoBookingServiceDocument(
                      available: false, fileName: null, contentType: null)),
              activity,
            ])),
        isNull);
  });

  test('saved vouchers for withdrawn documents are forgotten', () {
    final saved = [
      {'key': 'traveler.test-booking.stay', 'name': 'stay.pdf', 'type': 'application/pdf'},
      {'key': 'traveler.test-booking.activity', 'name': 'act.pdf', 'type': 'application/pdf'},
      {'key': 'traveler.other-booking.x', 'name': 'other.pdf', 'type': 'application/pdf'},
    ];
    final current = booking(status: 'pending_confirmation', services: const [
      DemoBookingService(
          id: 'stay',
          kind: 'stay',
          activitySlug: null,
          status: 'needs_attention',
          details: {},
          attentionNote: null,
          confirmedAt: null,
          cancelled: true,
          document: DemoBookingServiceDocument(
              available: false, fileName: null, contentType: null)),
      DemoBookingService(
          id: 'activity',
          kind: 'activity',
          activitySlug: null,
          status: 'confirmed',
          details: {},
          attentionNote: null,
          confirmedAt: null,
          document: DemoBookingServiceDocument(
              available: true, fileName: 'act.pdf', contentType: 'application/pdf')),
    ]);
    expect(BreathtakingServices.withdrawnVoucherKeys(saved, [current]).toList(),
        ['traveler.test-booking.stay']);
  });

  test(
      'requires payment and confirmation, and calculates Thailand-time reminders',
      () {
    expect(
        BreathtakingTrip.fromBooking(booking(status: 'pending_confirmation')),
        isNull);
    expect(BreathtakingTrip.fromBooking(booking(payment: 'awaiting_payment')),
        isNull);
    final trip = BreathtakingTrip.fromBooking(booking())!;
    expect(trip.days.map((day) => day.city), ['bangkok', 'krabi', 'phuket']);
    final alerts = trip.reminders(DateTime.utc(2027, 3, 16), 'traveler');
    expect(alerts.length, 6);
    expect(
        alerts[1]['at'], DateTime.utc(2027, 3, 17, 10).millisecondsSinceEpoch);
    final day = trip.days.first;
    expect(
        day
            .spending(TripMood.original, 2)
            .any((line) => line.label.contains('admission')),
        isTrue);
    expect(
        day
            .spending(TripMood.rainy, 2)
            .any((line) => line.label.contains('admission')),
        isFalse);
    for (final mood in TripMood.values) {
      expect(
          day
              .stops(mood)
              .where((stop) => stop['prepaid'] == true)
              .single['startLocal'],
          '18:00');
    }
  });

  testWidgets(
      'confirmed route supports mood, weather, reminders, Ollama and stored voucher access',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.physicalSize = const Size(1000, 1600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final calls = <MethodCall>[];
    var online = true;
    Uint8List? cached;
    const channel = MethodChannel('helm/breathtaking');
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(channel,
        (call) async {
      calls.add(call);
      return switch (call.method) {
        'hasVoucher' => cached != null,
        'saveVoucher' => _save((call.arguments as Map)['bytes'] as Uint8List,
            (bytes) => cached = bytes),
        'openVoucher' => expect(cached, isNotNull),
        'scheduleAlerts' => true,
        _ => null,
      };
    });
    final network = MockClient((request) async {
      if (!online) throw StateError('offline');
      final path = request.url.path;
      if (path.endsWith('/chat')) {
        return http.Response(
            jsonEncode({
              'source': 'ollama',
              'choices': [
                {'name': 'Curated café', 'area': 'asok-nana'}
              ],
              'note': 'Check hours.',
            }),
            201);
      }
      if (path.contains('/weather/')) {
        return http.Response(
            jsonEncode(
                {'status': 'forecast', 'low': 24, 'high': 30, 'rain': 70}),
            200);
      }
      if (path.endsWith('/document')) {
        return http.Response(
            jsonEncode({
              'url': 'https://example.test/voucher.pdf',
              'expiresInSeconds': 300,
              'fileName': 'Mock voucher.pdf',
              'contentType': 'application/pdf',
            }),
            200);
      }
      if (path == '/voucher.pdf') return http.Response('%PDF-1.4 mock', 200);
      return http.Response('{}', 404);
    });
    final services = BreathtakingServices(
        HelmApiClient(baseUrl: 'https://example.test', httpClient: network),
        'mock',
        client: network);
    final trip = BreathtakingTrip.fromBooking(booking())!;
    await tester.pumpWidget(MaterialApp(
        home: BreathtakingScreen(
            trip: trip,
            services: services,
            account: 'traveler',
            now: () => DateTime.utc(2027, 3, 17, 2))));
    await tester.pumpAndSettle();
    expect(find.text('Bangkok'), findsOneWidget);
    expect(find.textContaining('rain layer'), findsOneWidget);
    final estimate =
        tester.widget<Text>(find.byKey(const Key('breathtaking-spend'))).data;
    await tester.tap(find.text('Rainy day'));
    await tester.pumpAndSettle();
    expect(find.text('Golden Mount'), findsNothing);
    expect(find.text('18:00–21:30'), findsOneWidget);
    expect(find.text('Prepaid · fixed time'), findsWidgets);
    expect(
        tester.widget<Text>(find.byKey(const Key('breathtaking-spend'))).data,
        isNot(estimate));
    await tester.ensureVisible(find.text('Enable paid activity reminders'));
    await tester.tap(find.text('Enable paid activity reminders'));
    await tester.pumpAndSettle();
    expect(calls.any((call) => call.method == 'scheduleAlerts'), isTrue);
    await tester.tap(find.text('Next day'));
    await tester.pumpAndSettle();
    expect(find.text('Krabi'), findsOneWidget);
    await tester.tap(find.text('Next day'));
    await tester.pumpAndSettle();
    expect(find.text('Phuket'), findsOneWidget);
    await tester.tap(find.byTooltip('Ask HELM'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Coffee nearby'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Curated café'), findsOneWidget);
    expect(find.text('Check hours.'), findsOneWidget);
    expect(find.text('HELM'), findsWidgets);
    expect(find.text('Ollama · HELM catalog'), findsNothing);
    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();
    await _scrollAndTap(tester, find.text('Trip vouchers'));
    await tester.runAsync(() async {
      await tester.tap(find.byTooltip('Save voucher offline'));
      await Future<void>.delayed(const Duration(milliseconds: 30));
    });
    await tester.pumpAndSettle();
    expect(find.text('Saved on this device'), findsOneWidget);
    online = false;
    await tester.tap(find.byTooltip('Open offline voucher'));
    await tester.pumpAndSettle();
    expect(calls.last.method, 'openVoucher');
    expect(
        (await BreathtakingServices.savedVouchers('traveler')).single['name'],
        'Mock voucher.pdf');
  });
}

void _save(Uint8List bytes, void Function(Uint8List) cache) => cache(bytes);

class _RefreshableTripServices extends BreathtakingServices {
  _RefreshableTripServices(HelmApiClient api, http.Client network,
      MethodChannel channel, this.current)
      : super(api, 'mock', client: network, platform: channel);

  final DemoTripBooking Function() current;

  @override
  Future<DemoTripBooking> refreshBooking(String id) async => current();
}
