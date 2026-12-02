import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../widgets/helm_loading_experience.dart';
import 'destination_detail.dart';
import 'destination_places_browse_screen.dart';
import 'destination_story_adapters.dart';
import 'destination_story_model.dart';
import 'destination_story_template.dart';
import 'explore_search.dart';
import 'place_list_item.dart';

/// Default page size for destination Places (`listCatalogPlaces` limit).
const int kDestinationPlacesPageSize = 20;

/// Destination overview loaded via [HelmApiClient.getDestination], with places
/// for storytelling interests via [HelmApiClient.listCatalogPlaces].
class DestinationOverviewScreen extends StatefulWidget {
  const DestinationOverviewScreen({
    super.key,
    required this.slug,
    required this.apiClient,
    this.onBuildTrip,
    this.placesPageSize = kDestinationPlacesPageSize,
    this.fallbackHeroImageUrl,
    this.fallbackHeroImageAlt,
    this.siblingAreas = const [],
  });

  final String slug;
  final HelmApiClient apiClient;
  final VoidCallback? onBuildTrip;
  final int placesPageSize;

  /// Optional cover from the Explore list card while detail loads / if detail
  /// omits cover.
  final String? fallbackHeroImageUrl;
  final String? fallbackHeroImageAlt;

  /// Optional sibling cities/areas supplied by the group adapter path.
  final List<DestinationStoryArea> siblingAreas;

  @override
  State<DestinationOverviewScreen> createState() =>
      _DestinationOverviewScreenState();
}

enum _OverviewLoadState { loading, notFound, failure, success }

class _DestinationOverviewScreenState extends State<DestinationOverviewScreen> {
  _OverviewLoadState _state = _OverviewLoadState.loading;
  DestinationDetail? _detail;
  Object? _error;
  final List<PlaceListItem> _places = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _state = _OverviewLoadState.loading;
      _error = null;
      _detail = null;
      _places.clear();
    });

    try {
      final response = await widget.apiClient.getDestination(widget.slug);
      final detail = DestinationDetail.fromJson(response);
      if (!mounted) return;
      setState(() {
        _detail = detail;
        _state = _OverviewLoadState.success;
      });
      await _loadPlaces();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e;
        _state = isDestinationNotFoundError(e)
            ? _OverviewLoadState.notFound
            : _OverviewLoadState.failure;
      });
    }
  }

  Future<void> _loadPlaces() async {
    try {
      final response = await widget.apiClient.listCatalogPlaces(
        destinationSlug: widget.slug,
        limit: widget.placesPageSize,
        offset: 0,
      );
      final page = PlaceListPage.fromJson(response);
      if (!mounted) return;
      setState(() {
        _places
          ..clear()
          ..addAll(page.items);
      });
    } catch (_) {
      // Places enrich storytelling; overview stays usable without them.
      if (!mounted) return;
    }
  }

  DestinationStoryModel get _story {
    final detail = _detail!;
    return destinationStoryFromOverview(
      detail: detail,
      places: _places,
      siblingAreas: widget.siblingAreas,
      showBuildCta: widget.onBuildTrip != null,
      fallbackHeroImageUrl: widget.fallbackHeroImageUrl,
      fallbackHeroImageAlt: widget.fallbackHeroImageAlt,
    );
  }

  void _openPlacesBrowse({ExploreLookingFor? lookingFor}) {
    final detail = _detail;
    if (detail == null) return;
    Navigator.of(context).push<void>(
      MaterialPageRoute<void>(
        builder: (_) => DestinationPlacesBrowseScreen(
          destinationLabel: detail.nameEn,
          apiClient: widget.apiClient,
          destinationSlugs: [detail.slug],
          initialLookingFor: lookingFor,
          initialPlaces: List<PlaceListItem>.from(_places),
          placesPageSize: widget.placesPageSize,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(_detail?.nameEn ?? 'Destination'),
        leading: IconButton(
          key: const Key('destination-overview-back'),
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
      case _OverviewLoadState.loading:
        return HelmLoadingExperience.globePage(
          key: const Key('destination-overview-loading'),
          title: 'Loading destination',
        );
      case _OverviewLoadState.notFound:
        return const Center(
          child: Padding(
            padding: EdgeInsets.all(24),
            child: Text(
              'Destination not found',
              key: Key('destination-overview-not-found'),
              textAlign: TextAlign.center,
            ),
          ),
        );
      case _OverviewLoadState.failure:
        return Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'Could not load destination',
                  key: const Key('destination-overview-failure'),
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 8),
                Text(
                  _error?.toString() ?? 'Unknown error',
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                const SizedBox(height: 16),
                FilledButton(
                  key: const Key('destination-overview-retry'),
                  onPressed: _load,
                  child: const Text('Retry'),
                ),
              ],
            ),
          ),
        );
      case _OverviewLoadState.success:
        final story = _story;
        return DestinationStoryTemplate(
          model: story,
          listKey: Key('destination-overview-${story.storyKey}'),
          onInterestTap: (interest) =>
              _openPlacesBrowse(lookingFor: interest.lookingFor),
          onExplorePlaces: story.showExplorePlaces
              ? () => _openPlacesBrowse()
              : null,
          onBuildTrip: widget.onBuildTrip,
        );
    }
  }
}
