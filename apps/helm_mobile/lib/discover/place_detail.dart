import 'explore_search.dart';
import 'place_list_item.dart';

/// True when [category] is Explore dining (restaurant / cafe).
bool isDiningPlaceCategory(String category) {
  final normalized = category.trim().toLowerCase();
  return exploreLookingForCategories[ExploreLookingFor.dining]!
      .contains(normalized);
}

/// True when [error] looks like a generated-client 404 from `getCatalogPlace`.
bool isPlaceNotFoundError(Object error) {
  return error.toString().contains(' failed: 404');
}

/// Dining-shaped `details` from `GET /v1/catalog/places/{slug}`.
class PlaceDiningDetails {
  const PlaceDiningDetails({
    this.cuisineTypes = const [],
    this.mealTypes = const [],
    this.dietaryOptions = const [],
    this.openingHoursSummary,
  });

  final List<String> cuisineTypes;
  final List<String> mealTypes;
  final List<String> dietaryOptions;

  /// Traveler-facing hours line when hours can be summarized; otherwise null.
  final String? openingHoursSummary;

  factory PlaceDiningDetails.fromJson(Map<String, dynamic> json) {
    return PlaceDiningDetails(
      cuisineTypes: _stringList(json['cuisineTypes']),
      mealTypes: _stringList(json['mealTypes']),
      dietaryOptions: _stringList(json['dietaryOptions']),
      openingHoursSummary: summarizeOpeningHours(json['openingHours']),
    );
  }
}

/// Published place detail for Discover dining (and shared list fields).
class PlaceDetail {
  const PlaceDetail({
    required this.id,
    required this.slug,
    required this.nameEn,
    required this.category,
    required this.status,
    this.nameAr,
    this.subcategory,
    this.destinationSlug,
    this.countryCode,
    this.isFeatured = false,
    this.ratingValue,
    this.ratingScale,
    this.ratingSource,
    this.shortDescriptionEn,
    this.shortDescriptionAr,
    this.descriptionEn,
    this.descriptionAr,
    this.websiteUrl,
    this.addressText,
    this.coverImageUrl,
    this.coverAltEn,
    this.coverAltAr,
    this.tags = const [],
    this.dining,
  });

  final String id;
  final String slug;
  final String nameEn;
  final String? nameAr;
  final String category;
  final String? subcategory;
  final String? destinationSlug;
  final String? countryCode;
  final bool isFeatured;
  final double? ratingValue;
  final double? ratingScale;
  final String? ratingSource;
  final String? shortDescriptionEn;
  final String? shortDescriptionAr;
  final String? descriptionEn;
  final String? descriptionAr;
  final String? websiteUrl;
  final String? addressText;
  final String? coverImageUrl;
  final String? coverAltEn;
  final String? coverAltAr;
  final List<String> tags;
  final PlaceDiningDetails? dining;
  final String status;

  bool get isDining => isDiningPlaceCategory(category);

  /// Prefer English short description; fall back to Arabic.
  String? get availableShortDescription {
    final en = shortDescriptionEn?.trim();
    if (en != null && en.isNotEmpty) return en;
    final ar = shortDescriptionAr?.trim();
    if (ar != null && ar.isNotEmpty) return ar;
    return null;
  }

  /// Prefer English long description; fall back to Arabic.
  String? get availableDescription {
    final en = descriptionEn?.trim();
    if (en != null && en.isNotEmpty) return en;
    final ar = descriptionAr?.trim();
    if (ar != null && ar.isNotEmpty) return ar;
    return null;
  }

  String? get availableCoverAlt {
    final en = coverAltEn?.trim();
    if (en != null && en.isNotEmpty) return en;
    final ar = coverAltAr?.trim();
    if (ar != null && ar.isNotEmpty) return ar;
    return null;
  }

  String? coverAltForLanguage(String languageCode) {
    if (languageCode.toLowerCase() == 'ar') {
      final ar = coverAltAr?.trim();
      if (ar != null && ar.isNotEmpty) return ar;
    }
    return availableCoverAlt;
  }

  String get categoryLabel => category.replaceAll('_', ' ');

  PlaceListItem toListItem() {
    return PlaceListItem(
      id: id,
      slug: slug,
      nameEn: nameEn,
      nameAr: nameAr,
      category: category,
      subcategory: subcategory,
      destinationSlug: destinationSlug,
      countryCode: countryCode,
      isFeatured: isFeatured,
      ratingValue: ratingValue,
      ratingScale: ratingScale,
      ratingSource: ratingSource,
      shortDescriptionEn: shortDescriptionEn,
      shortDescriptionAr: shortDescriptionAr,
      coverImageUrl: coverImageUrl,
      coverAltEn: coverAltEn,
      coverAltAr: coverAltAr,
    );
  }

