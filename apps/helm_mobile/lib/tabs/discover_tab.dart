import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:http/http.dart' as http;

import '../auth/traveler_session.dart';
import '../build/open_trip_draft.dart';
import '../build/trip_gen/trip_answers.dart';
import '../build/trip_gen/trip_preview_draft.dart';
import '../config/api_config.dart';
import '../discover/continue_your_trip.dart';
import '../discover/continue_your_trip_card.dart';
import '../discover/destination_card.dart';
import '../discover/destination_group.dart';
import '../discover/destination_group_card.dart';
import '../discover/destination_group_screen.dart';
import '../discover/destination_list_item.dart';
import '../discover/destination_overview_screen.dart';
import '../discover/discover_globe.dart';
import '../discover/discover_hero.dart';
import '../discover/discover_search.dart';
import '../discover/explore_interest_match.dart';
import '../discover/explore_interest_section.dart';
import '../discover/place_list_item.dart';
import '../geo/country_names.dart';
import '../theme/helm_tokens.dart';
import '../theme/helm_typography.dart';
import '../theme/helm_wrapping_text.dart';
import 'trips_tab.dart';

/// Explore → Build handoff with optional interest chips and area context.
typedef ExploreBuildTripCallback = void Function(
  TripDestinationChoice destination, {
  Set<TripInterest> interests,
  String? originatingAreaSlug,
  String? destinationGroupId,
});

/// Explore tab — published destination list with overview navigation.
class DiscoverTab extends StatefulWidget {
  const DiscoverTab({
    super.key,
    this.apiClient,
    this.auth,
    this.onBuildTrip,
    this.onOpenTrip,
    this.onExitToExplore,
    this.onViewBookingInTrips,
    this.continueRefreshEpoch = 0,
    this.allowDemoStaffConfirmation = false,
  });

  /// Injectable for tests; production uses [ApiConfig.apiBaseUrl].
  final HelmApiClient? apiClient;

  /// When set, signed-in travelers may see a single “Continue your trip” card.
  final TravelerAuth? auth;

  /// Optional handoff into Build (Ubud demo planner) from destination overview.
  final ExploreBuildTripCallback? onBuildTrip;

  /// Opens Trip Mode from a confirmed booking’s Trip Brief (Explore resume).
  final ValueChanged<TripPreviewDraftSnapshot>? onOpenTrip;

  /// Shell: leave Build overlays and select Explore.
  final VoidCallback? onExitToExplore;

  /// Shell: leave Build overlays, select Trips, open Trip Brief.
  final ValueChanged<DemoTripBooking>? onViewBookingInTrips;

  /// Bumped by the shell after Build deletes a draft so Continue reloads.
  final int continueRefreshEpoch;

  final bool allowDemoStaffConfirmation;

  static const int pageSize = 12;

  /// Shared Explore content column width; heading, search, globe, and rows align.
  static const double contentMaxWidth = 720;

  @override
  State<DiscoverTab> createState() => _DiscoverTabState();
}

enum _DiscoverLoadState { loading, empty, failure, success }

class _DiscoverTabState extends State<DiscoverTab> {
  final TextEditingController _searchController = TextEditingController();

  /// True when this tab created the [http.Client] (not when [apiClient] injected).
  late final bool _ownsHttpClient;
  http.Client? _ownedHttp;
  late final HelmApiClient _client;

  _DiscoverLoadState _state = _DiscoverLoadState.loading;
  List<DestinationListItem> _items = const [];
  Object? _error;

  /// Last submitted query (trimmed). Empty means the full published list.
  String _activeQuery = '';

  /// After the first success/empty paint, keep search mounted across reloads.
  bool _shellReady = false;

  int _total = 0;
  int _offset = 0;
  bool _reachedEnd = false;
  bool _pageLoading = false;
  Object? _pageError;

  int _requestGeneration = 0;
  bool _listInFlight = false;

  /// Cached English country names from one `listGeoCountries` pass.
  Map<String, String> _countryNames = const {};

  ContinueYourTripItem? _continueItem;
  int _continueGeneration = 0;

