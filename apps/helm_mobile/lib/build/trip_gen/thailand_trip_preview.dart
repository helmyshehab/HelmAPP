import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../auth/traveler_session.dart';
import '../../discover/destination_group.dart';
import '../../discover/destination_list_item.dart';
import '../../discover/place_list_item.dart';
import '../../theme/helm_tokens.dart';
import '../../widgets/helm_editorial_row.dart';
import 'overnight_stops.dart';
import 'published_catalog.dart';
import 'route_intent.dart';
import 'trip_answers.dart';
import 'trip_preview_draft.dart';
import 'trip_preview_editorial.dart';

/// Published Thailand group members with optional destination covers from list.
Future<({List<String> slugs, Map<String, DestinationListItem> bySlug})>
    loadPublishedThailandAreaCatalog(HelmApiClient client) async {
  final members = destinationGroupById('thailand')!.memberSlugs;
  final bySlug = <String, DestinationListItem>{};
  var offset = 0;
  while (true) {
    final page =
        await client.listDestinations(country: 'TH', limit: 50, offset: offset);
    final items = DestinationListItem.parseItems(page);
    for (final item in items) {
      bySlug[item.slug] = item;
    }
    offset += items.length;
    final total = page['total'];
    if (items.isEmpty || (total is num ? offset >= total : items.length < 50)) {
      break;
    }
  }
  final slugs = members.where(bySlug.containsKey).toList();
  return (
    slugs: slugs,
    bySlug: {
      for (final slug in slugs) slug: bySlug[slug]!,
    },
  );
}

Future<List<String>> loadPublishedThailandAreas(HelmApiClient client) async {
  final catalog = await loadPublishedThailandAreaCatalog(client);
  return catalog.slugs;
}

String? _resolvableCoverUrl(String? raw) =>
    helmResolvableMediaUrl(raw) ? raw!.trim() : null;

Widget _thailandCoverFrame({
  required Key key,
  required String? imageUrl,
  required String semanticLabel,
  required IconData placeholderIcon,
}) {
  return LayoutBuilder(
    builder: (context, constraints) {
      return HelmPreviewMediaFrame(
        key: key,
        imageUrl: imageUrl,
        semanticLabel: semanticLabel,
        placeholderIcon: placeholderIcon,
        height: HelmPreviewMediaFrame.experienceHeightForWidth(
          constraints.maxWidth,
        ),
      );
    },
  );
}

class ThailandTripPreview extends StatefulWidget {
  const ThailandTripPreview({
    super.key,
    required this.answers,
    required this.apiClient,
    this.auth,
    this.snapshot,
    this.draftId,
    this.onExitToExplore,
  });

  final TripAnswers answers;
  final HelmApiClient apiClient;
  final TravelerAuth? auth;
  final TripPreviewDraftSnapshot? snapshot;
  final String? draftId;
  final VoidCallback? onExitToExplore;

  @override
  State<ThailandTripPreview> createState() => _ThailandTripPreviewState();
}

class _ThailandTripPreviewState extends State<ThailandTripPreview> {
  late Future<List<_ThailandStay>> _route = _loadRoute();
  final _selectedHotels = <String, String>{};
  final _selectedActivities = <int, String>{};

