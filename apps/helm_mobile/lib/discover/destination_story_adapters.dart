import 'destination_detail.dart';
import 'destination_group.dart';
import 'destination_list_item.dart';
import 'destination_story_model.dart';
import 'place_list_item.dart';

/// Adapt a published destination group into storytelling content.
///
/// Keeps client-side grouping and planner eligibility here so a future
/// database hierarchy can replace this without changing the template.
DestinationStoryModel destinationStoryFromGroup({
  required DestinationGroupView group,
  List<PlaceListItem> places = const [],
  bool showBuildCta = false,
}) {
  final copy = travelerEditorialCopy(summaryEn: group.summaryEn);
  return DestinationStoryModel(
    storyKey: group.id,
    titleEn: group.labelEn,
    heroImageUrl: group.coverImageUrl,
    heroImageAlt: _firstMemberCoverAlt(group.members),
    tagline: copy.tagline,
    introduction: copy.introduction,
    areas: [
      for (final member in group.members)
        DestinationStoryArea.fromListItem(member),
    ],
    interests: destinationStoryInterestsFromPlaces(places),
    places: List<PlaceListItem>.unmodifiable(places),
    showBuildCta: showBuildCta,
  );
}

/// Adapt a leaf destination overview into storytelling content.
DestinationStoryModel destinationStoryFromOverview({
  required DestinationDetail detail,
  List<PlaceListItem> places = const [],
  List<DestinationStoryArea> siblingAreas = const [],
  bool showBuildCta = false,
  String? fallbackHeroImageUrl,
  String? fallbackHeroImageAlt,
}) {
  final copy = travelerEditorialCopy(
    summaryEn: detail.summaryEn,
    summaryAr: detail.summaryAr,
    descriptionEn: detail.descriptionEn,
    descriptionAr: detail.descriptionAr,
  );
  final heroUrl = detail.coverImageUrl ?? fallbackHeroImageUrl;
  final heroAlt = detail.availableCoverAlt ?? fallbackHeroImageAlt;

  return DestinationStoryModel(
    storyKey: detail.slug,
    titleEn: detail.nameEn,
    titleAr: detail.nameAr,
    heroImageUrl: heroUrl,
    heroImageAlt: heroAlt,
    tagline: copy.tagline,
    introduction: copy.introduction,
    areas: siblingAreas,
    interests: destinationStoryInterestsFromPlaces(places),
    places: List<PlaceListItem>.unmodifiable(places),
    showBuildCta: showBuildCta,
  );
}

String? _firstMemberCoverAlt(List<DestinationListItem> members) {
  for (final member in members) {
    final alt = member.availableCoverAlt;
    if (alt != null && alt.isNotEmpty) return alt;
    if (member.coverImageUrl != null && member.coverImageUrl!.trim().isNotEmpty) {
      return member.nameEn;
    }
  }
  return null;
}
