import 'dart:convert';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../auth/traveler_session.dart';
import '../../discover/destination_group.dart';
import '../../discover/destination_list_item.dart';
import '../../discover/place_list_item.dart';
import '../../theme/helm_tokens.dart';
import '../../widgets/helm_editorial_row.dart';
import '../../widgets/helm_loading_experience.dart';
import '../draft_title_patch.dart';
import 'overnight_stops.dart';
import 'published_catalog.dart';
import 'route_intent.dart';
import 'trip_answers.dart';
import 'trip_flow_routes.dart';
import 'trip_planner.dart';
import 'trip_preview_chrome.dart';
import 'trip_preview_draft.dart';
import 'trip_preview_editorial.dart';
import 'trip_preview_presentation.dart';
import 'trip_preview_screen.dart';
import 'trip_preview_shell.dart';
import 'trip_questionnaire_screen.dart';

const _thailandRouteGap =
    'Each base needs a stay to choose from, and this journey can include up to two. Go back and adjust your areas or dates.';

const _thailandLoadError =
    'We could not load your Thailand journey. Try again in a moment.';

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

class ThailandTripPreview extends StatefulWidget {
  const ThailandTripPreview({
    super.key,
    required this.answers,
    required this.apiClient,
    this.auth,
    this.snapshot,
    this.draftId,
    this.onExitToExplore,
    this.onOpenTrips,
    this.onViewBookingInTrips,
    this.onDraftsChanged,
    this.onDraftIdChanged,
  });

  final TripAnswers answers;
  final HelmApiClient apiClient;
  final TravelerAuth? auth;
  final TripPreviewDraftSnapshot? snapshot;
  final String? draftId;
  final VoidCallback? onExitToExplore;
  final VoidCallback? onOpenTrips;
  final ValueChanged<DemoTripBooking>? onViewBookingInTrips;
  final VoidCallback? onDraftsChanged;
  final ValueChanged<String?>? onDraftIdChanged;

  @override
  State<ThailandTripPreview> createState() => _ThailandTripPreviewState();
}

class _ThailandTripPreviewState extends State<ThailandTripPreview> {
  late TripAnswers _answers = widget.answers;
  late Future<List<_ThailandStay>> _route = _loadRoute();
  String? _coverageBenefit;
  final _selectedHotels = <String, String>{};
  final _selectedActivities = <int, String>{};

  late String? _draftId = widget.draftId;
  late bool _hasUnsavedEdits = widget.draftId == null;
  String? _createClientRequestKey;
  String? _createReplayTitle;
  Map<String, dynamic>? _createReplayConstraints;
  bool _saving = false;
  List<_ThailandStay>? _loadedStays;
  int _activeSection = 0;
  final Set<int> _expandedDays = <int>{1};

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
    _coverageBenefit = null;
    final areaCatalog =
        await loadPublishedThailandAreaCatalog(widget.apiClient);
    final areas = areaCatalog.slugs;
    final answers = _answers;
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
    _coverageBenefit = _coverageBenefitFor(available, answers);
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

  Map<String, dynamic> _constraints(List<_ThailandStay> stays) {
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
    return TripPreviewDraftSnapshot(
      answers: _answers,
      flightId: 'none',
      hotelSlug: segments.first.lodgingSlug,
      includedActivitySlugs: const {},
      dayStopSlugs: days,
      overnightStops: segments,
      constraintKind: tripPreviewConstraintKind,
    ).toConstraints();
  }

  bool _sameConstraints(Map<String, dynamic> a, Map<String, dynamic> b) =>
      jsonEncode(a) == jsonEncode(b);

  String _newClientRequestKey() {
    final random = Random.secure();
    final suffix =
        List.generate(8, (_) => random.nextInt(16).toRadixString(16)).join();
    return 'thailand-preview-${DateTime.now().toUtc().microsecondsSinceEpoch}-$suffix';
  }

