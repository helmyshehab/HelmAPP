import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../config/traveler_error_copy.dart';
import '../build/trip_gen/trip_preview_editorial.dart';
import '../theme/helm_directional_text.dart';
import '../theme/helm_theme.dart';
import '../theme/helm_tokens.dart';
import '../theme/helm_typography.dart';
import '../theme/helm_wordmark.dart';
import '../theme/helm_wrapping_text.dart';
import '../widgets/helm_editorial_row.dart';
import 'destination_story_model.dart';
import 'explore_search.dart';
import 'place_detail.dart';
import 'place_detail_screen.dart';
import 'place_list_item.dart';

/// Editorial places browse for any destination storytelling entry.
///
/// Loads published catalog places for [destinationSlugs] with pagination.
/// Category chips are derived only from places already loaded.
class DestinationPlacesBrowseScreen extends StatefulWidget {
  const DestinationPlacesBrowseScreen({
    super.key,
    required this.destinationLabel,
    required this.apiClient,
    required this.destinationSlugs,
    this.initialLookingFor,
    this.initialPlaces = const [],
    this.placesPageSize = 20,
    this.discoverySubtitle,
  });

  /// Traveler-facing destination or group label (not hardcoded in the template).
  final String destinationLabel;

  final HelmApiClient apiClient;

  /// One slug for a leaf destination; several for a group.
  final List<String> destinationSlugs;

  /// Preserved when opening from a storytelling interest tile.
  final ExploreLookingFor? initialLookingFor;

  /// Optional seed from the storytelling screen (avoids an empty first frame).
  final List<PlaceListItem> initialPlaces;

  final int placesPageSize;

  /// Optional override; defaults to a generic discovery line with [destinationLabel].
  final String? discoverySubtitle;

  @override
  State<DestinationPlacesBrowseScreen> createState() =>
      _DestinationPlacesBrowseScreenState();
}

enum _PlacesBrowseLoadState { loading, empty, failure, success }

