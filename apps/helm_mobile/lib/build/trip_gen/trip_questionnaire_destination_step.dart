import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../discover/destination_list_item.dart';
import '../../geo/country_label.dart';
import '../../geo/country_names.dart';
import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import '../../widgets/helm_editorial_row.dart';
import 'trip_answers.dart';
import 'trip_planner_destination_eligibility.dart';

enum _DestListState { loading, empty, failure, success }

/// Search-first destination picker for questionnaire Step 1.
///
/// Loads admin-managed featured destinations and browse/search pages from the
/// public catalog. Selection maps to [TripDestinationChoice] only when the
/// slug is planner-supported; unsupported rows stay disabled.
class TripQuestionnaireDestinationStep extends StatefulWidget {
  const TripQuestionnaireDestinationStep({
    super.key,
    required this.apiClient,
    required this.selected,
    this.selectedAreaSlug,
    required this.onSelected,
    this.onAreaSelected,
  });

  static const Key searchFieldKey = Key('trip-destination-search');
  static const Key featuredSectionKey = Key('trip-destination-featured');
  static const Key browseSectionKey = Key('trip-destination-browse');
  static const Key loadMoreKey = Key('trip-destination-load-more');
  static const Key retryKey = Key('trip-destination-retry');
  static const int pageSize = 12;
  static const Duration searchDebounce = Duration(milliseconds: 320);

  final HelmApiClient apiClient;
  final TripDestinationChoice selected;

  /// Concrete Bali area slug when [selected] is the Bali umbrella choice.
  final String? selectedAreaSlug;
  final ValueChanged<TripDestinationChoice> onSelected;

  /// Called with the catalog slug when a Bali (or other) area row is tapped.
  final ValueChanged<String>? onAreaSelected;

  @override
  State<TripQuestionnaireDestinationStep> createState() =>
      _TripQuestionnaireDestinationStepState();
}