  late String? _draftId = widget.draftId;
  final _createKey =
      'thailand-preview-${DateTime.now().microsecondsSinceEpoch}';
  Map<String, dynamic>? _createReplay;
  String? _saveMessage;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    // Capture the initial session before any async work.
    final auth = widget.auth;
    if (auth != null) {
      _boundGeneration = auth.authGeneration;
      auth.sessionListenable.addListener(_sessionChanged);
    }
    final snapshot = widget.snapshot;
    if (snapshot == null) return;
    for (final stop in snapshot.overnightStops) {
      _selectedHotels[stop.id] = stop.lodgingSlug;
    }
    for (var i = 0; i < snapshot.dayStopSlugs.length; i++) {
      final stops = snapshot.dayStopSlugs[i];
      _selectedActivities[i + 1] = stops.isEmpty ? '' : stops.first;
    }
  }

  int? _boundGeneration;

  void _sessionChanged() {
    if (widget.auth?.authGeneration != _boundGeneration && mounted) {
      final route = ModalRoute.of(context);
      if (route != null && route.isActive) {
        Navigator.of(context).removeRoute(route);
      }
    }
  }

  @override
  void dispose() {
    widget.auth?.sessionListenable.removeListener(_sessionChanged);
    super.dispose();
  }

  Future<List<_ThailandStay>> _loadRoute() async {
    final areaCatalog = await loadPublishedThailandAreaCatalog(widget.apiClient);
    final areas = areaCatalog.slugs;
    final answers = widget.answers;
    final origin = answers.originatingAreaSlug;
    final nights = answers.nights ?? 1;
    final saved = widget.snapshot?.overnightStops;
    final chosen = saved != null && saved.isNotEmpty
        ? saved.map((stop) => stop.id).where(areas.contains).toSet()
        : <String>{
            if (answers.routeIntent != TripRouteIntent.chooseAreas &&
                origin != null &&
                areas.contains(origin))
              origin,
            if (answers.routeIntent == TripRouteIntent.chooseAreas)
              ...answers.selectedAreaSlugs.where(areas.contains),
            if (answers.routeIntent == TripRouteIntent.helpMeChoose) ...areas,
          };
    // Places per area only — destination covers reuse listDestinations above.
    final coverage = await Future.wait(chosen.map((area) async {
      final catalog = await loadPublishedPlacesForDestination(
        widget.apiClient,
        destinationSlug: area,
      );
      return (area: area, places: catalog.bySlug.values.toList());
    }));
    final available = coverage
        .where((entry) =>
            entry.places.any((place) => place.category == 'accommodation'))
        .toList();
    if (saved != null && saved.isNotEmpty && available.length != saved.length) {
      return const [];
    }
    final maxBases = answers.routeIntent == TripRouteIntent.stayOne ||
            nights < 2 ||
            (answers.routeIntent == TripRouteIntent.helpMeChoose && nights < 4)
        ? 1
        : 2;
    if (saved == null &&
        answers.routeIntent == TripRouteIntent.chooseAreas &&
        (available.length != answers.selectedAreaSlugs.length ||
            available.length > maxBases)) {
      return const [];
    }
    if (saved == null && answers.routeIntent == TripRouteIntent.helpMeChoose) {
      final interests = answers.resolvedInterests;
      final categories = {
        if (interests.contains(TripInterest.food)) ...[
          'dining',
          'restaurant',
          'cafe'
        ],
        if (interests.contains(TripInterest.nightlife)) ...['nightlife', 'bar'],
        if (interests.contains(TripInterest.culture) ||
            interests.contains(TripInterest.nature))
          'attraction',
        if (interests.contains(TripInterest.adventure)) 'activity',
      };
      final scores = {
        for (final entry in available)
          entry.area: entry.places
              .where((place) => categories.contains(place.category))
              .length,
      };
      final order = scores.keys.toList();
      available.sort((a, b) {
        final score = scores[b.area]!.compareTo(scores[a.area]!);
        return score != 0
            ? score
            : order.indexOf(a.area).compareTo(order.indexOf(b.area));
      });
    }
    final bases = available.take(maxBases).toList();
    return [
      for (var i = 0; i < bases.length; i++)
        _ThailandStay(
          area: bases[i].area,
          areaDestination: areaCatalog.bySlug[bases[i].area],
          nights: saved != null && saved.isNotEmpty
              ? saved[i].nightCount
              : bases.length == 1
                  ? nights
                  : (i == 0 ? (nights + 1) ~/ 2 : nights ~/ 2),
          hotels: bases[i]
              .places
              .where((place) => place.category == 'accommodation')
              .toList(),
          activities: bases[i]
              .places
              .where((place) =>
                  place.category == 'activity' ||
                  place.category == 'attraction' ||
                  (place.category == 'dining' &&
                      answers.resolvedInterests.contains(TripInterest.food)) ||
                  (place.category == 'nightlife' &&
                      answers.resolvedInterests
                          .contains(TripInterest.nightlife)))
              .toList(),
        ),
    ];
  }

  Future<void> _save(List<_ThailandStay> stays) async {
    final auth = widget.auth;
    final session = auth?.session;
    if (auth == null ||
        session == null ||
        _saving ||
        auth.authGeneration != _boundGeneration) {
      return;
    }
    setState(() {
      _saving = true;
      _saveMessage = null;
    });

    var night = 1;
    final segments = <OvernightStop>[];
    final days = <List<String>>[];
    for (final stay in stays) {
      segments.add(OvernightStop(
        id: stay.area,
        lodgingSlug: _hotelFor(stay),
        fromNight: night,
        toNight: night + stay.nights - 1,
        areaLabel: baliAreaLabelForSlug(stay.area),
      ));
      for (var index = 0; index < stay.nights; index++, night++) {
        final slug = index == 0 && night > 1
            ? ''
            : _activityFor(night, index, stay.activities);
        days.add([if (slug.isNotEmpty) slug]);
      }
    }
    final constraints = TripPreviewDraftSnapshot(
      answers: widget.answers,
      flightId: 'none',
      hotelSlug: segments.first.lodgingSlug,
      includedActivitySlugs: const {},
      dayStopSlugs: days,
      overnightStops: segments,
      constraintKind: tripPreviewConstraintKind,
    ).toConstraints();
    final title = tripPreviewDraftTitle(widget.answers);
    try {
      final client = widget.apiClient;
      await client.bootstrapCustomerProfile(accessToken: session.accessToken);
      if (!mounted || auth.authGeneration != _boundGeneration) return;
      final id = _draftId;
      if (id == null) {
        _createReplay ??= constraints;
        final draft = await client.createTripDraft(
          accessToken: session.accessToken,
          title: title,
          constraints: _createReplay,
          clientRequestKey: _createKey,
        );
        if (!mounted || auth.authGeneration != _boundGeneration) return;
        _draftId = draft.id;
        if (!identical(constraints, _createReplay)) {
          await client.updateTripDraft(
            accessToken: session.accessToken,
            id: draft.id,
            title: title,
            constraints: constraints,
          );
        }
      } else {
        await client.updateTripDraft(
          accessToken: session.accessToken,
          id: id,
          title: title,
          constraints: constraints,
        );
      }
      if (!mounted || auth.authGeneration != _boundGeneration) return;
      setState(() => _saveMessage = 'Trip saved. Reopen it from Build.');
    } catch (_) {
      if (mounted && auth.authGeneration == _boundGeneration) {
        setState(() => _saveMessage = 'Could not save this trip. Try again.');
      }
    } finally {
      if (mounted && auth.authGeneration == _boundGeneration) {
        setState(() => _saving = false);
      }
    }
  }

  String _hotelFor(_ThailandStay stay) {
    final selected = _selectedHotels[stay.area];
    return stay.hotels.any((item) => item.slug == selected)
        ? selected!
        : stay.hotels.first.slug;
  }

  String _activityFor(int day, int index, List<PlaceListItem> items) {
    final selected = _selectedActivities[day];
    if (selected != null) {
      return items.any((item) => item.slug == selected) ? selected : '';
    }
    return index < items.length ? items[index].slug : '';
  }

  PlaceListItem? _hotelPlace(_ThailandStay stay) {
    final slug = _hotelFor(stay);
    for (final hotel in stay.hotels) {
      if (hotel.slug == slug) return hotel;
    }
    return null;
  }

  PlaceListItem? _activityPlace(
    int day,
    int index,
    List<PlaceListItem> items,
  ) {
    final slug = _activityFor(day, index, items);
    if (slug.isEmpty) return null;
    for (final item in items) {
      if (item.slug == slug) return item;
    }
    return null;
  }

  Widget _activityPicker(int day, int index, List<PlaceListItem> items) {
    return DropdownButtonFormField<String>(
      value: _activityFor(day, index, items),
      decoration: InputDecoration(labelText: 'Day $day'),
      isExpanded: true,
      items: [
        const DropdownMenuItem(value: '', child: Text('Open time')),
        for (final item in items)
          DropdownMenuItem(value: item.slug, child: Text(item.nameEn)),
      ],
      onChanged: (slug) {
        if (slug != null) setState(() => _selectedActivities[day] = slug);
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Thailand trip preview')),
      body: FutureBuilder<List<_ThailandStay>>(
        future: _route,
        builder: (context, snapshot) {
          if (snapshot.connectionState != ConnectionState.done) {
            return const Center(child: CircularProgressIndicator());
          }
          final stays = snapshot.data;
          if (stays == null || stays.isEmpty) {
            return ListView(
              padding: const EdgeInsets.all(20),
              children: [
                Text(stays == null
                    ? 'Could not load the Thailand catalog.'
                    : 'This route needs published stays and supports up to two bases. Go back to adjust your areas or dates.'),
                if (stays == null)
                  TextButton(
                    onPressed: () => setState(() => _route = _loadRoute()),
                    child: const Text('Retry'),
                  ),
              ],
            );
          }
          var day = 1;
          return ListView(
            padding: const EdgeInsets.all(20),
            children: [
              Text(
                stays
                    .map((stay) => baliAreaLabelForSlug(stay.area))
                    .join(' → '),
                style: Theme.of(context).textTheme.headlineSmall,
              ),
              const SizedBox(height: 8),
              const Text(
                'Plan from published places. Flights, prices and checkout are unavailable for this route.',
              ),
              if (widget.answers.exactStartDate case final start?)
                if (widget.answers.exactEndDate case final end?)
                  Text(
                    '${MaterialLocalizations.of(context).formatMediumDate(start)} – '
                    '${MaterialLocalizations.of(context).formatMediumDate(end)}',
                  ),
              for (final stay in stays) ...[
                const SizedBox(height: HelmSpacing.xl),
                Text(
                  '${baliAreaLabelForSlug(stay.area)} · ${stay.nights} ${stay.nights == 1 ? 'night' : 'nights'}',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: HelmSpacing.sm),
                _thailandCoverFrame(
                  key: Key('thailand-area-cover-${stay.area}'),
                  imageUrl: _resolvableCoverUrl(
                    stay.areaDestination?.coverImageUrl,
                  ),
                  semanticLabel: stay.areaDestination?.availableCoverAlt ??
                      baliAreaLabelForSlug(stay.area),
                  placeholderIcon: Icons.landscape_outlined,
                ),
                const SizedBox(height: HelmSpacing.md),
                DropdownButtonFormField<String>(
                  value: _hotelFor(stay),
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Stay'),
                  items: [
                    for (final hotel in stay.hotels)
                      DropdownMenuItem(
                          value: hotel.slug, child: Text(hotel.nameEn)),
                  ],
                  onChanged: (slug) {
                    if (slug != null) {
                      setState(() => _selectedHotels[stay.area] = slug);
                    }
                  },
                ),
                if (_hotelPlace(stay) case final hotel?) ...[
                  const SizedBox(height: HelmSpacing.sm),
                  _thailandCoverFrame(
                    key: Key('thailand-hotel-cover-${hotel.slug}'),
                    imageUrl: _resolvableCoverUrl(hotel.coverImageUrl),
                    semanticLabel:
                        hotel.availableCoverAlt ?? hotel.nameEn,
                    placeholderIcon: Icons.hotel_outlined,
                  ),
                ],
                for (var night = 0; night < stay.nights; night++, day++)
                  if (day > 1 && night == 0)
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text(
                          'Day $day · Move to ${baliAreaLabelForSlug(stay.area)}'),
                      subtitle:
                          const Text('Leave time for travel and check-in.'),
                    )
                  else
                    Padding(
                      padding: const EdgeInsets.only(top: HelmSpacing.md),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          _activityPicker(day, night, stay.activities),
                          if (_activityPlace(day, night, stay.activities)
                              case final activity?) ...[
                            const SizedBox(height: HelmSpacing.sm),
                            _thailandCoverFrame(
                              key: Key(
                                'thailand-activity-cover-$day-${activity.slug}',
                              ),
                              imageUrl:
                                  _resolvableCoverUrl(activity.coverImageUrl),
                              semanticLabel: activity.availableCoverAlt ??
                                  activity.nameEn,
                              placeholderIcon: Icons.explore_outlined,
                            ),
                          ],
                        ],
                      ),
                    ),
              ],
              const SizedBox(height: 20),
              if (_saveMessage case final message?) Text(message),
              if (widget.auth != null)
                FilledButton(
                  onPressed: _saving ? null : () => _save(stays),
                  child: Text(_saving ? 'Saving…' : 'Save trip'),
                ),
              if (widget.onExitToExplore case final exit?)
                OutlinedButton(
                  onPressed: _saving ? null : exit,
                  child: const Text('Back to Explore'),
                ),
            ],
          );
        },
      ),
    );
  }
}

class _ThailandStay {
  const _ThailandStay({
    required this.area,
    this.areaDestination,
    required this.nights,
    required this.hotels,
    required this.activities,
  });

  final String area;
  final DestinationListItem? areaDestination;
  final int nights;
  final List<PlaceListItem> hotels;
  final List<PlaceListItem> activities;
}