  factory PlaceDetail.fromJson(Map<String, dynamic> json) {
    final cover = _parseCover(json['cover']);
    final detailsRaw = json['details'];
    PlaceDiningDetails? dining;
    if (detailsRaw is Map) {
      final details = Map<String, dynamic>.from(detailsRaw);
      if (details['type'] == 'dining') {
        dining = PlaceDiningDetails.fromJson(details);
      }
    }

    final tagsRaw = json['tags'];
    final tags = tagsRaw is List
        ? tagsRaw
            .whereType<String>()
            .map((tag) => tag.trim())
            .where((tag) => tag.isNotEmpty)
            .toList(growable: false)
        : const <String>[];

    return PlaceDetail(
      id: json['id'] as String,
      slug: json['slug'] as String,
      nameEn: json['nameEn'] as String,
      nameAr: json['nameAr'] as String?,
      category: json['category'] as String,
      subcategory: _optionalNonEmpty(json['subcategory']),
      destinationSlug: _optionalNonEmpty(json['destinationSlug']),
      countryCode: _optionalNonEmpty(json['countryCode']),
      isFeatured: json['isFeatured'] == true,
      ratingValue: _parseDouble(json['ratingValue']),
      ratingScale: _parseDouble(json['ratingScale']),
      ratingSource: _optionalNonEmpty(json['ratingSource']),
      shortDescriptionEn: json['shortDescriptionEn'] as String?,
      shortDescriptionAr: json['shortDescriptionAr'] as String?,
      descriptionEn: json['descriptionEn'] as String?,
      descriptionAr: json['descriptionAr'] as String?,
      websiteUrl: _optionalNonEmpty(json['websiteUrl']),
      addressText: _optionalNonEmpty(json['addressText']),
      coverImageUrl: cover.url,
      coverAltEn: cover.altEn,
      coverAltAr: cover.altAr,
      tags: tags,
      dining: dining,
      status: (json['status'] as String?) ?? 'published',
    );
  }
}

/// Summarize catalog opening-hours JSON when a clear daily or weekly shape exists.
String? summarizeOpeningHours(Object? raw) {
  if (raw is! Map) return null;
  final map = Map<String, dynamic>.from(raw);
  final daily = map['daily'];
  if (daily is Map) {
    final start = _optionalNonEmpty(daily['start']);
    final end = _optionalNonEmpty(daily['end']);
    if (start != null && end != null) {
      return 'Open daily · $start-$end';
    }
  }

  final weekly = map['weekly'];
  if (weekly is! Map) return null;
  final parts = <String>[];
  const order = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const labels = {
    'mon': 'Mon',
    'tue': 'Tue',
    'wed': 'Wed',
    'thu': 'Thu',
    'fri': 'Fri',
    'sat': 'Sat',
    'sun': 'Sun',
  };
  for (final day in order) {
    final entry = weekly[day];
    if (entry is! Map) continue;
    if (entry['closed'] == true) {
      parts.add('${labels[day]} closed');
      continue;
    }
    final windows = entry['windows'];
    if (windows is! List || windows.isEmpty) continue;
    final windowParts = <String>[];
    for (final window in windows) {
      if (window is! Map) continue;
      final start = _optionalNonEmpty(window['start']);
      final end = _optionalNonEmpty(window['end']);
      if (start != null && end != null) {
        windowParts.add('$start-$end');
      }
    }
    if (windowParts.isEmpty) continue;
    parts.add('${labels[day]} ${windowParts.join(', ')}');
  }
  if (parts.isEmpty) return null;
  return parts.join(' · ');
}

List<String> _stringList(Object? raw) {
  if (raw is! List) return const [];
  return raw
      .whereType<String>()
      .map((value) => value.trim())
      .where((value) => value.isNotEmpty)
      .map(_humanizeToken)
      .toList(growable: false);
}

String _humanizeToken(String raw) {
  return raw.replaceAll('_', ' ');
}

String? _optionalNonEmpty(Object? raw) {
  if (raw is! String) return null;
  final trimmed = raw.trim();
  return trimmed.isEmpty ? null : trimmed;
}

double? _parseDouble(Object? raw) {
  if (raw is num) return raw.toDouble();
  if (raw is String) return double.tryParse(raw.trim());
  return null;
}

class _CoverFields {
  const _CoverFields({this.url, this.altEn, this.altAr});
  final String? url;
  final String? altEn;
  final String? altAr;
}

_CoverFields _parseCover(Object? raw) {
  if (raw is! Map) return const _CoverFields();
  final map = Map<String, dynamic>.from(raw);
  final url = map['url'];
  return _CoverFields(
    url: url is String && url.trim().isNotEmpty ? url.trim() : null,
    altEn: map['altTextEn'] as String?,
    altAr: map['altTextAr'] as String?,
  );
}
