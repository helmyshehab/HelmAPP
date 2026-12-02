import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../theme/helm_tokens.dart';
import '../theme/helm_typography.dart';
import '../theme/helm_wrapping_text.dart';
import '../widgets/helm_globe_canvas.dart';
import '../widgets/helm_loading_experience.dart';
import 'destination_list_item.dart';
import 'destination_overview_screen.dart';
import 'globe_destinations.dart';

/// Immersive Explore globe with destination markers and compact preview.
///
/// Non-globe browsing stays available via the destination list below.
class DiscoverGlobe extends StatefulWidget {
  const DiscoverGlobe({
    super.key,
    required this.apiClient,
    this.seedItems,
    this.catalogComplete = false,
    this.onExplore,
  });

  static const Key statusKey = Key('discover-globe-status');
  static const Key canvasKey = Key('discover-globe-canvas');
  static const Key previewKey = Key('discover-globe-preview');
  static const Key exploreKey = Key('discover-globe-explore');
  static const Key dismissKey = Key('discover-globe-preview-dismiss');

  /// Idle pause before auto-rotation resumes after a marker focus.
  static const Duration idleResumeDelay = Duration(seconds: 8);

  final HelmApiClient apiClient;

  /// When the Discover list already holds the full catalog, reuse it.
  final List<DestinationListItem>? seedItems;

  /// True when [seedItems] covers `total` (no further list pages pending).
  final bool catalogComplete;

  final void Function(DestinationListItem item)? onExplore;

  @override
  DiscoverGlobeState createState() => DiscoverGlobeState();
}

enum _GlobeLoadState { loading, ready, empty, unavailable }

class DiscoverGlobeState extends State<DiscoverGlobe> {
  final GlobalKey<HelmGlobeCanvasState> _canvasKey =
      GlobalKey<HelmGlobeCanvasState>();

