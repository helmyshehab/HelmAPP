import 'planner_rollout.dart';
import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../discover/destination_group.dart';
import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'route_intent.dart';
import 'trip_answers.dart';
import 'thailand_trip_preview.dart';

/// Collects route intent before the traveler answers the trip questions.
class RouteIntentScreen extends StatefulWidget {
  const RouteIntentScreen({
    super.key,
    required this.initialAnswers,
    required this.eligibleAreaSlugs,
    this.groupLabel = 'Bali',
    this.apiClient,
  });

  final TripAnswers initialAnswers;
  final List<String> eligibleAreaSlugs;
  final String groupLabel;
  final HelmApiClient? apiClient;

  @override
  State<RouteIntentScreen> createState() => _RouteIntentScreenState();
}

class _RouteIntentScreenState extends State<RouteIntentScreen> {
  late TripRouteIntent _intent;
  late Set<String> _selectedAreas;
  late String _originating;
  String? _error;
  Future<List<String>>? _publishedAreas;

  void _loadAreas() {
    final client = widget.apiClient;
    if (widget.initialAnswers.destination == TripDestinationChoice.thailand &&
        client != null) {
      _publishedAreas = loadPublishedThailandAreas(client);
    }
  }

  @override
  void initState() {
    super.initState();
    _loadAreas();
    final initial = widget.initialAnswers;
    _originating = (initial.originatingAreaSlug ?? 'ubud').trim().toLowerCase();
    if (_originating.isEmpty) _originating = 'ubud';
    _intent = initial.routeIntent ?? TripRouteIntent.stayOne;
    final seeded = initial.selectedAreaSlugs
        .map((s) => s.trim().toLowerCase())
        .where((s) => s.isNotEmpty)
        .toSet();
    if (seeded.isNotEmpty) {
      _selectedAreas = seeded;
    } else {
      _selectedAreas = {
        if (widget.eligibleAreaSlugs
            .map((s) => s.toLowerCase())
            .contains(_originating))
          _originating,
      };
    }
  }

  void _selectIntent(TripRouteIntent intent) {
    setState(() {
      _intent = intent;
      _error = null;
      if (intent == TripRouteIntent.stayOne) {
        _selectedAreas = {_originating};
      } else if (intent == TripRouteIntent.helpMeChoose) {
        _selectedAreas = {};
      } else if (_selectedAreas.isEmpty) {
        _selectedAreas = {_originating};
      }
    });
  }

  void _toggleArea(String slug) {
    final normalized = slug.trim().toLowerCase();
    setState(() {
      _error = null;
      if (_intent != TripRouteIntent.chooseAreas) {
        _intent = TripRouteIntent.chooseAreas;
      }
      if (_selectedAreas.contains(normalized)) {
        if (_selectedAreas.length > 1) {
          _selectedAreas = {..._selectedAreas}..remove(normalized);
        }
      } else {
        _selectedAreas = {..._selectedAreas, normalized};
      }
    });
  }

  void _continue(List<String> availableAreas) {
    final eligible = availableAreas
        .map((s) => s.trim().toLowerCase())
        .where((s) => s.isNotEmpty)
        .toList(growable: false);
    if (_intent == TripRouteIntent.chooseAreas && _selectedAreas.isEmpty) {
      setState(() => _error = 'Select at least one area to include.');
      return;
    }
    final demoRecommendation = widget.initialAnswers.destination == TripDestinationChoice.thailand &&
        _intent == TripRouteIntent.helpMeChoose && PlannerRollout.isThailandExpansionDemoEnabled;
    if (widget.initialAnswers.destination == TripDestinationChoice.thailand &&
        _intent == TripRouteIntent.helpMeChoose) {
      _selectedAreas = {
        'bangkok',
        if (PlannerRollout.isThailandExpansionDemoEnabled) 'krabi',
        'phuket',
      };
    }
    final maxCities = PlannerRollout.isThailandExpansionDemoEnabled ? 3 : 2;
    if (widget.initialAnswers.destination == TripDestinationChoice.thailand &&
        _intent == TripRouteIntent.chooseAreas &&
        _selectedAreas.length > maxCities) {
      setState(() => _error = 'Choose up to $maxCities areas for Thailand.');
      return;
    }
    final areas = normalizeSelectedAreaSlugs(
      intent: demoRecommendation ? TripRouteIntent.chooseAreas : _intent,
      originatingAreaSlug: _originating,
      selected: _selectedAreas,
      eligibleSlugs: eligible,
    );
    if (_intent == TripRouteIntent.chooseAreas && areas.isEmpty) {
      setState(() => _error = 'Select at least one area to include.');
      return;
    }
    final next = widget.initialAnswers.copyWith(
      destinationGroupId: widget.initialAnswers.destinationGroupId ?? 'bali',
      originatingAreaSlug: _originating,
      routeIntent: _intent,
      selectedAreaSlugs: areas,
      clearRouteIntent: false,
    );
    Navigator.of(context).pop(next);
  }