class _TripQuestionnaireDestinationStepState
    extends State<TripQuestionnaireDestinationStep> {
  final TextEditingController _searchController = TextEditingController();
  Timer? _debounce;
  int _featuredGeneration = 0;
  int _browseGeneration = 0;

  Map<String, String> _countryNames = const {};
  List<DestinationListItem> _featured = const [];
  List<DestinationListItem> _browse = const [];
  String _activeQuery = '';
  _DestListState _featuredState = _DestListState.loading;
  _DestListState _browseState = _DestListState.empty;
  bool _pageLoading = false;
  Object? _pageError;
  int _offset = 0;
  int _total = 0;
  bool _reachedEnd = false;
  bool _browseExpanded = false;
  bool _listInFlight = false;

  @override
  void initState() {
    super.initState();
    _searchController.addListener(_onSearchTextChanged);
    _loadCountryNames();
    // Defer the first fetch past initState so setState is safe.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _loadFeatured();
    });
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _searchController.removeListener(_onSearchTextChanged);
    _searchController.dispose();
    _featuredGeneration++;
    _browseGeneration++;
    super.dispose();
  }

  void _onSearchTextChanged() {
    _debounce?.cancel();
    _debounce = Timer(TripQuestionnaireDestinationStep.searchDebounce, () {
      if (!mounted) return;
      final next = _normalizeQuery(_searchController.text);
      if (next == _activeQuery) return;
      setState(() {
        _activeQuery = next;
        if (next.isNotEmpty) _browseExpanded = true;
      });
      if (next.isNotEmpty || _browseExpanded) {
        _loadBrowse(reset: true);
      }
    });
  }

  String _normalizeQuery(String raw) {
    final trimmed = raw.trim();
    if (trimmed.length <= 120) return trimmed;
    return trimmed.substring(0, 120);
  }

  int _parseTotal(Map<String, dynamic> response, int fallback) {
    final total = response['total'];
    if (total is int) return total;
    if (total is num) return total.toInt();
    return fallback;
  }

  Future<void> _loadCountryNames() async {
    final names = await loadCountryNameCache(widget.apiClient);
    if (!mounted || names.isEmpty) return;
    setState(() => _countryNames = names);
  }

  Future<void> _loadFeatured() async {
    final generation = ++_featuredGeneration;
    setState(() {
      _featuredState = _DestListState.loading;
    });
    try {
      final response = await widget.apiClient.listDestinations(
        featured: true,
        limit: TripQuestionnaireDestinationStep.pageSize,
        offset: 0,
      );
      if (!mounted || generation != _featuredGeneration) return;
      final items = DestinationListItem.parseItems(response);
      setState(() {
        _featured = items;
        _featuredState =
            items.isEmpty ? _DestListState.empty : _DestListState.success;
      });
    } catch (_) {
      if (!mounted || generation != _featuredGeneration) return;
      setState(() {
        _featuredState = _DestListState.failure;
      });
    }
  }

  Future<void> _loadBrowse({required bool reset}) async {
    if (_listInFlight && !reset) return;
    final generation = ++_browseGeneration;
    final requestQuery = _activeQuery;
    final requestOffset = reset ? 0 : _offset;
    _listInFlight = true;

    setState(() {
      if (reset) {
        _browseState = _DestListState.loading;
        _pageError = null;
        _pageLoading = false;
        _offset = 0;
        _total = 0;
        _reachedEnd = false;
        _browse = const [];
      } else {
        _pageLoading = true;
        _pageError = null;
      }
    });

    try {
      final response = await widget.apiClient.listDestinations(
        q: requestQuery.isEmpty ? null : requestQuery,
        limit: TripQuestionnaireDestinationStep.pageSize,
        offset: requestOffset,
      );
      if (!mounted || generation != _browseGeneration) return;

      final pageItems = DestinationListItem.parseItems(response);
      final total = _parseTotal(
        response,
        reset ? pageItems.length : _total,
      );
      final nextOffset = requestOffset + pageItems.length;

      setState(() {
        if (reset) {
          _browse = pageItems;
          _browseState = pageItems.isEmpty
              ? _DestListState.empty
              : _DestListState.success;
        } else {
          final seen = _browse.map((item) => item.id).toSet();
          final appended = pageItems
              .where((item) => !seen.contains(item.id))
              .toList(growable: false);
          if (appended.isNotEmpty) {
            _browse = [..._browse, ...appended];
          }
          _pageLoading = false;
          _pageError = null;
        }
        _total = total;
        _offset = nextOffset;
        _reachedEnd = pageItems.isEmpty || nextOffset >= total;
      });
    } catch (e) {
      if (!mounted || generation != _browseGeneration) return;
      setState(() {
        if (reset) {
          _browseState = _DestListState.failure;
        } else {
          _pageLoading = false;
          _pageError = e;
        }
      });
    } finally {
      if (generation == _browseGeneration) {
        _listInFlight = false;
      }
    }
  }

  void _selectSurprise() {
    widget.onAreaSelected?.call('');
    widget.onSelected(TripDestinationChoice.surprise);
  }

  void _selectItem(DestinationListItem item) {
    final choice = tripDestinationChoiceForSlug(item.slug);
    if (choice == null) return;
    widget.onAreaSelected?.call(item.slug.trim().toLowerCase());
    widget.onSelected(choice);
  }

  Key _rowKeyFor(DestinationListItem item) {
    final slug = item.slug.trim().toLowerCase();
    if (slug == 'ubud') return const Key('trip-destination-ubud');
    return Key('trip-destination-$slug');
  }

  bool _isSelectedItem(DestinationListItem item) {
    final itemSlug = item.slug.trim().toLowerCase();
    final area = widget.selectedAreaSlug?.trim().toLowerCase();
    if (area != null && area.isNotEmpty) {
      return area == itemSlug;
    }
    final slug = tripDestinationSlugForChoice(widget.selected);
    return slug != null && slug == itemSlug;
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final searching = _activeQuery.isNotEmpty;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          key: TripQuestionnaireDestinationStep.searchFieldKey,
          controller: _searchController,
          textInputAction: TextInputAction.search,
          inputFormatters: [LengthLimitingTextInputFormatter(120)],
          decoration: InputDecoration(
            hintText: 'Search destinations',
            prefixIcon: Icon(
              Icons.search,
              color: scheme.onSurfaceVariant,
            ),
            border: const OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: HelmSpacing.lg),
        _SurpriseCard(
          selected: widget.selected == TripDestinationChoice.surprise,
          onTap: _selectSurprise,
        ),
        const SizedBox(height: HelmSpacing.lg),
        if (!searching) ...[
          Text(
            'Featured destinations',
            style: TextStyle(
              color: scheme.onSurface,
              fontFamily: HelmFonts.fraunces,
              fontSize: HelmTypeSize.card,
              fontWeight: FontWeight.w600,
              height: 1.25,
            ),
          ),
          const SizedBox(height: HelmSpacing.xs),
          Text(
            'Handpicked by HELM.',
            style: TextStyle(
              color: scheme.onSurfaceVariant,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.bodySmall,
              fontStyle: FontStyle.italic,
              height: 1.35,
            ),
          ),
          const SizedBox(height: HelmSpacing.md),
          KeyedSubtree(
            key: TripQuestionnaireDestinationStep.featuredSectionKey,
            child: _buildFeaturedSection(scheme),
          ),
          const SizedBox(height: HelmSpacing.md),
          if (!_browseExpanded)
            TextButton(
              key: TripQuestionnaireDestinationStep.browseSectionKey,
              onPressed: () {
                setState(() => _browseExpanded = true);
                _loadBrowse(reset: true);
              },
              child: const Text('Browse all destinations →'),
            )
          else ...[
            Text(
              'Browse all',
              style: TextStyle(
                color: scheme.onSurface,
                fontFamily: HelmFonts.fraunces,
                fontSize: HelmTypeSize.card,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: HelmSpacing.md),
            KeyedSubtree(
              key: TripQuestionnaireDestinationStep.browseSectionKey,
              child: _buildBrowseSection(scheme),
            ),
          ],
        ] else ...[
          Text(
            'Search results',
            style: TextStyle(
              color: scheme.onSurface,
              fontFamily: HelmFonts.fraunces,
              fontSize: HelmTypeSize.card,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: HelmSpacing.md),
          KeyedSubtree(
            key: TripQuestionnaireDestinationStep.browseSectionKey,
            child: _buildBrowseSection(scheme),
          ),
        ],
        const SizedBox(height: HelmSpacing.md),
        Text(
          'Bali planning continues with an area picker before dates. Demo '
          'checkout stays on single-stay Ubud quotes; Surprise me also '
          'resolves to Bali/Ubud for this preview.',
          key: const Key('trip-surprise-note'),
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.meta,
            height: 1.35,
          ),
        ),
      ],
    );
  }

  Widget _buildFeaturedSection(ColorScheme scheme) {
    switch (_featuredState) {
      case _DestListState.loading:
        return const Padding(
          padding: EdgeInsets.symmetric(vertical: HelmSpacing.lg),
          child: Center(child: CircularProgressIndicator()),
        );
      case _DestListState.failure:
        return _InlineRetry(
          message: 'Could not load featured destinations.',
          onRetry: _loadFeatured,
        );
      case _DestListState.empty:
        return Text(
          'No featured destinations yet.',
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.bodySmall,
          ),
        );
      case _DestListState.success:
        return Column(
          children: [
            for (var i = 0; i < _featured.length; i++) ...[
              if (i > 0) const SizedBox(height: HelmSpacing.sm),
              _DestinationCompactRow(
                item: _featured[i],
                rowKey: _rowKeyFor(_featured[i]),
                countryLabel: helmCountryLabel(
                  _featured[i].countryCode,
                  namesByCode: _countryNames,
                ),
                selected: _isSelectedItem(_featured[i]),
                supported: isTripPlannerDestinationSlugSupported(
                  _featured[i].slug,
                ),
                supportLabel: tripPlannerDestinationSupportLabel(
                  _featured[i].slug,
                ),
                onTap: () => _selectItem(_featured[i]),
              ),
            ],
          ],
        );
    }
  }

  Widget _buildBrowseSection(ColorScheme scheme) {
    switch (_browseState) {
      case _DestListState.loading:
        return const Padding(
          padding: EdgeInsets.symmetric(vertical: HelmSpacing.lg),
          child: Center(child: CircularProgressIndicator()),
        );
      case _DestListState.failure:
        return _InlineRetry(
          message: 'Could not load destinations.',
          onRetry: () => _loadBrowse(reset: true),
        );
      case _DestListState.empty:
        return Text(
          _activeQuery.isEmpty
              ? 'No published destinations yet.'
              : 'No destinations match “$_activeQuery”.',
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.bodySmall,
          ),
        );
      case _DestListState.success:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (var i = 0; i < _browse.length; i++) ...[
              if (i > 0) const SizedBox(height: HelmSpacing.sm),
              _DestinationCompactRow(
                item: _browse[i],
                rowKey: _rowKeyFor(_browse[i]),
                countryLabel: helmCountryLabel(
                  _browse[i].countryCode,
                  namesByCode: _countryNames,
                ),
                selected: _isSelectedItem(_browse[i]),
                supported: isTripPlannerDestinationSlugSupported(
                  _browse[i].slug,
                ),
                supportLabel: tripPlannerDestinationSupportLabel(
                  _browse[i].slug,
                ),
                onTap: () => _selectItem(_browse[i]),
              ),
            ],
            if (_pageError != null) ...[
              const SizedBox(height: HelmSpacing.sm),
              _InlineRetry(
                message: 'Could not load more destinations.',
                onRetry: () => _loadBrowse(reset: false),
              ),
            ] else if (!_reachedEnd) ...[
              const SizedBox(height: HelmSpacing.md),
              if (_pageLoading)
                const Center(child: CircularProgressIndicator())
              else
                TextButton(
                  key: TripQuestionnaireDestinationStep.loadMoreKey,
                  onPressed: () => _loadBrowse(reset: false),
                  child: const Text('Load more'),
                ),
            ],
          ],
        );
    }
  }
}

