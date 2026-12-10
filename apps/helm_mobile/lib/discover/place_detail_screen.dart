import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../build/trip_gen/trip_preview_editorial.dart';
import '../theme/helm_directional_text.dart';
import '../theme/helm_tokens.dart';
import '../theme/helm_typography.dart';
import '../theme/helm_wrapping_text.dart';
import '../widgets/helm_editorial_row.dart';
import 'destination_places_browse_screen.dart';
import 'destination_story_model.dart';
import 'place_detail.dart';
import 'place_list_item.dart';

/// Discover dining detail loaded via [HelmApiClient.getCatalogPlace].
///
/// Reuses destination overview chrome and places-browse editorial typography.
/// Intended for restaurant / cafe places only.
class PlaceDetailScreen extends StatefulWidget {
  const PlaceDetailScreen({
    super.key,
    required this.slug,
    required this.apiClient,
    this.seed,
  });

  final String slug;
  final HelmApiClient apiClient;

  /// Optional list row used for first-frame title / cover while detail loads.
  final PlaceListItem? seed;

  @override
  State<PlaceDetailScreen> createState() => _PlaceDetailScreenState();
}

enum _PlaceDetailLoadState { loading, notFound, failure, success }

class _PlaceDetailScreenState extends State<PlaceDetailScreen> {
  _PlaceDetailLoadState _state = _PlaceDetailLoadState.loading;
  PlaceDetail? _detail;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _state = _PlaceDetailLoadState.loading;
      _error = null;
      _detail = null;
    });

    try {
      final response = await widget.apiClient.getCatalogPlace(widget.slug);
      final detail = PlaceDetail.fromJson(response);
      if (!mounted) return;
      setState(() {
        _detail = detail;
        _state = _PlaceDetailLoadState.success;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e;
        _state = isPlaceNotFoundError(e)
            ? _PlaceDetailLoadState.notFound
            : _PlaceDetailLoadState.failure;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final title = _detail?.nameEn ?? widget.seed?.nameEn ?? 'Place';
    return Scaffold(
      appBar: AppBar(
        title: Text(title),
        leading: IconButton(
          key: const Key('place-detail-back'),
          icon: const Icon(Icons.arrow_back),
          tooltip: 'Back',
          onPressed: () => Navigator.of(context).maybePop(),
        ),
      ),
      body: _buildBody(context),
    );
  }

  Widget _buildBody(BuildContext context) {
    switch (_state) {
      case _PlaceDetailLoadState.loading:
        return const Center(
          child: CircularProgressIndicator(
            key: Key('place-detail-loading'),
          ),
        );
      case _PlaceDetailLoadState.notFound:
        return const Center(
          child: Padding(
            padding: EdgeInsets.all(24),
            child: Text(
              'Place not found',
              key: Key('place-detail-not-found'),
              textAlign: TextAlign.center,
            ),
          ),
        );
      case _PlaceDetailLoadState.failure:
        return Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'Could not load place',
                  key: const Key('place-detail-failure'),
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: HelmSpacing.sm),
                Text(
                  _error?.toString() ?? 'Unknown error',
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                const SizedBox(height: HelmSpacing.md),
                FilledButton(
                  key: const Key('place-detail-retry'),
                  onPressed: _load,
                  child: const Text('Retry'),
                ),
              ],
            ),
          ),
        );
      case _PlaceDetailLoadState.success:
        return _PlaceDetailBody(detail: _detail!);
    }
  }
}

class _PlaceDetailBody extends StatelessWidget {
  const _PlaceDetailBody({required this.detail});

  final PlaceDetail detail;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final languageCode = Localizations.localeOf(context).languageCode;
    final listItem = detail.toListItem();
    final categoryLabel =
        placeLookingForLabel(listItem) ?? detail.categoryLabel;
    final showImage = helmResolvableMediaUrl(detail.coverImageUrl);
    final alt = detail.coverAltForLanguage(languageCode);
    final short = isTravelerFacingEditorialCopy(detail.availableShortDescription)
        ? detail.availableShortDescription!.trim()
        : null;
    final long = isTravelerFacingEditorialCopy(detail.availableDescription)
        ? detail.availableDescription!.trim()
        : null;
    final nameAr = detail.nameAr?.trim();
    final dining = detail.dining;
    final hours = dining?.openingHoursSummary;
    final chips = <String>[
      ...?dining?.cuisineTypes,
      ...?dining?.mealTypes,
      ...?dining?.dietaryOptions,
    ];
    final address = detail.addressText?.trim();
    final website = detail.websiteUrl?.trim();

