import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/build/trip_gen/breathtaking_screen.dart';
import 'package:helm_mobile/build/trip_gen/breathtaking_services.dart';
import 'package:helm_mobile/build/trip_gen/breathtaking_trip.dart';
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

DemoTripBooking _booking({String status = 'confirmed'}) => DemoTripBooking(
      id: 'test-booking',
      draftId: 'draft',
      title: 'Bangkok–Krabi–Phuket',
      status: status,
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
      services: const [
        DemoBookingService(
          id: 'activity',
          kind: 'activity',
          activitySlug: null,
          status: 'confirmed',
          details: {'activityName': 'Golden Mount'},
          attentionNote: null,
          confirmedAt: null,
          document: DemoBookingServiceDocument(
            available: true,
            fileName: 'Mock voucher.pdf',
            contentType: 'application/pdf',
          ),
        ),
      ],
    );

class _RefreshableServices extends BreathtakingServices {
  _RefreshableServices(this.current)
      : super(
          HelmApiClient(
            baseUrl: 'https://example.test',
            httpClient: MockClient((request) async {
              if (request.url.path.contains('/weather/')) {
                return http.Response(
                  jsonEncode({
                    'status': 'forecast',
                    'low': 24,
                    'high': 30,
                    'rain': 40
                  }),
                  200,
                );
              }
              return http.Response('{}', 404);
            }),
          ),
          'mock',
        );

  DemoTripBooking Function() current;

  @override
  Future<DemoTripBooking> refreshBooking(String id) async => current();
}

void main() {
  Future<void> pumpTrip(
    WidgetTester tester, {
    required DemoTripBooking Function() current,
  }) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.physicalSize = const Size(402, 874);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final trip = BreathtakingTrip.fromBooking(_booking())!;
    await tester.pumpWidget(MaterialApp(
      home: BreathtakingScreen(
        trip: trip,
        account: 'traveler',
        services: _RefreshableServices(current),
        now: () => DateTime.utc(2027, 3, 17, 2),
      ),
    ));
    await tester.pumpAndSettle();
  }

  testWidgets('booking essentials sit before assistance on Today',
      (tester) async {
    await pumpTrip(tester, current: _booking);
    await tester.scrollUntilVisible(find.text('Make the day yours'), 240);
    await tester.pumpAndSettle();
    expect(find.text('Booking documents'), findsOneWidget);
    expect(
      tester.getTopLeft(find.text('Open trip card')).dy,
      lessThan(tester.getTopLeft(find.text('Make the day yours')).dy),
    );
    expect(
      tester.getTopLeft(find.text('Trip vouchers')).dy,
      lessThan(tester.getTopLeft(find.text('Make the day yours')).dy),
    );
  });

  testWidgets(
      'trip card opens in the Trip Mode pane and header back restores Today',
      (tester) async {
    await pumpTrip(tester, current: _booking);
    await tester.scrollUntilVisible(find.text('Open trip card'), 240);
    await tester.tap(find.text('Open trip card'));
    await tester.pumpAndSettle();
    expect(find.text('Save trip card offline'), findsOneWidget);
    expect(find.text('Golden Mount'), findsWidgets);
    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();
    expect(find.text('Open trip card'), findsOneWidget);
    expect(find.text('Save trip card offline'), findsNothing);
    expect(find.text('Golden Mount'), findsWidgets);
  });

  testWidgets('booking needs attention disables the trip card', (tester) async {
    var current = _booking();
    await pumpTrip(tester, current: () => current);
    expect(find.text('Open trip card'), findsOneWidget);
    current = _booking(status: 'pending');
    await tester.scrollUntilVisible(
        find.byTooltip('Refresh booking details'), 240);
    await tester.tap(find.byTooltip('Refresh booking details'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('Open trip card'), 240);
    expect(find.text('Booking confirmation needs attention'), findsOneWidget);
    final buttonFinder = find.ancestor(
      of: find.text('Open trip card'),
      matching: find.byWidgetPredicate((widget) => widget is OutlinedButton),
    );
    expect(buttonFinder, findsOneWidget);
    expect(tester.widget<OutlinedButton>(buttonFinder).onPressed, isNull);
  });
}