  _GlobeLoadState _state = _GlobeLoadState.loading;
  List<DestinationListItem> _destinations = const [];
  DestinationListItem? _selected;
  int _generation = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant DiscoverGlobe oldWidget) {
    super.didUpdateWidget(oldWidget);
    final seedChanged = !identical(oldWidget.seedItems, widget.seedItems) ||
        oldWidget.catalogComplete != widget.catalogComplete;
    if (seedChanged && widget.catalogComplete) {
      _load();
    }
  }

  Future<void> _load() async {
    final generation = ++_generation;
    setState(() {
      _state = _GlobeLoadState.loading;
      _selected = null;
    });

    try {
      List<DestinationListItem> plotted;
      final seed = widget.seedItems;
      if (widget.catalogComplete && seed != null) {
        plotted = withPlottableCoordinates(seed);
      } else {
        plotted = await fetchAllGlobeDestinations(widget.apiClient);
      }
      if (!mounted || generation != _generation) return;
      setState(() {
        _destinations = plotted;
        _state =
            plotted.isEmpty ? _GlobeLoadState.empty : _GlobeLoadState.ready;
      });
    } catch (_) {
      if (!mounted || generation != _generation) return;
      setState(() => _state = _GlobeLoadState.unavailable);
    }
  }

  List<HelmGlobeMarkerData> get _markers => [
        for (final item in _destinations)
          if (item.hasPlottableCoordinates)
            HelmGlobeMarkerData(
              id: item.id,
              latitude: item.latitude!,
              longitude: item.longitude!,
              label: item.nameEn,
              data: item,
            ),
      ];

  void _focusDestination(DestinationListItem item) {
    setState(() => _selected = item);
    _canvasKey.currentState?.focusId(item.id, animate: true);
  }

  /// Test hook: marker taps are package-internal and hard to drive in widgets.
  @visibleForTesting
  void focusDestinationForTest(DestinationListItem item) {
    _focusDestination(item);
  }

  void _dismissPreview() {
    setState(() => _selected = null);
    _canvasKey.currentState?.clearFocus();
  }

  void _explore(DestinationListItem item) {
    final custom = widget.onExplore;
    if (custom != null) {
      custom(item);
      return;
    }
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => DestinationOverviewScreen(
          slug: item.slug,
          apiClient: widget.apiClient,
        ),
      ),
    );
  }

  Widget _compactPreview(DestinationListItem item) {
    final scheme = Theme.of(context).colorScheme;
    final summary = item.availableSummary;

    return Material(
      key: DiscoverGlobe.previewKey,
      color: scheme.surfaceContainer,
      shape: RoundedRectangleBorder(
        borderRadius: const BorderRadius.all(Radius.circular(HelmRadius.md)),
        side: BorderSide(color: scheme.outlineVariant),
      ),
      child: Padding(
        padding: const EdgeInsets.all(HelmSpacing.lg),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: HelmWrappingText(
                    item.nameEn,
                    style: TextStyle(
                      color: scheme.onSurface,
                      fontFamily: HelmFonts.fraunces,
                      fontSize: 22,
                      fontWeight: FontWeight.w600,
                      height: 1.25,
                      letterSpacing: -0.3,
                    ),
                  ),
                ),
                IconButton(
                  key: DiscoverGlobe.dismissKey,
                  tooltip: 'Dismiss selection',
                  onPressed: _dismissPreview,
                  style: IconButton.styleFrom(
                    minimumSize: const Size(44, 44),
                    tapTargetSize: MaterialTapTargetSize.padded,
                  ),
                  icon: Icon(
                    Icons.close,
                    color: scheme.onSurfaceVariant,
                    size: 20,
                  ),
                ),
              ],
            ),
            if (summary != null) ...[
              const SizedBox(height: HelmSpacing.sm),
              Text(
                summary,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: scheme.onSurface,
                  fontFamily: HelmFonts.outfit,
                  fontFamilyFallback: HelmFonts.arabicFallback,
                  fontSize: 15,
                  height: 1.4,
                ),
              ),
            ],
            const SizedBox(height: HelmSpacing.md),
            FilledButton(
              key: DiscoverGlobe.exploreKey,
              onPressed: () => _explore(item),
              child: const Text('Explore destination'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    switch (_state) {
      case _GlobeLoadState.loading:
        return const Padding(
          padding: EdgeInsets.only(bottom: HelmSpacing.lg),
          child: SizedBox(
            key: DiscoverGlobe.statusKey,
            height: 280,
            child: HelmLoadingExperience.globePage(
              key: Key('discover-globe-loading'),
              title: 'Charting destinations',
              semanticLabel: 'Loading interactive globe',
            ),
          ),
        );
      case _GlobeLoadState.empty:
        return const SizedBox.shrink();
      case _GlobeLoadState.unavailable:
        return Padding(
          padding: const EdgeInsets.only(bottom: HelmSpacing.lg),
          child: Text(
            'The interactive globe is unavailable right now. Browse destinations below.',
            key: DiscoverGlobe.statusKey,
            style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                  color: Theme.of(context).colorScheme.onSurfaceVariant,
                ),
          ),
        );
      case _GlobeLoadState.ready:
        final selected = _selected;
        return Padding(
          padding: const EdgeInsets.only(bottom: HelmSpacing.lg),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              HelmGlobeCanvas(
                key: _canvasKey,
                canvasKey: DiscoverGlobe.canvasKey,
                markers: _markers,
                focusedId: selected?.id,
                height: 320,
                idleResumeDelay: DiscoverGlobe.idleResumeDelay,
                semanticLabel:
                    'Interactive destination globe. Published destinations are also listed below.',
                onMarkerTap: (marker) {
                  final data = marker.data;
                  if (data is DestinationListItem) {
                    _focusDestination(data);
                  }
                },
              ),
              if (selected != null) ...[
                const SizedBox(height: HelmSpacing.md),
                _compactPreview(selected),
              ],
            ],
          ),
        );
    }
  }
}
