import 'package:helm_api_client/helm_api_client.dart';

import 'destination_group.dart';
import 'destination_list_item.dart';
import 'explore_search.dart';
import 'place_list_item.dart';

const int exploreDestinationPageSize = 12;
const int explorePlacePageSize = 20;
const int exploreCatalogPageSize = 100;

/// Public package list is hard-capped. At the cap the client cannot tell
/// whether rows were cut off, so client-side package filters are skipped.
const int explorePackageListCap = 100;

class ExploreEntityResult<T> {
  const ExploreEntityResult({
    required this.applicable,
    required this.items,
    required this.total,
    required this.nextOffset,
    required this.localComplete,
    this.error,
  });

  const ExploreEntityResult.omitted()
      : applicable = false,
        items = const [],
        total = 0,
        nextOffset = 0,
        localComplete = true,
        error = null;

  final bool applicable;
  final List<T> items;
  final int total;
  final int nextOffset;

  /// [items] is the full filtered set. The UI pages it locally.
  final bool localComplete;
  final Object? error;

  bool get canLoadMore =>
      applicable && error == null && !localComplete && nextOffset < total;
}

class ExploreSearchResults {
  const ExploreSearchResults({
    required this.destinations,
    required this.places,
    required this.packages,
  });

  final ExploreEntityResult<DestinationListItem> destinations;
  final ExploreEntityResult<PlaceListItem> places;
  final ExploreEntityResult<ExplorePackageHit> packages;

  bool get hasVisibleResults =>
      destinations.items.isNotEmpty ||
      places.items.isNotEmpty ||
      packages.items.isNotEmpty;

  bool get hasError =>
      destinations.error != null || places.error != null || packages.error != null;
}

class ExploreSearchSession {
  ExploreSearchSession({
    required this.client,
    required this.query,
    required this.filters,
  });

  final HelmApiClient client;
  final String query;
  final ExploreSearchFilters filters;

  ExploreSearchResults? results;
  List<DestinationListItem>? _directory;

  Future<ExploreSearchResults> load({required bool Function() cancelled}) async {
    final destinations = await _loadDestinations(cancelled: cancelled);
    if (cancelled()) return _partial(destinations: destinations);
    final places = await _loadPlaces(cancelled: cancelled);
    if (cancelled()) return _partial(destinations: destinations, places: places);
    final packages = await _loadPackages(cancelled: cancelled);
    final loaded = ExploreSearchResults(
      destinations: destinations,
      places: places,
      packages: packages,
    );
    results = loaded;
    return loaded;
  }

  ExploreSearchResults _partial({
    ExploreEntityResult<DestinationListItem>? destinations,
    ExploreEntityResult<PlaceListItem>? places,
  }) {
    return ExploreSearchResults(
      destinations: destinations ?? const ExploreEntityResult.omitted(),
      places: places ?? const ExploreEntityResult.omitted(),
      packages: const ExploreEntityResult.omitted(),
    );
  }

  Future<void> loadMoreDestinations({required bool Function() cancelled}) async {
    final current = results?.destinations;
    if (current == null || !current.canLoadMore || cancelled()) return;
    try {
      final page = await _destinationPage(
        offset: current.nextOffset,
        limit: exploreDestinationPageSize,
      );
      if (cancelled()) return;
      final nextOffset = page.items.isEmpty
          ? page.total
          : current.nextOffset + page.items.length;
      results = ExploreSearchResults(
        destinations: ExploreEntityResult(
          applicable: true,
          items: dedupeDestinations([...current.items, ...page.items]),
          total: page.total,
          nextOffset: nextOffset,
          localComplete: false,
        ),
        places: results!.places,
        packages: results!.packages,
      );
    } catch (error) {
      if (cancelled()) return;
      results = ExploreSearchResults(
        destinations: ExploreEntityResult(
          applicable: true,
          items: current.items,
          total: current.total,
          nextOffset: current.nextOffset,
          localComplete: false,
          error: error,
        ),
        places: results!.places,
        packages: results!.packages,
      );
    }
  }