  TripInterest? _selectedInterest;
  List<InterestDestinationMatch> _interestMatches = const [];
  bool _interestMatchesLoading = false;
  int _interestMatchGeneration = 0;

  @override
  void initState() {
    super.initState();
    final injected = widget.apiClient;
    if (injected != null) {
      _ownsHttpClient = false;
      _client = injected;
    } else {
      _ownsHttpClient = true;
      _ownedHttp = http.Client();
      _client = HelmApiClient(
        baseUrl: ApiConfig.apiBaseUrl,
        httpClient: _ownedHttp,
      );
    }
    widget.auth?.sessionListenable.addListener(_onAuthChanged);
    _load();
    _loadCountryNames();
    _loadContinueTrip();
  }

  void _onAuthChanged() => _loadContinueTrip();

  @override
  void didUpdateWidget(DiscoverTab oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.continueRefreshEpoch != oldWidget.continueRefreshEpoch) {
      _loadContinueTrip();
    }
  }

  @override
  void dispose() {
    widget.auth?.sessionListenable.removeListener(_onAuthChanged);
    _searchController.dispose();
    if (_ownsHttpClient) {
      _ownedHttp?.close();
    }
    super.dispose();
  }

  Future<void> _loadContinueTrip() async {
    final generation = ++_continueGeneration;
    final auth = widget.auth;
    final session = auth?.session;
    if (auth == null || session == null) {
      if (!mounted || generation != _continueGeneration) return;
      setState(() => _continueItem = null);
      return;
    }

    try {
      await _client.bootstrapCustomerProfile(accessToken: session.accessToken);
      final bookings = await _client.listDemoTripBookings(
        accessToken: session.accessToken,
      );
      final drafts = await _client.listTripDrafts(
        accessToken: session.accessToken,
      );
      if (!mounted || generation != _continueGeneration) return;
      setState(() {
        _continueItem = selectContinueYourTrip(
          bookings: bookings,
          drafts: drafts.items,
        );
      });
    } catch (_) {
      // Keep Explore usable when resume lookup fails.
      if (!mounted || generation != _continueGeneration) return;
      setState(() => _continueItem = null);
    }
  }

  Future<void> _openContinueItem(ContinueYourTripItem item) async {
    final auth = widget.auth;
    final session = auth?.session;
    if (auth == null || session == null || !item.hasValidDestination) return;

    switch (item.kind) {
      case ContinueTripKind.needsAttention:
      case ContinueTripKind.awaitingConfirmation:
        final booking = item.booking;
        if (booking == null) return;
        await Navigator.of(context).push(
          MaterialPageRoute<void>(
            builder: (_) => BookingDetailScreen(
              booking: booking,
              api: _client,
              auth: auth,
              accessToken: session.accessToken,
              onOpenTrip: widget.onOpenTrip,
            ),
          ),
        );
        if (mounted) await _loadContinueTrip();
      case ContinueTripKind.draft:
        final draft = item.draft;
        if (draft == null) return;
        await openTripDraft(
          context: context,
          draft: draft,
          auth: auth,
          apiClient: _client,
          ownerUserId: session.userId,
          allowDemoStaffConfirmation: widget.allowDemoStaffConfirmation,
          onExitToExplore: widget.onExitToExplore,
          onViewBookingInTrips: widget.onViewBookingInTrips,
        );
        if (mounted) await _loadContinueTrip();
    }
  }

  Widget? _continueCardSlot() {
    final item = _continueItem;
    if (item == null || !item.hasValidDestination) return null;
    return ContinueYourTripCard(
      item: item,
      onAction: () => _openContinueItem(item),
    );
  }

  Future<void> _loadCountryNames() async {
    final names = await loadCountryNameCache(_client);
    if (!mounted || names.isEmpty) return;
    setState(() => _countryNames = names);
  }

  bool get _canLoadMore =>
      _state == _DiscoverLoadState.success &&
      !_reachedEnd &&
      _offset < _total;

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

  void _submitSearch() {
    final next = _normalizeQuery(_searchController.text);
    _searchController.value = TextEditingValue(
      text: next,
      selection: TextSelection.collapsed(offset: next.length),
    );
    if (next == _activeQuery && _state != _DiscoverLoadState.failure) {
      return;
    }
    setState(() => _activeQuery = next);
    _load();
  }

  void _clearSearch() {
    _searchController.clear();
    if (_activeQuery.isEmpty) return;
    setState(() => _activeQuery = '');
    _load();
  }

  Future<void> _load() async {
    final generation = ++_requestGeneration;
    _listInFlight = true;

    setState(() {
      _state = _DiscoverLoadState.loading;
      _error = null;
      _pageError = null;
      _pageLoading = false;
      _offset = 0;
      _total = 0;
      _reachedEnd = false;
    });

    try {
      final response = await _client.listDestinations(
        q: _activeQuery.isEmpty ? null : _activeQuery,
        limit: DiscoverTab.pageSize,
        offset: 0,
      );
      if (!mounted || generation != _requestGeneration) return;

      var items = DestinationListItem.parseItems(response);
      var total = _parseTotal(response, items.length);
      // Group labels (e.g. "Bali") are client-side; API leaf search alone
      // misses them. Supplement published members for matching groups.
      if (_activeQuery.isNotEmpty) {
        items = await _supplementGroupSearchMatches(items, _activeQuery);
        if (items.length > total) total = items.length;
      }
      if (!mounted || generation != _requestGeneration) return;
      setState(() {
        _items = items;
        _total = total;
        _offset = items.length;
        _reachedEnd = items.isEmpty || _offset >= total;
        _state = items.isEmpty
            ? _DiscoverLoadState.empty
            : _DiscoverLoadState.success;
        _shellReady = true;
        _pageLoading = false;
        _pageError = null;
      });
    } catch (e) {
      if (!mounted || generation != _requestGeneration) return;
      setState(() {
        _error = e;
        _state = _DiscoverLoadState.failure;
        _pageLoading = false;
      });
    } finally {
      if (generation == _requestGeneration) {
        _listInFlight = false;
      }
    }
  }

  Future<void> _loadMore() async {
    if (_listInFlight ||
        _pageLoading ||
        _reachedEnd ||
        _offset >= _total ||
        _state != _DiscoverLoadState.success) {
      return;
    }

    final generation = ++_requestGeneration;
    final requestOffset = _offset;
    final requestQuery = _activeQuery;
    _listInFlight = true;

    setState(() {
      _pageLoading = true;
      _pageError = null;
    });

    try {
      final response = await _client.listDestinations(
        q: requestQuery.isEmpty ? null : requestQuery,
        limit: DiscoverTab.pageSize,
        offset: requestOffset,
      );
      if (!mounted || generation != _requestGeneration) return;

      final pageItems = DestinationListItem.parseItems(response);
      final total = _parseTotal(response, _total);
      final nextOffset = requestOffset + pageItems.length;

      setState(() {
        final seen = _items.map((item) => item.id).toSet();
        final appended = pageItems
            .where((item) => !seen.contains(item.id))
            .toList(growable: false);
        if (appended.isNotEmpty) {
          _items = [..._items, ...appended];
        }
        _total = total;
        _offset = nextOffset;
        if (pageItems.isEmpty || nextOffset >= _total) {
          _reachedEnd = true;
        }
        _pageLoading = false;
        _pageError = null;
      });
    } catch (e) {
      if (!mounted || generation != _requestGeneration) return;
      setState(() {
        _pageLoading = false;
        _pageError = e;
      });
    } finally {
      if (generation == _requestGeneration) {
        _listInFlight = false;
      }
    }
  }

  Widget _searchSlot() {
    return DiscoverSearch(
      controller: _searchController,
      activeQuery: _activeQuery,
      onSubmit: _submitSearch,
      onClear: _clearSearch,
    );
  }

  Widget _sectionHeader({required String headingKey}) {
    final scheme = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: HelmSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          HelmWrappingText(
            headingKey == 'explore-ungrouped-heading'
                ? 'More destinations'
                : 'Where we take you',
            key: Key(headingKey),
            style: TextStyle(
              color: scheme.onSurface,
              fontFamily: HelmFonts.fraunces,
              fontSize: 28,
              fontWeight: FontWeight.w600,
              height: 1.25,
              letterSpacing: -0.3,
            ),
          ),
          if (headingKey == 'explore-section-heading') ...[
            const SizedBox(height: HelmSpacing.sm),
            Text(
              "Through HELM's eyes.",
              key: const Key('explore-section-subtitle'),
              style: TextStyle(
                color: scheme.onSurfaceVariant,
                fontFamily: HelmFonts.outfit,
                fontSize: 16,
                fontStyle: FontStyle.italic,
                height: 1.45,
              ),
            ),
          ],
        ],
      ),
    );
  }

  /// When search matches a group label, merge that group's published members.
  Future<List<DestinationListItem>> _supplementGroupSearchMatches(
    List<DestinationListItem> apiItems,
    String query,
  ) async {
    final matchingGroups = [
      for (final group in destinationGroupDefinitions)
        if (destinationGroupMatchesQuery(group, query)) group,
    ];
    if (matchingGroups.isEmpty) return apiItems;

    final bySlug = <String, DestinationListItem>{
      for (final item in apiItems) item.slug.trim().toLowerCase(): item,
    };
    final missingMember = matchingGroups.any(
      (group) => group.memberSlugs.any((slug) => !bySlug.containsKey(slug)),
    );
    if (missingMember) {
      try {
        final browse = await _client.listDestinations(
          limit: DiscoverTab.pageSize,
          offset: 0,
        );
        for (final item in DestinationListItem.parseItems(browse)) {
          bySlug.putIfAbsent(item.slug.trim().toLowerCase(), () => item);
        }
      } catch (_) {
        // Keep API hits; group cards simply omit unpublished members.
      }
    }

    final merged = <DestinationListItem>[...apiItems];
    final seen = {
      for (final item in apiItems) item.slug.trim().toLowerCase(),
    };
    for (final group in matchingGroups) {
      for (final slug in group.memberSlugs) {
        final item = bySlug[slug];
        if (item == null || !seen.add(slug)) continue;
        merged.add(item);
      }
    }
    return merged;
  }

  List<Widget> _browseDestinationChildren() {
    // Direct search still jumps to leaf names; group-label matches also show
    // the Explore group card when published members are present.
    if (_activeQuery.isNotEmpty) {
      final matchingGroups = buildDestinationGroupViews(_items)
          .where(
            (view) => destinationGroupMatchesQuery(
              view.definition,
              _activeQuery,
              publishedMembers: view.members,
            ),
          )
          .toList(growable: false);
      if (matchingGroups.isNotEmpty) {
        final groupedSlugs = {
          for (final view in matchingGroups)
            for (final member in view.members) member.slug,
        };
        final leftovers = [
          for (final item in _items)
            if (!groupedSlugs.contains(item.slug)) item,
        ];
        return [
          const DestinationGroupsSectionHeader(),
          for (var i = 0; i < matchingGroups.length; i++) ...[
            if (i > 0) const SizedBox(height: 12),
            DestinationGroupCard(
              group: matchingGroups[i],
              onTap: () => _openGroup(matchingGroups[i]),
            ),
          ],
          if (leftovers.isNotEmpty) ...[
            const SizedBox(height: HelmSpacing.xl),
            _sectionHeader(headingKey: 'explore-section-heading'),
            for (var i = 0; i < leftovers.length; i++) ...[
              if (i > 0) const SizedBox(height: 12),
              DestinationCard(
                item: leftovers[i],
                countryNames: _countryNames,
                onTap: () => _openDestination(leftovers[i]),
              ),
            ],
          ],
          _loadMoreFooter(),
        ];
      }
      return [
        _sectionHeader(headingKey: 'explore-section-heading'),
        for (final item in _items) ...[
          if (item != _items.first) const SizedBox(height: 12),
          DestinationCard(
            item: item,
            countryNames: _countryNames,
            onTap: () => _openDestination(item),
          ),
        ],
        _loadMoreFooter(),
      ];
    }

    final groups = buildDestinationGroupViews(_items);
    final leftovers = ungroupedDestinations(_items);
    final children = <Widget>[];
    if (groups.isNotEmpty) {
      children.add(const DestinationGroupsSectionHeader());
      for (var i = 0; i < groups.length; i++) {
        if (i > 0) children.add(const SizedBox(height: 12));
        children.add(
          DestinationGroupCard(
            group: groups[i],
            onTap: () => _openGroup(groups[i]),
          ),
        );
      }
      if (leftovers.isNotEmpty) {
        children.add(const SizedBox(height: HelmSpacing.xl));
        children.add(
          _sectionHeader(headingKey: 'explore-ungrouped-heading'),
        );
      }
    } else {
      children.add(_sectionHeader(headingKey: 'explore-section-heading'));
    }
    for (var i = 0; i < leftovers.length; i++) {
      if (i > 0 || groups.isNotEmpty) {
        children.add(const SizedBox(height: 12));
      }
      children.add(
        DestinationCard(
          item: leftovers[i],
          countryNames: _countryNames,
          onTap: () => _openDestination(leftovers[i]),
        ),
      );
    }
    children.add(_loadMoreFooter());
    return children;
  }

  void _openGroup(DestinationGroupView group) {
    Navigator.of(context).push<void>(
      MaterialPageRoute<void>(
        builder: (_) => DestinationGroupScreen(
          group: group,
          countryNames: _countryNames,
          onDestinationSelected: (item) {
            Navigator.of(context).pop();
            _openDestination(item);
          },
        ),
      ),
    );
  }

  Widget _resultsLoading() {
    return const Padding(
      padding: EdgeInsets.symmetric(vertical: 48),
      child: Center(
        child: CircularProgressIndicator(
          key: Key('discover-loading'),
        ),
      ),
    );
  }

  Widget _loadMoreFooter() {
    if (!_canLoadMore && _pageError == null && !_pageLoading) {
      return const SizedBox.shrink();
    }

    return Padding(
      padding: const EdgeInsets.only(top: HelmSpacing.xl),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (_pageError != null)
            Padding(
              padding: const EdgeInsets.only(bottom: HelmSpacing.md),
              child: Text(
                'Could not load more destinations. Try again.',
                key: const Key('discover-page-error'),
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.bodyMedium,
              ),
            ),
          if (_pageLoading)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: HelmSpacing.md),
              child: Center(
                child: CircularProgressIndicator(
                  key: Key('discover-page-loading'),
                ),
              ),
            )
          else if (_canLoadMore || _pageError != null)
            FilledButton(
              key: _pageError != null
                  ? const Key('discover-page-retry')
                  : const Key('discover-load-more'),
              onPressed: _loadMore,
              child: Text(_pageError != null ? 'Retry' : 'Load more'),
            ),
        ],
      ),
    );
  }

  /// Heading + search only. Continue / interests / globe are ordered separately.
  List<Widget> _chromeLeading() {
    return [
      const DiscoverHero(),
      _searchSlot(),
    ];
  }

  Widget _interestSection() {
    return ExploreInterestSection(
      selected: _selectedInterest,
      matches: _interestMatches,
      loadingMatches: _interestMatchesLoading,
      onSelected: _onInterestSelected,
      onMatchTap: (match) => _openDestination(match.destination),
    );
  }

  Future<void> _onInterestSelected(TripInterest? interest) async {
    final generation = ++_interestMatchGeneration;
    setState(() {
      _selectedInterest = interest;
      _interestMatches = const [];
      _interestMatchesLoading = interest != null;
    });
    if (interest == null) return;

    final placesBySlug = <String, List<PlaceListItem>>{};
    for (final item in _items) {
      if (!destinationMatchesInterest(item, interest) &&
          item.tags.isNotEmpty) {
        // Still fetch a few candidates when tags are empty so Nightlife can
        // surface venue evidence from published places.
      }
      try {
        final page = PlaceListPage.fromJson(
          await _client.listCatalogPlaces(
            destinationSlug: item.slug,
            limit: 20,
            offset: 0,
          ),
        );
        placesBySlug[item.slug] = page.items;
      } catch (_) {
        placesBySlug[item.slug] = const [];
      }
    }
    if (!mounted || generation != _interestMatchGeneration) return;
    setState(() {
      _interestMatchesLoading = false;
      _interestMatches = buildInterestMatches(
        interest: interest,
        destinations: _items,
        placesByDestinationSlug: placesBySlug,
      );
    });
  }

  /// Centers Explore chrome and rows within [DiscoverTab.contentMaxWidth].
  ///
  /// Each child stays a separate [ListView] child so off-screen rows (and the
  /// load-more spinner) remain lazy and do not keep tickers alive after scroll.
  Widget _exploreList({
    Key? key,
    required List<Widget> children,
  }) {
    return ListView(
      key: key,
      primary: true,
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 28),
      children: [
        for (var index = 0; index < children.length; index++)
          Align(
            alignment: Alignment.topCenter,
            child: ConstrainedBox(
              key: index == 0 ? const Key('explore-content-column') : null,
              constraints: const BoxConstraints(
                maxWidth: DiscoverTab.contentMaxWidth,
              ),
              child: SizedBox(
                width: double.infinity,
                child: children[index],
              ),
            ),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    switch (_state) {
      case _DiscoverLoadState.loading:
        if (!_shellReady) {
          return const Center(
            child: CircularProgressIndicator(
              key: Key('discover-loading'),
            ),
          );
        }
        return _exploreList(
          children: [
            ..._chromeLeading(),
            if (_continueCardSlot() case final continueCard?) continueCard,
            if (_activeQuery.isEmpty) _interestSection(),
            _resultsLoading(),
          ],
        );
      case _DiscoverLoadState.empty:
        return _exploreList(
          children: [
            ..._chromeLeading(),
            if (_continueCardSlot() case final continueCard?) continueCard,
            if (_activeQuery.isEmpty) _interestSection(),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 24),
              child: Text(
                _activeQuery.isEmpty
                    ? 'No destinations yet'
                    : 'No matching destinations',
                key: const Key('discover-empty'),
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.titleMedium,
              ),
            ),
            if (_activeQuery.isNotEmpty)
              Text(
                'No published destinations match “$_activeQuery”. '
                'Clear the search to browse the full catalog.',
                key: const Key('discover-empty-search'),
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.bodyMedium,
              ),
          ],
        );
      case _DiscoverLoadState.failure:
        return Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'Could not load destinations',
                  key: const Key('discover-failure'),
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
                  key: const Key('discover-retry'),
                  onPressed: _load,
                  child: const Text('Retry'),
                ),
              ],
            ),
          ),
        );
      case _DiscoverLoadState.success:
        final showGlobe = _activeQuery.isEmpty;
        final hideDefaultList =
            _selectedInterest != null && _activeQuery.isEmpty;
        return _exploreList(
          key: const Key('discover-list'),
          children: [
            ..._chromeLeading(),
            if (_continueCardSlot() case final continueCard?) continueCard,
            if (_activeQuery.isEmpty) ...[
              _interestSection(),
              const SizedBox(height: 16),
            ],
            if (showGlobe)
              DiscoverGlobe(
                apiClient: _client,
                seedItems: _items,
                catalogComplete: _reachedEnd,
                onExplore: _openDestination,
              ),
            if (!hideDefaultList) ..._browseDestinationChildren(),
          ],
        );
    }
  }

  void _openDestination(DestinationListItem item) {
    final navigator = Navigator.of(context);
    final discoverRoute = ModalRoute.of(context);
    final interests = {
      if (_selectedInterest != null) _selectedInterest!,
    };
    final group = destinationGroupForSlug(item.slug);
    final canBuild = group?.plannableMemberSlugs.contains(item.slug) == true &&
        widget.onBuildTrip != null;
    navigator.push<void>(
      MaterialPageRoute<void>(
        builder: (_) => DestinationOverviewScreen(
          slug: item.slug,
          apiClient: _client,
          onBuildTrip: canBuild
              ? () {
                  navigator.popUntil((route) => route == discoverRoute);
                  widget.onBuildTrip?.call(
                    group?.id == 'thailand'
                        ? TripDestinationChoice.thailand
                        : TripDestinationChoice.ubud,
                    interests: interests,
                    originatingAreaSlug: item.slug,
                    destinationGroupId: group?.id ?? 'bali',
                  );
                }
              : null,
        ),
      ),
    );
  }
}
