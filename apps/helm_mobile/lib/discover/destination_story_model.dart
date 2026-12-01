import '../widgets/helm_editorial_row.dart';
import 'destination_list_item.dart';
import 'explore_search.dart';
import 'place_list_item.dart';

/// Normalized destination storytelling content for [DestinationStoryTemplate].
///
/// Adapters own grouping, planner eligibility, and catalog → story mapping.
/// The template must not hardcode destination names, stories, or layout rules.
class DestinationStoryModel {
  const DestinationStoryModel({
    required this.storyKey,
    required this.titleEn,
    this.titleAr,
    this.heroImageUrl,
    this.heroImageAlt,
    this.tagline,
    this.introduction,
    this.areas = const [],
    this.interests = const [],
    this.places = const [],
    this.showBuildCta = false,
  });

  /// Stable key segment (slug or group id) for widget keys.
  final String storyKey;

  final String titleEn;
  final String? titleAr;

  /// Catalog cover URL when resolvable; null → compact editorial header.
  final String? heroImageUrl;
  final String? heroImageAlt;

  /// Traveler-facing tagline (from summary when suitable).
  final String? tagline;

  /// Traveler-facing short introduction (from description when suitable).
  final String? introduction;

  /// Published cities/areas for "Different sides of …".
  final List<DestinationStoryArea> areas;

  /// Photographic interest categories derived from [places].
  final List<DestinationStoryInterest> interests;

  /// Published places already loaded for this story (browse + interests).
  final List<PlaceListItem> places;

  final bool showBuildCta;

  bool get hasHero => helmResolvableMediaUrl(heroImageUrl);

  bool get hasAreas => areas.isNotEmpty;

  bool get hasInterests => interests.isNotEmpty;

  bool get hasPlaces => places.isNotEmpty;

  bool get showExplorePlaces => hasPlaces;
}

/// One area card in the horizontally scrollable "Different sides" row.
class DestinationStoryArea {
  const DestinationStoryArea({
    required this.slug,
    required this.nameEn,
    this.nameAr,
    this.imageUrl,
    this.imageAlt,
  });

  final String slug;
  final String nameEn;
  final String? nameAr;
  final String? imageUrl;
  final String? imageAlt;

  factory DestinationStoryArea.fromListItem(DestinationListItem item) {
    return DestinationStoryArea(
      slug: item.slug,
      nameEn: item.nameEn,
      nameAr: item.nameAr,
      imageUrl: item.coverImageUrl,
      imageAlt: item.availableCoverAlt,
    );
  }
}

/// Tappable interest category backed by real published places.
class DestinationStoryInterest {
  const DestinationStoryInterest({
    required this.lookingFor,
    required this.labelEn,
    required this.places,
    this.imageUrl,
    this.imageAlt,
  });

  final ExploreLookingFor lookingFor;
  final String labelEn;
  final List<PlaceListItem> places;
  final String? imageUrl;
  final String? imageAlt;
}

/// True when [raw] reads like internal/import catalog copy.
///
/// Flagged for future editorial cleanup in the catalog — callers must not
/// invent replacements or write back to the database.
bool looksLikeInternalCatalogDescription(String? raw) {
  final text = raw?.trim();
  if (text == null || text.isEmpty) return false;
  final lower = text.toLowerCase();
  const fragments = <String>[
    ' staging',
    'staging ',
    'fixture',
    'placeholder',
    'lorem ipsum',
    'todo:',
    'tbd',
    'import draft',
    'smoke draft',
    'test place',
    ' lead', // e.g. "… hotel lead"
  ];
  for (final fragment in fragments) {
    if (lower.contains(fragment)) return true;
  }
  if (lower.endsWith(' lead')) return true;
  // Underscored machine tags as whole-line copy.
  if (RegExp(r'^[a-z0-9]+(_[a-z0-9]+)+$').hasMatch(lower)) return true;
  return false;
}

/// True when [raw] is suitable as traveler-facing editorial copy.
///
/// Omits blank, duplicate-ready, operational/planner language, and copy that
/// [looksLikeInternalCatalogDescription] (left in the catalog for cleanup).
bool isTravelerFacingEditorialCopy(String? raw) {
  final text = raw?.trim();
  if (text == null || text.isEmpty) return false;
  if (looksLikeInternalCatalogDescription(text)) return false;
  final lower = text.toLowerCase();
  const bannedFragments = <String>[
    'build my trip',
    'build my journey',
    'overnight bases',
    'when published',
    'day visits until',
    'appear when published',
    'browse istanbul now',
    'planner',
    'catalog',
    'lodging is published',
    'lodging is live',
  ];
  for (final fragment in bannedFragments) {
    if (lower.contains(fragment)) return false;
  }
  return true;
}

/// Prefer English summary/description for editorial slots; omit unsuitable copy.
({String? tagline, String? introduction}) travelerEditorialCopy({
  String? summaryEn,
  String? summaryAr,
  String? descriptionEn,
  String? descriptionAr,
}) {
  String? pick(String? en, String? ar) {
    if (isTravelerFacingEditorialCopy(en)) return en!.trim();
    if (isTravelerFacingEditorialCopy(ar)) return ar!.trim();
    return null;
  }

  final tagline = pick(summaryEn, summaryAr);
  var introduction = pick(descriptionEn, descriptionAr);
  if (introduction != null &&
      tagline != null &&
      introduction.trim() == tagline.trim()) {
    introduction = null;
  }
  return (tagline: tagline, introduction: introduction);
}

/// Derive photographic interest cards from already-loaded places.
///
/// Categories without a resolvable cover image are omitted.
List<DestinationStoryInterest> destinationStoryInterestsFromPlaces(
  Iterable<PlaceListItem> places,
) {
  final byLookingFor = <ExploreLookingFor, List<PlaceListItem>>{};
  for (final place in places) {
    final category = place.category.trim().toLowerCase();
    if (category.isEmpty) continue;
    for (final entry in exploreLookingForCategories.entries) {
      if (!entry.value.contains(category)) continue;
      (byLookingFor[entry.key] ??= <PlaceListItem>[]).add(place);
      break;
    }
  }

  final interests = <DestinationStoryInterest>[];
  for (final lookingFor in ExploreLookingFor.values) {
    final groupPlaces = byLookingFor[lookingFor];
    if (groupPlaces == null || groupPlaces.isEmpty) continue;
    PlaceListItem? coverPlace;
    for (final place in groupPlaces) {
      if (helmResolvableMediaUrl(place.coverImageUrl)) {
        coverPlace = place;
        break;
      }
    }
    if (coverPlace == null) continue;
    interests.add(
      DestinationStoryInterest(
        lookingFor: lookingFor,
        labelEn: exploreLookingForLabels[lookingFor]!,
        places: List<PlaceListItem>.unmodifiable(groupPlaces),
        imageUrl: coverPlace.coverImageUrl,
        imageAlt: coverPlace.availableCoverAlt ?? coverPlace.nameEn,
      ),
    );
  }
  return interests;
}

/// Places matching a looking-for group (client-side filter of loaded rows).
List<PlaceListItem> placesForLookingFor(
  Iterable<PlaceListItem> places,
  ExploreLookingFor lookingFor,
) {
  final categories = exploreLookingForCategories[lookingFor]!;
  return [
    for (final place in places)
      if (categories.contains(place.category.trim().toLowerCase())) place,
  ];
}
