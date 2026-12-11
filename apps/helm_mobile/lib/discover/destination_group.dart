/// Client-side destination grouping for Explore browse (no catalog mutation).
///
/// Leaf destinations remain the catalog truth. Groups only organize published
/// members for traveler browsing. Planning eligibility stays separate.
library;

import 'destination_list_item.dart';

/// Whether the group represents a country or a region within a country.
enum DestinationGroupKind { country, region }

/// Static Explore group definition keyed by stable [id].
class DestinationGroupDefinition {
  const DestinationGroupDefinition({
    required this.id,
    required this.labelEn,
    required this.kind,
    required this.memberSlugs,
    this.countryCode,
    this.summaryEn,
    this.plannableMemberSlugs = const {},
  });

  final String id;
  final String labelEn;
  final DestinationGroupKind kind;

  /// ISO country when the group maps cleanly (TR, ID); optional for regions.
  final String? countryCode;

  /// Ordered catalog destination slugs that belong in this group.
  final List<String> memberSlugs;

  /// Members that may start Build planning today.
  final Set<String> plannableMemberSlugs;

  final String? summaryEn;

  bool get isRegion => kind == DestinationGroupKind.region;
}

/// Traveler-facing groups. Only published members appear in Explore.
const destinationGroupDefinitions = <DestinationGroupDefinition>[
  DestinationGroupDefinition(
    id: 'turkiye',
    labelEn: 'Türkiye',
    kind: DestinationGroupKind.country,
    countryCode: 'TR',
    memberSlugs: ['istanbul', 'trabzon', 'cappadocia'],
    // Istanbul packages/demo exist; Explore→Build planner allowlist is Ubud-only.
    plannableMemberSlugs: {},
    summaryEn:
        'Browse Istanbul now. Trabzon and Cappadocia appear when published.',
  ),
  DestinationGroupDefinition(
    id: 'bali',
    labelEn: 'Bali, Indonesia',
    kind: DestinationGroupKind.region,
    countryCode: 'ID',
    memberSlugs: ['ubud', 'uluwatu', 'canggu', 'seminyak'],
    plannableMemberSlugs: {'ubud', 'uluwatu', 'canggu', 'seminyak'},
    summaryEn:
        'Build my trip opens from any Bali area. Overnight bases today are '
        'Ubud and Uluwatu when lodging is published; Canggu and Seminyak are '
        'day visits until overnight lodging is live.',
  ),
  DestinationGroupDefinition(
    id: 'thailand',
    labelEn: 'Thailand',
    kind: DestinationGroupKind.country,
    countryCode: 'TH',
    memberSlugs: [
      'bangkok',
      'phuket',
      'chiang-mai',
      'krabi',
      'koh-phi-phi',
      'pattaya',
    ],
    // Journey freeze: only Bangkok + Phuket are traveler-plannable until
    // persona smoke + commercial loop are green (thailand-journey-readiness.md).
    plannableMemberSlugs: {'bangkok', 'phuket'},
  ),
];

/// Resolved group with only destinations present in the published catalog.
class DestinationGroupView {
  const DestinationGroupView({
    required this.definition,
    required this.members,
    this.countryCoverImageUrl,
  });

  final DestinationGroupDefinition definition;
  final List<DestinationListItem> members;

  /// Optional first-class country cover URL (mobile platform resolution).
  final String? countryCoverImageUrl;

  String get id => definition.id;
  String get labelEn => definition.labelEn;
  DestinationGroupKind get kind => definition.kind;
  String? get countryCode => definition.countryCode;
  String? get summaryEn => definition.summaryEn;

  bool get hasMembers => members.isNotEmpty;

  /// Prefer country cover when present; else first member cover.
  String? get coverImageUrl {
    final countryCover = countryCoverImageUrl?.trim();
    if (countryCover != null && countryCover.isNotEmpty) return countryCover;
    for (final member in members) {
      final url = member.coverImageUrl?.trim();
      if (url != null && url.isNotEmpty) return url;
    }
    return null;
  }
}

