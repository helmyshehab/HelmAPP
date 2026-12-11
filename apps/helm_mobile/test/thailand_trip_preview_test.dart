import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/trip_gen/overnight_stops.dart';
import 'package:helm_mobile/build/trip_gen/route_intent.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_draft.dart';
import 'package:helm_mobile/build/trip_gen/route_intent_screen.dart';
import 'package:helm_mobile/build/trip_gen/thailand_trip_preview.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_planner_destination_eligibility.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_editorial.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_shell.dart';

class _Catalog extends Fake implements HelmApiClient {
  _Catalog({this.extraBangkokHotel = false, this.includePublishedKrabi = false});

  final bool extraBangkokHotel;
  final bool includePublishedKrabi;
  @override
  Future<Map<String, dynamic>> listDestinations({
    String? country,
    String? q,
    bool? featured,
    int? limit,
    int? offset,
  }) async =>
      {
        'total': includePublishedKrabi ? 3 : 2,
        'items': [
          for (final area in [
            'bangkok',
            'phuket',
            if (includePublishedKrabi) 'krabi',
          ])
            {'id': area, 'slug': area, 'nameEn': area},
        ],
      };

  @override
  Future<Map<String, dynamic>> listCatalogPlaces({
    String? category,
    String? subcategory,
    String? country,
    String? city,
    String? area,
    String? destinationSlug,
    String? tag,
    bool? featured,
    num? minRating,
    int? priceLevel,
    String? q,
    String? sort,
    int? limit,
    int? offset,
  }) async =>
      {
        'total': 2,
        'offset': 0,
        'items': [
          {
            'id': '$destinationSlug-hotel',
            'slug': '$destinationSlug-hotel',
            'nameEn': '$destinationSlug hotel',
            'category': 'accommodation',
          },
          if (extraBangkokHotel && destinationSlug == 'bangkok')
            {
              'id': 'bangkok-riverside',
              'slug': 'bangkok-riverside',
              'nameEn': 'Bangkok riverside',
              'category': 'accommodation',
            },
          {
            'id': '$destinationSlug-tour',
            'slug': '$destinationSlug-tour',
            'nameEn': '$destinationSlug tour',
            'category': 'activity',
          },
        ],
      };
}

class _SavingCatalog extends _Catalog {
  _SavingCatalog({super.extraBangkokHotel});

  Map<String, dynamic>? created;
  Map<String, dynamic>? updated;
  int deletes = 0;
  Object? deleteError;

  @override
  Future<BootstrapCustomerProfileResponse> bootstrapCustomerProfile({
    required String accessToken,
  }) async {
    return BootstrapCustomerProfileResponse(
      userId: 'user-a',
      accountStatus: 'active',
      preferredLocale: 'en',
      preferredCurrency: 'USD',
      accountCreated: false,
      profileCreated: false,
    );
  }

  @override
  Future<TripDraft> createTripDraft({
    required String accessToken,
    String? destinationId,
    String? title,
    Map<String, dynamic>? constraints,
    String? clientRequestKey,
  }) async {
    created = constraints;
    return TripDraft(
      id: 'draft-thailand',
      title: title,
      constraints: constraints ?? const {},
      status: 'draft',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    );
  }

  @override
  Future<TripDraft> updateTripDraft({
    required String accessToken,
    required String id,
    Object? destinationId,
    Object? title,
    Map<String, dynamic>? constraints,
  }) async {
    updated = constraints;
    return TripDraft(
      id: id,
      title: title is String ? title : null,
      constraints: constraints ?? const {},
      status: 'draft',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    );
  }

  @override
  Future<void> deleteTripDraft({
    required String accessToken,
    required String id,
  }) async {
    if (deleteError != null) throw deleteError!;
    deletes += 1;
  }
}

Future<void> _pumpSaved(
  WidgetTester tester, {
  required HelmApiClient client,
  required FakeTravelerAuth auth,
  required TripAnswers answers,
  TripPreviewDraftSnapshot? snapshot,
  String? draftId,
  ValueChanged<String?>? onDraftIdChanged,
}) async {
  await tester.pumpWidget(MaterialApp(
    home: ThailandTripPreview(
      answers: answers,
      apiClient: client,
      auth: auth,
      snapshot: snapshot,
      draftId: draftId,
      onDraftIdChanged: onDraftIdChanged,
    ),
  ));
  await tester.pumpAndSettle();
}

Future<void> _tapBookmark(WidgetTester tester) async {
  await tester.tap(find.byKey(const Key('trip-preview-save')));
  await tester.pump();
  await tester.pump();
}