class _DestinationPlacesBrowseScreenState
    extends State<DestinationPlacesBrowseScreen> {
  late ExploreLookingFor? _selectedLookingFor;
  final List<PlaceListItem> _places = [];
  final Map<String, int> _offsetBySlug = {};
  final Map<String, int> _totalBySlug = {};
  _PlacesBrowseLoadState _state = _PlacesBrowseLoadState.loading;
  Object? _error;
  bool _requestInFlight = false;

  @override
  void initState() {
    super.initState();
    _selectedLookingFor = widget.initialLookingFor;
    if (widget.initialPlaces.isNotEmpty) {
      _places.addAll(widget.initialPlaces);
      _state = _PlacesBrowseLoadState.success;
    }
    // Always reconcile with the catalog so totals/pagination stay accurate.
    _loadPlaces(reset: true);
  }

  String get _subtitle {
    final custom = widget.discoverySubtitle?.trim();
    if (custom != null && custom.isNotEmpty) return custom;
    return 'Discover somewhere to stay, something to taste, and more to explore.';
  }

  bool get _hasMore {
    for (final slug in widget.destinationSlugs) {
      final offset = _offsetBySlug[slug] ?? 0;
      final total = _totalBySlug[slug] ?? 0;
      if (offset < total) return true;
    }
    return false;
  }

  List<PlaceListItem> get _visiblePlaces {
    final selected = _selectedLookingFor;
    if (selected == null) return List<PlaceListItem>.unmodifiable(_places);
    return placesForLookingFor(_places, selected);
  }

  List<ExploreLookingFor> get _availableLookingFor {
    final present = <ExploreLookingFor>{};
    for (final place in _places) {
      final category = place.category.trim().toLowerCase();
      for (final entry in exploreLookingForCategories.entries) {
        if (entry.value.contains(category)) {
          present.add(entry.key);
          break;
        }
      }
    }
    return [
      for (final lookingFor in ExploreLookingFor.values)
        if (present.contains(lookingFor)) lookingFor,
    ];
  }

  Future<void> _loadPlaces({required bool reset}) async {
    if (_requestInFlight) return;
    if (widget.destinationSlugs.isEmpty) {
      setState(() {
        _state = _PlacesBrowseLoadState.empty;
        _places.clear();
      });
      return;
    }

    setState(() {
      _requestInFlight = true;
      _error = null;
      if (reset) {
        if (widget.initialPlaces.isEmpty || _places.isEmpty) {
          _state = _PlacesBrowseLoadState.loading;
          _places.clear();
        }
        for (final slug in widget.destinationSlugs) {
          _offsetBySlug[slug] = 0;
          _totalBySlug[slug] = 0;
        }
      } else {
        _state = _PlacesBrowseLoadState.loading;
      }
    });

    try {
      if (reset) {
        final byId = <String, PlaceListItem>{};
        await Future.wait([
          for (final slug in widget.destinationSlugs)
            _fetchSlugPage(slug: slug, offset: 0, into: byId),
        ]);
        if (!mounted) return;
        setState(() {
          _places
            ..clear()
            ..addAll(_sortedPlaces(byId.values));
          _state = _places.isEmpty
              ? _PlacesBrowseLoadState.empty
              : _PlacesBrowseLoadState.success;
          _requestInFlight = false;
          _error = null;
        });
      } else {
        final byId = <String, PlaceListItem>{
          for (final place in _places) place.id: place,
        };
        final pending = <String>[
          for (final slug in widget.destinationSlugs)
            if ((_offsetBySlug[slug] ?? 0) < (_totalBySlug[slug] ?? 0)) slug,
        ];
        await Future.wait([
          for (final slug in pending)
            _fetchSlugPage(
              slug: slug,
              offset: _offsetBySlug[slug] ?? 0,
              into: byId,
            ),
        ]);
        if (!mounted) return;
        setState(() {
          _places
            ..clear()
            ..addAll(_sortedPlaces(byId.values));
          _state = _places.isEmpty
              ? _PlacesBrowseLoadState.empty
              : _PlacesBrowseLoadState.success;
          _requestInFlight = false;
          _error = null;
        });
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e;
        _requestInFlight = false;
        _state = _places.isEmpty
            ? _PlacesBrowseLoadState.failure
            : _PlacesBrowseLoadState.success;
      });
    }
  }

  List<PlaceListItem> _sortedPlaces(Iterable<PlaceListItem> places) {
    final list = places.toList(growable: false)
      ..sort((a, b) {
        final byName = a.nameEn.toLowerCase().compareTo(b.nameEn.toLowerCase());
        if (byName != 0) return byName;
        return a.slug.compareTo(b.slug);
      });
    return list;
  }

  Future<void> _fetchSlugPage({
    required String slug,
    required int offset,
    required Map<String, PlaceListItem> into,
  }) async {
    final response = await widget.apiClient.listCatalogPlaces(
      destinationSlug: slug,
      limit: widget.placesPageSize,
      offset: offset,
    );
    final page = PlaceListPage.fromJson(response);
    _offsetBySlug[slug] = page.offset + page.items.length;
    _totalBySlug[slug] = page.total;
    for (final place in page.items) {
      into.putIfAbsent(place.id, () => place);
    }
  }

  Future<void> _retry() => _loadPlaces(reset: _places.isEmpty);

  Future<void> _loadMore() {
    if (!_hasMore || _requestInFlight) return Future<void>.value();
    return _loadPlaces(reset: false);
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final scaler = MediaQuery.textScalerOf(context);
    final fontSize = theme.textTheme.titleLarge?.fontSize ?? 22;
    final sideSlot = HelmTheme.minTapTarget.width;
    final titleSlot =
        HelmWordmark.titleSlotWidth(MediaQuery.sizeOf(context).width) -
            2 * sideSlot;

    return Scaffold(
      backgroundColor: scheme.surface,
      appBar: AppBar(
        centerTitle: true,
        leadingWidth: sideSlot,
        leading: SizedBox(
          width: sideSlot,
          height: sideSlot,
          child: IconButton(
            key: const Key('destination-places-browse-back'),
            icon: const Icon(Icons.arrow_back),
            tooltip: 'Back',
            onPressed: () => Navigator.of(context).maybePop(),
          ),
        ),
        toolbarHeight: HelmWordmark.toolbarHeight(
          maxWidth: titleSlot,
          fontSize: fontSize,
          textScaler: scaler,
        ),
        title: MediaQuery(
          data: MediaQuery.of(context).copyWith(textScaler: scaler),
          child: const HelmWordmark(),
        ),
        actions: [
          SizedBox(width: sideSlot, height: sideSlot),
        ],
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(1),
          child: Divider(height: 1, thickness: 1, color: scheme.outlineVariant),
        ),
      ),
      body: _buildBody(context),
    );
  }

  Widget _buildBody(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final visible = _visiblePlaces;
    final showInitialLoading =
        _state == _PlacesBrowseLoadState.loading && _places.isEmpty;
    final showEmptyCatalog =
        _state == _PlacesBrowseLoadState.empty && _places.isEmpty;
    final showFirstFailure =
        _state == _PlacesBrowseLoadState.failure && _places.isEmpty;

    if (showInitialLoading) {
      return const Center(
        child: CircularProgressIndicator(
          key: Key('destination-places-loading'),
        ),
      );
    }

    if (showEmptyCatalog) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(HelmSpacing.xl),
          child: Text(
            'No published places are listed for this destination yet.',
            key: Key('destination-places-empty'),
            textAlign: TextAlign.center,
          ),
        ),
      );
    }

    if (showFirstFailure) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(HelmSpacing.xl),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                'Could not load places',
                key: const Key('destination-places-failure'),
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.titleMedium,
              ),
              const SizedBox(height: HelmSpacing.sm),
              Text(
                travelerLoadFailureDetail,
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: HelmSpacing.md),
              FilledButton(
                key: const Key('destination-places-retry'),
                onPressed: _requestInFlight ? null : _retry,
                child: const Text('Retry'),
              ),
            ],
          ),
        ),
      );
    }

    final chips = _availableLookingFor;
    final listKey = _selectedLookingFor == null
        ? const Key('destination-places-browse-all')
        : Key('destination-places-browse-${_selectedLookingFor!.name}');

    return ListView(
      key: listKey,
      padding: EdgeInsets.fromLTRB(
        HelmSpacing.screen,
        HelmSpacing.lg,
        HelmSpacing.screen,
        HelmSpacing.xl + MediaQuery.paddingOf(context).bottom,
      ),
      children: [
        Text(
          'Places worth discovering.',
          key: const Key('destination-places-heading'),
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.fraunces,
            fontSize: HelmTypeSize.section,
            fontWeight: FontWeight.w600,
            height: 1.25,
          ),
        ),
        const SizedBox(height: HelmSpacing.sm),
        HelmWrappingText(
          widget.destinationLabel,
          textKey: const Key('destination-places-destination-label'),
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.body,
            fontWeight: FontWeight.w600,
            height: 1.35,
          ),
        ),
        const SizedBox(height: HelmSpacing.xs),
        HelmDirectionalText(
          _subtitle,
          key: const Key('destination-places-subtitle'),
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.bodySmall,
            height: 1.45,
          ),
        ),
        if (chips.isNotEmpty) ...[
          const SizedBox(height: HelmSpacing.lg),
          Wrap(
            key: const Key('destination-places-category-chips'),
            spacing: HelmSpacing.sm,
            runSpacing: HelmSpacing.sm,
            children: [
              _CategoryChip(
                key: const Key('destination-places-chip-all'),
                label: 'All places',
                selected: _selectedLookingFor == null,
                onSelected: () => setState(() => _selectedLookingFor = null),
              ),
              for (final lookingFor in chips)
                _CategoryChip(
                  key: Key('destination-places-chip-${lookingFor.name}'),
                  label: exploreLookingForLabels[lookingFor]!,
                  selected: _selectedLookingFor == lookingFor,
                  onSelected: () =>
                      setState(() => _selectedLookingFor = lookingFor),
                ),
            ],
          ),
        ],
        const SizedBox(height: HelmSpacing.xl),
        if (visible.isEmpty)
          Text(
            _selectedLookingFor == null
                ? 'No published places are listed for this destination yet.'
                : 'No published ${exploreLookingForLabels[_selectedLookingFor]!.toLowerCase()} places here yet.',
            key: const Key('destination-places-filter-empty'),
            style: TextStyle(
              color: scheme.onSurfaceVariant,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.bodySmall,
              height: 1.45,
            ),
          )
        else
          for (var i = 0; i < visible.length; i++) ...[
            _PlaceEditorialCard(
              place: visible[i],
              showBottomDivider: i < visible.length - 1 &&
                  !helmResolvableMediaUrl(visible[i].coverImageUrl) &&
                  !helmResolvableMediaUrl(visible[i + 1].coverImageUrl),
              onTap: isDiningPlaceCategory(visible[i].category)
                  ? () => openPlaceDetail(
                        context,
                        apiClient: widget.apiClient,
                        slug: visible[i].slug,
                        seed: visible[i],
                      )
                  : null,
            ),
            if (i < visible.length - 1 &&
                (helmResolvableMediaUrl(visible[i].coverImageUrl) ||
                    helmResolvableMediaUrl(visible[i + 1].coverImageUrl)))
              const SizedBox(height: HelmSpacing.xl),
          ],
        if (_error != null && _places.isNotEmpty) ...[
          const SizedBox(height: HelmSpacing.lg),
          Text(
            'Could not load more places',
            key: const Key('destination-places-load-more-failure'),
            textAlign: TextAlign.center,
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: HelmSpacing.sm),
          Text(
            travelerLoadFailureDetail,
            textAlign: TextAlign.center,
            style: Theme.of(context).textTheme.bodySmall,
          ),
          const SizedBox(height: HelmSpacing.md),
          Center(
            child: FilledButton(
              key: const Key('destination-places-load-more-retry'),
              onPressed: _requestInFlight ? null : _retry,
              child: const Text('Retry'),
            ),
          ),
        ] else if (_requestInFlight && _places.isNotEmpty) ...[
          const SizedBox(height: HelmSpacing.lg),
          const Center(
            child: CircularProgressIndicator(
              key: Key('destination-places-loading-more'),
            ),
          ),
        ] else if (_hasMore && _selectedLookingFor == null) ...[
          const SizedBox(height: HelmSpacing.lg),
          Center(
            child: OutlinedButton(
              key: const Key('destination-places-load-more'),
              onPressed: _loadMore,
              child: const Text('Load more'),
            ),
          ),
        ],
      ],
    );
  }
}

