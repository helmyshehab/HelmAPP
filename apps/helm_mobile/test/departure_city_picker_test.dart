import 'package:flutter/material.dart';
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
      find.byKey(const Key('trip-departure-city-option-c9999999-9999-9999-9999-999999999999')),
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
}