    return SingleChildScrollView(
      key: Key('place-detail-${detail.slug}'),
      padding: const EdgeInsets.fromLTRB(
        HelmSpacing.screen,
        HelmSpacing.lg,
        HelmSpacing.screen,
        HelmSpacing.xxl,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
        if (showImage) ...[
          ClipRRect(
            borderRadius: BorderRadius.circular(HelmRadius.lg),
            child: HelmPreviewMediaFrame(
              imageUrl: detail.coverImageUrl!.trim(),
              semanticLabel:
                  (alt != null && alt.isNotEmpty) ? alt : detail.nameEn,
              borderRadius: BorderRadius.zero,
            ),
          ),
          const SizedBox(height: HelmSpacing.lg),
        ],
        Text(
          categoryLabel,
          key: Key('place-detail-category-${detail.slug}'),
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.meta,
            fontWeight: FontWeight.w500,
            height: 1.25,
            letterSpacing: 0.4,
          ),
        ),
        const SizedBox(height: HelmSpacing.xs),
        HelmWrappingText(
          detail.nameEn,
          textKey: Key('place-detail-name-${detail.slug}'),
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.fraunces,
            fontSize: HelmTypeSize.card,
            fontWeight: FontWeight.w600,
            height: 1.2,
          ),
        ),
        if (nameAr != null && nameAr.isNotEmpty) ...[
          const SizedBox(height: HelmSpacing.xs),
          HelmDirectionalText(
            nameAr,
            key: Key('place-detail-name-ar-${detail.slug}'),
            style: TextStyle(
              color: scheme.onSurfaceVariant,
              fontFamily: HelmFonts.arabic,
              fontSize: HelmTypeSize.bodySmall,
              height: HelmArabicType.bodyLineHeight,
            ),
          ),
        ],
        if (short != null) ...[
          const SizedBox(height: HelmSpacing.md),
          HelmDirectionalText(
            short,
            key: Key('place-detail-short-${detail.slug}'),
            style: TextStyle(
              color: scheme.onSurfaceVariant,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.body,
              height: 1.45,
            ),
          ),
        ],
        if (long != null && long != short) ...[
          const SizedBox(height: HelmSpacing.md),
          HelmDirectionalText(
            long,
            key: Key('place-detail-description-${detail.slug}'),
            style: TextStyle(
              color: scheme.onSurface,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.bodySmall,
              height: 1.5,
            ),
          ),
        ],
        if (hours != null) ...[
          const SizedBox(height: HelmSpacing.lg),
          Text(
            hours,
            key: Key('place-detail-hours-${detail.slug}'),
            style: TextStyle(
              color: scheme.onSurface,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.bodySmall,
              height: 1.45,
            ),
          ),
        ],
        if (chips.isNotEmpty) ...[
          const SizedBox(height: HelmSpacing.lg),
          Wrap(
            key: Key('place-detail-chips-${detail.slug}'),
            spacing: HelmSpacing.sm,
            runSpacing: HelmSpacing.sm,
            children: [
              for (final chip in chips)
                Chip(
                  label: Text(chip),
                  labelStyle: TextStyle(
                    color: scheme.onSurface,
                    fontFamily: HelmFonts.outfit,
                    fontSize: HelmTypeSize.meta,
                    fontWeight: FontWeight.w600,
                  ),
                  side: BorderSide(color: scheme.outlineVariant),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(HelmRadius.sm),
                  ),
                  backgroundColor: scheme.surface,
                ),
            ],
          ),
        ],
        if (address != null && address.isNotEmpty) ...[
          const SizedBox(height: HelmSpacing.lg),
          Text(
            address,
            key: Key('place-detail-address-${detail.slug}'),
            style: TextStyle(
              color: scheme.onSurfaceVariant,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.bodySmall,
              height: 1.45,
            ),
          ),
        ],
        if (website != null && website.isNotEmpty) ...[
          const SizedBox(height: HelmSpacing.sm),
          SelectableText(
            website,
            key: Key('place-detail-website-${detail.slug}'),
            style: TextStyle(
              color: scheme.primary,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.bodySmall,
              height: 1.45,
            ),
          ),
        ],
        ],
      ),
    );
  }
}

/// Opens [PlaceDetailScreen] with the same stack pattern as destination overview.
void openPlaceDetail(
  BuildContext context, {
  required HelmApiClient apiClient,
  required String slug,
  PlaceListItem? seed,
}) {
  Navigator.of(context).push<void>(
    MaterialPageRoute<void>(
      builder: (_) => PlaceDetailScreen(
        slug: slug,
        apiClient: apiClient,
        seed: seed,
      ),
    ),
  );
}
