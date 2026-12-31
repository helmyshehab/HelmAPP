import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/build/trip_gen/departure_city_picker.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/geo/geo_city_fixtures.dart';
import 'package:http/testing.dart';

import 'geo_cities_fixture.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('departureCityError requires verified geo id for new input', () {
    expect(
      departureCityError(
        const TripAnswers(
          budgetCategories: {TripBudgetCategory.flights},
          departureCity: 'Cairo',
        ),
      ),
      contains('Select a departure city'),
    );
    expect(
      departureCityError(
        const TripAnswers(
          budgetCategories: {TripBudgetCategory.flights},
          departureCity: 'Cairo, Egypt',
          departureCityId: seedCairoCityId,
        ),
      ),
      isNull,
    );
  });

  test('parseActiveGeoCities drops inactive rows', () {
    final hits = parseActiveGeoCities(
      {
        'items': [
          {
            'id': seedCairoCityId,
            'countryCode': 'EG',
            'nameEn': 'Cairo',
            'isActive': true,
          },
          {
            'id': 'inactive',
            'countryCode': 'EG',
            'nameEn': 'Inactive City',
            'isActive': false,
          },
        ],
      },
      const {'EG': 'Egypt'},
    );
    expect(hits, hasLength(1));
    expect(hits.single.id, seedCairoCityId);
    expect(hits.single.label, 'Cairo, Egypt');
  });

  testWidgets('editing a restored airport clears the saved selection',
      (tester) async {
    String? savedAirport = 'CAI';
    final client = HelmApiClient(
      baseUrl: 'https://api.test',
      httpClient: MockClient((request) async =>
          maybeGeoFixtureResponse(request) ??
          geoJson({'error': 'unexpected'}, status: 500)),
    );
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: StatefulBuilder(builder: (context, setState) {
          return DepartureCityPicker(
            apiClient: client,
            savedAirportCode: savedAirport,
            selectedLabel: savedAirport == null ? null : 'Cairo',
            onSelectionChanged: (selection) {
              if (selection == null) setState(() => savedAirport = null);
            },
          );
        }),
      ),
    ));
    expect(find.byKey(DepartureCityPicker.selectedKey), findsOneWidget);
    await tester.enterText(find.byKey(DepartureCityPicker.fieldKey), 'Abu');
    await tester.pump();
    expect(savedAirport, isNull);
    expect(find.byKey(DepartureCityPicker.selectedKey), findsNothing);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('picker selects city and clears selection when query edited',
      (tester) async {
    DepartureCitySelection? selected;
    final client = HelmApiClient(
      baseUrl: 'https://api.test',
      httpClient: MockClient((request) async {
        final geo = maybeGeoFixtureResponse(request);
        if (geo != null) return geo;
        return geoJson({'error': 'unexpected'}, status: 500);
      }),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: StatefulBuilder(
            builder: (context, setState) {
              return DepartureCityPicker(
                apiClient: client,
                selectedId: selected?.id,
                selectedLabel: selected?.label,
                onSelectionChanged: (next) {
                  setState(() => selected = next);
                },
              );
            },
          ),
        ),
      ),
    );

    await tester.enterText(find.byKey(DepartureCityPicker.fieldKey), 'Cai');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 350));
    await tester.pump(); // resolve search future without settling forever

    expect(find.byKey(DepartureCityPicker.resultsKey), findsOneWidget);
    expect(
      find.byKey(Key('trip-departure-city-option-$seedCairoCityId')),
      findsOneWidget,
    );
    expect(
      find.byKey(const Key(
          'trip-departure-city-option-c9999999-9999-9999-9999-999999999999')),
      findsNothing,
    );

    await tester.tap(
      find.byKey(Key('trip-departure-city-option-$seedCairoCityId')),
    );
    await tester.pump();
    expect(selected?.id, seedCairoCityId);
    expect(selected?.label, contains('Cairo'));
    expect(find.byKey(DepartureCityPicker.selectedKey), findsOneWidget);

    await tester.enterText(find.byKey(DepartureCityPicker.fieldKey), 'Cair');
    await tester.pump();
    expect(selected, isNull);
  });

  testWidgets(
      'pointer selection keeps Cairo id across focus changes and late searches',
      (tester) async {
    DepartureCitySelection? selected;
    final cityGates = <Completer<void>>[];
    final client = HelmApiClient(
      baseUrl: 'https://api.test',
      httpClient: MockClient((request) async {
        if (request.url.path == '/v1/geo/cities') {
          final gate = Completer<void>();
          cityGates.add(gate);
          await gate.future;
        }
        final geo = maybeGeoFixtureResponse(request);
        if (geo != null) return geo;
        return geoJson({'error': 'unexpected'}, status: 500);
      }),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: StatefulBuilder(
            builder: (context, setState) {
              return DepartureCityPicker(
                apiClient: client,
                selectedId: selected?.id,
                selectedLabel: selected?.label,
                onSelectionChanged: (next) {
                  setState(() => selected = next);
                },
              );
            },
          ),
        ),
      ),
    );

    await tester.enterText(find.byKey(DepartureCityPicker.fieldKey), 'Cai');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 350));
    expect(cityGates, hasLength(1));

    // A slower earlier lookup must not be able to erase a later selection.
    await tester.enterText(find.byKey(DepartureCityPicker.fieldKey), 'Cairo');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 350));
    expect(cityGates, hasLength(2));
    cityGates[1].complete();
    await tester.pump();

    final option =
        find.byKey(Key('trip-departure-city-option-$seedCairoCityId'));
    expect(option, findsOneWidget);
    await tester.tap(option);
    await tester.pump();
    expect(selected?.id, seedCairoCityId);
    expect(selected?.label, 'Cairo, Egypt');

    final editable = tester.widget<EditableText>(
      find.descendant(
        of: find.byKey(DepartureCityPicker.fieldKey),
        matching: find.byType(EditableText),
      ),
    );
    expect(editable.focusNode.hasFocus, isTrue);

    editable.controller.selection = const TextSelection.collapsed(offset: 1);
    await tester.pump();
    expect(selected?.id, seedCairoCityId);

    cityGates[0].complete();
    await tester.pump();
    expect(selected?.id, seedCairoCityId);
    expect(find.byKey(DepartureCityPicker.selectedKey), findsOneWidget);
  });

  testWidgets('keyboard selection commits Cairo and editing clears it',
      (tester) async {
    DepartureCitySelection? selected;
    final client = HelmApiClient(
      baseUrl: 'https://api.test',
      httpClient: MockClient((request) async {
        final geo = maybeGeoFixtureResponse(request);
        if (geo != null) return geo;
        return geoJson({'error': 'unexpected'}, status: 500);
      }),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: StatefulBuilder(
            builder: (context, setState) {
              return DepartureCityPicker(
                apiClient: client,
                selectedId: selected?.id,
                selectedLabel: selected?.label,
                onSelectionChanged: (next) {
                  setState(() => selected = next);
                },
              );
            },
          ),
        ),
      ),
    );

    await tester.enterText(find.byKey(DepartureCityPicker.fieldKey), 'Cai');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 350));
    await tester.pump();

    await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
    await tester.pump();
    expect(
      tester
          .widget<ListTile>(
            find.byKey(Key('trip-departure-city-option-$seedIstanbulCityId')),
          )
          .selected,
      isTrue,
    );

    await tester.sendKeyEvent(LogicalKeyboardKey.arrowUp);
    await tester.pump();
    expect(
      tester
          .widget<ListTile>(
            find.byKey(Key('trip-departure-city-option-$seedCairoCityId')),
          )
          .selected,
      isTrue,
    );

    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.pump();

    expect(selected?.id, seedCairoCityId);
    expect(selected?.countryCode, 'EG');

    await tester.enterText(find.byKey(DepartureCityPicker.fieldKey), 'Cair');
    await tester.pump();
    expect(selected, isNull);
    expect(find.byKey(DepartureCityPicker.selectedKey), findsNothing);
  });
}
