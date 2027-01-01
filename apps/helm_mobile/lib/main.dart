import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import 'auth/fake_traveler_auth.dart';
import 'auth/supabase_traveler_auth.dart';
import 'auth/traveler_session.dart';
import 'build/pending_build_handoff.dart';
import 'build/pending_build_storage.dart';
import 'build/trip_gen/booked_trip_view.dart';
import 'build/trip_gen/breathtaking_screen.dart';
import 'build/trip_gen/breathtaking_services.dart';
import 'build/trip_gen/breathtaking_trip.dart';
import 'build/trip_gen/trip_answers.dart';
import 'build/trip_gen/trip_demo_mode_screen.dart';
import 'build/trip_gen/trip_mode_access.dart';
import 'build/trip_gen/trip_preview_draft.dart';
import 'config/api_config.dart';
import 'config/build_info.dart';
import 'discover/destination_group.dart';
import 'support/support_inbox_page.dart';
import 'tabs/booking_document.dart';
import 'tabs/build_tab.dart';
import 'tabs/discover_tab.dart';
import 'tabs/packages_tab.dart';
import 'tabs/profile_tab.dart';
import 'tabs/trips_tab.dart';
import 'theme/helm_appearance_menu.dart';
import 'theme/helm_floating_nav_bar.dart';
import 'theme/helm_theme.dart';
import 'theme/helm_theme_controller.dart';
import 'theme/helm_wordmark.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final themeController = await HelmThemeController.load();
  final auth = await createTravelerAuth();
  runApp(HelmApp(auth: auth, themeController: themeController));
}

/// Helm حلم — traveler shell with Discover + Build draft flow.
class HelmApp extends StatefulWidget {
  HelmApp({
    super.key,
    TravelerAuth? auth,
    HelmThemeController? themeController,
  })  : auth = auth ?? FakeTravelerAuth(),
        themeController = themeController ?? HelmThemeController.memory();

  /// Injected auth for tests; production uses [createTravelerAuth] from [main].
  final TravelerAuth auth;

  /// Restored before [runApp] in production; tests may inject a memory store.
  final HelmThemeController themeController;

  @override
  State<HelmApp> createState() => _HelmAppState();
}

class _HelmAppState extends State<HelmApp> {
  /// Keeps [HelmShell] state across theme-driven [MaterialApp] rebuilds.
  final GlobalKey _shellKey = GlobalKey();

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: widget.themeController,
      builder: (context, _) {
        return MaterialApp(
          title: HelmWordmark.label,
          debugShowCheckedModeBanner: false,
          theme: HelmTheme.light(),
          darkTheme: HelmTheme.dark(),
          themeMode: widget.themeController.mode,
          home: HelmShell(
            key: _shellKey,
            auth: widget.auth,
            themeController: widget.themeController,
          ),
        );
      },
    );
  }
}

class HelmShell extends StatefulWidget {
  const HelmShell({
    super.key,
    required this.auth,
    this.themeController,
    this.apiClient,
    this.allowDemoStaffConfirmation = false,
    this.pendingBuildStorage = const PendingBuildStorage(),
  });

  final TravelerAuth auth;
  final HelmThemeController? themeController;
  final HelmApiClient? apiClient;
  final bool allowDemoStaffConfirmation;
  final PendingBuildStorage pendingBuildStorage;

  @override
  State<HelmShell> createState() => _HelmShellState();
}

class _HelmShellState extends State<HelmShell> {
  static const int _exploreIndex = 0;
  static const int _buildIndex = 1;
  static const int _tripsIndex = 3;
  static const int _profileIndex = 4;

  int index = 0;
  TripDestinationChoice? _buildDestination;
  Set<TripInterest> _buildInterests = const {};
  String? _buildOriginatingAreaSlug;
  String? _buildDestinationGroupId;
  TripPreviewDraftSnapshot? _buildPackageSnapshot;
  bool _openQuestionnaire = false;
  bool _openMoneyTakesYou = false;
  PendingBuildHandoff? _pendingHandoff;
  bool _restoredBuildHandoff = false;
  PendingBuildHandoff? _resolvingHandoff;
  final GlobalKey _buildTabKey = GlobalKey();
  Route<void>? _tripModeRoute;
  DialogRoute<void>? _tripDocumentRoute;
  late int _authGeneration;
  TravelerSession? _lastSession;

