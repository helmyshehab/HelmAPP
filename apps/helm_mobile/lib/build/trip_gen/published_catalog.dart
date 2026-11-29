/// Helpers to load published catalog slugs across Bali planner destinations.
library;

import 'package:helm_api_client/helm_api_client.dart';

import '../../discover/place_list_item.dart';

/// Extra destination slugs that may hold Bali overnight / day-visit places.
const baliCompanionDestinationSlugs = <String>[
  'uluwatu',
  'canggu',
  'seminyak',
];

/// Paginate [listCatalogPlaces] for one destination into slug + place maps.
Future<({Set<String> slugs, Map<String, PlaceListItem> bySlug})>
    loadPublishedPlacesForDestination(
  HelmApiClient client, {
  required String destinationSlug,
}) async {
  final slugs = <String>{};
  final bySlug = <String, PlaceListItem>{};
  var offset = 0;
  while (true) {
    final page = PlaceListPage.fromJson(
      await client.listCatalogPlaces(
        destinationSlug: destinationSlug,
        limit: 100,
        offset: offset,
      ),
    );
    for (final place in page.items) {
      slugs.add(place.slug);
      bySlug[place.slug] = place;
    }
    if (!page.hasMore) break;
    if (page.items.isEmpty || page.offset != offset) {
      throw StateError('Incomplete catalog page for $destinationSlug');
    }
    offset += page.items.length;
  }
  return (slugs: slugs, bySlug: bySlug);
}

/// Load primary destination places plus optional companion destinations.
///
/// Missing companion destinations (404 / empty) are ignored so thin staging
/// catalogs still work.
Future<({Set<String> slugs, Map<String, PlaceListItem> bySlug})>
    loadPublishedCatalogCoverage(
  HelmApiClient client, {
  required String primaryDestinationSlug,
  List<String> companionDestinationSlugs = const [],
}) async {
  final slugs = <String>{};
  final bySlug = <String, PlaceListItem>{};

  Future<void> merge(String destinationSlug) async {
    try {
      final page = await loadPublishedPlacesForDestination(
        client,
        destinationSlug: destinationSlug,
      );
      slugs.addAll(page.slugs);
      bySlug.addAll(page.bySlug);
    } catch (_) {
      // Companion destinations may be absent until catalog import/publish.
    }
  }

  await merge(primaryDestinationSlug);
  for (final slug in companionDestinationSlugs) {
    if (slug == primaryDestinationSlug) continue;
    await merge(slug);
  }
  return (slugs: slugs, bySlug: bySlug);
}