  Future<void> loadMorePlaces({required bool Function() cancelled}) async {
    final current = results?.places;
    if (current == null || !current.canLoadMore || cancelled()) return;
    final plan = buildPlaceFetchPlan(filters, query);
    if (plan.mode != PlaceFetchMode.single ||
        plan.queries.length != 1 ||
        plan.andUnions.isNotEmpty ||
        plan.intersect.isNotEmpty) {
      return;
    }
    try {
      final page = await _placePage(
        plan.queries.single,
        offset: current.nextOffset,
        limit: explorePlacePageSize,
      );
      if (cancelled()) return;
      final merged = mergePlaces(
        [...current.items, ...page.items],
        byRating: filters.sort == ExplorePlaceSort.rating,
      );
      final nextOffset = page.items.isEmpty
          ? page.total
          : current.nextOffset + page.items.length;
      results = ExploreSearchResults(
        destinations: results!.destinations,
        places: ExploreEntityResult(
          applicable: true,
          items: merged,
          total: page.total,
          nextOffset: nextOffset,
          localComplete: false,
        ),
        packages: results!.packages,
      );
    } catch (error) {
      if (cancelled()) return;
      results = ExploreSearchResults(
        destinations: results!.destinations,
        places: ExploreEntityResult(
          applicable: true,
          items: current.items,
          total: current.total,
          nextOffset: current.nextOffset,
          localComplete: false,
          error: error,
        ),
        packages: results!.packages,
      );
    }
  }

  Future<ExploreEntityResult<DestinationListItem>> _loadDestinations({
    required bool Function() cancelled,
  }) async {
    if (!destinationsAcceptFilters(filters)) {
      return const ExploreEntityResult.omitted();
    }
    try {
      if (filters.destinationSlug != null) {
        final one = await _destinationBySlug(filters.destinationSlug!);
        if (cancelled()) return const ExploreEntityResult.omitted();
        final matched = one != null &&
                destinationTextMatches(one, query) &&
                destinationPassesFilters(one, filters)
            ? [one]
            : const <DestinationListItem>[];
        return ExploreEntityResult(
          applicable: true,
          items: matched,
          total: matched.length,
          nextOffset: matched.length,
          localComplete: true,
        );
      }

      if (destinationsNeedFullRead(filters)) {
        final pages = await _allDestinations(
          q: query.isEmpty ? null : query,
          cancelled: cancelled,
        );
        if (cancelled()) return const ExploreEntityResult.omitted();
        final withGroups = await _withGroupMembers(pages, cancelled: cancelled);
        final filtered = [
          for (final item in withGroups)
            if (destinationPassesFilters(item, filters)) item,
        ];
        final unique = dedupeDestinations(filtered);
        return ExploreEntityResult(
          applicable: true,
          items: unique,
          total: unique.length,
          nextOffset: unique.length,
          localComplete: true,
        );
      }

      final page = await _destinationPage(offset: 0, limit: exploreDestinationPageSize);
      if (cancelled()) return const ExploreEntityResult.omitted();
      final withGroups = await _withGroupMembers(page.items, cancelled: cancelled);
      return ExploreEntityResult(
        applicable: true,
        items: dedupeDestinations(withGroups),
        total: page.total,
        nextOffset: page.items.length,
        localComplete: false,
      );
    } catch (error) {
      return ExploreEntityResult(
        applicable: true,
        items: const [],
        total: 0,
        nextOffset: 0,
        localComplete: true,
        error: error,
      );
    }
  }

  Future<ExploreEntityResult<PlaceListItem>> _loadPlaces({
    required bool Function() cancelled,
  }) async {
    final plan = buildPlaceFetchPlan(filters, query);
    if (!plan.applicable) return const ExploreEntityResult.omitted();
    if (plan.isEmptyMatch) {
      return const ExploreEntityResult(
        applicable: true,
        items: [],
        total: 0,
        nextOffset: 0,
        localComplete: true,
      );
    }
    final byRating = filters.sort == ExplorePlaceSort.rating;
    try {
      final singlePage = plan.mode == PlaceFetchMode.single &&
          plan.queries.length == 1 &&
          plan.andUnions.isEmpty &&
          plan.intersect.isEmpty;
      if (singlePage) {
        final page = await _placePage(
          plan.queries.single,
          offset: 0,
          limit: explorePlacePageSize,
        );
        return ExploreEntityResult(
          applicable: true,
          items: page.items,
          total: page.total,
          nextOffset: page.items.length,
          localComplete: false,
        );
      }

      final groups = <List<PlaceListItem>>[];
      for (final placeQuery in plan.queries) {
        if (cancelled()) return const ExploreEntityResult.omitted();
        groups.add(await _allPlaces(placeQuery, cancelled: cancelled));
      }
      var merged = plan.mode == PlaceFetchMode.intersect
          ? mergePlaces(intersectPlaces(groups), byRating: byRating)
          : mergePlaces(groups.expand((group) => group), byRating: byRating);
      if (plan.intersect.isNotEmpty) {
        final sets = <List<PlaceListItem>>[];
        for (final placeQuery in plan.intersect) {
          if (cancelled()) return const ExploreEntityResult.omitted();
          sets.add(await _allPlaces(placeQuery, cancelled: cancelled));
        }
        final allowed = intersectPlaces(sets).map((place) => place.id).toSet();
        merged = [
          for (final place in merged)
            if (allowed.contains(place.id)) place,
        ];
      }
      for (final union in plan.andUnions) {
        if (cancelled()) return const ExploreEntityResult.omitted();
        final sets = <List<PlaceListItem>>[];
        for (final placeQuery in union) {
          if (cancelled()) return const ExploreEntityResult.omitted();
          sets.add(await _allPlaces(placeQuery, cancelled: cancelled));
        }
        final allowed = sets.expand((places) => places).map((place) => place.id).toSet();
        merged = [
          for (final place in merged)
            if (allowed.contains(place.id)) place,
        ];
      }
      merged = mergePlaces(merged, byRating: byRating);
      return ExploreEntityResult(
        applicable: true,
        items: merged,
        total: merged.length,
        nextOffset: merged.length,
        localComplete: true,
      );
    } catch (error) {
      return ExploreEntityResult(
        applicable: true,
        items: const [],
        total: 0,
        nextOffset: 0,
        localComplete: true,
        error: error,
      );
    }
  }