  @override
  void initState() {
    super.initState();
    _authGeneration = widget.auth.authGeneration;
    _lastSession = widget.auth.session;
    widget.auth.sessionListenable.addListener(_onAuthChanged);
    final saved = widget.pendingBuildStorage.read();
    _pendingHandoff = PendingBuildHandoff.decodeForRefresh(saved);
    if (_pendingHandoff != null) {
      _restoredBuildHandoff = true;
      index = _profileIndex;
      if (_lastSession != null) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) _resumePendingHandoff();
        });
      }
    } else if (saved != null) {
      widget.pendingBuildStorage.write(null);
    }
  }

  @override
  void dispose() {
    widget.auth.sessionListenable.removeListener(_onAuthChanged);
    super.dispose();
  }

  void _onAuthChanged() {
    if (_authGeneration != widget.auth.authGeneration) {
      final previous = _lastSession;
      if (previous != null) {
        _setPendingHandoff(null);
        BreathtakingServices(widget.apiClient ?? HelmApiClient(baseUrl: ApiConfig.apiBaseUrl), previous.accessToken)
            .clearAlerts(previous.userId);
      }
      _authGeneration = widget.auth.authGeneration;
      final document = _tripDocumentRoute;
      if (document != null && document.isActive) {
        document.navigator?.removeRoute(document);
      }
      _tripDocumentRoute = null;
      final route = _tripModeRoute;
      if (route != null && route.isActive) {
        Navigator.of(context).removeRoute(route);
      }
      _tripModeRoute = null;
    }

    final session = widget.auth.session;
    final wasSignedOut = _lastSession == null;
    _lastSession = session;
    if (session != null && wasSignedOut) _resumePendingHandoff();
  }

  void _setPendingHandoff(PendingBuildHandoff? handoff) {
    _pendingHandoff = handoff;
    _restoredBuildHandoff = false;
    widget.pendingBuildStorage.write(handoff?.encodeForRefresh());
  }

  Future<void> _resumePendingHandoff() async {
    final handoff = _pendingHandoff;
    final session = widget.auth.session;
    if (handoff == null || session == null ||
        identical(handoff, _resolvingHandoff)) {
      return;
    }
    if (!_restoredBuildHandoff) {
      _openHandoffInBuild(handoff);
      return;
    }

    final generation = widget.auth.authGeneration;
    bool isCurrent() => identical(_pendingHandoff, handoff) &&
        widget.auth.authGeneration == generation;

    _resolvingHandoff = handoff;
    try {
      final restored = await _revalidateHandoff(handoff)
          .timeout(const Duration(seconds: 15));
      if (!mounted || !isCurrent()) return;
      if (restored == null) {
        setState(() => _setPendingHandoff(null));
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('This trip idea is no longer available. Choose another to continue.'),
          ),
        );
        return;
      }
      _openHandoffInBuild(restored);
    } catch (_) {
      if (!mounted || !isCurrent()) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: const Text('Could not reopen your trip idea. Try again.'),
          action: SnackBarAction(
            label: 'Retry',
            onPressed: () {
              if (mounted && isCurrent()) _resumePendingHandoff();
            },
          ),
        ),
      );
    } finally {
      if (identical(_resolvingHandoff, handoff)) _resolvingHandoff = null;
    }
  }

  Future<PendingBuildHandoff?> _revalidateHandoff(
    PendingBuildHandoff handoff,
  ) async {
    final api = widget.apiClient ?? HelmApiClient(baseUrl: ApiConfig.apiBaseUrl);
    switch (handoff.kind) {
      case PendingBuildHandoffKind.destination:
        final slug = handoff.originatingAreaSlug!;
        final group = destinationGroupForSlug(slug);
        if (group == null ||
            group.id != handoff.destinationGroupId ||
            !group.plannableMemberSlugs.contains(slug)) {
          return null;
        }
        final destination = group.id == 'thailand'
            ? TripDestinationChoice.thailand
            : TripDestinationChoice.ubud;
        if (destination != handoff.destination) return null;
        final response =
            await api.listDestinations(country: group.countryCode, q: slug, limit: 100);
        final items = response['items'] as List<dynamic>;
        return items.any((item) => item is Map && item['slug'] == slug)
            ? handoff
            : null;
      case PendingBuildHandoffKind.package:
        final response = await api.listPackages();
        final items = response['items'] as List<dynamic>;
        for (final item in items) {
          if (item is! Map || item['slug'] != handoff.packageSlug) continue;
          final content = item['content'];
          if (content is! Map<String, dynamic>) return null;
          final snapshot = tryParseTripPreviewDraft(content);
          return snapshot == null ? null : PendingBuildHandoff.package(snapshot);
        }
        return null;
      case PendingBuildHandoffKind.newJourney:
      case PendingBuildHandoffKind.moneyTakesYou:
        return handoff;
    }
  }

  void _openHandoffInBuild(PendingBuildHandoff handoff) {
    setState(() {
      _buildDestination = handoff.destination;
      _buildInterests = handoff.interests;
      _buildOriginatingAreaSlug = handoff.originatingAreaSlug;
      _buildDestinationGroupId = handoff.destinationGroupId;
      _buildPackageSnapshot = handoff.packageSnapshot;
      _openQuestionnaire = handoff.kind == PendingBuildHandoffKind.newJourney;
      _openMoneyTakesYou = handoff.kind == PendingBuildHandoffKind.moneyTakesYou;
      index = _buildIndex;
      _setPendingHandoff(null);
    });
  }

  void _requestBuildDestination(
    TripDestinationChoice destination, {
    Set<TripInterest> interests = const {},
    String? originatingAreaSlug,
    String? destinationGroupId,
  }) {
    if (widget.auth.session != null) {
      setState(() {
        _setPendingHandoff(null);
        _buildPackageSnapshot = null;
        _buildDestination = destination;
        _buildInterests = interests;
        _buildOriginatingAreaSlug = originatingAreaSlug;
        _buildDestinationGroupId = destinationGroupId;
        index = _buildIndex;
      });
      return;
    }
    setState(() {
      _buildDestination = null;
      _buildInterests = const {};
      _buildOriginatingAreaSlug = null;
      _buildDestinationGroupId = null;
      _buildPackageSnapshot = null;
      _setPendingHandoff(PendingBuildHandoff.destination(
        destination,
        interests: interests,
        originatingAreaSlug: originatingAreaSlug,
        destinationGroupId: destinationGroupId,
      ));
      index = _profileIndex;
    });
  }

  void _requestCustomizePackage(
    TripPreviewDraftSnapshot snapshot,
    String? slug,
  ) {
    if (widget.auth.session != null) {
      setState(() {
        _setPendingHandoff(null);
        _buildDestination = null;
        _buildPackageSnapshot = snapshot;
        index = _buildIndex;
      });
      return;
    }
    setState(() {
      _buildDestination = null;
      _buildPackageSnapshot = null;
      _setPendingHandoff(PendingBuildHandoff.package(snapshot, packageSlug: slug));
      index = _profileIndex;
    });
  }

  void _requestNewJourney() {
    if (widget.auth.session != null) {
      setState(() {
        _setPendingHandoff(null);
        _buildDestination = null;
        _buildPackageSnapshot = null;
        _openMoneyTakesYou = false;
        _openQuestionnaire = true;
        index = _buildIndex;
      });
      return;
    }
    setState(() {
      _buildDestination = null;
      _buildPackageSnapshot = null;
      _openQuestionnaire = false;
      _openMoneyTakesYou = false;
      _setPendingHandoff(const PendingBuildHandoff.newJourney());
      index = _profileIndex;
    });
  }

  void _cancelBuildHandoff() {
    setState(() {
      _setPendingHandoff(null);
      index = _exploreIndex;
    });
  }

  /// Clears Build overlay routes and selects Explore.
  void _goToExplore() {
    Navigator.of(context).popUntil((route) => route.isFirst);
    setState(() {
      _setPendingHandoff(null);
      _buildDestination = null;
      _buildInterests = const {};
      _buildOriginatingAreaSlug = null;
      _buildDestinationGroupId = null;
      _buildPackageSnapshot = null;
      _openQuestionnaire = false;
      index = _exploreIndex;
    });
  }

  /// Clears Build overlay routes and selects Trips.
  void _goToTrips() {
    Navigator.of(context).popUntil((route) => route.isFirst);
    setState(() {
      _setPendingHandoff(null);
      _buildDestination = null;
      _buildInterests = const {};
      _buildOriginatingAreaSlug = null;
      _buildDestinationGroupId = null;
      _buildPackageSnapshot = null;
      _openQuestionnaire = false;
      index = _tripsIndex;
    });
  }

  /// Clears Build/checkout overlays, selects Trips, and opens Trip Brief.
  void _goToTripsAndOpenBooking(DemoTripBooking booking) {
    final session = widget.auth.session;
    if (session == null) return;
    final api =
        widget.apiClient ?? HelmApiClient(baseUrl: ApiConfig.apiBaseUrl);
    _goToTrips();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final current = widget.auth.session;
      if (current == null) return;
      Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => BookingDetailScreen(
            booking: booking,
            api: api,
            auth: widget.auth,
            accessToken: current.accessToken,
            onOpenTrip: _openTripMode,
          ),
        ),
      );
    });
  }

  Future<void> _openTripMode(
    DemoTripBooking booking,
    TripPreviewDraftSnapshot? snapshot,
  ) async {
    final session = widget.auth.session;
    if (session == null || _tripModeRoute != null) return;
    if (!tripModeAccessible(booking)) return;
    final breathtaking = BreathtakingTrip.fromBooking(booking);
    final isPhuket = booking.bookingKind == 'phuket_planner' || booking.bookingKind == 'thailand_combo';
    final itinerary = isPhuket
        ? phuketBookingTripModeDays(
            booking.constraints,
            hasInternationalFlights:
                booking.services.any((service) => service.kind == 'flights'),
            services: booking.services,
          )
        : null;
    if (breathtaking == null && (isPhuket ? itinerary!.isEmpty : snapshot == null)) return;
    final trip = isPhuket || breathtaking != null
        ? null
        : planFromUbudTripPreviewDraft(snapshot!);
    final generation = widget.auth.authGeneration;
    final route = MaterialPageRoute<void>(
      builder: (_) => breathtaking != null ? BreathtakingScreen(
        trip: breathtaking, account: session.userId,
        services: BreathtakingServices(
          widget.apiClient ?? HelmApiClient(baseUrl: ApiConfig.apiBaseUrl), session.accessToken,
          currentToken: () {
            final active = widget.auth.session;
            return active?.userId == session.userId ? active?.accessToken : null;
          },
        ),
        openDocument: kIsWeb
            ? (service) => _openTripDocument(booking.id, service, generation)
            : null,
      ) : TripDemoModeScreen(
        destinationName: trip == null
            ? (booking.bookingKind == 'thailand_combo' ? 'Thailand' : 'Phuket')
            : bookedTripDestinationLabel(snapshot!, trip),
        days: trip == null ? const [] : bookedTripDays(snapshot!, trip),
        itinerary: itinerary,
        services: booking.services,
        onOpenDocument: (service) =>
            _openTripDocument(booking.id, service, generation),
      ),
    );
    _tripModeRoute = route;
    try {
      await Navigator.of(context).push(route);
    } finally {
      if (identical(_tripModeRoute, route)) _tripModeRoute = null;
    }
  }

  Future<void> _openTripDocument(
    String bookingId,
    DemoBookingService service,
    int generation,
  ) async {
    final session = widget.auth.session;
    if (session == null ||
        generation != widget.auth.authGeneration ||
        !bookingDocumentOpenable(service)) {
      return;
    }
    final api =
        widget.apiClient ?? HelmApiClient(baseUrl: ApiConfig.apiBaseUrl);
    final download = await api.getDemoBookingServiceDocument(
      accessToken: session.accessToken,
      bookingId: bookingId,
      serviceId: service.id,
    );
    if (!mounted || generation != widget.auth.authGeneration) return;
    final image = download.contentType.startsWith('image/')
        ? NetworkImage(download.url)
        : null;
    final route = bookingDocumentDialogRoute(
      context: context,
      download: download,
      serviceId: service.id,
      image: image,
    );
    _tripDocumentRoute = route;
    try {
      await Navigator.of(context, rootNavigator: true).push(route);
    } finally {
      if (identical(_tripDocumentRoute, route)) _tripDocumentRoute = null;
      if (image != null) await image.evict();
    }
  }

  Future<void> _openSupportInbox() async {
    final session = widget.auth.session;
    if (session == null) return;
    final api =
        widget.apiClient ?? HelmApiClient(baseUrl: ApiConfig.apiBaseUrl);
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => SupportInboxPage(
          api: api,
          accessToken: session.accessToken,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final tabs = <Widget>[
      DiscoverTab(
        apiClient: widget.apiClient,
        onBuildTrip: _requestBuildDestination,
        onCustomizePackage: _requestCustomizePackage,
      ),
      BuildTab(
        key: _buildTabKey,
        auth: widget.auth,
        apiClient: widget.apiClient,
        initialDestination: _buildDestination,
        initialInterests: _buildInterests,
        initialOriginatingAreaSlug: _buildOriginatingAreaSlug,
        initialDestinationGroupId: _buildDestinationGroupId,
        initialPackageSnapshot: _buildPackageSnapshot,
        initialOpenQuestionnaire: _openQuestionnaire,
        initialOpenMoneyTakesYou: _openMoneyTakesYou,
        onInitialPackageConsumed: () {
          // Avoid setState during the handoff push so BuildTab is not disposed.
          _buildPackageSnapshot = null;
        },
        onInitialOpenQuestionnaireConsumed: () {
          _openQuestionnaire = false;
          _buildDestination = null;
          _buildInterests = const {};
          _buildOriginatingAreaSlug = null;
          _buildDestinationGroupId = null;
        },
        onInitialDestinationConsumed: () {
          _buildDestination = null;
          _buildInterests = const {};
          _buildOriginatingAreaSlug = null;
          _buildDestinationGroupId = null;
        },
        onInitialOpenMoneyTakesYouConsumed: () {
          _openMoneyTakesYou = false;
        },
        onRequestSignIn: _requestNewJourney,
        onExitToExplore: _goToExplore,
        onOpenTrips: _goToTrips,
        onViewBookingInTrips: _goToTripsAndOpenBooking,
        allowDemoStaffConfirmation: widget.allowDemoStaffConfirmation,
      ),
      PackagesTab(
        apiClient: widget.apiClient,
        onCustomizeInBuild: _requestCustomizePackage,
      ),
      TripsTab(
        auth: widget.auth,
        apiClient: widget.apiClient,
        onOpenTrip: _openTripMode,
      ),
      ProfileTab(
        auth: widget.auth,
        apiClient: widget.apiClient ?? HelmApiClient(baseUrl: ApiConfig.apiBaseUrl),
        themeController: widget.themeController,
        hasPendingBuildHandoff: _pendingHandoff != null,
        onOpenTrips: _goToTrips,
        onOpenSupportInbox:
            widget.auth.session == null ? null : _openSupportInbox,
        onCancelBuildHandoff: _cancelBuildHandoff,
      ),
    ];

    final scaler = MediaQuery.textScalerOf(context);
    final fontSize = Theme.of(context).textTheme.titleLarge?.fontSize ?? 22;
    final themeController = widget.themeController;
    // Header A: equal leading/trailing 48dp slots keep the bilingual lockup
    // optically centered when the appearance toggle is present.
    final sideSlot = HelmTheme.minTapTarget.width;
    final balancedHeader = themeController != null;
    final titleSlot =
        HelmWordmark.titleSlotWidth(MediaQuery.sizeOf(context).width) -
            (balancedHeader ? 2 * sideSlot : 0);

    final previewLabel = BuildInfo.previewLabel;
    final previewBarHeight = previewLabel.isEmpty ? 0.0 : 22.0;

    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: false,
        centerTitle: true,
        leadingWidth: balancedHeader ? sideSlot : 0,
        leading: balancedHeader ? const SizedBox.shrink() : null,
        toolbarHeight: HelmWordmark.toolbarHeight(
              maxWidth: titleSlot,
              fontSize: fontSize,
              textScaler: scaler,
            ) +
            previewBarHeight,
        // The app bar clamps title scaling at 1.34. Restore the system
        // scaler so large text still reaches the lockup.
        title: MediaQuery(
          data: MediaQuery.of(context).copyWith(textScaler: scaler),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.center,
            mainAxisSize: MainAxisSize.min,
            children: [
              const HelmWordmark(),
              if (previewLabel.isNotEmpty)
                Text(
                  previewLabel,
                  key: const Key('helm-preview-commit'),
                  style: Theme.of(context).textTheme.labelSmall,
                  textAlign: TextAlign.center,
                ),
            ],
          ),
        ),
        actions: [
          if (balancedHeader)
            SizedBox(
              key: const Key('helm-header-trailing-slot'),
              width: sideSlot,
              height: sideSlot,
              child: Center(
                child: HelmAppearanceMenu(controller: themeController),
              ),
            ),
        ],
      ),
      body: tabs[index],
      bottomNavigationBar: HelmFloatingNavBar(
        child: NavigationBar(
          selectedIndex: index,
          animationDuration: HelmFloatingNav.animationDuration,
          height: HelmFloatingNav.heightFor(
            MediaQuery.textScalerOf(context),
          ),
          onDestinationSelected: (value) => setState(() {
            if (value != index) {
              _buildDestination = null;
              _buildPackageSnapshot = null;
              _openQuestionnaire = false;
            }
            index = value;
          }),
          destinations: const [
            NavigationDestination(
              icon: Icon(Icons.explore_outlined),
              label: 'Explore',
            ),
            NavigationDestination(
              icon: Icon(Icons.auto_awesome_outlined),
              label: 'Build',
            ),
            NavigationDestination(
              icon: Icon(Icons.card_travel_outlined),
              label: 'Packages',
            ),
            NavigationDestination(
              icon: Icon(Icons.map_outlined),
              label: 'Trips',
            ),
            NavigationDestination(
              icon: Icon(Icons.person_outline),
              label: 'Profile',
            ),
          ],
        ),
      ),
    );
  }
}
