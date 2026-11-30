import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../auth/traveler_session.dart';
import '../../discover/destination_group.dart';
import 'overnight_stops.dart';
import '../../discover/destination_list_item.dart';
import '../../discover/place_list_item.dart';
import 'published_catalog.dart';
import 'route_intent.dart';
import 'trip_answers.dart';
import 'trip_demo_checkout_screen.dart';
import 'trip_planner.dart';
import 'ubud_demo_catalog.dart';
import 'trip_preview_draft.dart';

Future<List<String>> loadPublishedThailandAreas(HelmApiClient client) async {
  final members = destinationGroupById('thailand')!.memberSlugs;
  final published = <String>{};
  var offset = 0;
  while (true) {
    final page =
        await client.listDestinations(country: 'TH', limit: 50, offset: offset);
    final items = DestinationListItem.parseItems(page);
    published.addAll(items.map((item) => item.slug));
    offset += items.length;
    final total = page['total'];
    if (items.isEmpty || (total is num ? offset >= total : items.length < 50)) {
      break;
    }
  }
  return members.where(published.contains).toList();
}

Future<List<ThailandStay>> loadThailandStays(
  HelmApiClient client,
  TripAnswers answers, {
  List<OvernightStop>? saved,
}) async {
  final areas = await loadPublishedThailandAreas(client);
  final origin = answers.originatingAreaSlug;
  final nights = answers.nights ?? 1;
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
  final coverage = await Future.wait(chosen.map((area) async {
    final catalog = await loadPublishedPlacesForDestination(
      client,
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
      ThailandStay(
        area: bases[i].area,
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
                    answers.resolvedInterests.contains(TripInterest.nightlife)))
            .toList(),
      ),
  ];
}

TripPreviewDraftSnapshot thailandDraftSnapshot({
  required TripAnswers answers,
  required List<ThailandStay> stays,
  String Function(ThailandStay)? hotelFor,
  String Function(int, int, List<PlaceListItem>)? activityFor,
  Set<String> includedActivitySlugs = const {},
}) {
  var night = 1;
  final segments = <OvernightStop>[];
  final days = <List<String>>[];
  for (final stay in stays) {
    segments.add(OvernightStop(
      id: stay.area,
      lodgingSlug: hotelFor?.call(stay) ?? stay.hotels.first.slug,
      fromNight: night,
      toNight: night + stay.nights - 1,
      areaLabel: baliAreaLabelForSlug(stay.area),
    ));
    for (var index = 0; index < stay.nights; index++, night++) {
      final moving = index == 0 && night > 1;
      final slug = moving
          ? ''
          : activityFor?.call(night, index, stay.activities) ??
              (index < stay.activities.length
                  ? stay.activities[index].slug
                  : '');
      days.add([if (slug.isNotEmpty) slug]);
    }
  }
  final scheduled = days.expand((day) => day).toSet();
  return TripPreviewDraftSnapshot(
    answers: answers,
    flightId: 'thailand-economy-demo',
    hotelSlug: segments.first.lodgingSlug,
    includedActivitySlugs: includedActivitySlugs.intersection(scheduled),
    dayStopSlugs: days,
    placeNames: {
      for (final stay in stays)
        for (final place in [...stay.hotels, ...stay.activities])
          if (scheduled.contains(place.slug) ||
              segments.any((stop) => stop.lodgingSlug == place.slug))
            place.slug: place.nameEn,
    },
    overnightStops: segments,
    constraintKind: tripPreviewConstraintKind,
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
    this.onViewBookingInTrips,
  });

  final TripAnswers answers;
  final HelmApiClient apiClient;
  final TravelerAuth? auth;
  final TripPreviewDraftSnapshot? snapshot;
  final String? draftId;
  final VoidCallback? onExitToExplore;
  final ValueChanged<DemoTripBooking>? onViewBookingInTrips;

  @override
  State<ThailandTripPreview> createState() => _ThailandTripPreviewState();
}

class _ThailandTripPreviewState extends State<ThailandTripPreview> {
  late Future<List<ThailandStay>> _route = _loadRoute();
  Future<List<ThailandStay>> _loadRoute() async {
    final stays = await loadThailandStays(
      widget.apiClient,
      widget.answers,
      saved: widget.snapshot?.overnightStops,
    );
    final token = widget.auth?.session?.accessToken;
    if (token != null) {
      try {
        final coverage = await widget.apiClient
            .getThailandPricingCoverage(accessToken: token);
        _pricedHotels = coverage.lodgingRatesEgp.keys.toSet();
        _pricedActivities = coverage.activitySlugs;
      } catch (_) {
        _pricedHotels = const {};
        _pricedActivities = const {};
      }
    }
    _refreshEstimate(stays);
    return stays;
  }

