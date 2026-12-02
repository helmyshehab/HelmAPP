import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import 'destination_group.dart';
import 'destination_list_item.dart';
import 'destination_places_browse_screen.dart';
import 'destination_story_adapters.dart';
import 'destination_story_model.dart';
import 'destination_story_template.dart';
import 'explore_search.dart';
import 'place_list_item.dart';

/// Destination group storytelling (cities & areas + interests).
class DestinationGroupScreen extends StatefulWidget {
  const DestinationGroupScreen({
    super.key,
    required this.group,
    required this.apiClient,
    required this.onDestinationSelected,
    this.onBuildTrip,
    this.placesPageSize = 20,
  });

  final DestinationGroupView group;
  final HelmApiClient apiClient;
  final void Function(DestinationListItem item) onDestinationSelected;
  final VoidCallback? onBuildTrip;
  final int placesPageSize;

  @override
  State<DestinationGroupScreen> createState() => _DestinationGroupScreenState();
}

class _DestinationGroupScreenState extends State<DestinationGroupScreen> {
  final List<PlaceListItem> _places = [];
  bool _placesLoading = true;

  @override
  void initState() {
    super.initState();
    _loadPlaces();
  }

  Future<void> _loadPlaces() async {
    setState(() {
      _placesLoading = true;
      _places.clear();
    });

    final byId = <String, PlaceListItem>{};
    await Future.wait([
      for (final member in widget.group.members)
        _loadMemberPlaces(member.slug, byId),
    ]);

    if (!mounted) return;
    setState(() {
      _places
        ..clear()
        ..addAll(byId.values);
      _placesLoading = false;
    });
  }

  Future<void> _loadMemberPlaces(
    String slug,
    Map<String, PlaceListItem> byId,
  ) async {
    try {
      final response = await widget.apiClient.listCatalogPlaces(
        destinationSlug: slug,
        limit: widget.placesPageSize,
        offset: 0,
      );
      final page = PlaceListPage.fromJson(response);
      for (final place in page.items) {
        byId.putIfAbsent(place.id, () => place);
      }
    } catch (_) {
      // Group storytelling stays usable without places for a member.
    }
  }

  DestinationStoryModel get _story {
    return destinationStoryFromGroup(
      group: widget.group,
      places: _places,
      showBuildCta: widget.onBuildTrip != null,
    );
  }

  void _onAreaTap(DestinationStoryArea area) {
    for (final member in widget.group.members) {
      if (member.slug == area.slug) {
        widget.onDestinationSelected(member);
        return;
      }
    }
  }

  void _openPlacesBrowse({ExploreLookingFor? lookingFor}) {
    Navigator.of(context).push<void>(
      MaterialPageRoute<void>(
        builder: (_) => DestinationPlacesBrowseScreen(
          destinationLabel: widget.group.labelEn,
          apiClient: widget.apiClient,
          destinationSlugs: [
            for (final member in widget.group.members) member.slug,
          ],
          initialLookingFor: lookingFor,
          initialPlaces: List<PlaceListItem>.from(_places),
          placesPageSize: widget.placesPageSize,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final story = _story;
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.group.labelEn),
        leading: IconButton(
          key: const Key('destination-group-back'),
          icon: const Icon(Icons.arrow_back),
          tooltip: 'Back',
          onPressed: () => Navigator.of(context).maybePop(),
        ),
      ),
      body: Stack(
        children: [
          DestinationStoryTemplate(
            model: story,
            listKey: Key('explore-group-screen-${widget.group.id}'),
            onAreaTap: _onAreaTap,
            onInterestTap: (interest) =>
                _openPlacesBrowse(lookingFor: interest.lookingFor),
            onExplorePlaces:
                story.showExplorePlaces ? () => _openPlacesBrowse() : null,
            onBuildTrip: widget.onBuildTrip,
          ),
          if (_placesLoading && _places.isEmpty)
            const Positioned(
              left: 0,
              right: 0,
              bottom: 24,
              child: Center(
                child: SizedBox(
                  width: 20,
                  height: 20,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