  Future<void> _onBookmarkPressed() async {
    final stays = _loadedStays;
    if (stays == null || stays.isEmpty) return;
    if (_draftId != null && !_hasUnsavedEdits) {
      await _unsaveDraft();
      return;
    }
    await _save(stays);
  }

  Future<void> _save(List<_ThailandStay> stays) async {
    if (!canStartMutation(_saving)) return;
    final auth = widget.auth;
    final session = auth?.session;
    if (auth == null ||
        session == null ||
        auth.authGeneration != _boundGeneration) {
      return;
    }
    final generation = auth.authGeneration;
    setState(() => _saving = true);

    final constraints = _constraints(stays);
    final title = tripPreviewDraftTitle(_answers);
    try {
      final client = widget.apiClient;
      await client.bootstrapCustomerProfile(accessToken: session.accessToken);
      if (!mounted || auth.authGeneration != generation) return;
      TripDraft saved;
      final id = _draftId;
      if (id == null) {
        _createClientRequestKey ??= _newClientRequestKey();
        _createReplayTitle ??= title;
        _createReplayConstraints ??= Map<String, dynamic>.from(constraints);
        saved = await client.createTripDraft(
          accessToken: session.accessToken,
          title: _createReplayTitle,
          constraints: _createReplayConstraints,
          clientRequestKey: _createClientRequestKey,
        );
        if (!mounted || auth.authGeneration != generation) return;
        final newer = title != _createReplayTitle ||
            !_sameConstraints(constraints, _createReplayConstraints!);
        if (newer) {
          saved = await client.updateTripDraft(
            accessToken: session.accessToken,
            id: saved.id,
            title: title,
            constraints: constraints,
          );
        }
        _createClientRequestKey = null;
        _createReplayTitle = null;
        _createReplayConstraints = null;
      } else {
        saved = await client.updateTripDraft(
          accessToken: session.accessToken,
          id: id,
          title: title,
          constraints: constraints,
        );
      }
      if (!mounted || auth.authGeneration != generation) return;
      setState(() {
        _draftId = saved.id;
        _hasUnsavedEdits = false;
      });
      widget.onDraftIdChanged?.call(saved.id);
      _showBookmarkSnackBar(
        'Trip saved. Reopen it anytime from Your journeys.',
        key: const Key('trip-preview-save-success'),
      );
    } catch (_) {
      if (mounted && auth.authGeneration == generation) {
        _showBookmarkSnackBar(
          'Could not save this trip. Try again.',
          key: const Key('trip-preview-save-error'),
          error: true,
        );
      }
    } finally {
      if (mounted && auth.authGeneration == generation) {
        setState(() => _saving = false);
      }
    }
  }

  Future<void> _unsaveDraft() async {
    if (!canStartMutation(_saving)) return;
    final auth = widget.auth;
    final session = auth?.session;
    final draftId = _draftId;
    if (auth == null ||
        session == null ||
        draftId == null ||
        _hasUnsavedEdits ||
        auth.authGeneration != _boundGeneration) {
      return;
    }
    final generation = auth.authGeneration;
    setState(() => _saving = true);
    try {
      await widget.apiClient.deleteTripDraft(
        accessToken: session.accessToken,
        id: draftId,
      );
      if (!mounted || auth.authGeneration != generation) return;
      setState(() {
        _draftId = null;
        _hasUnsavedEdits = true;
        _createClientRequestKey = null;
        _createReplayTitle = null;
        _createReplayConstraints = null;
      });
      widget.onDraftIdChanged?.call(null);
      _showBookmarkSnackBar(
        'Removed from Your journeys.',
        key: const Key('trip-preview-unsave-success'),
      );
    } catch (e) {
      if (!mounted || auth.authGeneration != generation) return;
      final conflict =
          e.toString().contains('conflict') || e.toString().contains('409');
      _showBookmarkSnackBar(
        conflict
            ? 'This journey has a paid booking. You can manage it from Trips.'
            : 'Could not remove this trip. Try again.',
        key: const Key('trip-preview-unsave-error'),
        error: true,
        action: conflict
            ? SnackBarAction(
                key: const Key('trip-preview-view-trips'),
                label: 'View Trips',
                textColor: Theme.of(context).colorScheme.onErrorContainer,
                onPressed: _openTripsFromBookmark,
              )
            : null,
      );
    } finally {
      if (mounted && auth.authGeneration == generation) {
        setState(() => _saving = false);
      }
    }
  }