class _CategoryChip extends StatelessWidget {
  const _CategoryChip({
    super.key,
    required this.label,
    required this.selected,
    required this.onSelected,
  });

  final String label;
  final bool selected;
  final VoidCallback onSelected;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return FilterChip(
      label: Text(label),
      selected: selected,
      showCheckmark: false,
      onSelected: (_) => onSelected(),
      selectedColor: scheme.primaryContainer,
      labelStyle: TextStyle(
        color: selected ? scheme.onPrimaryContainer : scheme.onSurface,
        fontFamily: HelmFonts.outfit,
        fontSize: HelmTypeSize.meta,
        fontWeight: FontWeight.w600,
      ),
      side: BorderSide(
        color: selected ? scheme.primaryContainer : scheme.outlineVariant,
      ),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HelmRadius.sm),
      ),
    );
  }
}

class _PlaceEditorialCard extends StatelessWidget {
  const _PlaceEditorialCard({
    required this.place,
    this.showBottomDivider = false,
    this.onTap,
  });

  final PlaceListItem place;
  final bool showBottomDivider;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final languageCode = Localizations.localeOf(context).languageCode;
    final showImage = helmResolvableMediaUrl(place.coverImageUrl);
    final alt = place.coverAltForLanguage(languageCode);
    final categoryLabel = placeLookingForLabel(place) ?? place.categoryLabel;
    final description = place.availableShortDescription;
    // Internal-sounding catalog lines are omitted (not rewritten); catalog stays intact.
    final travelerDescription =
        isTravelerFacingEditorialCopy(description) ? description!.trim() : null;
    final nameAr = place.nameAr?.trim();