  Set<String> _pricedHotels = const {};
  Set<String> _pricedActivities = const {};
  Future<int?>? _estimate;

  TripPreviewDraftSnapshot _snapshot(List<ThailandStay> stays) =>
      thailandDraftSnapshot(
        answers: widget.answers,
        stays: stays,
        hotelFor: _hotelFor,
        activityFor: _activityFor,
        includedActivitySlugs: _includedActivitySlugs,
      );

  void _refreshEstimate(List<ThailandStay> stays) {
    final token = widget.auth?.session?.accessToken;
    _estimate = token == null ||
            stays.isEmpty ||
            stays.any((stay) => !_pricedHotels.contains(_hotelFor(stay)))
        ? null
        : widget.apiClient
            .estimateTripDraftPrice(
              accessToken: token,
              constraints: _snapshot(stays).toConstraints(),
            )
            .catchError((Object _) => null);
  }

  final _selectedHotels = <String, String>{};
  final _selectedActivities = <int, String>{};
  final _includedActivitySlugs = <String>{};

  late String? _draftId = widget.draftId;
  final _createKey =
      'thailand-preview-${DateTime.now().microsecondsSinceEpoch}';
  Map<String, dynamic>? _createReplay;
  String? _saveMessage;
  bool _saving = false;
  Route<void>? _checkoutRoute;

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
    _includedActivitySlugs.addAll(snapshot.includedActivitySlugs);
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
      final checkout = _checkoutRoute;
      if (checkout != null && checkout.isActive) {
        Navigator.of(context).removeRoute(checkout);
      }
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