DestinationGroupDefinition? destinationGroupById(String id) {
  final normalized = id.trim().toLowerCase();
  for (final group in destinationGroupDefinitions) {
    if (group.id == normalized) return group;
  }
  return null;
}

DestinationGroupDefinition? destinationGroupForSlug(String slug) {
  final normalized = slug.trim().toLowerCase();
  for (final group in destinationGroupDefinitions) {
    if (group.memberSlugs.contains(normalized)) return group;
  }
  return null;
}

/// True when [slug] can open the Bali multi-area route-intent Build path.
bool isBaliRouteIntentEntrySlug(String slug) {
  final group = destinationGroupForSlug(slug);
  if (group == null || group.id != 'bali') return false;
  return group.plannableMemberSlugs.contains(slug.trim().toLowerCase()) ||
      group.memberSlugs.contains(slug.trim().toLowerCase());
}

/// Build group cards from published destinations. Empty groups are omitted.
///
/// [countryCoverByCode] maps ISO country codes (uppercase) to resolved country
/// cover URLs. When present, those prefer over member destination covers.
List<DestinationGroupView> buildDestinationGroupViews(
  Iterable<DestinationListItem> published, {
  Map<String, String>? countryCoverByCode,
}) {
  final bySlug = <String, DestinationListItem>{
    for (final item in published) item.slug.trim().toLowerCase(): item,
  };
  final views = <DestinationGroupView>[];
  for (final definition in destinationGroupDefinitions) {
    final members = <DestinationListItem>[];
    for (final slug in definition.memberSlugs) {
      final item = bySlug[slug];
      if (item != null) members.add(item);
    }
    if (members.isEmpty) continue;
    final code = definition.countryCode?.trim().toUpperCase();
    final countryCover =
        code == null || countryCoverByCode == null
            ? null
            : countryCoverByCode[code];
    views.add(
      DestinationGroupView(
        definition: definition,
        members: members,
        countryCoverImageUrl: countryCover,
      ),
    );
  }
  return views;
}

/// Destinations that are not members of any defined group.
List<DestinationListItem> ungroupedDestinations(
  Iterable<DestinationListItem> published,
) {
  final grouped = <String>{
    for (final group in destinationGroupDefinitions) ...group.memberSlugs,
  };
  return [
    for (final item in published)
      if (!grouped.contains(item.slug.trim().toLowerCase())) item,
  ];
}

/// Match a search query against a group label or member name/slug.
bool destinationGroupMatchesQuery(
  DestinationGroupDefinition group,
  String query, {
  Iterable<DestinationListItem> publishedMembers = const [],
}) {
  final q = query.trim().toLowerCase();
  if (q.isEmpty) return true;
  if (group.labelEn.toLowerCase().contains(q)) return true;
  if (group.id.contains(q)) return true;
  for (final slug in group.memberSlugs) {
    if (slug.contains(q)) return true;
  }
  for (final member in publishedMembers) {
    if (member.nameEn.toLowerCase().contains(q)) return true;
    final ar = member.nameAr?.toLowerCase();
    if (ar != null && ar.contains(q)) return true;
  }
  return false;
}

/// Human label for a Bali area slug used in route intent / summary chips.
String baliAreaLabelForSlug(String slug) {
  switch (slug.trim().toLowerCase()) {
    case 'koh-phi-phi':
      return 'Koh Phi Phi';
    case 'ubud':
      return 'Ubud';
    case 'uluwatu':
      return 'Uluwatu';
    case 'canggu':
      return 'Canggu';
    case 'seminyak':
      return 'Seminyak';
    default:
      final trimmed = slug.trim();
      if (trimmed.isEmpty) return 'Area';
      return trimmed[0].toUpperCase() + trimmed.substring(1);
  }
}