    final copy = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          categoryLabel,
          key: Key('destination-place-category-${place.slug}'),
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
          place.nameEn,
          textKey: Key('destination-place-name-${place.slug}'),
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.fraunces,
            fontSize: showImage ? HelmTypeSize.card : 18,
            fontWeight: FontWeight.w600,
            height: 1.2,
          ),
        ),
        if (nameAr != null && nameAr.isNotEmpty) ...[
          const SizedBox(height: 2),
          HelmDirectionalText(
            nameAr,
            key: Key('destination-place-name-ar-${place.slug}'),
            style: TextStyle(
              color: scheme.onSurfaceVariant,
              fontFamily: HelmFonts.arabic,
              fontSize: HelmTypeSize.meta,
              height: HelmArabicType.bodyLineHeight,
            ),
          ),
        ],
        if (travelerDescription != null) ...[
          const SizedBox(height: HelmSpacing.sm),
          HelmDirectionalText(
            travelerDescription,
            key: Key('destination-place-short-${place.slug}'),
            style: TextStyle(
              color: scheme.onSurfaceVariant,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.bodySmall,
              height: 1.4,
            ),
          ),
        ],
      ],
    );

    late final Widget body;
    if (!showImage) {
      body = Column(
        key: Key('destination-place-${place.slug}'),
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(vertical: HelmSpacing.sm),
            child: copy,
          ),
          if (showBottomDivider)
            Divider(
              key: Key('destination-place-divider-${place.slug}'),
              height: 1,
              thickness: 1,
              color: scheme.outlineVariant,
            ),
        ],
      );
    } else {
      body = Column(
        key: Key('destination-place-${place.slug}'),
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(HelmRadius.lg),
            child: HelmPreviewMediaFrame(
              imageUrl: place.coverImageUrl!.trim(),
              semanticLabel:
                  (alt != null && alt.isNotEmpty) ? alt : place.nameEn,
              borderRadius: BorderRadius.zero,
            ),
          ),
          const SizedBox(height: HelmSpacing.md),
          copy,
        ],
      );
    }

    if (onTap == null) return body;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        key: Key('destination-place-tap-${place.slug}'),
        onTap: onTap,
        borderRadius: BorderRadius.circular(HelmRadius.lg),
        child: body,
      ),
    );
  }
}

/// Human-friendly looking-for label for a place category, when mapped.
String? placeLookingForLabel(PlaceListItem place) {
  final category = place.category.trim().toLowerCase();
  if (category.isEmpty) return null;
  for (final entry in exploreLookingForCategories.entries) {
    if (entry.value.contains(category)) {
      return exploreLookingForLabels[entry.key];
    }
  }
  return null;
}