  Future<ExploreEntityResult<ExplorePackageHit>> _loadPackages({
    required bool Function() cancelled,
  }) async {
    if (!packagesAcceptFilters(filters)) {
      return const ExploreEntityResult.omitted();
    }
    try {
      final response = await client.listPackages();
      if (cancelled()) return const ExploreEntityResult.omitted();
      final raw = response['items'];
      final rows = raw is List ? raw.whereType<Map>().toList(growable: false) : const [];
      final needsCompleteSet = query.trim().isNotEmpty ||
          filters.countryCode != null ||
          filters.destinationSlug != null ||
          filters.interests.isNotEmpty;
      if (rows.length >= explorePackageListCap && needsCompleteSet) {
        return ExploreEntityResult(
          applicable: true,
          items: const [],
          total: 0,
          nextOffset: 0,
          localComplete: true,
          error: StateError('package-list-capped'),
        );
      }
      final parsed = [
        for (final row in rows)
          if (ExplorePackageHit.tryParse(Map<String, dynamic>.from(row))
              case final hit?)
            hit,
      ];
      Map<String, DestinationListItem> directory = const {};
      if (filters.countryCode != null || filters.interests.isNotEmpty) {
        directory = await _destinationDirectory(cancelled: cancelled);
        if (cancelled()) return const ExploreEntityResult.omitted();
      }
      final matched = [
        for (final package in parsed)
          if (packagePassesFilters(
            package: package,
            filters: filters,
            query: query,
            destinationsBySlug: directory,
          ))
            package,
      ];
      return ExploreEntityResult(
        applicable: true,
        items: matched,
        total: matched.length,
        nextOffset: matched.length,
        localComplete: true,
      );
    } catch (error) {
      return ExploreEntityResult(
        applicable: true,
        items: const [],
        total: 0,
        nextOffset: 0,
        localComplete: true,
        error: error,
      );
    }
  }

  Future<({List<DestinationListItem> items, int total})> _destinationPage({
    required int offset,
    required int limit,
  }) async {
    final response = await client.listDestinations(
      q: query.isEmpty ? null : query,
      country: filters.countryCode,
      featured: filters.helmsPicks ? true : null,
      limit: limit,
      offset: offset,
    );
    return (
      items: DestinationListItem.parseItems(response),
      total: _total(response, 0),
    );
  }

  Future<List<DestinationListItem>> _allDestinations({
    String? q,
    required bool Function() cancelled,
  }) async {
    final all = <DestinationListItem>[];
    var offset = 0;
    var total = 1;
    while (offset < total) {
      if (cancelled()) return all;
      final response = await client.listDestinations(
        q: q,
        country: filters.countryCode,
        featured: filters.helmsPicks ? true : null,
        limit: exploreCatalogPageSize,
        offset: offset,
      );
      final page = DestinationListItem.parseItems(response);
      total = _total(response, page.length);
      all.addAll(page);
      if (page.isEmpty) break;
      offset += page.length;
    }
    return dedupeDestinations(all);
  }

  Future<List<DestinationListItem>> _withGroupMembers(
    List<DestinationListItem> items, {
    required bool Function() cancelled,
  }) async {
    if (query.trim().isEmpty) return items;
    final groups = [
      for (final group in destinationGroupDefinitions)
        if (destinationGroupMatchesQuery(group, query)) group,
    ];
    if (groups.isEmpty) return items;
    final merged = [...items];
    final seen = {for (final item in items) item.slug.trim().toLowerCase()};
    for (final group in groups) {
      for (final slug in group.memberSlugs) {
        if (!seen.add(slug)) continue;
        if (cancelled()) return merged;
        final member = await _destinationBySlug(slug);
        if (member == null) continue;
        if (filters.helmsPicks && !member.isFeatured) continue;
        final country = filters.countryCode?.trim().toUpperCase();
        if (country != null &&
            country.isNotEmpty &&
            member.countryCode?.trim().toUpperCase() != country) {
          continue;
        }
        merged.add(member);
      }
    }
    return merged;
  }