void main() {
  const answers = TripAnswers(
    destination: TripDestinationChoice.thailand,
    destinationGroupId: 'thailand',
    originatingAreaSlug: 'bangkok',
    nights: 6,
  );

  test('Thailand draft keeps its route and cannot request a Bali quote', () {
    final snapshot = TripPreviewDraftSnapshot(
      answers: answers.copyWith(budgetEgp: 100000, travelerCount: 2),
      flightId: 'none',
      hotelSlug: 'bangkok-hotel',
      includedActivitySlugs: const {},
      dayStopSlugs: const [
        ['bangkok-tour'],
        [],
        [],
        [],
        [],
        []
      ],
      overnightStops: const [
        OvernightStop(
          id: 'bangkok',
          lodgingSlug: 'bangkok-hotel',
          fromNight: 1,
          toNight: 6,
          areaLabel: 'Bangkok',
        ),
      ],
      constraintKind: tripPreviewConstraintKind,
    );

    final restored = tryParseTripPreviewDraft(snapshot.toConstraints());
    expect(restored, isNotNull);
    expect(restored!.answers.destination, TripDestinationChoice.thailand);
    expect(restored.overnightStops.single.id, 'bangkok');
    expect(restored.dayStopSlugs.first, ['bangkok-tour']);
    expect(restored.supportsDemoQuote, isFalse);
  });
  testWidgets('Thailand route picker offers only published, plannable members',
      (tester) async {
    expect(
        tripDestinationChoiceForSlug('phuket'), TripDestinationChoice.thailand);
    await tester.pumpWidget(MaterialApp(
      home: RouteIntentScreen(
        initialAnswers: answers,
        eligibleAreaSlugs: const ['bangkok', 'phuket', 'krabi'],
        groupLabel: 'Thailand',
        apiClient: _Catalog(includePublishedKrabi: true),
      ),
    ));
    await tester.pumpAndSettle();
    expect(
        find.text('Where in Thailand would you like to go?'), findsOneWidget);
    final phuket = find.byKey(const Key('route-intent-area-phuket'));
    await tester.scrollUntilVisible(phuket, 120);
    expect(phuket, findsOneWidget);
    expect(find.byKey(const Key('route-intent-area-krabi')), findsNothing);
  });

  testWidgets('published Thailand stays split six nights without checkout',
      (tester) async {
    await tester.pumpWidget(MaterialApp(
      home: ThailandTripPreview(
        answers: answers.copyWith(
          routeIntent: TripRouteIntent.chooseAreas,
          selectedAreaSlugs: const ['bangkok', 'phuket'],
        ),
        apiClient: _Catalog(),
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.byType(TripPreviewScaffold), findsOneWidget);
    expect(find.text('Your days in Thailand'), findsOneWidget);
    expect(find.text('Itinerary'), findsOneWidget);
    expect(find.text('Stays'), findsOneWidget);
    expect(find.text('Details'), findsOneWidget);
    expect(find.text('Trip Mode'), findsNothing);
    expect(find.text('Flights'), findsNothing);
    expect(find.text('Continue to payment'), findsNothing);
    expect(find.text('Estimated total'), findsNothing);
    expect(find.byKey(const Key('trip-preview-sticky-footer')), findsNothing);
    expect(find.byKey(const Key('trip-preview-fit-title')), findsNothing);
    expect(find.byTooltip('Edit pace'), findsOneWidget);
    expect(find.text('Bangkok → Phuket'), findsNothing);
    await tester.scrollUntilVisible(find.text('Move to Phuket'), 300);
    expect(find.text('Move to Phuket'), findsOneWidget);
    expect(find.text('Leave time to travel and settle in.'), findsOneWidget);

    await tester.tap(find.widgetWithText(TextButton, 'Stays'));
    await tester.pumpAndSettle();
    expect(find.text('Somewhere to unwind'), findsOneWidget);
    expect(find.text('Bangkok · 3 nights'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Phuket · 3 nights'), 300);
    expect(find.text('Phuket · 3 nights'), findsOneWidget);

    await tester.tap(find.widgetWithText(TextButton, 'Details'));
    await tester.pumpAndSettle();
    expect(find.text('The finer details'), findsOneWidget);
    expect(find.text('Bangkok → Phuket'), findsOneWidget);
    expect(find.text('Edit answers'), findsOneWidget);
  });

  testWidgets('saving a new Thailand split stay creates a trip_preview draft',
      (tester) async {
    final client = _SavingCatalog();
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token'),
    );
    addTearDown(auth.dispose);
    String? rememberedId;
    await _pumpSaved(
      tester,
      client: client,
      auth: auth,
      answers: answers.copyWith(
        budgetEgp: 100000,
        routeIntent: TripRouteIntent.chooseAreas,
        selectedAreaSlugs: const ['bangkok', 'phuket'],
        travelerCount: 2,
      ),
      onDraftIdChanged: (id) => rememberedId = id,
    );
    expect(find.byIcon(Icons.bookmark_border), findsOneWidget);

    await _tapBookmark(tester);

    final restored = tryParseTripPreviewDraft(client.created!);
    expect(restored, isNotNull);
    expect(restored!.constraintKind, tripPreviewConstraintKind);
    expect(restored.flightId, 'none');
    expect(restored.supportsDemoQuote, isFalse);
    expect(restored.hotelSlug, 'bangkok-hotel');
    expect(
        restored.overnightStops.map((stop) => stop.id), ['bangkok', 'phuket']);
    expect(restored.overnightStops.map((stop) => stop.nightCount), [3, 3]);
    expect(restored.dayStopSlugs[0], ['bangkok-tour']);
    expect(restored.dayStopSlugs[3], isEmpty);
    expect(client.updated, isNull);
    expect(rememberedId, 'draft-thailand');
    expect(find.byIcon(Icons.bookmark), findsOneWidget);
    expect(
      find.text('Trip saved. Reopen it anytime from Your journeys.'),
      findsOneWidget,
    );

    await _tapBookmark(tester);
    expect(client.deletes, 1);
    expect(rememberedId, isNull);
    expect(find.byIcon(Icons.bookmark_border), findsOneWidget);
    expect(find.text('Removed from Your journeys.'), findsOneWidget);
  });

  testWidgets('reopening a Thailand draft edits the stay and updates it',
      (tester) async {
    final client = _SavingCatalog(extraBangkokHotel: true);
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token'),
    );
    addTearDown(auth.dispose);
    const reopened = TripAnswers(
      destination: TripDestinationChoice.thailand,
      destinationGroupId: 'thailand',
      originatingAreaSlug: 'bangkok',
      nights: 2,
      travelerCount: 2,
      budgetEgp: 100000,
    );
    final snapshot = TripPreviewDraftSnapshot(
      answers: reopened,
      flightId: 'none',
      hotelSlug: 'bangkok-riverside',
      includedActivitySlugs: const {},
      dayStopSlugs: const [
        [],
        ['bangkok-tour'],
      ],
      overnightStops: const [
        OvernightStop(
          id: 'bangkok',
          lodgingSlug: 'bangkok-riverside',
          fromNight: 1,
          toNight: 2,
          areaLabel: 'Bangkok',
        ),
      ],
      constraintKind: tripPreviewConstraintKind,
    );
    await _pumpSaved(
      tester,
      client: client,
      auth: auth,
      answers: reopened,
      snapshot: snapshot,
      draftId: 'draft-thailand',
    );

    expect(
      tester
          .widget<TripPreviewChoiceCard>(
            find.byKey(const Key('thailand-activity-option-1-open')),
          )
          .selected,
      isTrue,
    );
    await tester.scrollUntilVisible(
      find.byKey(const Key('thailand-activity-option-1-bangkok-tour')),
      300,
    );
    await tester
        .tap(find.byKey(const Key('thailand-activity-option-1-bangkok-tour')));
    await tester.pump();

    await tester.tap(find.widgetWithText(TextButton, 'Stays'));
    await tester.pumpAndSettle();
    expect(
      tester
          .widget<TripPreviewChoiceCard>(
            find.byKey(const Key('thailand-hotel-option-bangkok-riverside')),
          )
          .selected,
      isTrue,
    );
    await tester.scrollUntilVisible(
      find.byKey(const Key('thailand-hotel-option-bangkok-hotel')),
      300,
    );
    await tester
        .tap(find.byKey(const Key('thailand-hotel-option-bangkok-hotel')));
    await tester.pump();
    expect(find.byKey(const Key('trip-preview-save-dirty')), findsOneWidget);

    await _tapBookmark(tester);

    expect(client.created, isNull);
    final restored = tryParseTripPreviewDraft(client.updated!);
    expect(restored!.hotelSlug, 'bangkok-hotel');
    expect(restored.dayStopSlugs.first, ['bangkok-tour']);
    expect(restored.overnightStops.single.lodgingSlug, 'bangkok-hotel');
    expect(restored.flightId, 'none');
    expect(find.byKey(const Key('trip-preview-save-dirty')), findsNothing);
  });
}
