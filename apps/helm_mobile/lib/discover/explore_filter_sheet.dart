import 'package:flutter/material.dart';

import '../build/trip_gen/trip_answers.dart';
import '../theme/helm_tokens.dart';
import '../theme/helm_typography.dart';
import 'explore_search.dart';

/// Bottom sheet of Explore filters. Draft changes apply on Show results.
class ExploreFilterSheet extends StatefulWidget {
  const ExploreFilterSheet({
    super.key,
    required this.initial,
    required this.facets,
    this.countryNames = const {},
  });

  final ExploreSearchFilters initial;
  final Future<ExploreSearchFacets> facets;
  final Map<String, String> countryNames;

  static const Key sheetKey = Key('explore-filter-sheet');
  static const Key resetKey = Key('explore-filter-reset');
  static const Key showKey = Key('explore-filter-show');

  @override
  State<ExploreFilterSheet> createState() => _ExploreFilterSheetState();
}

class _ExploreFilterSheetState extends State<ExploreFilterSheet> {
  late ExploreSearchFilters _draft;
  ExploreSearchFacets? _facets;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _draft = widget.initial;
    _load();
  }

  Future<void> _load() async {
    try {
      final facets = await widget.facets;
      if (!mounted) return;
      setState(() {
        _facets = facets;
        _error = null;
        _draft = coerceExploreFilters(_draft, facets);
      });
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = error);
    }
  }

  void _set(ExploreSearchFilters next) {
    final facets = _facets;
    setState(() => _draft = facets == null ? next : coerceExploreFilters(next, facets));
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final facets = _facets;
    final bottom = MediaQuery.paddingOf(context).bottom;

    return SafeArea(
      child: Material(
        key: ExploreFilterSheet.sheetKey,
        color: scheme.surface,
        borderRadius: const BorderRadius.vertical(
          top: Radius.circular(HelmRadius.sheet),
        ),
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(context).height * 0.86,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Padding(
                padding: const EdgeInsetsDirectional.fromSTEB(20, 12, 4, 4),
                child: Row(
                  children: [
                    Expanded(child: _heading(context, 'Filters')),
                    IconButton(
                      tooltip: 'Close filters',
                      onPressed: () => Navigator.of(context).pop(),
                      icon: Icon(Icons.close, color: scheme.onSurface),
                    ),
                  ],
                ),
              ),
              Flexible(
                child: ListView(
                  padding: const EdgeInsetsDirectional.fromSTEB(20, 0, 20, 12),
                  children: [
                    if (_error != null) ...[
                      Text(
                        'Could not load catalog filters.',
                        key: const Key('explore-filter-error'),
                        style: _body(context),
                      ),
                      TextButton(
                        key: const Key('explore-filter-retry'),
                        onPressed: _load,
                        child: const Text('Retry'),
                      ),
                    ],
                    if (facets == null && _error == null)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: HelmSpacing.lg),
                        child: Center(
                          child: CircularProgressIndicator(
                            key: Key('explore-filter-loading'),
                          ),
                        ),
                      ),
                    if (facets != null) ..._loaded(context, facets),
                  ],
                ),
              ),
              DecoratedBox(
                decoration: BoxDecoration(
                  color: scheme.surface,
                  border: Border(top: BorderSide(color: scheme.outlineVariant)),
                ),
                child: Padding(
                  padding: EdgeInsetsDirectional.fromSTEB(8, 8, 20, 12 + bottom),
                  child: Row(
                    children: [
                      TextButton(
                        key: ExploreFilterSheet.resetKey,
                        onPressed: () => _set(ExploreSearchFilters.empty),
                        style: TextButton.styleFrom(
                          foregroundColor: scheme.onSurfaceVariant,
                          minimumSize: const Size(48, 48),
                          textStyle: const TextStyle(
                            fontFamily: HelmFonts.outfit,
                            fontSize: HelmTypeSize.action,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                        child: const Text('Reset all'),
                      ),
                      const SizedBox(width: HelmSpacing.md),
                      Expanded(
                        child: FilledButton(
                          key: ExploreFilterSheet.showKey,
                          onPressed: () => Navigator.of(context).pop(_draft),
                          style: FilledButton.styleFrom(
                            minimumSize: const Size(0, 48),
                            backgroundColor: scheme.primary,
                            foregroundColor: scheme.onPrimary,
                            textStyle: const TextStyle(
                              fontFamily: HelmFonts.outfit,
                              fontSize: HelmTypeSize.action,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          child: const Text('Show results'),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  List<Widget> _loaded(BuildContext context, ExploreSearchFacets facets) {
    final countries = _countryOptions(facets);
    final destinations = _draft.countryCode == null
        ? const <String>[]
        : [
            for (final destination in facets.destinationsIn(_draft.countryCode))
              destination.slug,
          ];
    final subcategories = exploreSubcategoriesFor(_draft.effectiveCategories, facets);
    final preferences = visibleExplorePreferences(
      facets: facets,
      lookingFor: _draft.lookingFor,
      countryCode: _draft.countryCode,
      destinationSlug: _draft.destinationSlug,
    );
    final tiles = [
      _LookTileData(null, 'Everything', Icons.apps_outlined, 'explore-filter-group-everything'),
      _LookTileData(
        ExploreLookingFor.stays,
        'Stays',
        Icons.bed_outlined,
        'explore-filter-category-accommodation',
      ),
      _LookTileData(
        ExploreLookingFor.dining,
        'Dining',
        Icons.restaurant_outlined,
        'explore-filter-group-dining',
      ),
      _LookTileData(
        ExploreLookingFor.activities,
        'Activities',
        Icons.hiking_outlined,
        'explore-filter-group-activities',
      ),
      _LookTileData(
        ExploreLookingFor.attractions,
        'Attractions',
        Icons.account_balance_outlined,
        'explore-filter-group-attractions',
      ),
      _LookTileData(
        ExploreLookingFor.nightlife,
        'Nightlife',
        Icons.nightlife,
        'explore-filter-group-nightlife',
      ),
      if (facets.categories.contains('transport'))
        _LookTileData(
          ExploreLookingFor.transport,
          'Transportation',
          Icons.directions_bus_outlined,
          'explore-filter-group-transport',
        ),
    ];

    return [
      _heading(context, 'Where to?'),
      const SizedBox(height: HelmSpacing.sm),
      if (countries.isEmpty)
        Text('No published countries yet.', style: _body(context))
      else
        _menu(
          context,
          key: const Key('explore-filter-country'),
          icon: Icons.public_outlined,
          value: _draft.countryCode,
          hint: 'All countries',
          options: [
            const _MenuOption(null, 'All countries'),
            for (final code in countries)
              _MenuOption(code, widget.countryNames[code] ?? code),
          ],
          onChanged: (value) => _set(
            _draft.copyWith(countryCode: value, destinationSlug: null),
          ),
        ),
      if (destinations.isNotEmpty) ...[
        const SizedBox(height: HelmSpacing.sm),
        _menu(
          context,
          key: const Key('explore-filter-destination'),
          icon: Icons.place_outlined,
          value: _draft.destinationSlug,
          hint: 'All destinations',
          options: [
            const _MenuOption(null, 'All destinations'),
            for (final slug in destinations)
              _MenuOption(
                slug,
                facets.destinations
                    .firstWhere((destination) => destination.slug == slug)
                    .nameEn,
              ),
          ],
          onChanged: (value) => _set(_draft.copyWith(destinationSlug: value)),
        ),
      ],
      _divider(context),
      _heading(context, 'What are you looking for?'),
      const SizedBox(height: HelmSpacing.sm),
      _tiles(context, tiles),
      if (subcategories.isNotEmpty) ...[
        const SizedBox(height: HelmSpacing.md),
        Text('Subcategory', style: _body(context, strong: true)),
        const SizedBox(height: HelmSpacing.sm),
        Wrap(
          spacing: HelmSpacing.sm,
          runSpacing: HelmSpacing.sm,
          children: [
            for (final subcategory in subcategories)
              _ChoiceChip(
                key: Key('explore-filter-subcategory-$subcategory'),
                label: exploreWordsLabel(subcategory),
                selected: _draft.subcategory == subcategory,
                onSelected: (selected) => _set(
                  _draft.copyWith(subcategory: selected ? subcategory : null),
                ),
              ),
          ],
        ),
      ],
      _divider(context),
      _heading(context, 'Your interests'),
      const SizedBox(height: HelmSpacing.xs),
      Text('Choose as many as you like', style: _body(context)),
      const SizedBox(height: HelmSpacing.sm),
      Wrap(
        spacing: HelmSpacing.sm,
        runSpacing: HelmSpacing.sm,
        children: [
          for (final interest in exploreSearchInterests)
            _ChoiceChip(
              key: Key('explore-filter-interest-${interest.name}'),
              label: exploreInterestLabel(interest),
              icon: _interestIcon(interest),
              selected: _draft.interests.contains(interest),
              onSelected: (selected) {
                final next = {..._draft.interests};
                if (selected) {
                  next.add(interest);
                } else {
                  next.remove(interest);
                }
                _set(_draft.copyWith(interests: next));
              },
            ),
        ],
      ),
      if (preferences.isNotEmpty) ...[
        _divider(context),
        Theme(
          data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
          child: ExpansionTile(
            key: const Key('explore-filter-refine'),
            tilePadding: EdgeInsets.zero,
            childrenPadding: const EdgeInsets.only(bottom: HelmSpacing.sm),
            title: _heading(context, 'Refine your search'),
            subtitle: Text(_refineSummary(preferences), style: _body(context)),
            iconColor: Theme.of(context).colorScheme.primary,
            collapsedIconColor: Theme.of(context).colorScheme.primary,
            children: [
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: Wrap(
                  spacing: HelmSpacing.sm,
                  runSpacing: HelmSpacing.sm,
                  children: [
                    for (final preference in preferences)
                      _ChoiceChip(
                        key: Key('explore-filter-preference-${preference.id}'),
                        label: preference.label,
                        selected: _draft.preferences.contains(preference.id),
                        onSelected: (selected) {
                          final next = {..._draft.preferences};
                          if (selected) {
                            next.add(preference.id);
                          } else {
                            next.remove(preference.id);
                          }
                          _set(_draft.copyWith(preferences: next));
                        },
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ],
      if (facets.helmsPicksAvailable) ...[
        _divider(context),
        SwitchListTile(
          key: const Key('explore-filter-helms-picks'),
          contentPadding: EdgeInsets.zero,
          secondary: Icon(
            Icons.auto_awesome_outlined,
            color: Theme.of(context).colorScheme.primary,
          ),
          title: Text("HELM's picks", style: _body(context, strong: true)),
          subtitle: Text('Our featured recommendations', style: _body(context)),
          value: _draft.helmsPicks,
          onChanged: (selected) => _set(_draft.copyWith(helmsPicks: selected)),
        ),
      ],
      if (_draft.accommodationOnly && facets.ratings.available) ...[
        _divider(context),
        _heading(context, 'Minimum rating'),
        const SizedBox(height: HelmSpacing.sm),
        Wrap(
          spacing: HelmSpacing.sm,
          runSpacing: HelmSpacing.sm,
          children: [
            for (final threshold in facets.ratings.thresholds)
              _ChoiceChip(
                key: Key('explore-filter-rating-$threshold'),
                label: '$threshold+ / ${facets.ratings.scale}',
                selected: _draft.minRating == threshold.toDouble(),
                onSelected: (selected) => _set(
                  _draft.copyWith(minRating: selected ? threshold.toDouble() : null),
                ),
              ),
          ],
        ),
        const SizedBox(height: HelmSpacing.md),
        _heading(context, 'Sort'),
        const SizedBox(height: HelmSpacing.sm),
        Wrap(
          spacing: HelmSpacing.sm,
          runSpacing: HelmSpacing.sm,
          children: [
            _ChoiceChip(
              key: const Key('explore-filter-sort-name'),
              label: 'Name',
              selected: _draft.sort == ExplorePlaceSort.name,
              onSelected: (_) => _set(_draft.copyWith(sort: ExplorePlaceSort.name)),
            ),
            _ChoiceChip(
              key: const Key('explore-filter-sort-rating'),
              label: 'Highest rated',
              selected: _draft.sort == ExplorePlaceSort.rating,
              onSelected: (selected) => _set(
                _draft.copyWith(
                  sort: selected ? ExplorePlaceSort.rating : ExplorePlaceSort.name,
                ),
              ),
            ),
          ],
        ),
      ],
    ];
  }

  String _refineSummary(List<ExplorePreference> preferences) {
    final selected = [
      for (final preference in preferences)
        if (_draft.preferences.contains(preference.id)) preference.label,
    ];
    if (selected.isEmpty) return 'More specific preferences';
    return selected.join(', ');
  }

  bool _tileSelected(ExploreLookingFor? group) {
    if (_draft.lookingFor != null || _draft.category != null) {
      if (group == null) return false;
      if (_draft.lookingFor == group) return true;
      final members = exploreLookingForCategories[group]!;
      return _draft.lookingFor == null &&
          members.length == 1 &&
          members.single == _draft.category;
    }
    return group == null;
  }

  Widget _tiles(BuildContext context, List<_LookTileData> tiles) {
    return LayoutBuilder(
      builder: (context, constraints) {
        const columns = 3;
        final width = (constraints.maxWidth - HelmSpacing.sm * (columns - 1)) / columns;
        return Wrap(
          spacing: HelmSpacing.sm,
          runSpacing: HelmSpacing.sm,
          children: [
            for (final tile in tiles)
              SizedBox(
                width: width,
                child: _LookTile(
                  data: tile,
                  selected: _tileSelected(tile.group),
                  onTap: () => _set(
                    _draft.copyWith(
                      lookingFor: tile.group,
                      category: null,
                      subcategory: null,
                      minRating: null,
                      sort: ExplorePlaceSort.name,
                    ),
                  ),
                ),
              ),
          ],
        );
      },
    );
  }

  Widget _menu(
    BuildContext context, {
    required Key key,
    required IconData icon,
    required String? value,
    required String hint,
    required List<_MenuOption> options,
    required ValueChanged<String?> onChanged,
  }) {
    final scheme = Theme.of(context).colorScheme;
    final border = OutlineInputBorder(
      borderRadius: BorderRadius.circular(HelmRadius.lg),
      borderSide: BorderSide(color: scheme.outlineVariant),
    );
    return DropdownButtonFormField<String?>(
      key: key,
      isExpanded: true,
      value: value,
      decoration: InputDecoration(
        isDense: true,
        filled: true,
        fillColor: scheme.surfaceContainerLowest,
        prefixIcon: Icon(icon, color: scheme.primary),
        contentPadding: const EdgeInsetsDirectional.fromSTEB(12, 14, 12, 14),
        border: border,
        enabledBorder: border,
        focusedBorder: border.copyWith(
          borderSide: BorderSide(color: scheme.primary, width: 1.5),
        ),
      ),
      hint: Text(hint, style: _body(context)),
      style: _body(context, strong: true),
      items: [
        for (final option in options)
          DropdownMenuItem<String?>(
            value: option.value,
            child: Text(option.label, style: _body(context)),
          ),
      ],
      onChanged: onChanged,
    );
  }

  List<String> _countryOptions(ExploreSearchFacets facets) {
    final codes = <String>{
      for (final destination in facets.destinations)
        if (destination.countryCode?.trim().isNotEmpty ?? false)
          destination.countryCode!.trim().toUpperCase(),
    };
    final sorted = codes.toList()
      ..sort((a, b) {
        final left = (widget.countryNames[a] ?? a).toLowerCase();
        final right = (widget.countryNames[b] ?? b).toLowerCase();
        return left.compareTo(right);
      });
    return sorted;
  }

  Widget _heading(BuildContext context, String text) {
    final scheme = Theme.of(context).colorScheme;
    return Text(
      text,
      style: TextStyle(
        color: scheme.primary,
        fontFamily: HelmFonts.fraunces,
        fontSize: HelmTypeSize.card,
        fontWeight: FontWeight.w600,
        height: 1.25,
      ),
    );
  }

  TextStyle _body(BuildContext context, {bool strong = false}) {
    final scheme = Theme.of(context).colorScheme;
    return TextStyle(
      color: strong ? scheme.onSurface : scheme.onSurfaceVariant,
      fontFamily: HelmFonts.outfit,
      fontSize: HelmTypeSize.bodySmall,
      fontWeight: strong ? FontWeight.w600 : FontWeight.w400,
      height: 1.3,
    );
  }

  Widget _divider(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: HelmSpacing.lg),
      child: Divider(
        height: 1,
        color: Theme.of(context).colorScheme.outlineVariant,
      ),
    );
  }
}

class _LookTileData {
  const _LookTileData(this.group, this.label, this.icon, this.keyName);

  final ExploreLookingFor? group;
  final String label;
  final IconData icon;
  final String keyName;
}

class _LookTile extends StatelessWidget {
  const _LookTile({
    required this.data,
    required this.selected,
    required this.onTap,
  });

  final _LookTileData data;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final light = scheme.brightness == Brightness.light;
    final fill = selected
        ? (light ? scheme.primary : scheme.primaryContainer)
        : scheme.surfaceContainerLowest;
    final foreground = selected
        ? (light ? scheme.onPrimary : scheme.onPrimaryContainer)
        : scheme.onSurface;
    return Material(
      key: Key(data.keyName),
      color: fill,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HelmRadius.md),
        side: BorderSide(color: selected ? fill : scheme.outlineVariant),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(HelmRadius.md),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 72),
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: HelmSpacing.sm,
              vertical: HelmSpacing.md,
            ),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(data.icon, color: foreground, size: 22),
                const SizedBox(height: HelmSpacing.xs),
                Text(
                  data.label,
                  textAlign: TextAlign.center,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: foreground,
                    fontFamily: HelmFonts.outfit,
                    fontSize: HelmTypeSize.meta,
                    fontWeight: FontWeight.w600,
                    height: 1.2,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _ChoiceChip extends StatelessWidget {
  const _ChoiceChip({
    super.key,
    required this.label,
    required this.selected,
    required this.onSelected,
    this.icon,
  });

  final String label;
  final bool selected;
  final ValueChanged<bool> onSelected;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final light = scheme.brightness == Brightness.light;
    final fill = selected
        ? (light ? scheme.primary : scheme.primaryContainer)
        : scheme.surfaceContainerLowest;
    final foreground = selected
        ? (light ? scheme.onPrimary : scheme.onPrimaryContainer)
        : scheme.onSurface;
    return FilterChip(
      label: Text(label),
      avatar: icon == null
          ? null
          : Icon(icon, size: 18, color: selected ? foreground : scheme.primary),
      selected: selected,
      showCheckmark: false,
      onSelected: onSelected,
      selectedColor: fill,
      backgroundColor: scheme.surfaceContainerLowest,
      labelStyle: TextStyle(
        color: foreground,
        fontFamily: HelmFonts.outfit,
        fontSize: HelmTypeSize.bodySmall,
        fontWeight: FontWeight.w500,
      ),
      side: BorderSide(color: selected ? fill : scheme.outlineVariant),
      materialTapTargetSize: MaterialTapTargetSize.padded,
    );
  }
}

class _MenuOption {
  const _MenuOption(this.value, this.label);

  final String? value;
  final String label;
}

IconData _interestIcon(TripInterest interest) {
  switch (interest) {
    case TripInterest.culture:
      return Icons.account_balance_outlined;
    case TripInterest.nature:
      return Icons.park_outlined;
    case TripInterest.food:
      return Icons.restaurant_outlined;
    case TripInterest.nightlife:
      return Icons.nightlife;
    case TripInterest.adventure:
      return Icons.terrain_outlined;
  }
}
