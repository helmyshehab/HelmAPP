import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/build/trip_gen/booked_trip_view.dart';
import 'package:helm_mobile/build/trip_gen/overnight_stops.dart';
import 'package:helm_mobile/build/trip_gen/route_intent.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_demo_mode_screen.dart';
import 'package:helm_mobile/build/trip_gen/trip_planner.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_draft.dart';
import 'package:helm_mobile/build/trip_gen/ubud_demo_catalog.dart';
import 'package:helm_mobile/geo/geo_city_fixtures.dart';
import 'package:helm_mobile/tabs/booking_document.dart';
import 'package:helm_mobile/tabs/booking_timeline.dart';
import 'package:helm_mobile/tabs/trip_brief.dart';

const _noDoc = DemoBookingServiceDocument(
  available: false,
  fileName: null,
  contentType: null,
);

const _pdf = DemoBookingServiceDocument(
  available: true,
  fileName: 'voucher.pdf',
  contentType: 'application/pdf',
);

DemoBookingService _service(
  String id,
  String kind, {
  String status = 'confirmed',
  DemoBookingServiceDocument document = _noDoc,
  Map<String, dynamic> details = const {},
}) =>
    DemoBookingService(
      id: id,
      kind: kind,
      activitySlug: kind == 'activity' ? 'ubud-tirta-empul' : null,
      status: status,
      details: details,
      attentionNote: null,
      document: document,
      confirmedAt: status == 'confirmed' ? '2027-03-01T00:00:00.000Z' : null,
    );

DemoTripBooking _booking({
  required Map<String, dynamic> constraints,
  List<DemoBookingService> services = const [],
  String? bookingKind = 'ubud_demo',
}) =>
    DemoTripBooking(
      id: 'booking-1',
      draftId: 'draft-1',
      title: 'Trip',
      status: 'confirmed',
      services: services,
      quote: const TripDraftQuote(
        id: 'quote-1',
        draftId: 'draft-1',
        currency: 'EGP',
        source: 'demo',
        rateVersion: 'ubud-demo-v3',
        travelerCount: 2,
        nights: 3,
        flightTotalEgp: 37000,
        lodgingTotalEgp: 36000,
        activitiesTotalEgp: 0,
        transferTotalEgp: 1500,
        totalEgp: 74500,
        createdAt: '2027-03-01T00:00:00.000Z',
        expiresAt: '2027-03-01T01:00:00.000Z',
      ),
      constraints: constraints,
      createdAt: '2027-03-01T00:00:00.000Z',
      bookingKind: bookingKind,
      paymentStatus: 'paid_in_full',
    );

/// The Alila booking: Bali areas questionnaire, three nights in Uluwatu.
TripPreviewDraftSnapshot _uluwatuSnapshot() {
  final answers = normalizeTripAnswers(TripAnswers(
    budgetEgp: 120000,
    budgetKind: TripBudgetKind.target,
    budgetCategories: const {
      TripBudgetCategory.flights,
      TripBudgetCategory.stays,
    },
    destination: TripDestinationChoice.ubud,
    travelerCount: 2,
    adultCount: 2,
    interests: const {TripInterest.nature},
    pace: TripPace.balanced,
    nights: 3,
    departureCity: 'Cairo',
    departureCityId: seedCairoCityId,
    nothingSpecific: true,
    destinationGroupId: 'bali',
    originatingAreaSlug: 'uluwatu',
    routeIntent: TripRouteIntent.chooseAreas,
    selectedAreaSlugs: const ['uluwatu'],
  ));
  final snapshot = TripPreviewDraftSnapshot.fromPlan(
    plan: planDemoTrip(answers),
    flightId: 'economy-example',
    hotelSlug: 'uluwatu-alila-villas',
    includedActivitySlugs: const {},
    overnightStops: const [
      OvernightStop(
        id: 'seg-uluwatu',
        lodgingSlug: 'uluwatu-alila-villas',
        fromNight: 1,
        toNight: 3,
        areaLabel: 'Uluwatu',
      ),
    ],
  );
  return _roundTrip(snapshot.toConstraints());
}

TripPreviewDraftSnapshot _roundTrip(Map<String, dynamic> constraints) =>
    tryParseTripPreviewDraft(
      jsonDecode(jsonEncode(constraints)) as Map<String, dynamic>,
    )!;