class _InlineRetry extends StatelessWidget {
  const _InlineRetry({
    required this.message,
    required this.onRetry,
  });

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          message,
          style: TextStyle(
            color: scheme.error,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.bodySmall,
          ),
        ),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton(
            key: TripQuestionnaireDestinationStep.retryKey,
            onPressed: onRetry,
            child: const Text('Retry'),
          ),
        ),
      ],
    );
  }
}

class _SurpriseCard extends StatelessWidget {
  const _SurpriseCard({
    required this.selected,
    required this.onTap,
  });

  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final border = selected ? scheme.primary : scheme.outlineVariant;
    final surface =
        selected ? scheme.primaryContainer : scheme.surfaceContainer;
    final titleColor =
        selected ? scheme.onPrimaryContainer : scheme.onSurface;

    return Material(
      key: const Key('trip-destination-surprise'),
      color: surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HelmRadius.lg),
        side: BorderSide(color: border, width: selected ? 2 : 1),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(HelmSpacing.lg),
          child: Row(
            children: [
              Icon(
                Icons.auto_awesome_outlined,
                color: scheme.primary,
                size: 22,
              ),
              const SizedBox(width: HelmSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Surprise me',
                      style: TextStyle(
                        color: titleColor,
                        fontFamily: HelmFonts.fraunces,
                        fontSize: HelmTypeSize.body,
                        fontWeight: FontWeight.w600,
                        height: 1.2,
                      ),
                    ),
                    const SizedBox(height: HelmSpacing.xs),
                    Text(
                      'Sometimes the best journeys are unexpected.',
                      style: TextStyle(
                        color: scheme.onSurfaceVariant,
                        fontFamily: HelmFonts.outfit,
                        fontSize: HelmTypeSize.bodySmall,
                        height: 1.35,
                      ),
                    ),
                  ],
                ),
              ),
              Icon(
                selected
                    ? Icons.check_circle_rounded
                    : Icons.radio_button_unchecked_rounded,
                color: selected ? scheme.primary : scheme.outline,
                size: 22,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _DestinationCompactRow extends StatelessWidget {
  const _DestinationCompactRow({
    required this.item,
    required this.rowKey,
    required this.countryLabel,
    required this.selected,
    required this.supported,
    this.supportLabel,
    required this.onTap,
  });

  static const Size thumbSize = Size(72, 72);

  final DestinationListItem item;
  final Key rowKey;
  final String? countryLabel;
  final bool selected;
  final bool supported;
  final String? supportLabel;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final enabled = supported;
    final border = !enabled
        ? scheme.outlineVariant
        : selected
            ? scheme.primary
            : scheme.outlineVariant;
    final surface = !enabled
        ? scheme.surfaceContainerLowest
        : selected
            ? scheme.primaryContainer
            : scheme.surfaceContainer;
    final titleColor = !enabled
        ? scheme.onSurfaceVariant
        : selected
            ? scheme.onPrimaryContainer
            : scheme.onSurface;
    final showCover = helmResolvableMediaUrl(item.coverImageUrl) &&
        (item.availableCoverAlt?.isNotEmpty ?? false);

    return Opacity(
      opacity: enabled ? 1 : 0.72,
      child: Material(
        key: rowKey,
        color: surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(HelmRadius.md),
          side: BorderSide(color: border, width: selected && enabled ? 2 : 1),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: enabled ? onTap : null,
          child: Padding(
            padding: const EdgeInsets.all(HelmSpacing.md),
            child: Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(HelmRadius.sm),
                  child: SizedBox(
                    width: thumbSize.width,
                    height: thumbSize.height,
                    child: showCover
                        ? Image.network(
                            item.coverImageUrl!.trim(),
                            fit: BoxFit.cover,
                            semanticLabel: item.availableCoverAlt,
                            errorBuilder: (context, _, __) =>
                                _CoverFallback(title: item.nameEn),
                          )
                        : _CoverFallback(title: item.nameEn),
                  ),
                ),
                const SizedBox(width: HelmSpacing.md),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        item.nameEn,
                        style: TextStyle(
                          color: titleColor,
                          fontFamily: HelmFonts.fraunces,
                          fontSize: HelmTypeSize.body,
                          fontWeight: FontWeight.w600,
                          height: 1.2,
                        ),
                      ),
                      if (countryLabel != null) ...[
                        const SizedBox(height: HelmSpacing.xs),
                        Text(
                          countryLabel!,
                          style: TextStyle(
                            color: scheme.onSurfaceVariant,
                            fontFamily: HelmFonts.outfit,
                            fontSize: HelmTypeSize.bodySmall,
                            height: 1.3,
                          ),
                        ),
                      ],
                      if ((!enabled ||
                              (supportLabel != null &&
                                  supportLabel!.trim().isNotEmpty)) &&
                          (supportLabel ?? 'Planning coming soon')
                              .trim()
                              .isNotEmpty) ...[
                        const SizedBox(height: HelmSpacing.xs),
                        Text(
                          !enabled
                              ? (supportLabel?.trim().isNotEmpty == true
                                  ? supportLabel!.trim()
                                  : 'Planning coming soon')
                              : supportLabel!.trim(),
                          style: TextStyle(
                            color: scheme.onSurfaceVariant,
                            fontFamily: HelmFonts.outfit,
                            fontSize: HelmTypeSize.meta,
                            height: 1.3,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                Icon(
                  !enabled
                      ? Icons.lock_outline
                      : selected
                          ? Icons.check_circle_rounded
                          : Icons.radio_button_unchecked_rounded,
                  color: !enabled
                      ? scheme.onSurfaceVariant
                      : selected
                          ? scheme.primary
                          : scheme.outline,
                  size: 22,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _CoverFallback extends StatelessWidget {
  const _CoverFallback({required this.title});

  final String title;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return ColoredBox(
      color: scheme.surfaceContainerHighest,
      child: Center(
        child: Icon(
          Icons.landscape_outlined,
          color: scheme.onSurfaceVariant,
          size: 28,
          semanticLabel: title,
        ),
      ),
    );
  }
}