  Future<void> _save(List<ThailandStay> stays, {bool checkout = false}) async {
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

    final constraints = _snapshot(stays).toConstraints();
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
      if (checkout) {
        final quote = await client.createTripDraftQuote(
          accessToken: session.accessToken,
          id: _draftId!,
          expectedConstraints: constraints,
        );
        if (!mounted || auth.authGeneration != _boundGeneration) return;
        setState(() => _saving = false);
        final route = MaterialPageRoute<void>(
          builder: (_) => TripDemoCheckoutScreen(
            tripLabel: title,
            quote: quote,
            destinationName: 'Thailand',
            days: _checkoutDays(stays),
            onExitToExplore: widget.onExitToExplore,
            onViewBookingInTrips: widget.onViewBookingInTrips,
            createBooking: () async {
              if (auth.authGeneration != _boundGeneration) return null;
              return client.createDemoTripBooking(
                accessToken: session.accessToken,
                draftId: quote.draftId,
                quoteId: quote.id,
              );
            },
          ),
        );
        _checkoutRoute = route;
        await Navigator.of(context).push<void>(route);
        _checkoutRoute = null;
      } else {
        setState(() => _saveMessage = 'Trip saved. Reopen it from Build.');
      }
    } catch (_) {
      if (mounted && auth.authGeneration == _boundGeneration) {
        setState(() => _saveMessage = checkout
            ? 'Could not quote this trip. Choose stays with demo rates and try again.'
            : 'Could not save this trip. Try again.');
      }
    } finally {
      if (mounted && auth.authGeneration == _boundGeneration) {
        setState(() => _saving = false);
      }
    }
  }

  List<TripPreviewDay> _checkoutDays(List<ThailandStay> stays) {
    var day = 1;
    final days = <TripPreviewDay>[];
    for (final stay in stays) {
      for (var index = 0; index < stay.nights; index++, day++) {
        final move = index == 0 && day > 1;
        final selected = _activityFor(day, index, stay.activities);
        days.add(TripPreviewDay(
          dayNumber: day,
          title: move
              ? 'Day $day · Move to ${baliAreaLabelForSlug(stay.area)}'
              : 'Day $day',
          stops: [
            for (final place in stay.activities
                .where((item) => !move && item.slug == selected))
              TripPreviewStop(
                place: UbudDemoPlace(
                  slug: place.slug,
                  externalKey: place.id,
                  nameEn: place.nameEn,
                  category: place.category,
                  shortDescriptionEn: place.shortDescriptionEn ?? '',
                ),
                roleLabel: TripPreviewStop.unscheduledRole,
              ),
          ],
        ));
      }
    }
    return days;
  }

  String _hotelFor(ThailandStay stay) {
    final selected = _selectedHotels[stay.area];
    return stay.hotels.any((item) => item.slug == selected)
        ? selected!
        : stay.hotels
            .firstWhere(
              (hotel) => _pricedHotels.contains(hotel.slug),
              orElse: () => stay.hotels.first,
            )
            .slug;
  }

  String _activityFor(int day, int index, List<PlaceListItem> items) {
    final selected = _selectedActivities[day];
    if (selected != null) {
      return items.any((item) => item.slug == selected) ? selected : '';
    }
    return index < items.length ? items[index].slug : '';
  }

  Widget _activityPicker(
      int day, int index, List<PlaceListItem> items, List<ThailandStay> stays) {
    final selected = _activityFor(day, index, items);
    return Column(children: [
      DropdownButtonFormField<String>(
        value: selected,
        decoration: InputDecoration(labelText: 'Day $day'),
        isExpanded: true,
        items: [
          const DropdownMenuItem(value: '', child: Text('Open time')),
          for (final item in items)
            DropdownMenuItem(value: item.slug, child: Text(item.nameEn)),
        ],
        onChanged: _saving
            ? null
            : (slug) {
                if (slug == null) return;
                setState(() {
                  _selectedActivities[day] = slug;
                  _includedActivitySlugs.remove(selected);
                  _refreshEstimate(stays);
                });
              },
      ),
      if (_pricedActivities.contains(selected))
        CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('Include activity in quote'),
          value: _includedActivitySlugs.contains(selected),
          onChanged: _saving
              ? null
              : (checked) {
                  setState(() {
                    if (checked == true) {
                      _includedActivitySlugs.add(selected);
                    } else {
                      _includedActivitySlugs.remove(selected);
                    }
                    _refreshEstimate(stays);
                  });
                },
        ),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Thailand trip preview')),
      body: FutureBuilder<List<ThailandStay>>(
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
                'Places come from the published catalog. Checkout uses illustrative rates and simulated payment.',
              ),
              if (widget.answers.exactStartDate case final start?)
                if (widget.answers.exactEndDate case final end?)
                  Text(
                    '${MaterialLocalizations.of(context).formatMediumDate(start)} – '
                    '${MaterialLocalizations.of(context).formatMediumDate(end)}',
                  ),
              for (final stay in stays) ...[
                const SizedBox(height: 24),
                Text(
                  '${baliAreaLabelForSlug(stay.area)} · ${stay.nights} ${stay.nights == 1 ? 'night' : 'nights'}',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                DropdownButtonFormField<String>(
                  value: _hotelFor(stay),
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Stay'),
                  items: [
                    for (final hotel in stay.hotels)
                      DropdownMenuItem(
                          value: hotel.slug, child: Text(hotel.nameEn)),
                  ],
                  onChanged: _saving
                      ? null
                      : (slug) {
                          if (slug != null) {
                            setState(() {
                              _selectedHotels[stay.area] = slug;
                              _refreshEstimate(stays);
                            });
                          }
                        },
                ),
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
                      padding: const EdgeInsets.only(top: 12),
                      child:
                          _activityPicker(day, night, stay.activities, stays),
                    ),
              ],
              const SizedBox(height: 20),
              if (_saveMessage case final message?) Text(message),
              if (widget.auth != null)
                FilledButton(
                  onPressed: _saving ? null : () => _save(stays),
                  child: Text(_saving ? 'Saving…' : 'Save trip'),
                ),
              if (widget.auth != null)
                FutureBuilder<int?>(
                  future: _estimate,
                  builder: (context, estimate) {
                    final total =
                        estimate.connectionState == ConnectionState.done
                            ? estimate.data
                            : null;
                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(total != null
                            ? 'Group demo total: EGP $total'
                            : _estimate == null
                                ? 'Choose stays with demo rates to continue.'
                                : estimate.connectionState ==
                                        ConnectionState.waiting
                                    ? 'Updating demo total…'
                                    : 'Could not price these selections.'),
                        FilledButton(
                          onPressed: _saving || total == null
                              ? null
                              : () => _save(stays, checkout: true),
                          child: const Text('Continue to payment'),
                        ),
                        if (_estimate != null &&
                            estimate.connectionState == ConnectionState.done &&
                            total == null)
                          TextButton(
                            onPressed: () =>
                                setState(() => _refreshEstimate(stays)),
                            child: const Text('Retry price'),
                          ),
                      ],
                    );
                  },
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

class ThailandStay {
  const ThailandStay({
    required this.area,
    required this.nights,
    required this.hotels,
    required this.activities,
  });

  final String area;
  final int nights;
  final List<PlaceListItem> hotels;
  final List<PlaceListItem> activities;
}