Map<String, dynamic> _ubudAnswers(int nights) => {
      'budgetEgp': 85000,
      'destination': 'ubud',
      'travelerCount': 2,
      'lifestyle': 'culture',
      'nights': nights,
      'amenities': <String>[],
      'dateMode': 'nightsOnly',
    };

/// Ubud nights 1–3, Uluwatu nights 4–6, Monkey Forest booked on day 4.
Map<String, dynamic> _splitConstraints() => {
      'kind': 'ubud_trip_preview',
      'version': 1,
      'answers': _ubudAnswers(6),
      'selections': {
        'flightId': 'economy-example',
        'hotelSlug': 'ubud-village-hotel',
        'includedActivitySlugs': ['ubud-sacred-monkey-forest'],
        'overnightStops': [
          for (final stop in ubudThenUluwatuSixNightStops()) stop.toJson(),
        ],
      },
      'itinerary': {
        'days': [
          {
            'dayNumber': 1,
            'stopSlugs': ['ubud-ivy-cafe']
          },
          {
            'dayNumber': 2,
            'stopSlugs': ['ubud-suka-ubud']
          },
          {
            'dayNumber': 3,
            'stopSlugs': ['ubud-moksa']
          },
          {
            'dayNumber': 4,
            'stopSlugs': ['ubud-watercress', 'ubud-sacred-monkey-forest'],
          },
          {
            'dayNumber': 5,
            'stopSlugs': ['ubud-murnis-warung', 'canggu-echo-beach'],
          },
          {
            'dayNumber': 6,
            'stopSlugs': ['ubud-hujan-locale']
          },
        ],
      },
    };

Map<String, dynamic> _ubudOnlyConstraints() => {
      'kind': 'ubud_trip_preview',
      'version': 1,
      'answers': _ubudAnswers(2),
      'selections': {
        'flightId': 'economy-example',
        'hotelSlug': 'ubud-village-hotel',
        'includedActivitySlugs': ['ubud-sacred-monkey-forest'],
      },
      'itinerary': {
        'days': [
          {
            'dayNumber': 1,
            'stopSlugs': ['ubud-ivy-cafe', 'ubud-sacred-monkey-forest'],
          },
          {
            'dayNumber': 2,
            'stopSlugs': ['ubud-suka-ubud']
          },
        ],
      },
    };

List<List<String>> _slugs(List<TripPreviewDay> days) => [
      for (final day in days) [for (final stop in day.stops) stop.place.slug],
    ];

