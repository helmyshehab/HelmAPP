import 'dart:async';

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
import '../discover/explore_filter_sheet.dart';
import '../discover/explore_search.dart';
import '../discover/explore_search_loader.dart';
import '../discover/place_list_item.dart';
import '../geo/country_names.dart';
import '../theme/helm_tokens.dart';
import '../widgets/helm_editorial_row.dart';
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
    this.onCustomizePackage,
    this.onOpenTrip,
    this.onExitToExplore,
    this.onViewBookingInTrips,
    this.onDraftsChanged,
    this.continueRefreshEpoch = 0,
    this.allowDemoStaffConfirmation = false,
  });

  /// Injectable for tests; production uses [ApiConfig.apiBaseUrl].
  final HelmApiClient? apiClient;

  /// When set, signed-in travelers may see a single “Continue your trip” card.
  final TravelerAuth? auth;

  /// Optional handoff into Build (Ubud demo planner) from destination overview.
  final ExploreBuildTripCallback? onBuildTrip;

  /// Packages found in search use the same Build handoff as the Packages tab.
  final ValueChanged<TripPreviewDraftSnapshot>? onCustomizePackage;

  /// Opens Trip Mode from a confirmed booking’s Trip Brief (Explore resume).
  final ValueChanged<TripPreviewDraftSnapshot>? onOpenTrip;

  /// Shell: leave Build overlays and select Explore.
  final VoidCallback? onExitToExplore;

  /// Shell: leave Build overlays, select Trips, open Trip Brief.
  final ValueChanged<DemoTripBooking>? onViewBookingInTrips;

  /// Fired after a paid booking so Build and Explore can reload.
  final VoidCallback? onDraftsChanged;

  /// Bumped by the shell after a draft delete or paid booking so Continue reloads.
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

  /// Last debounced query (trimmed). Empty means no text search.
  String _activeQuery = '';

  ExploreSearchFilters _filters = ExploreSearchFilters.empty;
  Timer? _searchDebounce;
  bool _ignoreSearchEdits = false;
  ExploreSearchSession? _searchSession;
  int _destinationWindow = exploreDestinationPageSize;
  int _placeWindow = explorePlacePageSize;
  ExploreSearchFacets? _facets;
  Future<ExploreSearchFacets>? _facetRequest;

  bool get _searchActive => _activeQuery.isNotEmpty || !_filters.isEmpty;

  static const Duration _searchDebounceDelay = Duration(milliseconds: 300);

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
  bool _continueFailed = false;
  int _continueGeneration = 0;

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
    _searchController.addListener(_onSearchEdited);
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
    _searchDebounce?.cancel();
    _searchController.removeListener(_onSearchEdited);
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
      setState(() {
        _continueItem = null;
        _continueFailed = false;
      });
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
        _continueFailed = false;
        _continueItem = selectContinueYourTrip(
          bookings: bookings,
          drafts: drafts.items,
        );
      });
    } catch (_) {
      // Keep Explore usable, and do not show a draft we could not classify.
      if (!mounted || generation != _continueGeneration) return;
      setState(() {
        _continueItem = null;
        _continueFailed = true;
      });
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
          onDraftsChanged: widget.onDraftsChanged,
        );
        if (mounted) await _loadContinueTrip();
    }
  }

  Widget? _continueCardSlot() {
    if (_continueFailed) {
      final theme = Theme.of(context);
      return Padding(
        key: const Key('explore-continue-retry'),
        padding: const EdgeInsets.only(bottom: HelmSpacing.xl),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Could not check your saved journeys.',
              style: theme.textTheme.bodyMedium,
            ),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                key: const Key('explore-continue-retry-button'),
                onPressed: _loadContinueTrip,
                child: const Text('Retry'),
              ),
            ),
          ],
        ),
      );
    }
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
      _state == _DiscoverLoadState.success && !_reachedEnd && _offset < _total;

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

  void _onSearchEdited() {
    if (_ignoreSearchEdits) return;
    _searchDebounce?.cancel();
    _searchDebounce = Timer(_searchDebounceDelay, _flushSearch);
  }

  void _flushSearch() {
    _searchDebounce?.cancel();
    _applyQuery(_normalizeQuery(_searchController.text));
  }

  void _commitQueryText(String next) {
    if (_searchController.text == next) return;
    _ignoreSearchEdits = true;
    _searchController.value = TextEditingValue(
      text: next,
      selection: TextSelection.collapsed(offset: next.length),
    );
    _ignoreSearchEdits = false;
  }

  void _applyQuery(String next) {
    _commitQueryText(next);
    if (next == _activeQuery && _state != _DiscoverLoadState.failure) return;
    setState(() => _activeQuery = next);
    if (_searchActive) {
      _runSearch();
    } else {
      _load();
    }
  }

  void _clearSearch() {
    _searchDebounce?.cancel();
    _ignoreSearchEdits = true;
    _searchController.clear();
    _ignoreSearchEdits = false;
    if (_activeQuery.isEmpty) return;
    setState(() => _activeQuery = '');
    if (_filters.isEmpty) {
      _load();
    } else {
      _runSearch();
    }
  }

  void _applyFilters(ExploreSearchFilters filters) {
    _searchDebounce?.cancel();
    final nextQuery = _normalizeQuery(_searchController.text);
    _commitQueryText(nextQuery);
    setState(() {
      _filters = filters;
      _activeQuery = nextQuery;
    });
    if (nextQuery.isEmpty && filters.isEmpty) {
      _load();
    } else {
      _runSearch();
    }
  }

  Future<ExploreSearchFacets> _loadFacets() {
    final cached = _facets;
    if (cached != null) return Future.value(cached);
    return _facetRequest ??= loadExploreSearchFacets(_client).then((facets) {
      _facets = facets;
      return facets;
    });
  }

  Future<void> _openFilters() async {
    final next = await showModalBottomSheet<ExploreSearchFilters>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (context) => ExploreFilterSheet(
        initial: _filters,
        facets: _loadFacets(),
        countryNames: _countryNames,
      ),
    );
    if (!mounted || next == null) return;
    _applyFilters(next);
  }

  Future<void> _runSearch() async {
    final generation = ++_requestGeneration;
    final session = ExploreSearchSession(
      client: _client,
      query: _activeQuery,
      filters: _filters,
    );
    _searchSession = session;
    _listInFlight = true;
    setState(() {
      _state = _DiscoverLoadState.loading;
      _error = null;
      _pageError = null;
      _pageLoading = false;
      _destinationWindow = exploreDestinationPageSize;
      _placeWindow = explorePlacePageSize;
    });
    try {
      final results = await session.load(
        cancelled: () => !mounted || generation != _requestGeneration,
      );
      if (!mounted || generation != _requestGeneration) return;
      setState(() {
        _searchSession = session;
        _shellReady = true;
        _pageLoading = false;
        _state = results.hasVisibleResults || results.hasError
            ? _DiscoverLoadState.success
            : _DiscoverLoadState.empty;
      });
    } catch (error) {
      if (!mounted || generation != _requestGeneration) return;
      setState(() {
        _error = error;
        _state = _DiscoverLoadState.failure;
        _pageLoading = false;
      });
    } finally {
      if (generation == _requestGeneration) _listInFlight = false;
    }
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

      final items = DestinationListItem.parseItems(response);
      final total = _parseTotal(response, items.length);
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
      activeFilterCount: _filters.activeCount,
      onSubmit: _flushSearch,
      onClear: _clearSearch,
      onOpenFilters: _openFilters,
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

  List<Widget> _browseDestinationChildren() {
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

  /// Heading + search. Continue, the globe, and browse stay on the dashboard.
  List<Widget> _chromeLeading() {
    return [
      const DiscoverHero(),
      _searchSlot(),
    ];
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
            if (!_searchActive)
              if (_continueCardSlot() case final continueCard?) continueCard,
            _resultsLoading(),
          ],
        );
      case _DiscoverLoadState.empty:
        return _exploreList(
          children: [
            ..._chromeLeading(),
            if (!_searchActive)
              if (_continueCardSlot() case final continueCard?) continueCard,
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 24),
              child: Text(
                _searchActive ? 'No matching results' : 'No destinations yet',
                key: const Key('discover-empty'),
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.titleMedium,
              ),
            ),
            if (_searchActive)
              Text(
                'Nothing published matches this search. '
                'Clear the text or reset filters to browse.',
                key: const Key('discover-empty-search'),
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.bodyMedium,
              ),
          ],
        );
      case _DiscoverLoadState.failure:
        if (_shellReady) {
          return _exploreList(
            children: [
              ..._chromeLeading(),
              if (!_searchActive)
                if (_continueCardSlot() case final continueCard?) continueCard,
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 24),
                child: Text(
                  'Could not load destinations',
                  key: const Key('discover-failure'),
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.titleMedium,
                ),
              ),
              FilledButton(
                key: const Key('discover-retry'),
                onPressed: _searchActive ? _runSearch : _load,
                child: const Text('Retry'),
              ),
            ],
          );
        }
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
        return _exploreList(
          key: const Key('discover-list'),
          children: [
            ..._chromeLeading(),
            if (!_searchActive)
              if (_continueCardSlot() case final continueCard?) continueCard,
            if (!_searchActive)
              DiscoverGlobe(
                apiClient: _client,
                seedItems: _items,
                catalogComplete: _reachedEnd,
                onExplore: _openDestination,
              ),
            if (_searchActive)
              ..._searchResultChildren()
            else
              ..._browseDestinationChildren(),
          ],
        );
    }
  }

  List<Widget> _searchResultChildren() {
    final results = _searchSession?.results;
    if (results == null) return const [];
    return [
      _searchEntity(
        title: 'Destinations',
        sectionKey: 'explore-search-destinations',
        result: results.destinations,
        visible: _visibleDestinations(results.destinations),
        itemBuilder: (destination) => DestinationCard(
          item: destination,
          countryNames: _countryNames,
          onTap: () => _openDestination(destination),
        ),
        canRevealMore: _canRevealDestinations(results.destinations),
        onLoadMore: _loadMoreSearchDestinations,
      ),
      _searchEntity(
        title: 'Places',
        sectionKey: 'explore-search-places',
        result: results.places,
        visible: _visiblePlaces(results.places),
        itemBuilder: (place) => _placeResult(place),
        canRevealMore: _canRevealPlaces(results.places),
        onLoadMore: _loadMoreSearchPlaces,
      ),
      _searchEntity(
        title: 'Packages',
        sectionKey: 'explore-search-packages',
        result: results.packages,
        visible: results.packages.items,
        itemBuilder: _packageResult,
        canRevealMore: false,
        onLoadMore: () {},
      ),
    ];
  }

  List<DestinationListItem> _visibleDestinations(
    ExploreEntityResult<DestinationListItem> result,
  ) {
    if (!result.localComplete) return result.items;
    final end = _destinationWindow.clamp(0, result.items.length);
    return result.items.take(end).toList(growable: false);
  }

  List<PlaceListItem> _visiblePlaces(
      ExploreEntityResult<PlaceListItem> result) {
    if (!result.localComplete) return result.items;
    final end = _placeWindow.clamp(0, result.items.length);
    return result.items.take(end).toList(growable: false);
  }

  bool _canRevealDestinations(ExploreEntityResult<DestinationListItem> result) {
    if (result.localComplete) return _destinationWindow < result.items.length;
    return result.canLoadMore;
  }

  bool _canRevealPlaces(ExploreEntityResult<PlaceListItem> result) {
    if (result.localComplete) return _placeWindow < result.items.length;
    return result.canLoadMore;
  }

  Widget _searchEntity<T>({
    required String title,
    required String sectionKey,
    required ExploreEntityResult<T> result,
    required List<T> visible,
    required Widget Function(T item) itemBuilder,
    required bool canRevealMore,
    required VoidCallback onLoadMore,
  }) {
    if (!result.applicable) return const SizedBox.shrink();
    if (result.error == null && visible.isEmpty) return const SizedBox.shrink();
    final scheme = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: HelmSpacing.lg),
      child: Column(
        key: Key(sectionKey),
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            title,
            style: TextStyle(
              color: scheme.onSurface,
              fontFamily: HelmFonts.fraunces,
              fontSize: HelmTypeSize.section,
              fontWeight: FontWeight.w600,
              height: 1.25,
            ),
          ),
          const SizedBox(height: HelmSpacing.md),
          if (result.error != null)
            Text(
              result.error is StateError &&
                      (result.error! as StateError).message ==
                          'package-list-capped'
                  ? 'Package results are capped, so these filters were not applied.'
                  : 'Could not load ${title.toLowerCase()}. Try again.',
              key: Key('$sectionKey-error'),
              style: TextStyle(
                color: scheme.onSurfaceVariant,
                fontFamily: HelmFonts.outfit,
                fontSize: HelmTypeSize.bodySmall,
                height: 1.4,
              ),
            )
          else
            for (var i = 0; i < visible.length; i++) ...[
              if (i > 0) const SizedBox(height: 12),
              itemBuilder(visible[i]),
            ],
          if (result.error != null)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                key: Key('$sectionKey-retry'),
                onPressed: _runSearch,
                child: const Text('Retry'),
              ),
            )
          else if (canRevealMore)
            Padding(
              padding: const EdgeInsets.only(top: HelmSpacing.lg),
              child: FilledButton(
                key: Key('$sectionKey-more'),
                onPressed: _pageLoading ? null : onLoadMore,
                child: Text(_pageLoading ? 'Loading' : 'Load more'),
              ),
            ),
        ],
      ),
    );
  }

  Widget _placeResult(PlaceListItem place) {
    final slug = place.destinationSlug;
    return HelmEditorialRow(
      rowKey: Key('discover-place-${place.slug}'),
      meta: exploreCategoryLabel(place.category),
      title: place.nameEn,
      subtitle: place.nameAr,
      body: place.availableShortDescription,
      imageUrl: place.coverImageUrl,
      imageAlt: place.availableCoverAlt,
      onTap: () {
        if (slug == null || slug.isEmpty) return;
        _openDestination(
          DestinationListItem(
            id: place.id,
            slug: slug,
            nameEn: place.nameEn,
          ),
        );
      },
    );
  }

  Widget _packageResult(ExplorePackageHit package) {
    final snapshot = package.snapshot;
    final callback = widget.onCustomizePackage;
    final days = package.durationDays;
    return HelmEditorialRow(
      rowKey: Key('discover-package-${package.slug}'),
      meta: days == null ? null : '$days days',
      title: package.title,
      subtitle: package.titleAr,
      body: package.summary,
      imageUrl: package.coverUrl,
      imageAlt: package.coverAlt,
      actionLabel: snapshot != null && callback != null ? 'Customize' : 'View',
      onTap: () {
        if (snapshot != null && callback != null) callback(snapshot);
      },
    );
  }

  Future<void> _loadMoreSearchDestinations() async {
    final session = _searchSession;
    final current = session?.results?.destinations;
    if (session == null || current == null) return;
    if (current.localComplete) {
      setState(() => _destinationWindow += exploreDestinationPageSize);
      return;
    }
    final generation = _requestGeneration;
    setState(() {
      _pageLoading = true;
      _pageError = null;
    });
    await session.loadMoreDestinations(
      cancelled: () => !mounted || generation != _requestGeneration,
    );
    if (!mounted || generation != _requestGeneration) return;
    setState(() => _pageLoading = false);
  }

  Future<void> _loadMoreSearchPlaces() async {
    final session = _searchSession;
    final current = session?.results?.places;
    if (session == null || current == null) return;
    if (current.localComplete) {
      setState(() => _placeWindow += explorePlacePageSize);
      return;
    }
    final generation = _requestGeneration;
    setState(() {
      _pageLoading = true;
      _pageError = null;
    });
    await session.loadMorePlaces(
      cancelled: () => !mounted || generation != _requestGeneration,
    );
    if (!mounted || generation != _requestGeneration) return;
    setState(() => _pageLoading = false);
  }

  void _openDestination(DestinationListItem item) {
    final navigator = Navigator.of(context);
    final discoverRoute = ModalRoute.of(context);
    final interests = _filters.interests;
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
