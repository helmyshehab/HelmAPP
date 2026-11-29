/// Extra Bali-area demo places for multi-stop Build (catalog-backed copy only).
///
/// Sourced from `data/imports/indonesia/{uluwatu,canggu,seminyak}` curated v1.
/// No invented rates, coordinates, or travel times.
library;

import 'ubud_demo_catalog.dart';

/// Uluwatu stay + Canggu / Seminyak day-visit places used by split-stay fixtures.
const baliExtraDemoPlaces = <UbudDemoPlace>[
  UbudDemoPlace(
    slug: 'uluwatu-alila-villas',
    externalKey: 'id:uluwatu:alila-villas',
    nameEn: 'Alila Villas Uluwatu',
    category: 'accommodation',
    area: 'Uluwatu',
    shortDescriptionEn:
        'Flagship luxury villa resort stay on the southern Bukit cliffs.',
  ),
  UbudDemoPlace(
    slug: 'canggu-echo-beach',
    externalKey: 'id:canggu:echo-beach',
    nameEn: 'Echo Beach',
    category: 'attraction',
    area: 'Canggu',
    activityDescriptionEn:
        'Sunset and surf-watching on Canggu’s western beach strip.',
    shortDescriptionEn:
        'Sunset and surf-watching on Canggu’s western beach strip.',
  ),
  UbudDemoPlace(
    slug: 'seminyak-petitenget-beach',
    externalKey: 'id:seminyak:petitenget-beach',
    nameEn: 'Petitenget Beach',
    category: 'attraction',
    area: 'Seminyak',
    activityDescriptionEn: 'Sunset beach stretch at Seminyak’s northern end.',
    shortDescriptionEn: 'Sunset beach stretch at Seminyak’s northern end.',
  ),
];

UbudDemoPlace? baliExtraPlaceBySlug(String slug) {
  for (final place in baliExtraDemoPlaces) {
    if (place.slug == slug) return place;
  }
  return null;
}

/// One lodging choice for a Bali overnight area (second stay picker).
class BaliOvernightStayOption {
  const BaliOvernightStayOption({
    required this.areaLabel,
    required this.lodgingSlug,
    required this.hotelNameEn,
  });

  final String areaLabel;
  final String lodgingSlug;
  final String hotelNameEn;
}

/// Primary overnight area label for Bali Build drafts (Ubud base).
const baliPrimaryOvernightAreaLabel = 'Ubud';

/// Secondary overnight lodging options travelers can add from Trip Preview.
///
/// Day-visit places (Canggu / Seminyak) are excluded — only accommodations.
List<BaliOvernightStayOption> baliSecondaryOvernightStayOptions({
  String excludeAreaLabel = baliPrimaryOvernightAreaLabel,
}) {
  final excluded = excludeAreaLabel.trim().toLowerCase();
  final options = <BaliOvernightStayOption>[];
  for (final place in baliExtraDemoPlaces) {
    if (place.category != 'accommodation') continue;
    final area = place.area?.trim();
    if (area == null || area.isEmpty) continue;
    if (area.toLowerCase() == excluded) continue;
    options.add(
      BaliOvernightStayOption(
        areaLabel: area,
        lodgingSlug: place.slug,
        hotelNameEn: place.nameEn,
      ),
    );
  }
  return List.unmodifiable(options);
}

/// Distinct secondary overnight area labels (stable catalog order).
List<String> baliSecondaryOvernightAreaLabels({
  String excludeAreaLabel = baliPrimaryOvernightAreaLabel,
}) {
  final seen = <String>{};
  final labels = <String>[];
  for (final option in baliSecondaryOvernightStayOptions(
    excludeAreaLabel: excludeAreaLabel,
  )) {
    if (seen.add(option.areaLabel)) labels.add(option.areaLabel);
  }
  return List.unmodifiable(labels);
}