  void _showBookmarkSnackBar(
    String message, {
    Key? key,
    bool error = false,
    SnackBarAction? action,
  }) {
    if (!mounted) return;
    final scheme = Theme.of(context).colorScheme;
    final messenger = ScaffoldMessenger.of(context);
    messenger.hideCurrentSnackBar();
    messenger.showSnackBar(
      SnackBar(
        key: key,
        behavior: SnackBarBehavior.floating,
        backgroundColor: error ? scheme.errorContainer : null,
        content: Text(
          message,
          style: error ? TextStyle(color: scheme.onErrorContainer) : null,
        ),
        action: action,
      ),
    );
  }

  void _openTripsFromBookmark() {
    final open = widget.onOpenTrips;
    if (open != null) {
      open();
      return;
    }
    Navigator.of(context).popUntil((route) => route.isFirst);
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

  void _toggleDay(int day) {
    setState(() {
      if (_expandedDays.contains(day)) {
        _expandedDays.remove(day);
      } else {
        _expandedDays.add(day);
      }
    });
  }

  void _selectHotel(_ThailandStay stay, String slug) {
    setState(() {
      _selectedHotels[stay.area] = slug;
      _hasUnsavedEdits = true;
    });
  }

  void _selectActivity(int day, String slug) {
    setState(() {
      _selectedActivities[day] = slug;
      _hasUnsavedEdits = true;
    });
  }

  static const _paceEditStep = 4;

  String? _coverageBenefitFor(
    List<({String area, List<PlaceListItem> places})> available,
    TripAnswers answers,
  ) {
    if (answers.routeIntent != TripRouteIntent.helpMeChoose ||
        available.length < 2) {
      return null;
    }
    final first = available.first;
    final interests = answers.resolvedInterests;
    TripInterest? winner;
    var bestMargin = 0;
    for (final interest in interests) {
      final categories = catalogCategoriesForInterest(interest, interests);
      if (categories.isEmpty) continue;
      int score(({String area, List<PlaceListItem> places}) entry) {
        return entry.places
            .where((place) => categories.contains(place.category))
            .length;
      }

      final top = score(first);
      var runner = 0;
      for (final other in available.skip(1)) {
        final value = score(other);
        if (value > runner) runner = value;
      }
      final margin = top - runner;
      if (margin > bestMargin) {
        bestMargin = margin;
        winner = interest;
      }
    }
    if (winner == null) return null;
    return catalogCoverageBenefit(
      interest: winner,
      areaLabel: baliAreaLabelForSlug(first.area),
      winningScore: bestMargin,
      runnerUpScore: 0,
      candidateCount: available.length,
    );
  }

  String _nightsLabel(int nights) =>
      '$nights ${nights == 1 ? 'night' : 'nights'}';

  String _travelersLabel() {
    final count = _answers.travelerCount;
    if (count == null || count < 1) return 'Your group';
    return '$count ${count == 1 ? 'traveler' : 'travelers'}';
  }

  String? _interestsLabel() {
    final labels = _answers.resolvedInterests.map(interestLabel);
    if (labels.isEmpty) return null;
    return labels.join(', ');
  }

  String _interestBit() {
    final labels = [
      for (final interest in _answers.resolvedInterests)
        exploreInterestLabel(interest),
    ];
    if (labels.isEmpty) return 'Your pace';
    return labels.take(2).join(' · ');
  }

  Future<void> _editAnswers({int initialStep = 0}) async {
    final auth = widget.auth;
    if (auth == null || _saving) return;
    final previous = _answers;
    final updated = await Navigator.of(context).push<TripAnswers>(
      MaterialPageRoute<TripAnswers>(
        settings: const RouteSettings(name: tripQuestionnaireRouteName),
        builder: (_) => TripQuestionnaireScreen(
          auth: auth,
          apiClient: widget.apiClient,
          initialAnswers: previous,
          onAnswersChanged: (_) {},
          returnAnswersOnSubmit: true,
          initialStep: initialStep,
        ),
      ),
    );
    if (!mounted || updated == null) return;
    if (updated.destination != TripDestinationChoice.thailand) {
      final plan = planDemoTrip(updated);
      await Navigator.of(context).pushReplacement(
        MaterialPageRoute<void>(
          settings: const RouteSettings(name: tripPreviewRouteName),
          builder: (_) => TripPreviewScreen(
            plan: plan,
            auth: auth,
            apiClient: widget.apiClient,
            draftId: _draftId,
            onExitToExplore: widget.onExitToExplore,
            onOpenTrips: widget.onOpenTrips,
            onViewBookingInTrips: widget.onViewBookingInTrips,
            onDraftsChanged: widget.onDraftsChanged,
            onDraftIdChanged: widget.onDraftIdChanged,
          ),
        ),
      );
      return;
    }
    final keep = previous.nights == updated.nights &&
        setEquals(previous.resolvedInterests, updated.resolvedInterests) &&
        previous.routeIntent == updated.routeIntent &&
        listEquals(previous.selectedAreaSlugs, updated.selectedAreaSlugs) &&
        previous.originatingAreaSlug == updated.originatingAreaSlug;
    setState(() {
      _answers = updated;
      _hasUnsavedEdits = true;
      if (!keep) {
        _selectedHotels.clear();
        _selectedActivities.clear();
        _expandedDays
          ..clear()
          ..add(1);
        _route = _loadRoute();
      }
    });
  }

  Widget _activityEditor(int day, int index, List<PlaceListItem> items) {
    final selected = _activityFor(day, index, items);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: HelmSpacing.sm),
          child: TripPreviewChoiceCard(
            key: Key('thailand-activity-option-$day-open'),
            selected: selected.isEmpty,
            title: 'Open time',
            onTap: _saving ? null : () => _selectActivity(day, ''),
          ),
        ),
        for (final item in items)
          Padding(
            padding: const EdgeInsets.only(top: HelmSpacing.sm),
            child: TripPreviewChoiceCard(
              key: Key('thailand-activity-option-$day-${item.slug}'),
              selected: selected == item.slug,
              title: item.nameEn,
              subtitle: item.availableShortDescription,
              onTap: _saving ? null : () => _selectActivity(day, item.slug),
            ),
          ),
      ],
    );
  }

  List<TripPreviewDayView> _dayViews(List<_ThailandStay> stays) {
    final days = <TripPreviewDayView>[];
    var dayNumber = 1;
    final bit = _interestBit();
    for (final stay in stays) {
      final label = baliAreaLabelForSlug(stay.area);
      for (var night = 0; night < stay.nights; night++, dayNumber++) {
        final move = dayNumber > 1 && night == 0;
        final activity =
            move ? null : _activityPlace(dayNumber, night, stay.activities);
        final open = !move && activity == null;
        days.add(
          TripPreviewDayView(
            dayNumber: dayNumber,
            title: move
                ? 'Move to $label'
                : open
                    ? 'A day in $label'
                    : 'Discover $label',
            subtitle: move
                ? 'Leave time to travel and settle in.'
                : open
                    ? '$bit · Open time'
                    : '$bit · A day of exploration',
            dateLabel: tripPreviewExactDayDateLabel(
              context,
              _answers,
              dayNumber,
            ),
            expanded: _expandedDays.contains(dayNumber),
            onToggle: () => _toggleDay(dayNumber),
            openLabel: open ? 'Open time — explore at your pace.' : null,
            editor: move
                ? null
                : _activityEditor(dayNumber, night, stay.activities),
            stops: [
              if (activity != null)
                TripPreviewStopView(
                  slug: activity.slug,
                  name: activity.nameEn,
                  categoryLabel: activity.categoryLabel,
                  description: activity.availableShortDescription ?? '',
                  imageUrl: _resolvableCoverUrl(activity.coverImageUrl),
                  imageAlt: activity.availableCoverAlt,
                  roleLabel: TripPreviewStop.unscheduledRole,
                  showTime: false,
                  isLast: true,
                  removed: false,
                  showMenu: false,
                ),
            ],
          ),
        );
      }
    }
    return days;
  }

  TripPreviewPresentation _presentation(List<_ThailandStay> stays) {
    final nights = _answers.nights ?? 1;
    final interests = _interestsLabel();
    final paceText = paceLabel(_answers.pace);
    final editPace = widget.auth == null || _saving
        ? null
        : () => _editAnswers(initialStep: _paceEditStep);
    final first = stays.first;
    final heroUrl = _resolvableCoverUrl(first.areaDestination?.coverImageUrl);
    final route =
        stays.map((stay) => baliAreaLabelForSlug(stay.area)).join(' → ');
    final fitDays = <CatalogDayFit>[];
    var dayNumber = 1;
    for (final stay in stays) {
      for (var night = 0; night < stay.nights; night++, dayNumber++) {
        final move = dayNumber > 1 && night == 0;
        final activity =
            move ? null : _activityPlace(dayNumber, night, stay.activities);
        fitDays.add(
          CatalogDayFit(
            dayNumber: dayNumber,
            openTime: !move && activity == null,
            moveDay: move,
            placeName: activity?.nameEn,
            category: activity?.category,
          ),
        );
      }
    }
    final dates = _answers.exactStartDate != null &&
            _answers.exactEndDate != null
        ? '${MaterialLocalizations.of(context).formatMediumDate(_answers.exactStartDate!)} – ${MaterialLocalizations.of(context).formatMediumDate(_answers.exactEndDate!)}'
        : null;
    final preferenceValues = <({IconData icon, String label, String value})>[
      (icon: Icons.route_outlined, label: 'Route', value: route),
      (
        icon: Icons.nights_stay_outlined,
        label: 'Nights',
        value: _nightsLabel(nights)
      ),
      (
        icon: Icons.people_outline,
        label: 'Travelers',
        value: _travelersLabel()
      ),
      (icon: Icons.speed_outlined, label: 'Pace', value: paceText),
      if (interests != null)
        (icon: Icons.interests_outlined, label: 'Interests', value: interests),
      if (dates != null)
        (icon: Icons.calendar_today_outlined, label: 'Dates', value: dates),
    ];
    final session = widget.auth?.session;
    final canSave = session != null && stays.isNotEmpty;
    return TripPreviewPresentation(
      capabilities: const TripPreviewCapabilities(
        showBudget: false,
        showFlights: false,
        showStays: true,
        showTripMode: false,
        showEstimateFooter: false,
      ),
      activeSection: _activeSection,
      onSelectSection: (index) {
        if (index == _activeSection) return;
        setState(() => _activeSection = index);
      },
      onBack: () => Navigator.maybePop(context),
      onBookmark: canSave ? _onBookmarkPressed : null,
      saving: _saving,
      saved: _draftId != null,
      dirty: _draftId != null && _hasUnsavedEdits,
      destinationName: 'Thailand',
      nightsLabel: _nightsLabel(nights),
      travelersLabel: _travelersLabel(),
      paceText: paceText,
      interestsLabel: interests,
      onEditPace: editPace,
      heroImageUrl: heroUrl,
      heroImageAlt: first.areaDestination?.availableCoverAlt ??
          baliAreaLabelForSlug(first.area),
      fitReasons: catalogJourneyFitReasons(
        interests: _answers.resolvedInterests,
        pace: _answers.pace,
        days: fitDays,
        coverageBenefit: _coverageBenefit,
      ),
      daysHeading: 'Your days in Thailand',
      daysSubtitle: tripPreviewDaysSubtitle(interests),
      days: _dayViews(stays),
      stays: TripPreviewStaysView(
        intro: 'Choose where you sleep for each part of the journey.',
        groups: [
          for (final stay in stays) _stayGroup(stay, heroUrl),
        ],
      ),
      details: TripPreviewDetailsView(
        preferences: [
          for (var i = 0; i < preferenceValues.length; i++)
            TripPreviewPreferenceView(
              icon: preferenceValues[i].icon,
              label: preferenceValues[i].label,
              value: preferenceValues[i].value,
              showDivider: i < preferenceValues.length - 1,
            ),
        ],
        showPreferenceEdit: false,
        onEditPreferences: null,
        showEditAnswers: true,
        onEditAnswers: widget.auth == null || _saving ? null : _editAnswers,
        showBackToExplore: widget.onExitToExplore != null,
        onBackToExplore: _saving ? null : widget.onExitToExplore,
      ),
      onOpenTripMode: null,
    );
  }

  TripPreviewStayGroupView _stayGroup(_ThailandStay stay, String? heroUrl) {
    final hotel = _hotelPlace(stay);
    final hotelUrl = _resolvableCoverUrl(hotel?.coverImageUrl);
    final areaUrl = _resolvableCoverUrl(stay.areaDestination?.coverImageUrl);
    final useArea = hotelUrl == null && areaUrl != null && areaUrl != heroUrl;
    final label = baliAreaLabelForSlug(stay.area);
    return TripPreviewStayGroupView(
      imageKey: hotelUrl != null
          ? Key('thailand-hotel-cover-${hotel!.slug}')
          : Key('trip-stay-area-cover-${stay.area}'),
      imageUrl: hotelUrl ?? (useArea ? areaUrl : null),
      semanticLabel: hotelUrl != null
          ? (hotel?.availableCoverAlt ?? hotel?.nameEn ?? label)
          : (stay.areaDestination?.availableCoverAlt ?? label),
      placeholderIcon: Icons.hotel_outlined,
      title: '$label · ${_nightsLabel(stay.nights)}',
      choices: [
        for (final option in stay.hotels)
          Padding(
            padding: const EdgeInsets.only(top: HelmSpacing.sm),
            child: TripPreviewChoiceCard(
              key: Key('thailand-hotel-option-${option.slug}'),
              selected: _hotelFor(stay) == option.slug,
              title: option.nameEn,
              subtitle: option.availableShortDescription,
              onTap: _saving ? null : () => _selectHotel(stay, option.slug),
            ),
          ),
      ],
    );
  }

  Widget _screen(BuildContext context, Widget body) {
    final session = widget.auth?.session;
    final canSave =
        session != null && _loadedStays != null && _loadedStays!.isNotEmpty;
    return Scaffold(
      body: Column(
        children: [
          TripPreviewHeader(
            onBack: () => Navigator.maybePop(context),
            onBookmark: canSave ? _onBookmarkPressed : null,
            saving: _saving,
            saved: _draftId != null,
            dirty: _draftId != null && _hasUnsavedEdits,
          ),
          Expanded(child: body),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<List<_ThailandStay>>(
      future: _route,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          _loadedStays = null;
          return _screen(
            context,
            HelmLoadingExperience.globePage(
              title: 'Composing your itinerary',
              subtitle: 'Gathering places and shaping your route.',
            ),
          );
        }
        final stays = snapshot.data;
        if (stays == null || stays.isEmpty) {
          _loadedStays = null;
          return _screen(
            context,
            ListView(
              padding: const EdgeInsets.all(HelmSpacing.screen),
              children: [
                Text(stays == null ? _thailandLoadError : _thailandRouteGap),
                if (stays == null)
                  TextButton(
                    onPressed: () => setState(() => _route = _loadRoute()),
                    child: const Text('Retry'),
                  ),
              ],
            ),
          );
        }
        _loadedStays = stays;
        return TripPreviewScaffold(presentation: _presentation(stays));
      },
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