  Future<DestinationListItem?> _destinationBySlug(String slug) async {
    try {
      final json = await client.getDestination(slug);
      return DestinationListItem.fromJson(json);
    } catch (_) {
      return null;
    }
  }

  Future<Map<String, DestinationListItem>> _destinationDirectory({
    required bool Function() cancelled,
  }) async {
    final cached = _directory;
    if (cached != null) {
      return {for (final item in cached) item.slug.trim().toLowerCase(): item};
    }
    final all = <DestinationListItem>[];
    var offset = 0;
    var total = 1;
    while (offset < total) {
      if (cancelled()) break;
      final response = await client.listDestinations(
        limit: exploreCatalogPageSize,
        offset: offset,
      );
      final page = DestinationListItem.parseItems(response);
      total = _total(response, page.length);
      all.addAll(page);
      if (page.isEmpty) break;
      offset += page.length;
    }
    final unique = dedupeDestinations(all);
    _directory = unique;
    return {for (final item in unique) item.slug.trim().toLowerCase(): item};
  }

  Future<({List<PlaceListItem> items, int total})> _placePage(
    PlaceSearchQuery placeQuery, {
    required int offset,
    required int limit,
  }) async {
    final response = await client.listCatalogPlaces(
      category: placeQuery.category,
      subcategory: placeQuery.subcategory,
      tag: placeQuery.tag,
      country: placeQuery.country,
      destinationSlug: placeQuery.destinationSlug,
      q: placeQuery.q,
      featured: placeQuery.featured,
      minRating: placeQuery.minRating,
      sort: placeQuery.sort,
      limit: limit,
      offset: offset,
    );
    return (
      items: _parsePlaces(response),
      total: _total(response, 0),
    );
  }

  Future<List<PlaceListItem>> _allPlaces(
    PlaceSearchQuery placeQuery, {
    required bool Function() cancelled,
  }) async {
    final all = <PlaceListItem>[];
    var offset = 0;
    var total = 1;
    while (offset < total) {
      if (cancelled()) return all;
      final page = await _placePage(
        placeQuery,
        offset: offset,
        limit: exploreCatalogPageSize,
      );
      total = page.total;
      all.addAll(page.items);
      if (page.items.isEmpty) break;
      offset += page.items.length;
    }
    return all;
  }
}

List<PlaceListItem> _parsePlaces(Map<String, dynamic> response) {
  final raw = response['items'];
  if (raw is! List) return const [];
  final items = <PlaceListItem>[];
  for (final entry in raw) {
    if (entry is! Map) continue;
    final map = Map<String, dynamic>.from(entry);
    if (map['id'] is! String ||
        map['slug'] is! String ||
        map['nameEn'] is! String ||
        map['category'] is! String) {
      continue;
    }
    items.add(PlaceListItem.fromJson(map));
  }
  return items;
}

int _total(Map<String, dynamic> response, int fallback) {
  final total = response['total'];
  if (total is int) return total;
  if (total is num) return total.toInt();
  return fallback;
}

Future<ExploreSearchFacets> loadExploreSearchFacets(HelmApiClient client) async {
  final destinations = <DestinationListItem>[];
  var offset = 0;
  var total = 1;
  while (offset < total) {
    final response = await client.listDestinations(
      limit: exploreCatalogPageSize,
      offset: offset,
    );
    final page = DestinationListItem.parseItems(response);
    total = _total(response, page.length);
    destinations.addAll(page);
    if (page.isEmpty) break;
    offset += page.length;
  }

  final places = <PlaceListItem>[];
  offset = 0;
  total = 1;
  while (offset < total) {
    final response = await client.listCatalogPlaces(
      limit: exploreCatalogPageSize,
      offset: offset,
    );
    final page = _parsePlaces(response);
    total = _total(response, page.length);
    places.addAll(page);
    if (page.isEmpty) break;
    offset += page.length;
  }

  final tagLabels = <String, String>{};
  try {
    final response = await client.listCatalogTags();
    final raw = response['items'];
    if (raw is List) {
      for (final entry in raw) {
        if (entry is! Map) continue;
        final map = Map<String, dynamic>.from(entry);
        final slug = map['slug'];
        final name = map['nameEn'];
        if (slug is String && name is String && name.trim().isNotEmpty) {
          tagLabels[slug.trim().toLowerCase()] = name.trim();
        }
      }
    }
  } catch (_) {
    // Slug labels still work when the tag dictionary is unavailable.
  }

  return buildExploreSearchFacets(
    destinations: dedupeDestinations(destinations),
    places: places,
    tagLabels: tagLabels,
  );
}