void main() {
  group('saved stay destination', () {
    test('an Uluwatu stay shows Uluwatu without Ubud stops', () {
      final snapshot = _uluwatuSnapshot();
      final plan = planFromTripPreviewDraft(snapshot);
      expect(plan.destinationName, 'Ubud');
      expect(
        plan.days.expand((day) => day.stops).any(
              (stop) => ubudPlaceBySlug(stop.place.slug) != null,
            ),
        isTrue,
        reason: 'the demo planner fills Uluwatu days from the Ubud catalog',
      );

      expect(bookedTripDestinationLabel(snapshot, plan), 'Uluwatu');
      final days = bookedTripDays(snapshot, plan);
      expect(days, hasLength(3));
      for (final day in days) {
        expect(day.title, contains('Uluwatu'));
        expect(
          day.stops.where((s) => ubudPlaceBySlug(s.place.slug) != null),
          isEmpty,
        );
      }

      final brief = buildTripBrief(
        _booking(constraints: snapshot.toConstraints()),
        snapshot: snapshot,
      );
      expect(brief.destinationLabel, 'Uluwatu');
      expect(_slugs(brief.itineraryDays), _slugs(days));
    });

    test('an actual Ubud trip keeps its destination and stops', () {
      final snapshot = _roundTrip(_ubudOnlyConstraints());
      final plan = planFromTripPreviewDraft(snapshot);
      expect(bookedTripDestinationLabel(snapshot, plan), 'Ubud');
      expect(
        _slugs(bookedTripDays(snapshot, plan)),
        _slugs(demoBookingDays(plan, snapshot.includedActivitySlugs)),
      );
      expect(_slugs(bookedTripDays(snapshot, plan)), [
        ['ubud-ivy-cafe', 'ubud-sacred-monkey-forest'],
        ['ubud-suka-ubud'],
      ]);
      final brief = buildTripBrief(
        _booking(constraints: _ubudOnlyConstraints()),
      );
      expect(brief.destinationLabel, 'Ubud');
    });

    test('a split stay names both areas and keeps Ubud stops on Ubud days', () {
      final snapshot = _roundTrip(_splitConstraints());
      final plan = planFromTripPreviewDraft(snapshot);
      expect(bookedTripDestinationLabel(snapshot, plan), 'Ubud → Uluwatu');
      expect(_slugs(bookedTripDays(snapshot, plan)), [
        ['ubud-ivy-cafe'],
        ['ubud-suka-ubud'],
        ['ubud-moksa'],
        ['ubud-sacred-monkey-forest'],
        ['canggu-echo-beach'],
        <String>[],
      ]);
      final brief = buildTripBrief(_booking(constraints: _splitConstraints()));
      expect(brief.destinationLabel, 'Ubud → Uluwatu');
    });

    test('stay labels collapse repeated areas and ignore unlabeled stays', () {
      expect(stayDestinationLabel(const []), isNull);
      expect(
        stayDestinationLabel(const [
          OvernightStop(id: 'a', lodgingSlug: 'x', fromNight: 1, toNight: 1),
        ]),
        isNull,
      );
      expect(
        stayDestinationLabel(const [
          OvernightStop(
              id: 'a',
              lodgingSlug: 'x',
              fromNight: 1,
              toNight: 1,
              areaLabel: 'Ubud'),
          OvernightStop(
              id: 'b',
              lodgingSlug: 'y',
              fromNight: 2,
              toNight: 2,
              areaLabel: 'Ubud'),
        ]),
        'Ubud',
      );
    });

    test('draft titles use the saved stay route', () {
      final answers = _uluwatuSnapshot().answers;
      expect(
        tripPreviewDraftTitle(answers, destinationLabel: 'Uluwatu'),
        'Uluwatu trip · 3 nights',
      );
      expect(tripPreviewDraftTitle(answers), 'Ubud trip · 3 nights');
    });
  });

  group('hotel check-in in property time', () {
    const bali = (label: 'Bali time', offset: Duration(hours: 8));

    test('2:00 PM Bali time reads the same from any viewer zone', () {
      for (final raw in [
        '2027-03-10T14:00:00.000+08:00',
        '2027-03-10T06:00:00.000Z',
        '2027-03-10T01:00:00.000-05:00',
        '2027-03-10T08:00:00.000+02:00',
      ]) {
        expect(
          formatTripBriefPropertyDateTime(raw, bali),
          'Mar 10, 2027 · 2:00 PM Bali time',
          reason: raw,
        );
      }
      expect(formatTripBriefPropertyDateTime('not-a-date', bali), isNull);
    });

    test('Trip Brief labels a Bali stay in Bali time', () {
      final snapshot = _uluwatuSnapshot();
      final booking = _booking(
        constraints: snapshot.toConstraints(),
        services: [
          _service('stay', 'stay', details: const {
            'property': 'Alila Villas Uluwatu',
            'checkInAt': '2027-03-10T14:00:00.000+08:00',
            'checkOutAt': '2027-03-13T12:00:00.000+08:00',
          }),
        ],
      );
      expect(tripBriefStayTimeZone(booking, snapshot), bali);
      final lines = buildTripBrief(booking, snapshot: snapshot)
          .services
          .single
          .detailLines;
      expect(lines, contains('Check-in: Mar 10, 2027 · 2:00 PM Bali time'));
      expect(lines, contains('Check-out: Mar 13, 2027 · 12:00 PM Bali time'));
    });

    test('other destinations use their own zone or stay local', () {
      final phuket =
          _booking(constraints: const {}, bookingKind: 'phuket_planner');
      expect(tripBriefStayTimeZone(phuket, null)?.label, 'Thailand time');
      final unknown = _booking(constraints: const {}, bookingKind: null);
      expect(tripBriefStayTimeZone(unknown, null), isNull);
      expect(
        tripBriefServiceDetailLines(_service('stay', 'stay', details: const {
          'checkInAt': '2027-03-10T14:00:00.000+08:00',
        })).single,
        endsWith(' local'),
      );
    });
  });

  group('demo checkout wording', () {
    test('a demo checkout says no payment was collected', () {
      final booking = _booking(constraints: _ubudOnlyConstraints());
      expect(
          bookingPhaseLabel(booking), 'Demo checkout · No payment collected');
      expect(tripBookingPaymentLines(booking), ['Demo total · 74500 EGP']);
      expect(
        bookingTimelineStepLabel(BookingTimelineStep.paymentReceived, booking),
        'Demo checkout complete',
      );
    });

    test('paid bookings keep their payment wording', () {
      final planner = _booking(
        constraints: const {},
        bookingKind: 'phuket_planner',
      );
      expect(bookingPhaseLabel(planner), 'Paid in full');
      expect(
        bookingTimelineStepLabel(BookingTimelineStep.paymentReceived, planner),
        'Payment received',
      );
    });
  });

  group('Trip Mode vouchers', () {
    test('stays open a voucher and activities open a ticket', () {
      expect(bookingDocumentActionLabel(_service('s', 'stay')), 'Open voucher');
      expect(
          bookingDocumentActionLabel(_service('a', 'activity')), 'Open ticket');
      expect(
          bookingDocumentActionLabel(_service('f', 'flights')), 'Open ticket');
    });

    testWidgets('lists openable documents and opens the stay voucher',
        (tester) async {
      final opened = <String>[];
      final services = [
        _service('stay', 'stay',
            document: _pdf,
            details: const {'property': 'Alila Villas Uluwatu'}),
        _service('activity', 'activity',
            document: _pdf, details: const {'activityName': 'Tirta Empul'}),
        _service('pending', 'transfers', status: 'pending', document: _pdf),
        _service('flight', 'flights'),
      ];
      await tester.pumpWidget(MaterialApp(
        home: TripDemoModeScreen(
          destinationName: 'Uluwatu',
          itinerary: const [TripModeDayRead(title: 'Day 1', stops: [])],
          services: services,
          onOpenDocument: (service) async => opened.add(service.id),
        ),
      ));

      expect(find.text('Uluwatu'), findsOneWidget);
      expect(find.text('Trip vouchers'), findsOneWidget);
      expect(find.byKey(const Key('trip-demo-voucher-stay')), findsOneWidget);
      expect(
          find.byKey(const Key('trip-demo-voucher-activity')), findsOneWidget);
      expect(find.byKey(const Key('trip-demo-voucher-pending')), findsNothing);
      expect(find.byKey(const Key('trip-demo-voucher-flight')), findsNothing);
      expect(
        find.descendant(
          of: find.byKey(const Key('trip-demo-open-doc-stay')),
          matching: find.text('Open voucher'),
        ),
        findsOneWidget,
      );
      expect(
        find.descendant(
          of: find.byKey(const Key('trip-demo-open-doc-activity')),
          matching: find.text('Open ticket'),
        ),
        findsOneWidget,
      );

      await tester.tap(find.byKey(const Key('trip-demo-open-doc-stay')));
      await tester.pump();
      expect(opened, ['stay']);
    });

    testWidgets('shows an error when the document cannot be opened',
        (tester) async {
      await tester.pumpWidget(MaterialApp(
        home: TripDemoModeScreen(
          destinationName: 'Uluwatu',
          itinerary: const [TripModeDayRead(title: 'Day 1', stops: [])],
          services: [_service('stay', 'stay', document: _pdf)],
          onOpenDocument: (_) async => throw StateError('offline'),
        ),
      ));
      await tester.tap(find.byKey(const Key('trip-demo-open-doc-stay')));
      await tester.pump();
      expect(find.text('Could not open this document.'), findsOneWidget);
    });

    testWidgets('Build preview and screens without an opener show no vouchers',
        (tester) async {
      final services = [_service('stay', 'stay', document: _pdf)];
      for (final screen in [
        TripDemoModeScreen(
          destinationName: 'Uluwatu',
          itinerary: const [TripModeDayRead(title: 'Day 1', stops: [])],
          services: services,
        ),
        TripDemoModeScreen(
          destinationName: 'Uluwatu',
          itinerary: const [TripModeDayRead(title: 'Day 1', stops: [])],
          services: services,
          fromBuildPreview: true,
          onOpenDocument: (_) async {},
        ),
      ]) {
        await tester.pumpWidget(MaterialApp(home: screen));
        expect(find.text('Trip vouchers'), findsNothing);
      }
    });
  });
}
