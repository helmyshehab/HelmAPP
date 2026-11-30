import 'package:helm_api_client/helm_api_client.dart';

import '../trip_gen/route_intent.dart';
import '../trip_gen/thailand_trip_preview.dart';
import '../trip_gen/trip_answers.dart';
import '../trip_gen/trip_preview_draft.dart';

typedef ThailandBudgetOption = ({
  TripPreviewDraftSnapshot snapshot,
  int totalEgp,
});

Future<List<ThailandBudgetOption>> loadThailandBudgetOptions(
  HelmApiClient client,
  TripAnswers answers,
  String accessToken,
) async {
  final budget = answers.budgetEgp;
  final nights = answers.nights;
  if (budget == null || nights == null) return const [];
  final coverage = await client.getThailandPricingCoverage(
    accessToken: accessToken,
  );
  if (coverage.lodgingRatesEgp.isEmpty) return const [];
  final candidates = [
    const ['bangkok'],
    if (nights >= 2) const ['bangkok', 'phuket'],
  ];
  final options = await Future.wait(candidates.map((areas) async {
    final candidate = answers.copyWith(
      destination: TripDestinationChoice.thailand,
      destinationGroupId: 'thailand',
      originatingAreaSlug: areas.first,
      selectedAreaSlugs: areas,
      routeIntent: TripRouteIntent.chooseAreas,
    );
    final stays = await loadThailandStays(client, candidate);
    if (stays.length != areas.length ||
        stays.any((stay) => !stay.hotels.any(
            (hotel) => coverage.lodgingRatesEgp.containsKey(hotel.slug)))) {
      return null;
    }
    final snapshot = thailandDraftSnapshot(
      answers: candidate,
      stays: stays,
      hotelFor: (stay) {
        final rates = coverage.lodgingRatesEgp;
        final priced =
            stay.hotels.where((hotel) => rates.containsKey(hotel.slug));
        return priced
            .reduce((a, b) => rates[a.slug]! <= rates[b.slug]! ? a : b)
            .slug;
      },
    );
    final total = await client.estimateTripDraftPrice(
      accessToken: accessToken,
      constraints: snapshot.toConstraints(),
    );
    return total != null && total <= budget
        ? (snapshot: snapshot, totalEgp: total)
        : null;
  }));
  return options.whereType<ThailandBudgetOption>().toList();
}