  @override
  Widget build(BuildContext context) {
    final publishedAreas = _publishedAreas;
    if (publishedAreas == null) {
      return _buildPicker(context, widget.eligibleAreaSlugs);
    }
    return FutureBuilder<List<String>>(
      future: publishedAreas,
      builder: (context, snapshot) {
        final published = snapshot.data;
        final areas = published == null ? null : [
          ...published,
          if (PlannerRollout.isThailandExpansionDemoEnabled &&
              !published.contains('krabi')) 'krabi',
        ];
        if (areas != null && areas.contains(_originating)) {
          return _buildPicker(context, areas);
        }
        return Scaffold(
          appBar: AppBar(title: const Text('Build')),
          body: Center(
            child: snapshot.connectionState != ConnectionState.done
                ? const CircularProgressIndicator()
                : Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Text('Could not load available Thailand areas.'),
                      TextButton(
                        onPressed: () => setState(_loadAreas),
                        child: const Text('Retry'),
                      ),
                    ],
                  ),
          ),
        );
      },
    );
  }

  Widget _buildPicker(BuildContext context, List<String> availableAreas) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final eligible = availableAreas
        .map((s) => s.trim().toLowerCase())
        .where((s) => s.isNotEmpty)
        .toList(growable: false);

    return Scaffold(
      key: const Key('route-intent-screen'),
      appBar: AppBar(
        title: const Text('Build'),
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
          children: [
            Text(
              'Where in ${widget.groupLabel} would you like to go?',
              key: const Key('route-intent-title'),
              style: TextStyle(
                color: scheme.onSurface,
                fontFamily: HelmFonts.fraunces,
                fontSize: HelmTypeSize.section,
                fontWeight: FontWeight.w600,
                height: 1.25,
              ),
            ),
            const SizedBox(height: HelmSpacing.sm),
            Text(
              widget.initialAnswers.destination == TripDestinationChoice.thailand
                  ? (PlannerRollout.isThailandExpansionDemoEnabled
                      ? 'Try a sample route through Bangkok, Krabi, and Phuket.'
                      : 'Choose one city or a Bangkok → Phuket trip.')
                  : 'You’re planning a whole trip across the areas you include. '
                      'We’ll place overnight bases and day visits once we know your '
                      'dates and preferences.',
              style: TextStyle(
                color: scheme.onSurfaceVariant,
                fontFamily: HelmFonts.outfit,
                fontSize: HelmTypeSize.bodySmall,
                height: 1.45,
              ),
            ),
            const SizedBox(height: HelmSpacing.xl),
            for (final intent in TripRouteIntent.values) ...[
              _IntentOption(
                intent: intent,
                selected: _intent == intent,
                onTap: () => _selectIntent(intent),
              ),
              const SizedBox(height: HelmSpacing.sm),
            ],
            if (_intent == TripRouteIntent.chooseAreas ||
                _intent == TripRouteIntent.stayOne) ...[
              const SizedBox(height: HelmSpacing.lg),
              Text(
                _intent == TripRouteIntent.stayOne
                    ? 'Your base'
                    : 'Areas to include',
                style: TextStyle(
                  color: scheme.onSurface,
                  fontFamily: HelmFonts.outfit,
                  fontSize: HelmTypeSize.body,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: HelmSpacing.sm),
              Wrap(
                key: const Key('route-intent-area-chips'),
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final slug in eligible)
                    FilterChip(
                      key: Key('route-intent-area-$slug'),
                      label: Text(baliAreaLabelForSlug(slug)),
                      selected: _selectedAreas.contains(slug),
                      onSelected: _intent == TripRouteIntent.stayOne
                          ? (selected) {
                              if (selected) {
                                setState(() {
                                  _originating = slug;
                                  _selectedAreas = {slug};
                                  _error = null;
                                });
                              }
                            }
                          : (_) => _toggleArea(slug),
                    ),
                ],
              ),
            ],
            if (_intent == TripRouteIntent.helpMeChoose) ...[
              const SizedBox(height: HelmSpacing.lg),
              Text(
                'We’ll recommend overnight bases and day visits from your '
                'answers and published catalog coverage. You can adjust the '
                'route before Trip Preview.',
                key: const Key('route-intent-help-note'),
                style: TextStyle(
                  color: scheme.onSurfaceVariant,
                  fontFamily: HelmFonts.outfit,
                  fontSize: HelmTypeSize.bodySmall,
                  height: 1.45,
                ),
              ),
            ],
            if (_error != null) ...[
              const SizedBox(height: HelmSpacing.md),
              Text(
                _error!,
                key: const Key('route-intent-error'),
                style: TextStyle(
                  color: scheme.error,
                  fontFamily: HelmFonts.outfit,
                  fontSize: HelmTypeSize.bodySmall,
                ),
              ),
            ],
          ],
        ),
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 16),
          child: FilledButton(
            key: const Key('route-intent-continue'),
            onPressed: () => _continue(eligible),
            child: const Text('Continue'),
          ),
        ),
      ),
    );
  }
}

class _IntentOption extends StatelessWidget {
  const _IntentOption({
    required this.intent,
    required this.selected,
    required this.onTap,
  });

  final TripRouteIntent intent;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Material(
      color: selected ? scheme.primaryContainer : scheme.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HelmRadius.md),
        side: BorderSide(
          color: selected ? scheme.primary : scheme.outlineVariant,
        ),
      ),
      child: InkWell(
        key: Key('route-intent-option-${intent.name}'),
        onTap: onTap,
        borderRadius: BorderRadius.circular(HelmRadius.md),
        child: Padding(
          padding: const EdgeInsets.all(HelmSpacing.md),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(
                selected
                    ? Icons.radio_button_checked
                    : Icons.radio_button_off,
                color: selected ? scheme.primary : scheme.onSurfaceVariant,
              ),
              const SizedBox(width: HelmSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      routeIntentLabel(intent),
                      style: TextStyle(
                        color: scheme.onSurface,
                        fontFamily: HelmFonts.outfit,
                        fontSize: HelmTypeSize.body,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      routeIntentDescription(intent),
                      style: TextStyle(
                        color: scheme.onSurfaceVariant,
                        fontFamily: HelmFonts.outfit,
                        fontSize: HelmTypeSize.bodySmall,
                        height: 1.4,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
