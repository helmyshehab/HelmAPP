import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../auth/traveler_session.dart';
import '../../discover/destination_list_item.dart';
import '../../discover/place_list_item.dart';
import '../../theme/helm_colors.dart';
import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import '../../widgets/helm_editorial_row.dart';
import '../draft_title_patch.dart';
import 'bali_demo_catalog.dart';
import 'istanbul_demo_catalog.dart';
import 'overnight_stops.dart';
import 'published_catalog.dart';
import 'suggested_route.dart';
import 'trip_answers.dart';
import 'trip_demo_checkout_screen.dart';
import 'trip_demo_mode_screen.dart';
import 'trip_demo_pricing.dart';
import 'trip_flow_routes.dart';
import 'trip_planner.dart';
import 'trip_preview_chrome.dart';
import 'trip_preview_draft.dart';
import 'trip_preview_editorial.dart';
import 'trip_questionnaire_screen.dart';
import 'ubud_demo_catalog.dart';

/// Traveler-facing local trip preview (catalog places + demo price estimate).
///
/// When opened from the questionnaire, auth dismissal for both routes is owned
/// by [TripQuestionnaireScreen]. When reopened from the drafts list, this
/// screen clears itself on sign-out / account switch.
class TripPreviewScreen extends StatefulWidget {
  const TripPreviewScreen({
    super.key,
    required this.plan,
    required this.auth,
    required this.apiClient,
    this.draftId,
    this.initialFlightId,
    this.initialHotelSlug,
    this.initialIncludedActivitySlugs,
    this.initialOvernightStops = const [],
    this.routeAdjustmentNote,
    this.sparseCoverageNote,
    this.onAnswersChanged,
    this.onDraftIdChanged,
    this.onExitToExplore,
    this.onOpenTrips,
    this.onViewBookingInTrips,
    this.allowDemoStaffConfirmation = false,
  });

  final TripPreviewPlan plan;
  final TravelerAuth auth;
  final HelmApiClient apiClient;

  /// Existing private draft id when reopening or after the first successful save.
  final String? draftId;

  final String? initialFlightId;
  final String? initialHotelSlug;
  final Set<String>? initialIncludedActivitySlugs;

  /// Optional ordered overnight stops when reopening a multi-stop draft.
  final List<OvernightStop> initialOvernightStops;

  /// Explains area/fit adjustments from the rules-based route builder.
  final String? routeAdjustmentNote;

  /// Explains thin published catalog coverage for the proposed route.
  final String? sparseCoverageNote;

  final ValueChanged<TripAnswers>? onAnswersChanged;

  /// Notifies parents when a draft id is assigned or cleared after unsave.
  final ValueChanged<String?>? onDraftIdChanged;

  /// Shell: leave Build overlays and select Explore.
  final VoidCallback? onExitToExplore;

  /// Shell: leave Build overlays and select Trips.
  final VoidCallback? onOpenTrips;

  /// Shell: leave Build overlays, select Trips, open Trip Brief.
  final ValueChanged<DemoTripBooking>? onViewBookingInTrips;

  final bool allowDemoStaffConfirmation;

  @override
  State<TripPreviewScreen> createState() => _TripPreviewScreenState();
}

class _TripPreviewScreenState extends State<TripPreviewScreen> {
  late TripPreviewPlan _plan;
  late String _flightId;
  late String _hotelSlug;
  late Set<String> _includedActivitySlugs;
  late List<OvernightStop> _overnightStops;
  late String? _draftId;
  late String? _boundUserId;
  late int _boundGeneration;

  bool _saving = false;
  TripDraftQuote? _quote;
  String? _quoteConstraints;
  String? _quoteError;
  Timer? _quoteExpiration;
  bool _requestingQuote = false;
  String? _requestStatus;
  bool _cleared = false;
  Set<String>? _publishedSlugs;
  Map<String, PlaceListItem> _publishedPlacesBySlug = const {};
  /// Destination cover from one [getDestination] call (no signed-URL refresh).
  String? _destinationCoverUrl;
  String? _destinationCoverAlt;
  bool _catalogFailed = false;
  int? _activityPickerDay;
  bool _addingAnotherStay = false;
  String? _addStayAreaLabel;
  String? _addStayLodgingSlug;
  int _addStayFirstNights = 0;
  Route<void>? _checkoutRoute;
  Route<void>? _tripModeRoute;

  /// Itinerary is the default panel. Each panel keeps its own scroll offset.
  int _activeSection = 0;
  final List<ScrollController> _sectionScrolls = List<ScrollController>.generate(
    TripPreviewSectionNav.labels.length,
    (_) => ScrollController(),
  );

  /// Independently collapsible itinerary days. Day 1 starts expanded.
  /// Preserved across tab switches because it lives on this State.
  final Set<int> _expandedDays = <int>{1};
  String? _routeAdjustmentNote;
  String? _sparseCoverageNote;

  /// Stable owner-scoped create key until the first create succeeds.
  String? _createClientRequestKey;

  /// First create payload retained for idempotent replay after timeouts.
  String? _createReplayTitle;
  Map<String, dynamic>? _createReplayConstraints;

  /// True when local edits are not reflected in a successful save (or never saved).
  late bool _hasUnsavedEdits;

  @override
  void initState() {
    super.initState();
    _plan = widget.plan;
    _draftId = widget.draftId;
    final nights = widget.plan.answers.nights ?? widget.plan.days.length;
    final hotelForStops =
        widget.initialHotelSlug ?? widget.plan.staySuggestion.slug;
    _overnightStops = widget.initialOvernightStops.isNotEmpty &&
            overnightStopsAreValid(
              widget.initialOvernightStops,
              nights: nights,
              hotelSlug: hotelForStops,
            )
        ? List<OvernightStop>.unmodifiable(widget.initialOvernightStops)
        : const [];
    // Reopened drafts start clean; new / package previews need a save first.
    _hasUnsavedEdits = widget.draftId == null;
    _routeAdjustmentNote = widget.routeAdjustmentNote;
    _sparseCoverageNote = widget.sparseCoverageNote;
    _boundUserId = widget.auth.session?.userId;
    _boundGeneration = widget.auth.authGeneration;
    _restoreSelections(
      flightId: widget.initialFlightId,
      hotelSlug: widget.initialHotelSlug,
      includedActivitySlugs: widget.initialIncludedActivitySlugs,
    );
    widget.auth.sessionListenable.addListener(_onAuthChanged);
    unawaited(_loadCatalog());
    unawaited(_loadExistingRequest());
  }

  Future<void> _loadExistingRequest() async {
    final session = widget.auth.session;
    final draftId = _draftId;
    if (session == null || draftId == null) return;
    final generation = widget.auth.authGeneration;
    try {
      final items = await widget.apiClient
          .listTripRequests(accessToken: session.accessToken);
      if (!mounted || !_isAuthCurrent(generation) || _cleared) return;
      for (final item in items) {
        if (item.draftId == draftId) {
          setState(() => _requestStatus = item.status);
          return;
        }
      }
    } catch (_) {
      // Legacy request status is optional on the booking preview.
    }
  }

  Future<void> _loadCatalog() async {
    if (_catalogFailed || _publishedSlugs != null) {
      setState(() {
        _catalogFailed = false;
        _publishedSlugs = null;
        _publishedPlacesBySlug = const {};
        _destinationCoverUrl = null;
        _destinationCoverAlt = null;
      });
    }
    try {
      // Parallel: places coverage + one destination detail for the hero cover.
      // Signed catalog URLs are not refreshed client-side; expired loads use
      // HelmPreviewMediaFrame's error placeholder until catalog reloads.
      final coverageFuture = loadPublishedCatalogCoverage(
        widget.apiClient,
        primaryDestinationSlug: _plan.destinationSlug,
        companionDestinationSlugs: _plan.destinationSlug == 'ubud'
            ? baliCompanionDestinationSlugs
            : const [],
      );
      final destinationFuture = () async {
        try {
          final json =
              await widget.apiClient.getDestination(_plan.destinationSlug);
          return DestinationListItem.fromJson(Map<String, dynamic>.from(json));
        } catch (_) {
          return null;
        }
      }();
      final coverage = await coverageFuture;
      final destination = await destinationFuture;
      final coverUrl = destination?.coverImageUrl;
      final slugs = coverage.slugs;
      final bySlug = coverage.bySlug;
      if (!mounted || _cleared) return;
      setState(() {
        _publishedSlugs = slugs;
        _publishedPlacesBySlug = Map.unmodifiable(bySlug);
        _destinationCoverUrl =
            helmResolvableMediaUrl(coverUrl) ? coverUrl!.trim() : null;
        _destinationCoverAlt = destination == null
            ? null
            : (destination.availableCoverAlt ?? destination.nameEn);
        if (!slugs.contains(_hotelSlug) && _availableHotels.isNotEmpty) {
          _hotelSlug = _availableHotels.first.slug;
        }
        if (_availableHotels.isNotEmpty) {
          _plan = _publishedPlan(_plan);
          _includedActivitySlugs.retainAll(previewPlaceSlugs(_plan));
        }
      });
    } catch (_) {
      if (mounted && !_cleared) setState(() => _catalogFailed = true);
    }
  }

  bool _isPublished(String slug) => _publishedSlugs?.contains(slug) ?? false;

  PlaceListItem? _publishedPlace(String slug) => _publishedPlacesBySlug[slug];

  String? _placeCoverUrl(String slug) {
    final url = _publishedPlace(slug)?.coverImageUrl;
    return helmResolvableMediaUrl(url) ? url!.trim() : null;
  }

  String? _placeCoverAlt(String slug) {
    final place = _publishedPlace(slug);
    if (place == null) return null;
    return place.availableCoverAlt ?? place.nameEn;
  }

  List<DemoHotelOption> get _availableHotels =>
      demoHotelOptions.where((option) => _isPublished(option.slug)).toList();

  TripPreviewPlan _publishedPlan(TripPreviewPlan plan) => plan.withDays([
        for (final day in plan.days)
          TripPreviewDay(
            dayNumber: day.dayNumber,
            title: day.title,
            stops: List.unmodifiable(
              day.stops.where((stop) => _isPublished(stop.place.slug)),
            ),
            note: day.note,
          ),
      ]);

  @override
  void dispose() {
    _quoteExpiration?.cancel();
    for (final scroll in _sectionScrolls) {
      scroll.dispose();
    }
    widget.auth.sessionListenable.removeListener(_onAuthChanged);
    super.dispose();
  }

  void _selectSection(int index) {
    if (index == _activeSection) return;
    setState(() => _activeSection = index);
  }

  void _toggleDayExpanded(int dayNumber) {
    setState(() {
      if (_expandedDays.contains(dayNumber)) {
        _expandedDays.remove(dayNumber);
      } else {
        _expandedDays.add(dayNumber);
      }
    });
  }

  Future<void> _openBudgetSheet({
    required TripDemoEstimate estimate,
  }) async {
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      backgroundColor: Theme.of(context).colorScheme.surface,
      builder: (sheetContext) {
        final scheme = Theme.of(sheetContext).colorScheme;
        final maxHeight = MediaQuery.sizeOf(sheetContext).height * 0.88;
        return SafeArea(
          child: ConstrainedBox(
            constraints: BoxConstraints(maxHeight: maxHeight),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(
                HelmSpacing.screen,
                0,
                HelmSpacing.screen,
                HelmSpacing.lg,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          'Your trip budget',
                          style: TextStyle(
                            color: scheme.onSurface,
                            fontFamily: HelmFonts.fraunces,
                            fontFamilyFallback: HelmFonts.arabicFallback,
                            fontSize: HelmTypeSize.card,
                            height: 1.2,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ),
                      IconButton(
                        key: const Key('trip-preview-budget-sheet-close'),
                        tooltip: 'Close breakdown',
                        onPressed: () => Navigator.of(sheetContext).pop(),
                        icon: const Icon(Icons.close),
                      ),
                    ],
                  ),
                  Flexible(
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.only(bottom: HelmSpacing.sm),
                      child: _EstimateBreakdown(
                        estimate: estimate,
                        showEstimatedTotal: true,
                        onEditBudget: _saving
                            ? null
                            : () {
                                Navigator.of(sheetContext).pop();
                                _editAnswers(initialStep: _budgetEditStep);
                              },
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _itineraryIntro({
    required String destinationName,
    required String nightsLabel,
    required String travelersLabel,
    required String paceText,
    required String? interestsLabel,
    required VoidCallback? onEditPace,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TripPreviewHero(
          destinationName: destinationName,
          nightsLabel: nightsLabel,
          travelersLabel: travelersLabel,
          imageUrl: _destinationCoverUrl,
          imageAlt: _destinationCoverAlt,
        ),
        TripPreviewInterestPaceTags(
          paceText: paceText,
          interestsLabel: interestsLabel,
          onEditPace: onEditPace,
        ),
      ],
    );
  }

  Widget _compactJourneyIntro({
    required String destinationName,
    required String nightsLabel,
    required String travelersLabel,
    required String paceText,
    required String? interestsLabel,
    required VoidCallback? onEditPace,
  }) {
    return TripPreviewJourneySummary(
      destinationName: destinationName,
      nightsLabel: nightsLabel,
      travelersLabel: travelersLabel,
      paceText: paceText,
      interestsLabel: interestsLabel,
      onEditPace: onEditPace,
    );
  }

  Widget _sectionPanel({
    required int index,
    required List<Widget> children,
  }) {
    return SingleChildScrollView(
      controller: _sectionScrolls[index],
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: children,
      ),
    );
  }


  bool _isAuthCurrent(int generation) =>
      widget.auth.authGeneration == generation;

  void _onAuthChanged() {
    final session = widget.auth.session;
    final generationChanged = widget.auth.authGeneration != _boundGeneration;
    final identityChanged = session?.userId != _boundUserId;
    if (!identityChanged && !generationChanged) return;
    if (!mounted) return;
    _quoteExpiration?.cancel();
    setState(() {
      _cleared = true;
      _saving = false;
      _requestingQuote = false;
      _quote = null;
      _quoteError = null;
    });
    final navigator = Navigator.of(context);
    final tripMode = _tripModeRoute;
    if (tripMode != null && tripMode.isActive) navigator.removeRoute(tripMode);
    final checkout = _checkoutRoute;
    if (checkout != null && checkout.isActive) navigator.removeRoute(checkout);
    final self = ModalRoute.of(context);
    if (self != null && self.isActive) {
      navigator.removeRoute(self);
    }
  }

  Future<void> _openTripModePreview() async {
    if (_cleared || _tripModeRoute != null) return;
    final plan = _plan;
    final route = MaterialPageRoute<void>(
      builder: (_) => TripDemoModeScreen(
        destinationName: plan.destinationName,
        // Current Build day plan, including stops still being edited.
        days: plan.days,
        fromBuildPreview: true,
      ),
    );
    _tripModeRoute = route;
    try {
      await Navigator.of(context).push(route);
    } finally {
      if (identical(_tripModeRoute, route)) _tripModeRoute = null;
    }
  }

  Future<void> _openDemoCheckout() async {
    if (_cleared || _saving || _checkoutRoute != null) return;
    final quote = _currentQuote;
    if (quote == null) return;
    final plan = _plan;
    final days = demoBookingDays(plan, _includedActivitySlugs);
    final route = MaterialPageRoute<void>(
      builder: (_) => TripDemoCheckoutScreen(
        tripLabel: _tripLabel(plan),
        quote: quote,
        destinationName: plan.destinationName,
        days: days,
        createBooking: () => _createDemoBooking(quote),
        confirmDemoService: widget.allowDemoStaffConfirmation
            ? (bookingId, service) => _confirmDemoService(bookingId, service)
            : null,
        onExitToExplore: widget.onExitToExplore,
        onViewBookingInTrips: widget.onViewBookingInTrips,
      ),
    );
    _checkoutRoute = route;
    try {
      await Navigator.of(context).push(route);
    } finally {
      _checkoutRoute = null;
    }
  }

  void _markUnsaved() {
    _hasUnsavedEdits = true;
  }

  Future<void> _onBookmarkPressed() async {
    if (_draftId != null && !_hasUnsavedEdits) {
      await _unsaveDraft();
      return;
    }
    await _saveDraft();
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

  void _exitToExplore() {
    final exit = widget.onExitToExplore;
    if (exit != null) {
      exit();
      return;
    }
    Navigator.of(context).popUntil((route) => route.isFirst);
  }

  Future<void> _backToExplore() async {
    if (_cleared || _saving || _requestingQuote) return;
    if (!_hasUnsavedEdits) {
      _exitToExplore();
      return;
    }
    final leave = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        key: const Key('trip-preview-leave-dialog'),
        title: const Text('Leave without saving?'),
        content: const Text(
          'You have unsaved edits on this trip. Leave for Explore, or stay to keep editing.',
        ),
        actions: [
          TextButton(
            key: const Key('trip-preview-leave-stay'),
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('Stay'),
          ),
          TextButton(
            key: const Key('trip-preview-leave-confirm'),
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: const Text('Leave'),
          ),
        ],
      ),
    );
    if (!mounted || leave != true || _cleared) return;
    _exitToExplore();
  }

  Future<void> _continueToPayment() async {
    if (_cleared || _saving || _checkoutRoute != null) return;
    if (_currentQuote == null) {
      await _saveDraft(requestQuote: true, announceSave: false);
    }
    if (!mounted || _cleared) return;
    await _openDemoCheckout();
  }

  Future<DemoTripBooking?> _createDemoBooking(TripDraftQuote quote) async {
    final session = widget.auth.session;
    if (session == null || _cleared || !_isAuthCurrent(_boundGeneration)) {
      return null;
    }
    final generation = widget.auth.authGeneration;
    final booking = await widget.apiClient.createDemoTripBooking(
      accessToken: session.accessToken,
      draftId: quote.draftId,
      quoteId: quote.id,
    );
    if (!mounted || _cleared || !_isAuthCurrent(generation)) return null;
    if (booking != null) return booking;
    _quoteExpiration?.cancel();
    setState(() {
      _quote = null;
      _quoteError = 'This quote is no longer current. Request a new quote.';
    });
    return null;
  }

  Future<DemoTripBooking> _confirmDemoService(
    String bookingId,
    DemoBookingService service,
  ) {
    return widget.apiClient.updateDemoBookingService(
      accessToken: widget.auth.session!.accessToken,
      bookingId: bookingId,
      serviceId: service.id,
      status: 'confirmed',
      details: _demoConfirmDetails(service),
    );
  }

  Map<String, dynamic> _demoConfirmDetails(DemoBookingService service) {
    switch (service.kind) {
      case 'flights':
      case 'domestic_flights':
        return {
          'airline': 'Demo Air',
          'flightNumber': 'DA100',
          'departureAt': '2026-12-01T08:00:00.000Z',
          'arrivalAt': '2026-12-01T20:00:00.000Z',
          'bookingReference': 'DEMO-FLIGHT',
        };
      case 'stay':
        return {
          'property': 'Demo stay',
          'room': 'Garden room',
          'checkInAt': '2026-12-01T14:00:00.000Z',
          'checkOutAt': '2026-12-03T11:00:00.000Z',
          'reservationReference': 'DEMO-STAY',
        };
      case 'activity':
        return {
          'activityName': service.activitySlug ?? 'Demo activity',
          'time': '09:00',
          'meetingPoint': 'Hotel lobby',
          'provider': 'Demo provider',
        };
      case 'transfers':
        return {
          'pickup': 'Airport',
          'dropoff': 'Hotel',
          'pickupAt': '2026-12-01T21:00:00.000Z',
          'providerContact': '+62-000',
          'confirmationReference': 'DEMO-XFER',
        };
      default:
        return Map<String, dynamic>.from(service.details);
    }
  }

  void _restoreSelections({
    String? flightId,
    String? hotelSlug,
    Set<String>? includedActivitySlugs,
  }) {
    final preferredFlight = flightId ?? demoFlightOptions.first.id;
    _flightId =
        demoFlightById(preferredFlight)?.id ?? demoFlightOptions.first.id;

    final suggested = demoHotelBySlug(_plan.staySuggestion.slug);
    final preferredHotel = hotelSlug ??
        suggested?.slug ??
        demoHotelsInTier(DemoHotelTier.base).first.slug;
    _hotelSlug = demoHotelBySlug(preferredHotel)?.slug ??
        suggested?.slug ??
        demoHotelsInTier(DemoHotelTier.base).first.slug;

    if (includedActivitySlugs != null) {
      _includedActivitySlugs = {...includedActivitySlugs};
    } else {
      _includedActivitySlugs = {
        for (final day in _plan.days)
          for (final stop in day.stops)
            if (isPricedDemoActivity(stop.place)) stop.place.slug,
      };
    }
  }

  DemoFlightOption get _flight => demoFlightById(_flightId)!;

  TripDemoEstimate get _estimate {
    final answers = _plan.answers;
    final cats = answers.budgetCategories;
    // Airport-transfer example stays in the demo total when quoting Ubud;
    // covered-subtotal inclusion still depends on the local-transport category.
    final ubudTransfer =
        _supportsDemoQuote ? ubudDemoAirportTransferTotalEgp : null;
    int? lodgingOverride;
    if (_overnightStops.isNotEmpty) {
      var sum = 0;
      var complete = true;
      for (final stop in _overnightStops) {
        final rate = demoLodgingRateEgpPerNight(stop.lodgingSlug);
        if (rate == null) {
          complete = false;
          break;
        }
        sum += rate * stop.nightCount;
      }
      lodgingOverride = complete ? sum : null;
    } else {
      final rate = demoLodgingRateEgpPerNight(_hotelSlug);
      if (rate != null) {
        lodgingOverride = rate * answers.nights!;
      }
    }
    final hotel = demoHotelBySlug(_hotelSlug);
    return calculateTripDemoEstimate(
      travelerCount: answers.travelerCount!,
      nights: answers.nights!,
      budgetEgp: answers.budgetEgp!,
      flight: _flight,
      hotelTier: hotel?.tier ?? DemoHotelTier.base,
      selectedActivityRatesPerTraveler: [
        for (final slug in _includedActivitySlugs)
          demoActivityRateForSlug(slug) ?? 0,
      ],
      airportTransfersTotalEgp: ubudTransfer,
      lodgingTotalEgpOverride: lodgingOverride,
      coveredCategories: cats,
      budgetKind: answers.budgetKind,
    );
  }

  void _selectFlight(String id) {
    setState(() {
      _flightId = id;
      _markUnsaved();
    });
  }

  void _selectHotel(String slug) {
    if (!_isPublished(slug)) return;
    setState(() {
      _hotelSlug = slug;
      _markUnsaved();
    });
  }

  bool get _canAddAnotherStay {
    if (_isMultiOvernight || _saving || _cleared) return false;
    if (_plan.destinationSlug != 'ubud') return false;
    final nights = _plan.answers.nights ?? _plan.days.length;
    if (nights < 2) return false;
    final published = _publishedSlugs;
    if (published == null) return false;
    return baliSecondaryOvernightStayOptions()
        .any((option) => published.contains(option.lodgingSlug));
  }

  void _toggleAddAnotherStay() {
    if (!_canAddAnotherStay && !_addingAnotherStay) return;
    setState(() {
      if (_addingAnotherStay) {
        _addingAnotherStay = false;
        _addStayAreaLabel = null;
        _addStayLodgingSlug = null;
        _addStayFirstNights = 0;
        return;
      }
      final nights = _plan.answers.nights ?? _plan.days.length;
      final published = _publishedSlugs ?? const <String>{};
      final options = baliSecondaryOvernightStayOptions()
          .where((option) => published.contains(option.lodgingSlug))
          .toList(growable: false);
      final area = options.isEmpty ? null : options.first.areaLabel;
      final lodging = options.isEmpty ? null : options.first.lodgingSlug;
      _addingAnotherStay = true;
      _addStayAreaLabel = area;
      _addStayLodgingSlug = lodging;
      _addStayFirstNights = defaultFirstStayNightCount(nights);
    });
  }

  void _applyAnotherStay() {
    if (!_canAddAnotherStay || _saving || _cleared) return;
    final nights = _plan.answers.nights ?? _plan.days.length;
    final area = _addStayAreaLabel?.trim();
    final lodging = _addStayLodgingSlug;
    if (area == null ||
        area.isEmpty ||
        lodging == null ||
        lodging.isEmpty ||
        _addStayFirstNights < 1 ||
        _addStayFirstNights >= nights) {
      return;
    }
    final stops = splitTwoOvernightStays(
      nights: nights,
      firstLodgingSlug: _hotelSlug,
      firstAreaLabel: baliPrimaryOvernightAreaLabel,
      firstNightCount: _addStayFirstNights,
      secondLodgingSlug: lodging,
      secondAreaLabel: area,
      firstId: 'seg-ubud',
      secondId:
          'seg-$area'.toLowerCase().replaceAll(RegExp(r'[^a-z0-9]+'), '-'),
    );
    if (stops.isEmpty) return;
    setState(() {
      _overnightStops = stops;
      _plan = applyOvernightLabelsToPlan(_plan, stops);
      _addingAnotherStay = false;
      _addStayAreaLabel = null;
      _addStayLodgingSlug = null;
      _addStayFirstNights = 0;
      _markUnsaved();
    });
  }

  void _removeActivity(String slug) {
    setState(() {
      _includedActivitySlugs.remove(slug);
      _markUnsaved();
    });
  }

  void _restoreActivity(String slug) {
    setState(() {
      _includedActivitySlugs.add(slug);
      _markUnsaved();
    });
  }

  void _removeScheduledActivity(TripPreviewDay day, String slug) {
    if (_saving || _cleared) return;
    setState(() {
      _plan = _plan.withDays([
        for (final existing in _plan.days)
          if (existing == day)
            TripPreviewDay(
              dayNumber: day.dayNumber,
              title: day.title,
              stops: List.unmodifiable(
                day.stops.where((stop) => stop.place.slug != slug),
              ),
            )
          else
            existing,
      ]);
      _includedActivitySlugs.remove(slug);
      _markUnsaved();
    });
  }

  void _reorderStops(TripPreviewDay day, int fromIndex, int toIndex) {
    if (_saving || _cleared) return;
    final stops = [...day.stops];
    final stop = stops.removeAt(fromIndex);
    stops.insert(toIndex, stop);
    setState(() {
      _plan = _plan.withDays([
        for (final existing in _plan.days)
          if (existing == day)
            TripPreviewDay(
              dayNumber: day.dayNumber,
              title: day.title,
              stops: List.unmodifiable(stops),
            )
          else
            existing,
      ]);
      _markUnsaved();
    });
  }

  void _addActivity(int dayNumber, UbudDemoPlace place) {
    if (_saving ||
        _cleared ||
        !_isPublished(place.slug) ||
        previewPlaceSlugs(_plan).contains(place.slug)) {
      return;
    }
    setState(() {
      _plan = _plan.withDays([
        for (final day in _plan.days)
          if (day.dayNumber == dayNumber)
            TripPreviewDay(
              dayNumber: day.dayNumber,
              title: day.title,
              stops: List.unmodifiable([
                ...day.stops,
                TripPreviewStop(
                    place: place, roleLabel: TripPreviewStop.unscheduledRole),
              ]),
            )
          else
            day,
      ]);
      _includedActivitySlugs.add(place.slug);
      _activityPickerDay = null;
      _markUnsaved();
    });
  }

  Widget _addAnotherStayEditor(ThemeData theme, int nights) {
    final areas = baliSecondaryOvernightAreaLabels();
    final area = _addStayAreaLabel;
    final hotels = area == null
        ? const <BaliOvernightStayOption>[]
        : baliSecondaryOvernightStayOptions()
            .where((option) => option.areaLabel == area)
            .toList(growable: false);
    final secondNights = nights - _addStayFirstNights;
    final canApply = area != null &&
        _addStayLodgingSlug != null &&
        _addStayFirstNights >= 1 &&
        _addStayFirstNights < nights;

    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Choose a second Bali overnight area and hotel, then split '
            'your nights between the two stays. Day visits stay on the '
            'itinerary and do not add overnight bases.',
            style: theme.textTheme.bodySmall,
          ),
          const SizedBox(height: 12),
          Text('Second overnight area', style: theme.textTheme.labelLarge),
          const SizedBox(height: HelmSpacing.sm),
          for (final label in areas)
            Padding(
              padding: const EdgeInsets.only(bottom: HelmSpacing.sm),
              child: TripPreviewChoiceCard(
                key: Key('trip-add-stay-area-$label'),
                selected: area == label,
                title: label,
                onTap: _saving
                    ? null
                    : () {
                        String? lodging;
                        for (final option
                            in baliSecondaryOvernightStayOptions()) {
                          if (option.areaLabel == label) {
                            lodging = option.lodgingSlug;
                            break;
                          }
                        }
                        setState(() {
                          _addStayAreaLabel = label;
                          _addStayLodgingSlug = lodging;
                        });
                      },
              ),
            ),
          const SizedBox(height: HelmSpacing.sm),
          Text('Hotel for that stay', style: theme.textTheme.labelLarge),
          const SizedBox(height: HelmSpacing.sm),
          if (hotels.isEmpty)
            Text(
              'No overnight hotels are available for this area yet.',
              style: theme.textTheme.bodySmall,
            )
          else
            for (final option in hotels)
              Padding(
                padding: const EdgeInsets.only(bottom: HelmSpacing.sm),
                child: TripPreviewChoiceCard(
                  key: Key('trip-add-stay-hotel-${option.lodgingSlug}'),
                  selected: _addStayLodgingSlug == option.lodgingSlug,
                  title: option.hotelNameEn,
                  onTap: _saving
                      ? null
                      : () => setState(
                            () => _addStayLodgingSlug = option.lodgingSlug,
                          ),
                ),
              ),
          const SizedBox(height: 8),
          Text('Split nights', style: theme.textTheme.labelLarge),
          const SizedBox(height: 4),
          Text(
            key: const Key('trip-add-stay-night-summary'),
            '$baliPrimaryOvernightAreaLabel: $_addStayFirstNights '
            '${_addStayFirstNights == 1 ? 'night' : 'nights'} · '
            '${area ?? 'Second stay'}: $secondNights '
            '${secondNights == 1 ? 'night' : 'nights'}',
            style: theme.textTheme.bodyMedium,
          ),
          Row(
            children: [
              IconButton(
                key: const Key('trip-add-stay-nights-decrease'),
                tooltip: 'Fewer nights in $baliPrimaryOvernightAreaLabel',
                onPressed: _saving || _addStayFirstNights <= 1
                    ? null
                    : () => setState(() => _addStayFirstNights -= 1),
                icon: const Icon(Icons.remove_circle_outline),
              ),
              Text(
                key: const Key('trip-add-stay-first-nights'),
                '$_addStayFirstNights',
                style: theme.textTheme.titleMedium,
              ),
              IconButton(
                key: const Key('trip-add-stay-nights-increase'),
                tooltip: 'More nights in $baliPrimaryOvernightAreaLabel',
                onPressed: _saving || _addStayFirstNights >= nights - 1
                    ? null
                    : () => setState(() => _addStayFirstNights += 1),
                icon: const Icon(Icons.add_circle_outline),
              ),
            ],
          ),
          const SizedBox(height: 8),
          FilledButton(
            key: const Key('trip-add-stay-confirm'),
            onPressed: _saving || !canApply ? null : _applyAnotherStay,
            child: const Text('Apply stays'),
          ),
        ],
      ),
    );
  }

  Widget _activityPicker(TripPreviewDay day, int travelers) {
    final expanded = _activityPickerDay == day.dayNumber;
    final scheduled = expanded ? previewPlaceSlugs(_plan) : const <String>{};
    final options = expanded
        ? ubudDemoPlaces.where((place) =>
            _isPublished(place.slug) &&
            isPricedDemoActivity(place) &&
            !scheduled.contains(place.slug))
        : const <UbudDemoPlace>[];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        TripPreviewDashedAdd(
          key: Key('trip-day-add-activity-${day.dayNumber}'),
          label: expanded ? 'Close experience list' : 'Add an experience',
          expanded: expanded,
          onPressed: _saving
              ? null
              : () => setState(() {
                    _activityPickerDay = expanded ? null : day.dayNumber;
                  }),
        ),
        if (expanded && options.isEmpty)
          const Padding(
            padding: EdgeInsets.only(top: HelmSpacing.sm),
            child: Text('No additional published activities are available.'),
          ),
        for (final place in options)
          Padding(
            padding: const EdgeInsets.only(top: HelmSpacing.sm),
            child: ListTile(
              key: Key('trip-catalog-activity-${place.slug}'),
              contentPadding: EdgeInsets.zero,
              leading: SizedBox(
                key: Key('trip-catalog-activity-cover-${place.slug}'),
                width: 56,
                height: 56,
                child: HelmPreviewMediaFrame(
                  imageUrl: _placeCoverUrl(place.slug),
                  semanticLabel: _placeCoverAlt(place.slug) ?? place.nameEn,
                  placeholderIcon: Icons.hiking,
                  borderRadius:
                      const BorderRadius.all(Radius.circular(HelmRadius.sm)),
                ),
              ),
              title: Text(place.nameEn),
              subtitle: Text('${place.shortDescriptionEn}\n'
                  'Demo ${formatDemoEgp(demoActivityRateForSlug(place.slug)! * travelers)} for group'),
              trailing: const Icon(Icons.add),
              enabled: !_saving,
              onTap: () => _addActivity(day.dayNumber, place),
            ),
          ),
      ],
    );
  }

  static const _paceEditStep = 4;
  static const _budgetEditStep = 3;
  static const _reservationsEditStep = 5;

  Future<void> _editAnswers({int initialStep = 0}) async {
    if (_cleared || _saving) return;

    final updated = await Navigator.of(context).push<TripAnswers>(
      MaterialPageRoute<TripAnswers>(
        settings: const RouteSettings(name: tripQuestionnaireRouteName),
        builder: (_) => TripQuestionnaireScreen(
          auth: widget.auth,
          apiClient: widget.apiClient,
          initialAnswers: _plan.answers,
          onAnswersChanged: (_) {},
          returnAnswersOnSubmit: true,
          initialStep: initialStep,
        ),
      ),
    );
    if (!mounted || updated == null || _cleared) return;

    final previous = _plan.answers;
    final keepItinerary = previous.nights == updated.nights &&
        previous.resolvedLifestyle == updated.resolvedLifestyle &&
        previous.destination == updated.destination &&
        previous.pace == updated.pace &&
        setEquals(previous.resolvedInterests, updated.resolvedInterests) &&
        previous.arrivalTimeMinutes == updated.arrivalTimeMinutes &&
        previous.departureTimeMinutes == updated.departureTimeMinutes &&
        previous.childCount == updated.childCount &&
        listEquals(previous.childAges, updated.childAges) &&
        setEquals(previous.mustSeePlaces, updated.mustSeePlaces) &&
        listEquals(previous.reservationItems, updated.reservationItems) &&
        previous.fixedReservations == updated.fixedReservations;
    // Budget amount/kind refresh estimate + feasibility without forcing a
    // day rebuild when the trip shape is unchanged.
    final nextPlan = _publishedPlan(planDemoTrip(updated));
    final destinationChanged = previous.destination != updated.destination;
    final nightsChanged = previous.nights != updated.nights;
    String? overnightAdjustment;
    setState(() {
      if (destinationChanged) {
        _overnightStops = const [];
        _addingAnotherStay = false;
        _addStayAreaLabel = null;
        _addStayLodgingSlug = null;
        _addStayFirstNights = 0;
      } else if (nightsChanged && _overnightStops.length > 1) {
        final rebalanced = rebalanceSuggestedRoute(
          answers: updated,
          publishedSlugs: _publishedSlugs ?? const {},
          previousStops: _overnightStops,
        );
        _overnightStops = rebalanced.overnightStops.length > 1
            ? rebalanced.overnightStops
            : const [];
        overnightAdjustment = rebalanced.adjustmentNote;
        _addingAnotherStay = false;
        _addStayAreaLabel = null;
        _addStayLodgingSlug = null;
        _addStayFirstNights = 0;
      }
      if (keepItinerary && nextPlan.isFeasible && _plan.days.isNotEmpty) {
        _plan = nextPlan.withDays(_plan.days);
      } else {
        final previousStops = previewPlaceSlugs(_plan);
        _includedActivitySlugs = {
          for (final day in nextPlan.days)
            for (final stop in day.stops)
              if (isPricedDemoActivity(stop.place) &&
                  (!previousStops.contains(stop.place.slug) ||
                      _includedActivitySlugs.contains(stop.place.slug)))
                stop.place.slug,
        };
        _plan = nextPlan;
        _activityPickerDay = null;
      }
      if (_overnightStops.isNotEmpty) {
        _plan = applyOvernightLabelsToPlan(_plan, _overnightStops);
      }
      _markUnsaved();
    });
    final adjustment = overnightAdjustment;
    if (adjustment != null && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(adjustment)),
      );
    }
    widget.onAnswersChanged?.call(updated);
  }

  bool get _isMultiOvernight => isMultiOvernightTrip(_overnightStops);

  bool get _hasOvernightStaySummary => _overnightStops.isNotEmpty;

  bool get _supportsDemoQuote {
    if (_plan.destinationSlug == 'istanbul' ||
        _plan.answers.destination == TripDestinationChoice.istanbul) {
      return false;
    }
    return TripPreviewDraftSnapshot.fromPlan(
      plan: _plan,
      flightId: _flightId,
      hotelSlug: _hotelSlug,
      includedActivitySlugs: _includedActivitySlugs,
      overnightStops: _overnightStops,
    ).supportsDemoQuote;
  }

  Map<String, dynamic> _snapshotConstraints() =>
      TripPreviewDraftSnapshot.fromPlan(
        plan: _plan,
        flightId: _flightId,
        hotelSlug: _hotelSlug,
        includedActivitySlugs: _includedActivitySlugs,
        overnightStops: _overnightStops,
      ).toConstraints();

  TripDraftQuote? get _currentQuote {
    if (!_supportsDemoQuote) return null;
    final quote = _quote;
    if (quote == null ||
        !DateTime.parse(quote.expiresAt).isAfter(DateTime.now())) {
      return null;
    }
    return _quoteConstraints == jsonEncode(_snapshotConstraints())
        ? quote
        : null;
  }

  Future<void> _saveDraft({
    bool requestQuote = false,
    bool announceSave = true,
  }) async {
    if (!canStartMutation(_saving) || _cleared) return;
    final session = widget.auth.session;
    if (session == null || session.userId != _boundUserId) return;
    final generation = widget.auth.authGeneration;
    final shouldRequestQuote = requestQuote && _supportsDemoQuote;

    _quoteExpiration?.cancel();
    setState(() {
      _saving = true;
      _requestingQuote = shouldRequestQuote;
      _quote = null;
      _quoteError = null;
    });

    final constraints = _snapshotConstraints();
    final title = tripPreviewDraftTitle(_plan.answers);

    try {
      await widget.apiClient.bootstrapCustomerProfile(
        accessToken: session.accessToken,
      );
      if (!mounted || !_isAuthCurrent(generation) || _cleared) return;

      TripDraft saved;
      final existingId = _draftId;
      if (existingId == null) {
        // Idempotent first create: keep one client key + first payload for
        // replay when the server commits but the response never arrives.
        _createClientRequestKey ??= _newClientRequestKey();
        _createReplayTitle ??= title;
        _createReplayConstraints ??= Map<String, dynamic>.from(constraints);

        saved = await widget.apiClient.createTripDraft(
          accessToken: session.accessToken,
          title: _createReplayTitle,
          constraints: _createReplayConstraints,
          clientRequestKey: _createClientRequestKey,
        );
        if (!mounted || !_isAuthCurrent(generation) || _cleared) return;

        // Traveler may have edited after a timed-out first attempt — patch.
        final newerThanReplay = title != _createReplayTitle ||
            !_sameJsonMaps(constraints, _createReplayConstraints!);
        if (newerThanReplay) {
          saved = await widget.apiClient.updateTripDraft(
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
        saved = await widget.apiClient.updateTripDraft(
          accessToken: session.accessToken,
          id: existingId,
          title: title,
          constraints: constraints,
        );
      }

      if (!mounted || !_isAuthCurrent(generation) || _cleared) return;
      setState(() {
        _draftId = saved.id;
        _hasUnsavedEdits = false;
      });
      widget.onDraftIdChanged?.call(saved.id);
      // Bookmark taps announce; checkout/quote path stays quiet so the snackbar
      // does not cover Review & continue / payment controls.
      if (announceSave) {
        _showBookmarkSnackBar(
          'Trip saved. Reopen it anytime from Your journeys.',
          key: const Key('trip-preview-save-success'),
        );
      }
      if (shouldRequestQuote) {
        await _requestQuote(saved.id, constraints, generation);
      }
    } catch (e) {
      if (!mounted || !_isAuthCurrent(generation) || _cleared) return;
      // Keep traveler edits; do not assign a draft id after a failed create.
      // Replay key + first payload stay set so a retry can recover safely.
      _showBookmarkSnackBar(
        'Could not save this trip. Try again.',
        key: const Key('trip-preview-save-error'),
        error: true,
      );
    } finally {
      if (mounted && _isAuthCurrent(generation) && !_cleared) {
        setState(() {
          _saving = false;
          _requestingQuote = false;
        });
      }
    }
  }

  Future<void> _unsaveDraft() async {
    if (!canStartMutation(_saving) || _cleared) return;
    final session = widget.auth.session;
    final draftId = _draftId;
    if (session == null ||
        session.userId != _boundUserId ||
        draftId == null ||
        _hasUnsavedEdits) {
      return;
    }
    final generation = widget.auth.authGeneration;

    setState(() => _saving = true);

    try {
      await widget.apiClient.deleteTripDraft(
        accessToken: session.accessToken,
        id: draftId,
      );
      if (!mounted || !_isAuthCurrent(generation) || _cleared) return;

      // Clear identity + quote only after confirmed DELETE success.
      _quoteExpiration?.cancel();
      setState(() {
        _draftId = null;
        _hasUnsavedEdits = true;
        _quote = null;
        _quoteConstraints = null;
        _quoteError = null;
        _requestStatus = null;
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
      if (!mounted || !_isAuthCurrent(generation) || _cleared) return;
      // Keep draft id, quote, and itinerary on failure (incl. paid 409).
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
      if (mounted && _isAuthCurrent(generation) && !_cleared) {
        setState(() => _saving = false);
      }
    }
  }

  Future<void> _requestQuote(
    String draftId,
    Map<String, dynamic> constraints,
    int generation,
  ) async {
    final session = widget.auth.session;
    if (session == null || !_isAuthCurrent(generation)) return;
    try {
      final quote = await widget.apiClient.createTripDraftQuote(
        accessToken: session.accessToken,
        id: draftId,
        expectedConstraints: constraints,
      );
      if (!mounted || !_isAuthCurrent(generation) || _cleared) return;
      if (quote.draftId != draftId) {
        throw StateError('Quote does not match the saved draft');
      }
      if (!_sameJsonMaps(constraints, _snapshotConstraints())) {
        setState(() => _quoteError = 'Your trip changed. Request a new quote.');
        return;
      }
      final remaining =
          DateTime.parse(quote.expiresAt).difference(DateTime.now());
      if (remaining <= Duration.zero) {
        setState(() => _quoteError = 'The quote expired. Request a new quote.');
        return;
      }
      setState(() {
        _quote = quote;
        _quoteConstraints = jsonEncode(constraints);
      });
      _quoteExpiration = Timer(remaining, () {
        if (!mounted || _cleared) return;
        setState(() {
          _quote = null;
          _quoteError = 'The quote expired. Request a new quote.';
        });
      });
    } catch (_) {
      if (!mounted || !_isAuthCurrent(generation) || _cleared) return;
      setState(() => _quoteError =
          'Could not get a quote. Your draft is saved. Try again.');
    }
  }

  static bool _sameJsonMaps(
    Map<String, dynamic> a,
    Map<String, dynamic> b,
  ) =>
      jsonEncode(a) == jsonEncode(b);

  static String _newClientRequestKey() {
    final random = Random.secure();
    final suffix =
        List.generate(8, (_) => random.nextInt(16).toRadixString(16)).join();
    return 'ubud-preview-${DateTime.now().toUtc().microsecondsSinceEpoch}-$suffix';
  }

  @override
  Widget build(BuildContext context) {
    if (_cleared) {
      return const Scaffold(
        body: Center(
          child: Text(
            'Signed out',
            key: Key('trip-preview-cleared'),
            textAlign: TextAlign.center,
          ),
        ),
      );
    }

    if (!_plan.isFeasible) {
      final theme = Theme.of(context);
      return Scaffold(
        appBar: AppBar(title: const Text('Trip preview')),
        body: SingleChildScrollView(
          key: const Key('trip-preview'),
          padding: const EdgeInsets.fromLTRB(24, 16, 24, 32),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                _plan.destinationName,
                key: const Key('trip-preview-destination'),
                style: theme.textTheme.headlineMedium,
              ),
              const SizedBox(height: 16),
              Text(
                'No feasible trip',
                key: const Key('trip-preview-conflict-title'),
                style: theme.textTheme.titleMedium,
              ),
              const SizedBox(height: 8),
              Text(
                _plan.planningConflict!,
                key: const Key('trip-preview-conflict'),
                style: theme.textTheme.bodyMedium,
              ),
              if (_plan.uncertainties.isNotEmpty) ...[
                const SizedBox(height: 20),
                Text('Planning notes', style: theme.textTheme.titleSmall),
                const SizedBox(height: 8),
                ..._plan.uncertainties.map(
                  (line) => Padding(
                    padding: const EdgeInsets.only(bottom: 6),
                    child: Text(
                      '• $line',
                      key: Key('trip-preview-uncertainty-$line'),
                      style: theme.textTheme.bodyMedium,
                    ),
                  ),
                ),
              ],
              const SizedBox(height: 24),
              FilledButton(
                key: const Key('trip-preview-edit'),
                onPressed: _editAnswers,
                child: const Text('Revise answers'),
              ),
            ],
          ),
        ),
      );
    }

    if (_publishedSlugs == null || _availableHotels.isEmpty) {
      final message = _catalogFailed
          ? 'Could not load published places.'
          : _publishedSlugs == null
              ? 'Loading published places…'
              : 'No published lodging is available for this demo trip.';
      return Scaffold(
        appBar: AppBar(title: const Text('Trip preview')),
        body: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(message),
              if (_catalogFailed || _publishedSlugs != null)
                TextButton(onPressed: _loadCatalog, child: const Text('Retry')),
            ],
          ),
        ),
      );
    }

    final theme = Theme.of(context);
    final estimate = _estimate;
    final travelers = _plan.answers.travelerCount!;
    final nights = _plan.answers.nights!;
    final interestSummary =
        _plan.answers.resolvedInterests.map(interestLabel).join(', ');
    final fitReasons = tripFitReasons(_plan);

    final nightsLabel = '$nights ${nights == 1 ? 'night' : 'nights'}';
    final travelersLabel =
        '$travelers ${travelers == 1 ? 'traveler' : 'travelers'}';
    final scheme = theme.colorScheme;
    String? checkoutRestriction;
    Key? checkoutRestrictionKey;
    // Sticky CTA uses [_supportsDemoQuote] (priced ≤2 overnight stays).
    // Restriction copy only when checkout is blocked.
    if (!_supportsDemoQuote) {
      if (_isMultiOvernight) {
        checkoutRestriction =
            'Split-stay checkout is unavailable until each overnight stay '
            'has a demo rate. Choose priced lodging for both stays to '
            'continue to payment.';
        checkoutRestrictionKey =
            const Key('trip-preview-multistop-checkout-unavailable');
      } else if (_hasOvernightStaySummary) {
        checkoutRestriction =
            'Demo checkout is available for single-stay Ubud trips with '
            'published Ubud lodging. This overnight plan is not on that '
            'quote path yet.';
        checkoutRestrictionKey =
            const Key('trip-preview-non-ubud-checkout-unavailable');
      }
    }

    final editPace = _saving
        ? null
        : () => _editAnswers(initialStep: _paceEditStep);
    final interestsLabel =
        interestSummary.isEmpty ? null : interestSummary;
    final paceText = paceLabel(_plan.answers.pace);

    return Scaffold(
      // Keep the sticky checkout chrome in bottomNavigationBar so floating
      // bookmark snackbars clear it for visibility and action hit-testing.
      bottomNavigationBar: TripPreviewStickyFooter(
        showCheckout: checkoutRestriction == null && _supportsDemoQuote,
        continuing: _requestingQuote,
        onContinue: _saving ? null : _continueToPayment,
        restriction: checkoutRestriction,
        restrictionKey: checkoutRestrictionKey,
        quoteError: _quoteError,
      ),
      body: Column(
        children: [
          TripPreviewHeader(
            onBack: () => Navigator.maybePop(context),
            onBookmark: () => _onBookmarkPressed(),
            saving: _saving,
            saved: _draftId != null,
            dirty: _draftId != null && _hasUnsavedEdits,
          ),
          TripPreviewBudgetSummary(
            totalEgpLabel: formatGroupedDemoEgp(estimate.totalEgp),
            differenceLabel: budgetDifferenceLabel(estimate),
            overBudget: estimate.knownCostsExceedBudget,
            onOpenBreakdown: () => _openBudgetSheet(estimate: estimate),
          ),
          TripPreviewSectionNav(
            activeIndex: _activeSection,
            onSelected: _selectSection,
          ),
          Expanded(
            child: IndexedStack(
              key: const Key('trip-preview'),
              index: _activeSection,
              sizing: StackFit.expand,
              children: [
                _sectionPanel(
                  index: 0,
                  children: [
                    _itineraryIntro(
                      destinationName: _plan.destinationName,
                      nightsLabel: nightsLabel,
                      travelersLabel: travelersLabel,
                      paceText: paceText,
                      interestsLabel: interestsLabel,
                      onEditPace: editPace,
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(
                        HelmSpacing.screen,
                        HelmSpacing.md,
                        HelmSpacing.screen,
                        HelmSpacing.sm,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          if (_routeAdjustmentNote != null ||
                              _sparseCoverageNote != null) ...[
                            if (_routeAdjustmentNote case final adjustment?)
                              Text(
                                adjustment,
                                key: const Key('trip-preview-route-adjustment'),
                                style: theme.textTheme.bodyMedium,
                              ),
                            if (_sparseCoverageNote case final sparse?) ...[
                              if (_routeAdjustmentNote != null)
                                const SizedBox(height: HelmSpacing.sm),
                              Text(
                                sparse,
                                key: const Key('trip-preview-sparse-coverage'),
                                style: theme.textTheme.bodyMedium,
                              ),
                            ],
                            Align(
                              alignment: Alignment.centerLeft,
                              child: TextButton(
                                key: const Key('trip-preview-adjust-route'),
                                onPressed: _saving
                                    ? null
                                    : () => _editAnswers(initialStep: 0),
                                child: const Text('Adjust areas'),
                              ),
                            ),
                            const SizedBox(height: HelmSpacing.lg),
                          ],
                          if (fitReasons.isNotEmpty) ...[
                            ExpansionTile(
                              key: const Key('trip-preview-fit-title'),
                              initiallyExpanded: true,
                              tilePadding: EdgeInsets.zero,
                              childrenPadding: EdgeInsets.zero,
                              title: Text(
                                'Why this fits your trip',
                                style: TextStyle(
                                  color: scheme.onSurfaceVariant,
                                  fontFamily: HelmFonts.outfit,
                                  fontFamilyFallback: HelmFonts.arabicFallback,
                                  fontSize: HelmTypeSize.meta,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              children: [
                                Align(
                                  alignment: AlignmentDirectional.centerStart,
                                  child: Text(
                                    fitReasons.join(' · '),
                                    key: const Key(
                                      'trip-preview-fit-reason-0',
                                    ),
                                    style: theme.textTheme.bodySmall,
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: HelmSpacing.lg),
                          ],
                          TripPreviewSectionHeading(
                            'Your days in ${_plan.destinationName}',
                            subtitle: interestsLabel == null
                                ? 'At your own pace.'
                                : 'A little ${interestsLabel.toLowerCase()}, at your own pace.',
                          ),
                          const SizedBox(height: HelmSpacing.md),
                          ..._plan.days.map(
                            (day) => _DayCard(
                              day: day,
                              destinationName: _plan.destinationName,
                              destinationSlug: _plan.destinationSlug,
                              interests: _plan.answers.resolvedInterests,
                              dateLabel: tripPreviewExactDayDateLabel(
                                context,
                                _plan.answers,
                                day.dayNumber,
                              ),
                              expanded: _expandedDays.contains(day.dayNumber),
                              onToggleExpanded: () =>
                                  _toggleDayExpanded(day.dayNumber),
                              activityPicker:
                                  _activityPicker(day, travelers),
                              includedActivitySlugs: _includedActivitySlugs,
                              travelers: travelers,
                              coverUrlForSlug: _placeCoverUrl,
                              coverAltForSlug: _placeCoverAlt,
                              onRemove: _removeActivity,
                              onRestore: _restoreActivity,
                              onRemoveScheduled: _saving
                                  ? null
                                  : (slug) =>
                                      _removeScheduledActivity(day, slug),
                              onReorder: _saving
                                  ? null
                                  : (from, to) =>
                                      _reorderStops(day, from, to),
                              moveTargets: [
                                for (final target in _plan.days)
                                  if (target.dayNumber != day.dayNumber)
                                    target,
                              ],
                              onMove: (stop, targetDay) {
                                if (_saving || _cleared) return;
                                setState(() {
                                  _plan = movePreviewStop(
                                    _plan,
                                    stop: stop,
                                    fromDay: day.dayNumber,
                                    toDay: targetDay,
                                  );
                                  _expandedDays.add(targetDay);
                                  _markUnsaved();
                                });
                              },
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                _sectionPanel(
                  index: 1,
                  children: [
                    _compactJourneyIntro(
                      destinationName: _plan.destinationName,
                      nightsLabel: nightsLabel,
                      travelersLabel: travelersLabel,
                      paceText: paceText,
                      interestsLabel: interestsLabel,
                      onEditPace: editPace,
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(
                        HelmSpacing.screen,
                        HelmSpacing.sm,
                        HelmSpacing.screen,
                        HelmSpacing.sm,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const TripPreviewSectionHeading('Getting there'),
                          const SizedBox(height: HelmSpacing.xs),
                          Text(
                            'Demo rates in EGP per traveler. Not live fares.',
                            style: theme.textTheme.bodySmall,
                          ),
                          const SizedBox(height: HelmSpacing.md),
                          ...demoFlightOptions.map((option) {
                            final selected = option.id == _flightId;
                            final groupFare =
                                option.rateEgpPerTraveler * travelers;
                            return Padding(
                              padding: const EdgeInsets.only(
                                bottom: HelmSpacing.md,
                              ),
                              child: TripPreviewFlightCard(
                                key: Key('trip-flight-${option.id}'),
                                selected: selected,
                                onTap: () => _selectFlight(option.id),
                                title: tripPreviewFlightTitle(
                                  option.id,
                                  option.label,
                                ),
                                priceLabel:
                                    formatGroupedDemoEgp(groupFare),
                                basisLabel:
                                    '${formatGroupedDemoEgp(option.rateEgpPerTraveler)} per traveler',
                                statusLabel: _priceChange(
                                  groupFare - estimate.flightTotalEgp,
                                  selected: selected,
                                ),
                              ),
                            );
                          }),
                        ],
                      ),
                    ),
                  ],
                ),
                _sectionPanel(
                  index: 2,
                  children: [
                    _compactJourneyIntro(
                      destinationName: _plan.destinationName,
                      nightsLabel: nightsLabel,
                      travelersLabel: travelersLabel,
                      paceText: paceText,
                      interestsLabel: interestsLabel,
                      onEditPace: editPace,
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(
                        HelmSpacing.screen,
                        HelmSpacing.sm,
                        HelmSpacing.screen,
                        HelmSpacing.sm,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const TripPreviewSectionHeading(
                            'Somewhere to unwind',
                          ),
                          const SizedBox(height: HelmSpacing.sm),
                          if (_hasOvernightStaySummary) ...[
                            Text(
                              _isMultiOvernight
                                  ? 'Overnight bases for this trip (day visits do not add stays):'
                                  : 'Where you stay (day visits do not add stays):',
                              style: theme.textTheme.bodySmall,
                            ),
                            const SizedBox(height: HelmSpacing.sm),
                            for (final stop in _overnightStops)
                              Padding(
                                padding: const EdgeInsets.only(
                                  bottom: HelmSpacing.md,
                                ),
                                child: Column(
                                  crossAxisAlignment:
                                      CrossAxisAlignment.stretch,
                                  children: [
                                    LayoutBuilder(
                                      builder: (context, constraints) {
                                        return HelmPreviewMediaFrame(
                                          key: Key(
                                            'trip-overnight-cover-${stop.lodgingSlug}',
                                          ),
                                          imageUrl:
                                              _placeCoverUrl(stop.lodgingSlug),
                                          semanticLabel: _placeCoverAlt(
                                                stop.lodgingSlug,
                                              ) ??
                                              demoPlaceBySlug(stop.lodgingSlug)
                                                  ?.nameEn ??
                                              stop.lodgingSlug,
                                          placeholderIcon:
                                              Icons.hotel_outlined,
                                          height: HelmPreviewMediaFrame
                                              .experienceHeightForWidth(
                                            constraints.maxWidth,
                                          ),
                                        );
                                      },
                                    ),
                                    const SizedBox(height: HelmSpacing.sm),
                                    Text(
                                      '${stop.areaLabel ?? stop.lodgingSlug}: '
                                      '${stop.nightCount} night${stop.nightCount == 1 ? '' : 's'} '
                                      '(nights ${stop.fromNight}–${stop.toNight}) · '
                                      '${demoPlaceBySlug(stop.lodgingSlug)?.nameEn ?? stop.lodgingSlug}',
                                      key: Key(
                                        'trip-overnight-stop-${stop.id}',
                                      ),
                                      style: theme.textTheme.bodyMedium,
                                    ),
                                  ],
                                ),
                              ),
                            if (_isMultiOvernight)
                              Text(
                                'Move day: day ${_overnightStops[1].fromNight} to '
                                '${_overnightStops[1].areaLabel ?? _overnightStops[1].lodgingSlug}.',
                                key: const Key('trip-preview-move-day'),
                                style: theme.textTheme.bodySmall,
                              ),
                          ] else ...[
                            Text(
                              'Demo lodging rates cover the group for the full stay.',
                              style: theme.textTheme.bodySmall,
                            ),
                            const SizedBox(height: HelmSpacing.md),
                            for (final option in _availableHotels)
                              Padding(
                                padding: const EdgeInsets.only(
                                  bottom: HelmSpacing.md,
                                ),
                                child: _HotelTile(
                                  option: option,
                                  selectedSlug: _hotelSlug,
                                  suggestedSlug: _plan.staySuggestion.slug,
                                  nights: nights,
                                  selectedStayTotal: estimate.lodgingTotalEgp,
                                  imageUrl: _placeCoverUrl(option.slug),
                                  imageAlt: _placeCoverAlt(option.slug),
                                  onSelect: _selectHotel,
                                ),
                              ),
                            if (_canAddAnotherStay || _addingAnotherStay) ...[
                              const SizedBox(height: HelmSpacing.sm),
                              OutlinedButton.icon(
                                key: const Key('trip-add-another-stay'),
                                onPressed:
                                    _saving ? null : _toggleAddAnotherStay,
                                icon: Icon(
                                  _addingAnotherStay
                                      ? Icons.close
                                      : Icons.add,
                                ),
                                label: Text(
                                  _addingAnotherStay
                                      ? 'Close add stay'
                                      : 'Add another stay',
                                ),
                              ),
                              if (_addingAnotherStay)
                                _addAnotherStayEditor(theme, nights),
                            ],
                          ],
                        ],
                      ),
                    ),
                  ],
                ),
                _sectionPanel(
                  index: 3,
                  children: [
                    _compactJourneyIntro(
                      destinationName: _plan.destinationName,
                      nightsLabel: nightsLabel,
                      travelersLabel: travelersLabel,
                      paceText: paceText,
                      interestsLabel: interestsLabel,
                      onEditPace: editPace,
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(
                        HelmSpacing.screen,
                        HelmSpacing.sm,
                        HelmSpacing.screen,
                        HelmSpacing.xl,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const TripPreviewSectionHeading(
                            'The finer details',
                          ),
                          const SizedBox(height: HelmSpacing.md),
                          if (_plan.surpriseResolvedToUbud) ...[
                            Text(
                              'Surprise me resolved to Ubud for this demo preview.',
                              key: const Key('trip-preview-surprise'),
                              style: theme.textTheme.bodyMedium,
                            ),
                            const SizedBox(height: HelmSpacing.md),
                          ],
                          Material(
                            color: scheme.surface,
                            shape: RoundedRectangleBorder(
                              borderRadius: const BorderRadius.all(
                                Radius.circular(HelmRadius.lg),
                              ),
                              side: BorderSide(color: scheme.outlineVariant),
                            ),
                            child: Padding(
                              padding: const EdgeInsets.fromLTRB(
                                HelmSpacing.lg,
                                HelmSpacing.md,
                                HelmSpacing.sm,
                                HelmSpacing.md,
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  Row(
                                    children: [
                                      Expanded(
                                        child: Text(
                                          'Your travel preferences',
                                          style: TextStyle(
                                            color: scheme.onSurface,
                                            fontFamily: HelmFonts.fraunces,
                                            fontFamilyFallback:
                                                HelmFonts.arabicFallback,
                                            fontSize: HelmTypeSize.card,
                                            height: 1.2,
                                            fontWeight: FontWeight.w500,
                                          ),
                                        ),
                                      ),
                                      IconButton(
                                        key: const Key(
                                          'trip-preview-edit-reservations',
                                        ),
                                        tooltip: 'Edit reservations',
                                        onPressed: _saving
                                            ? null
                                            : () => _editAnswers(
                                                  initialStep:
                                                      _reservationsEditStep,
                                                ),
                                        icon: const Icon(
                                          Icons.edit_outlined,
                                          size: 20,
                                        ),
                                      ),
                                    ],
                                  ),
                                  ..._plan.requestedPreferences
                                      .toList()
                                      .asMap()
                                      .entries
                                      .map((entry) {
                                    final parts = tripPreviewPreferenceParts(
                                      entry.value,
                                    );
                                    return TripPreviewPreferenceRow(
                                      icon: parts.icon,
                                      label: parts.label,
                                      value: parts.value,
                                      showDivider: entry.key <
                                          _plan.requestedPreferences.length -
                                              1,
                                    );
                                  }),
                                ],
                              ),
                            ),
                          ),
                          if (_plan.uncertainties.isNotEmpty) ...[
                            const SizedBox(height: HelmSpacing.md),
                            ExpansionTile(
                              key: const Key(
                                'trip-preview-uncertainty-title',
                              ),
                              initiallyExpanded: true,
                              tilePadding: EdgeInsets.zero,
                              childrenPadding: EdgeInsets.zero,
                              title: Text(
                                'Demo limitations & unconfirmed preferences',
                                style: theme.textTheme.titleSmall,
                              ),
                              children: [
                                for (final line in _plan.uncertainties)
                                  Align(
                                    alignment: AlignmentDirectional.centerStart,
                                    child: Padding(
                                      padding: const EdgeInsets.only(
                                        bottom: HelmSpacing.xs,
                                      ),
                                      child: Text(
                                        '• $line',
                                        style: theme.textTheme.bodyMedium,
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                          ],
                          const SizedBox(height: HelmSpacing.md),
                          Text(
                            'Place details below come from the ${_plan.destinationName} catalog. '
                            'Demo prices are separate from catalog facts and are not '
                            'confirmed rates or amenity inventory.',
                            style: theme.textTheme.bodySmall,
                          ),
                          const SizedBox(height: HelmSpacing.lg),
                          _TripCoverage(
                            includesDomesticFlights:
                                _flight.includesDomesticFlights,
                            activities: {
                              for (final day in _plan.days)
                                for (final stop in day.stops)
                                  if (_includedActivitySlugs
                                      .contains(stop.place.slug))
                                    stop.place.nameEn,
                            },
                          ),
                          if (_requestStatus case final requestStatus?) ...[
                            const SizedBox(height: HelmSpacing.sm),
                            Text(
                              'Trip request status: ${_requestStatusLabel(requestStatus)}',
                              key: const Key('trip-preview-request-status'),
                            ),
                          ],
                          const SizedBox(height: HelmSpacing.lg),
                          _DetailsExitButton(
                            key: const Key('trip-preview-edit'),
                            icon: Icons.edit_outlined,
                            label: 'Edit answers',
                            filled: false,
                            onPressed: _saving ? null : _editAnswers,
                          ),
                          const SizedBox(height: HelmSpacing.sm),
                          _DetailsExitButton(
                            key: const Key('trip-preview-back-to-explore'),
                            icon: Icons.explore_outlined,
                            label: 'Back to Explore',
                            filled: false,
                            quiet: true,
                            onPressed: _saving || _requestingQuote
                                ? null
                                : _backToExplore,
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                _sectionPanel(
                  index: 4,
                  children: [
                    TripPreviewTripModePanel(
                      onPreview: _cleared || _saving
                          ? null
                          : _openTripModePreview,
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

String _requestStatusLabel(String status) {
  switch (status) {
    case 'submitted':
      return 'Submitted';
    case 'under_review':
      return 'Under review';
    case 'declined':
      return 'Declined';
    default:
      return status;
  }
}

String _tripLabel(TripPreviewPlan plan) {
  final travelers = plan.answers.travelerCount!;
  final nights = plan.answers.nights!;
  return '${plan.destinationName} · $travelers ${travelers == 1 ? 'traveler' : 'travelers'}'
      ' · $nights ${nights == 1 ? 'night' : 'nights'}';
}

/// Share of the meter that is within the target, and the share that is over it.
///
/// The scale is the larger of the target and the known covered subtotal, so
/// an overrun keeps an accurate proportion. A missing subtotal or a non-positive
/// target has no fill.
({double within, double over}) budgetMeterFractions({
  required int target,
  required int? covered,
}) {
  if (covered == null || target <= 0) return (within: 0, over: 0);
  final scale = max(target, covered);
  if (scale <= 0) return (within: 0, over: 0);
  final withinAmount = min(covered, target);
  final overAmount = covered > target ? covered - target : 0;
  return (within: withinAmount / scale, over: overAmount / scale);
}

/// Short comparison for the budget overview. Incomplete known costs do not
/// claim a confirmed under-target result.
String budgetDifferenceLabel(TripDemoEstimate estimate) {
  final noun = estimate.budgetKind == TripBudgetKind.firmCap
      ? 'the firm cap'
      : 'target';
  final gap = estimate.amountOverBudgetEgp.abs();
  if (estimate.knownCostsExceedBudget) {
    return '${formatGroupedDemoEgp(gap)} above $noun';
  }
  if (estimate.canConfirmAgainstBudget && estimate.isOnBudget) {
    return estimate.budgetKind == TripBudgetKind.firmCap
        ? 'Matches the firm cap'
        : 'On target';
  }
  if (estimate.canConfirmAgainstBudget && estimate.isUnderBudget) {
    return '${formatGroupedDemoEgp(gap)} under $noun';
  }
  return 'Known costs are incomplete';
}

String budgetLimitLabel(TripDemoEstimate estimate) {
  return estimate.budgetKind == TripBudgetKind.firmCap ? 'Firm cap' : 'Target';
}

/// Muted warm overrun color for the budget bar and the difference line.
///
/// Light is a darkened champagne brown with AA contrast on white and on the
/// sand track. Dark uses the existing champagne accent, which clears the dark
/// surface and the dark track. This stays local to the budget overview.
Color budgetOverrunColor(Brightness brightness) {
  return brightness == Brightness.dark
      ? HelmColors.champagne
      : const Color(0xFF8A5A2B);
}

String _friendlyCoveredScopeLabels(List<TripBudgetCategory> categories) {
  String word(TripBudgetCategory category) {
    switch (category) {
      case TripBudgetCategory.flights:
        return 'flights';
      case TripBudgetCategory.stays:
        return 'stays';
      case TripBudgetCategory.meals:
        return 'meals';
      case TripBudgetCategory.activities:
        return 'experiences';
      case TripBudgetCategory.localTransport:
        return 'local transport';
    }
  }

  final words = categories.map(word).toList();
  if (words.isEmpty) return '';
  if (words.length == 1) return words.first;
  if (words.length == 2) return '${words[0]} and ${words[1]}';
  return '${words.sublist(0, words.length - 1).join(', ')} and ${words.last}';
}

class _EstimateBreakdown extends StatelessWidget {
  const _EstimateBreakdown({
    required this.estimate,
    this.onEditBudget,
    this.showEstimatedTotal = false,
  });

  final TripDemoEstimate estimate;
  final VoidCallback? onEditBudget;
  final bool showEstimatedTotal;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final vs = estimate.amountOverBudgetEgp;
    final coveredLabels = _friendlyCoveredScopeLabels(
      estimate.coveredCategories.toList(),
    );
    final unpricedLabels = estimate.unpricedCoveredCategories
        .map(budgetCategoryLabel)
        .toList()
      ..sort();
    final partialLabels = estimate.partiallyEstimatedCoveredCategories
        .map(budgetCategoryLabel)
        .toList()
      ..sort();
    final incompleteLabels = {
      ...unpricedLabels,
      ...partialLabels,
    }.join(', ');

    final String vsLabel;
    final bool vsIsWarning;
    if (estimate.knownCostsExceedBudget) {
      vsIsWarning = true;
      vsLabel = estimate.budgetKind == TripBudgetKind.firmCap
          ? '${formatGroupedDemoEgp(vs)} over your firm cap'
          : '${formatGroupedDemoEgp(vs)} above your target';
    } else if (!estimate.canConfirmAgainstBudget) {
      vsIsWarning = true;
      vsLabel = estimate.budgetKind == TripBudgetKind.firmCap
          ? 'Cannot confirm within the firm cap yet — some covered costs are incomplete'
          : 'Budget comparison is incomplete — some covered costs are still missing';
    } else if (estimate.isOnBudget) {
      vsIsWarning = false;
      vsLabel = estimate.budgetKind == TripBudgetKind.firmCap
          ? 'Matches your firm cap'
          : 'On your target';
    } else {
      vsIsWarning = false;
      vsLabel = estimate.budgetKind == TripBudgetKind.firmCap
          ? '${formatGroupedDemoEgp(-vs)} under your firm cap'
          : '${formatGroupedDemoEgp(-vs)} under your target';
    }

    final scopeLabel = coveredLabels.isEmpty
        ? 'Your budget covers selected trip categories.'
        : 'Your budget covers $coveredLabels.';

    final fractions = budgetMeterFractions(
      target: estimate.budgetEgp,
      covered: estimate.coveredTotalEgp,
    );
    final statusColor = vsIsWarning
        ? budgetOverrunColor(scheme.brightness)
        : scheme.onSurface;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        DecoratedBox(
          decoration: BoxDecoration(
            color: scheme.brightness == Brightness.dark
                ? scheme.surfaceContainerLow
                : scheme.surface,
            borderRadius: BorderRadius.circular(HelmRadius.md),
            border: Border.all(color: scheme.outlineVariant),
          ),
          child: Padding(
            padding: const EdgeInsets.all(HelmSpacing.lg),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (estimate.coveredTotalEgp == null)
                  _BudgetFact(
                    label: budgetLimitLabel(estimate) == 'Target'
                        ? 'Target budget'
                        : budgetLimitLabel(estimate),
                    value: formatGroupedDemoEgp(estimate.budgetEgp),
                  )
                else
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        child: _BudgetFact(
                          label: budgetLimitLabel(estimate) == 'Target'
                              ? 'Target budget'
                              : budgetLimitLabel(estimate),
                          value: formatGroupedDemoEgp(estimate.budgetEgp),
                        ),
                      ),
                      const SizedBox(width: HelmSpacing.md),
                      Expanded(
                        child: _BudgetFact(
                          label: 'Covered costs',
                          value: formatGroupedDemoEgp(
                            estimate.coveredTotalEgp!,
                          ),
                          valueKey: const Key(
                            'trip-preview-estimate-covered-total',
                          ),
                          alignEnd: true,
                        ),
                      ),
                    ],
                  ),
                const SizedBox(height: HelmSpacing.md),
                _BudgetMeter(
                  within: fractions.within,
                  over: fractions.over,
                  comparable: estimate.canConfirmAgainstBudget,
                  knownExceeds: estimate.knownCostsExceedBudget,
                ),
                const SizedBox(height: HelmSpacing.md),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(
                      Icons.info_outline,
                      size: 16,
                      color: statusColor,
                    ),
                    const SizedBox(width: HelmSpacing.sm),
                    Expanded(
                      child: Text(
                        vsLabel,
                        key: const Key('trip-preview-estimate-vs-budget'),
                        style: TextStyle(
                          color: statusColor,
                          fontFamily: HelmFonts.outfit,
                          fontFamilyFallback: HelmFonts.arabicFallback,
                          fontSize: HelmTypeSize.bodySmall,
                          fontWeight: FontWeight.w600,
                          height: 1.3,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: HelmSpacing.sm),
                Text(
                  scopeLabel,
                  style: TextStyle(
                    color: scheme.onSurfaceVariant,
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.meta,
                    height: 1.35,
                  ),
                ),
                if (incompleteLabels.isNotEmpty &&
                    !estimate.canConfirmAgainstBudget) ...[
                  const SizedBox(height: HelmSpacing.xs),
                  Text(
                    'Still incomplete: $incompleteLabels.',
                    style: theme.textTheme.bodySmall,
                  ),
                ],
              ],
            ),
          ),
        ),
        if (unpricedLabels.isNotEmpty) ...[
          const SizedBox(height: HelmSpacing.sm),
          Text(
            'Fully unpriced covered categories: '
            '${unpricedLabels.join(', ')}.',
            key: const Key('trip-preview-estimate-unpriced'),
            style: theme.textTheme.bodySmall,
          ),
        ],
        if (partialLabels.isNotEmpty) ...[
          const SizedBox(height: HelmSpacing.sm),
          Text(
            'Partially estimated: ${partialLabels.join(', ')}'
            '${estimate.partiallyEstimatedCoveredCategories.contains(TripBudgetCategory.localTransport) && estimate.airportTransfersTotalEgp != null ? ' (airport transfer estimate only; other local rides unpriced)' : ''}.',
            key: const Key('trip-preview-estimate-partial'),
            style: theme.textTheme.bodySmall,
          ),
        ],
        const SizedBox(height: HelmSpacing.lg),
        Text(
          'Cost breakdown',
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.outfit,
            fontFamilyFallback: HelmFonts.arabicFallback,
            fontSize: HelmTypeSize.bodySmall,
            fontWeight: FontWeight.w700,
            height: 1.2,
          ),
        ),
        const SizedBox(height: HelmSpacing.sm),
        _EstimateCostRow(
          icon: Icons.flight_outlined,
          label: 'Flights',
          amountLabel: formatGroupedDemoEgp(estimate.flightTotalEgp),
          amountKey: const Key('trip-preview-estimate-flights'),
        ),
        _EstimateCostRow(
          icon: Icons.hotel_outlined,
          label: 'Accommodation',
          amountLabel: formatGroupedDemoEgp(estimate.lodgingTotalEgp),
          amountKey: const Key('trip-preview-estimate-lodging'),
        ),
        _EstimateCostRow(
          icon: Icons.explore_outlined,
          label: 'Experiences',
          amountLabel: formatGroupedDemoEgp(estimate.activitiesTotalEgp),
          amountKey: const Key('trip-preview-estimate-activities'),
          showDivider: estimate.airportTransfersTotalEgp != null,
        ),
        if (estimate.airportTransfersTotalEgp case final transferTotal?)
          _EstimateCostRow(
            icon: Icons.airport_shuttle_outlined,
            label: 'Airport transfers',
            amountLabel: formatGroupedDemoEgp(transferTotal),
            amountKey: const Key(
              'trip-preview-estimate-airport-transfers',
            ),
            showDivider: false,
          ),
        if (showEstimatedTotal) ...[
          const SizedBox(height: HelmSpacing.lg),
          DecoratedBox(
            decoration: BoxDecoration(
              color: HelmColors.lightPrimary,
              borderRadius: BorderRadius.circular(HelmRadius.md),
            ),
            child: Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: HelmSpacing.lg,
                vertical: HelmSpacing.md,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'ESTIMATED TRIP TOTAL',
                    style: TextStyle(
                      color: HelmColors.lightSurface.withValues(alpha: 0.72),
                      fontFamily: HelmFonts.outfit,
                      fontFamilyFallback: HelmFonts.arabicFallback,
                      fontSize: HelmTypeSize.meta,
                      fontWeight: FontWeight.w600,
                      letterSpacing: 0.7,
                      height: 1.2,
                    ),
                  ),
                  const SizedBox(height: HelmSpacing.xxs),
                  Text(
                    formatGroupedDemoEgp(estimate.totalEgp),
                    style: const TextStyle(
                      color: HelmColors.lightSurface,
                      fontFamily: HelmFonts.fraunces,
                      fontFamilyFallback: HelmFonts.arabicFallback,
                      fontSize: HelmTypeSize.card,
                      fontWeight: FontWeight.w500,
                      height: 1.15,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
        const SizedBox(height: HelmSpacing.md),
        Text(
          'Demo estimate. Budget comparison applies to selected categories '
          'only. Additional unpriced expenses may apply.',
          style: theme.textTheme.bodySmall,
        ),
        Theme(
          data: theme.copyWith(dividerColor: Colors.transparent),
          child: ExpansionTile(
            tilePadding: EdgeInsets.zero,
            childrenPadding: const EdgeInsets.only(bottom: HelmSpacing.sm),
            title: Text(
              "What's not covered in this estimate?",
              style: TextStyle(
                color: scheme.onSurface,
                fontFamily: HelmFonts.outfit,
                fontFamilyFallback: HelmFonts.arabicFallback,
                fontSize: HelmTypeSize.bodySmall,
                fontWeight: FontWeight.w600,
                height: 1.3,
              ),
            ),
            children: [
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: Text(
                  'Excluded from this demo estimate: taxes and fees, local '
                  'transportation within the city beyond the airport-transfer '
                  'example, meals and drinks not listed as priced activities, '
                  'travel insurance, tips, and any live booking or inventory costs.',
                  style: theme.textTheme.bodySmall,
                ),
              ),
            ],
          ),
        ),
        if (onEditBudget != null) ...[
          const SizedBox(height: HelmSpacing.sm),
          OutlinedButton.icon(
            key: const Key('trip-preview-edit-budget'),
            onPressed: onEditBudget,
            icon: const Icon(Icons.edit_outlined, size: 18),
            label: const Text('Edit budget'),
            style: OutlinedButton.styleFrom(
              minimumSize: const Size(double.infinity, 48),
              alignment: Alignment.center,
            ),
          ),
        ],
      ],
    );
  }
}

class _EstimateCostRow extends StatelessWidget {
  const _EstimateCostRow({
    required this.icon,
    required this.label,
    required this.amountLabel,
    required this.amountKey,
    this.showDivider = true,
  });

  final IconData icon;
  final String label;
  final String amountLabel;
  final Key amountKey;
  final bool showDivider;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(vertical: HelmSpacing.md),
          child: Row(
            children: [
              DecoratedBox(
                decoration: BoxDecoration(
                  color: scheme.surfaceContainerHighest,
                  borderRadius: BorderRadius.circular(HelmRadius.sm),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(HelmSpacing.sm),
                  child: Icon(icon, size: 18, color: scheme.onSurfaceVariant),
                ),
              ),
              const SizedBox(width: HelmSpacing.md),
              Expanded(
                child: Text(
                  label,
                  style: TextStyle(
                    color: scheme.onSurface,
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.bodySmall,
                    fontWeight: FontWeight.w500,
                    height: 1.2,
                  ),
                ),
              ),
              Text(
                amountLabel,
                key: amountKey,
                textAlign: TextAlign.end,
                style: TextStyle(
                  color: scheme.onSurface,
                  fontFamily: HelmFonts.outfit,
                  fontFamilyFallback: HelmFonts.arabicFallback,
                  fontSize: HelmTypeSize.bodySmall,
                  fontWeight: FontWeight.w600,
                  height: 1.2,
                ),
              ),
            ],
          ),
        ),
        if (showDivider)
          Divider(height: 1, thickness: 1, color: scheme.outlineVariant),
      ],
    );
  }
}

class _BudgetFact extends StatelessWidget {
  const _BudgetFact({
    required this.label,
    required this.value,
    this.valueKey,
    this.alignEnd = false,
  });

  final String label;
  final String value;
  final Key? valueKey;
  final bool alignEnd;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final align = alignEnd ? TextAlign.end : TextAlign.start;
    return Column(
      crossAxisAlignment:
          alignEnd ? CrossAxisAlignment.end : CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          label,
          textAlign: align,
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontFamilyFallback: HelmFonts.arabicFallback,
            fontSize: HelmTypeSize.meta,
            height: HelmArabicType.bodyLineHeight,
          ),
        ),
        Text(
          value,
          key: valueKey,
          textAlign: align,
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.fraunces,
            fontFamilyFallback: HelmFonts.arabicFallback,
            fontSize: HelmTypeSize.body,
            height: 1.2,
            fontWeight: FontWeight.w500,
          ),
        ),
      ],
    );
  }
}

class _BudgetMeter extends StatelessWidget {
  const _BudgetMeter({
    required this.within,
    required this.over,
    required this.comparable,
    required this.knownExceeds,
  });

  final double within;
  final double over;
  final bool comparable;
  final bool knownExceeds;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final track = scheme.brightness == Brightness.dark
        ? Color.alphaBlend(
            scheme.primary.withValues(alpha: 0.28),
            scheme.surfaceContainerLow,
          )
        : scheme.surfaceContainerHighest;
    // Incomplete comparisons stay a muted forest, not a confirmed primary fill
    // and not the overrun color. onSurfaceVariant is already a translucent
    // primary, so it reads as unfinished rather than another sand track.
    final withinColor = knownExceeds || comparable
        ? scheme.primary
        : scheme.onSurfaceVariant;
    final overrun = budgetOverrunColor(scheme.brightness);
    return Semantics(
      label: knownExceeds
          ? 'Known costs are above the budget'
          : comparable
              ? 'Known costs compared with the budget'
              : 'Budget comparison is incomplete',
      child: LayoutBuilder(
        builder: (context, constraints) {
          final width = constraints.maxWidth;
          final withinWidth = width * within;
          final overWidth = width * over;
          return SizedBox(
            key: const Key('trip-preview-estimate-meter'),
            height: 6,
            width: double.infinity,
            child: ClipRRect(
              borderRadius: const BorderRadius.all(Radius.circular(99)),
              child: Stack(
                fit: StackFit.expand,
                children: [
                  ColoredBox(color: track),
                  Align(
                    alignment: AlignmentDirectional.centerStart,
                    child: Row(
                      children: [
                        if (withinWidth > 0)
                          SizedBox(
                            key: const Key(
                              'trip-preview-estimate-meter-within',
                            ),
                            width: withinWidth,
                            height: 6,
                            child: ColoredBox(color: withinColor),
                          ),
                        if (overWidth > 0)
                          SizedBox(
                            key: const Key('trip-preview-estimate-meter-over'),
                            width: overWidth,
                            height: 6,
                            child: ColoredBox(color: overrun),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

String _priceChange(int delta, {required bool selected}) {
  if (selected) return 'Selected';
  if (delta == 0) return 'No change';
  final sign = delta < 0 ? '−' : '+';
  return '$sign${formatGroupedDemoEgp(delta.abs())}';
}

class _HotelTile extends StatelessWidget {
  const _HotelTile({
    required this.option,
    required this.selectedSlug,
    required this.suggestedSlug,
    required this.nights,
    required this.selectedStayTotal,
    required this.onSelect,
    this.imageUrl,
    this.imageAlt,
  });

  final DemoHotelOption option;
  final String selectedSlug;
  final String suggestedSlug;
  final int nights;
  final int selectedStayTotal;
  final ValueChanged<String> onSelect;
  final String? imageUrl;
  final String? imageAlt;

  @override
  Widget build(BuildContext context) {
    final place = demoPlaceBySlug(option.slug)!;
    final selected = option.slug == selectedSlug;
    final suggested = option.slug == suggestedSlug;
    final stayTotal = demoHotelRateEgpPerNight(option.tier) * nights;
    final delta = _priceChange(
      stayTotal - selectedStayTotal,
      selected: selected,
    );
    return TripPreviewStayCard(
      key: Key('trip-hotel-${option.slug}'),
      selected: selected,
      onTap: () => onSelect(option.slug),
      tierLabel: option.tier == DemoHotelTier.base ? 'BASE' : 'UPGRADE',
      name: suggested ? '${place.nameEn} (suggested)' : place.nameEn,
      description: place.shortDescriptionEn,
      priceLabel: formatGroupedDemoEgp(stayTotal),
      priceDelta: delta,
      imageUrl: imageUrl,
      imageAlt: imageAlt ?? place.nameEn,
    );
  }
}

class _TripCoverage extends StatelessWidget {
  const _TripCoverage({
    required this.includesDomesticFlights,
    required this.activities,
  });

  final bool includesDomesticFlights;
  final Set<String> activities;

  @override
  Widget build(BuildContext context) {
    return TripPreviewCoverageCard(
      key: const Key('trip-preview-coverage'),
      includesDomesticFlights: includesDomesticFlights,
      activities: activities,
    );
  }
}

class _DetailsExitButton extends StatelessWidget {
  const _DetailsExitButton({
    super.key,
    required this.icon,
    required this.label,
    required this.filled,
    required this.onPressed,
    this.quiet = false,
  });

  final IconData icon;
  final String label;
  final bool filled;
  final bool quiet;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final bg = quiet
        ? Colors.transparent
        : filled
            ? (scheme.brightness == Brightness.dark
                ? scheme.surfaceContainerHighest
                : HelmColors.sand.withValues(alpha: 0.7))
            : scheme.surface;
    final border = quiet || filled
        ? BorderSide.none
        : BorderSide(color: scheme.primary, width: 1.2);
    final labelColor = quiet ? scheme.onSurfaceVariant : scheme.onSurface;
    final iconColor = quiet ? scheme.onSurfaceVariant : scheme.primary;
    return Material(
      color: bg,
      shape: RoundedRectangleBorder(
        borderRadius: const BorderRadius.all(Radius.circular(HelmRadius.md)),
        side: border,
      ),
      child: InkWell(
        onTap: onPressed,
        borderRadius: const BorderRadius.all(Radius.circular(HelmRadius.md)),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 48),
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: HelmSpacing.lg,
              vertical: HelmSpacing.md,
            ),
            child: Row(
              children: [
                Icon(icon, size: 20, color: iconColor),
                const SizedBox(width: HelmSpacing.md),
                Expanded(
                  child: Text(
                    label,
                    style: TextStyle(
                      color: labelColor,
                      fontFamily: HelmFonts.outfit,
                      fontFamilyFallback: HelmFonts.arabicFallback,
                      fontSize: HelmTypeSize.action,
                      fontWeight: quiet ? FontWeight.w500 : FontWeight.w600,
                      height: 1.2,
                    ),
                  ),
                ),
                Icon(Icons.chevron_right, color: scheme.onSurfaceVariant),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _DayCard extends StatelessWidget {
  const _DayCard({
    required this.day,
    required this.destinationName,
    required this.destinationSlug,
    required this.interests,
    required this.dateLabel,
    required this.expanded,
    required this.onToggleExpanded,
    required this.activityPicker,
    required this.includedActivitySlugs,
    required this.travelers,
    required this.coverUrlForSlug,
    required this.coverAltForSlug,
    required this.onRemove,
    required this.onRestore,
    required this.onRemoveScheduled,
    required this.onReorder,
    required this.moveTargets,
    required this.onMove,
  });

  final TripPreviewDay day;
  final String destinationName;
  final String destinationSlug;
  final Set<TripInterest> interests;
  final String? dateLabel;
  final bool expanded;
  final VoidCallback onToggleExpanded;
  final Widget activityPicker;
  final Set<String> includedActivitySlugs;
  final int travelers;
  final String? Function(String slug) coverUrlForSlug;
  final String? Function(String slug) coverAltForSlug;
  final ValueChanged<String> onRemove;
  final ValueChanged<String> onRestore;
  final ValueChanged<String>? onRemoveScheduled;
  final void Function(int, int)? onReorder;
  final List<TripPreviewDay> moveTargets;
  final void Function(TripPreviewStop, int) onMove;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final diningStops = [
      for (final stop in day.stops)
        if (stop.place.category == 'restaurant' ||
            stop.place.category == 'cafe')
          stop.place.nameEn,
    ];
    const istanbulSuggestions = [
      'Try simit and Turkish tea.',
      'Try a bowl of lentil soup and a pide.',
      'Try grilled köfte or a plate of meze.',
    ];
    const ubudSuggestions = [
      'Try nasi campur with Balinese side dishes.',
      'Try satay lilit with rice and sambal.',
      'Try gado-gado with peanut sauce.',
    ];
    final suggestions =
        destinationSlug == 'istanbul' ? istanbulSuggestions : ubudSuggestions;
    final foodText = diningStops.isEmpty
        ? suggestions[(day.dayNumber - 1) % suggestions.length]
        : diningStops.join(', ');
    return Padding(
      key: Key('trip-preview-day-${day.dayNumber}'),
      padding: const EdgeInsets.only(bottom: HelmSpacing.xl),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TripPreviewDayHeader(
            dayNumber: day.dayNumber,
            title: tripPreviewEditorialDayTitle(day, destinationName),
            subtitle: tripPreviewEditorialDaySubtitle(day, interests),
            dateLabel: dateLabel,
            expanded: expanded,
            onToggle: onToggleExpanded,
          ),
          if (expanded) ...[
            if (day.note != null) ...[
              const SizedBox(height: HelmSpacing.sm),
              Text(
                day.note!,
                key: Key('trip-preview-day-note-${day.dayNumber}'),
                style: theme.textTheme.bodySmall,
              ),
            ],
            const SizedBox(height: HelmSpacing.md),
            if (day.stops.isEmpty)
              Text(
                'Open time — explore at your pace.',
                key: Key('trip-preview-day-${day.dayNumber}-open'),
                style: theme.textTheme.bodyMedium,
              )
            else
              ...day.stops.asMap().entries.map((entry) {
                final index = entry.key;
                final stop = entry.value;
                final isLast = index == day.stops.length - 1;
                return _StopBlock(
                  key: Key('trip-stop-${stop.place.slug}'),
                  stop: stop,
                  included: includedActivitySlugs.contains(stop.place.slug),
                  travelers: travelers,
                  imageUrl: coverUrlForSlug(stop.place.slug),
                  imageAlt: coverAltForSlug(stop.place.slug),
                  isLast: isLast,
                  onRemove: onRemove,
                  onRestore: onRestore,
                  onRemoveScheduled: onRemoveScheduled,
                  onMoveUp: index > 0 && onReorder != null
                      ? () => onReorder!(index, index - 1)
                      : null,
                  onMoveDown: index < day.stops.length - 1 && onReorder != null
                      ? () => onReorder!(index, index + 1)
                      : null,
                  moveTargets: moveTargets,
                  onMove: (targetDay) => onMove(stop, targetDay),
                );
              }),
            Padding(
              padding: const EdgeInsetsDirectional.only(start: 36),
              child: activityPicker,
            ),
            const SizedBox(height: HelmSpacing.md),
            Padding(
              padding: const EdgeInsetsDirectional.only(start: 36),
              child: TripPreviewFoodSuggestion(
                key: Key('trip-preview-day-${day.dayNumber}-food'),
                text: foodText,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _StopBlock extends StatelessWidget {
  const _StopBlock({
    super.key,
    required this.stop,
    required this.included,
    required this.travelers,
    required this.imageUrl,
    required this.imageAlt,
    required this.isLast,
    required this.onRemove,
    required this.onRestore,
    required this.onRemoveScheduled,
    required this.onMoveUp,
    required this.onMoveDown,
    required this.moveTargets,
    required this.onMove,
  });

  final TripPreviewStop stop;
  final bool included;
  final int travelers;
  final String? imageUrl;
  final String? imageAlt;
  final bool isLast;
  final ValueChanged<String> onRemove;
  final ValueChanged<String> onRestore;
  final ValueChanged<String>? onRemoveScheduled;
  final VoidCallback? onMoveUp;
  final VoidCallback? onMoveDown;
  final List<TripPreviewDay> moveTargets;
  final ValueChanged<int> onMove;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final place = stop.place;
    final priced = isPricedDemoActivity(place);
    final rate = demoActivityRateForSlug(place.slug);
    final removed = priced && !included;
    final timeIcon = tripPreviewTimeOfDayIcon(stop.roleLabel);
    final showTime = stop.roleLabel != TripPreviewStop.unscheduledRole;
    final timelineColor = scheme.brightness == Brightness.dark
        ? scheme.primary.withValues(alpha: 0.45)
        : HelmColors.sage.withValues(alpha: 0.85);
    final category = place.category.replaceAll('_', ' ');

    return Padding(
      padding: const EdgeInsets.only(bottom: HelmSpacing.md),
      child: IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SizedBox(
              width: 28,
              child: Column(
                children: [
                  Padding(
                    padding: EdgeInsets.only(top: showTime ? 2 : 0),
                    child: Icon(timeIcon, size: 18, color: scheme.primary),
                  ),
                  if (!isLast)
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 4),
                        child: Center(
                          child: ColoredBox(
                            color: timelineColor,
                            child: const SizedBox(
                              width: 2,
                              height: double.infinity,
                            ),
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(width: HelmSpacing.sm),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (showTime)
                    Padding(
                      padding: const EdgeInsets.only(bottom: HelmSpacing.xs),
                      child: Text(
                        stop.roleLabel.toUpperCase(),
                        style: TextStyle(
                          color: scheme.onSurfaceVariant,
                          fontFamily: HelmFonts.outfit,
                          fontFamilyFallback: HelmFonts.arabicFallback,
                          fontSize: HelmTypeSize.meta,
                          fontWeight: FontWeight.w600,
                          letterSpacing: 0.6,
                          height: 1.3,
                        ),
                      ),
                    ),
                  Material(
                    color: scheme.surface,
                    elevation:
                        scheme.brightness == Brightness.dark ? 1 : 0,
                    shape: RoundedRectangleBorder(
                      borderRadius: const BorderRadius.all(
                        Radius.circular(HelmRadius.md),
                      ),
                      side: BorderSide(color: scheme.outlineVariant),
                    ),
                    clipBehavior: Clip.antiAlias,
                    child: Padding(
                      padding: const EdgeInsets.all(HelmSpacing.sm),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              SizedBox(
                                width: 72,
                                height: 72,
                                child: HelmPreviewMediaFrame(
                                  key: Key('trip-stop-cover-${place.slug}'),
                                  imageUrl: imageUrl,
                                  semanticLabel: imageAlt ?? place.nameEn,
                                  placeholderIcon: Icons.hiking,
                                  borderRadius: const BorderRadius.all(
                                    Radius.circular(HelmRadius.sm),
                                  ),
                                  height: 72,
                                ),
                              ),
                              const SizedBox(width: HelmSpacing.sm),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      category,
                                      style: TextStyle(
                                        color: scheme.onSurfaceVariant,
                                        fontFamily: HelmFonts.outfit,
                                        fontFamilyFallback:
                                            HelmFonts.arabicFallback,
                                        fontSize: HelmTypeSize.meta,
                                        height: HelmArabicType.bodyLineHeight,
                                      ),
                                    ),
                                    Text(
                                      place.nameEn,
                                      style: TextStyle(
                                        color: scheme.onSurface,
                                        fontFamily: HelmFonts.fraunces,
                                        fontFamilyFallback:
                                            HelmFonts.arabicFallback,
                                        fontSize: HelmTypeSize.bodySmall,
                                        height: 1.25,
                                        fontWeight: FontWeight.w600,
                                        decoration: removed
                                            ? TextDecoration.lineThrough
                                            : null,
                                      ),
                                    ),
                                    Text(
                                      place.shortDescriptionEn,
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      style: theme.textTheme.bodySmall,
                                    ),
                                    if (priced && rate != null)
                                      Padding(
                                        padding: const EdgeInsets.only(
                                          top: HelmSpacing.xs,
                                        ),
                                        child: Text(
                                          travelers == 1
                                              ? formatGroupedDemoEgp(rate)
                                              : included
                                                  ? formatGroupedDemoEgp(
                                                      rate * travelers,
                                                    )
                                                  : '${formatGroupedDemoEgp(rate)} / traveler',
                                          key: Key(
                                            'trip-activity-price-${place.slug}',
                                          ),
                                          style: TextStyle(
                                            color: scheme.onSurface,
                                            fontFamily: HelmFonts.fraunces,
                                            fontFamilyFallback:
                                                HelmFonts.arabicFallback,
                                            fontSize: HelmTypeSize.meta,
                                            fontWeight: FontWeight.w500,
                                            height: 1.2,
                                          ),
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                              PopupMenuButton<_StopMenuAction>(
                                key: Key('trip-stop-menu-${place.slug}'),
                                tooltip: 'Experience actions',
                                onSelected: (action) {
                                  switch (action) {
                                    case _StopMenuAction.up:
                                      onMoveUp?.call();
                                    case _StopMenuAction.down:
                                      onMoveDown?.call();
                                    case _StopMenuAction.removeEstimate:
                                      onRemove(place.slug);
                                    case _StopMenuAction.restoreEstimate:
                                      onRestore(place.slug);
                                    case _StopMenuAction.removeScheduled:
                                      onRemoveScheduled?.call(place.slug);
                                    case _StopMenuAction.moveDay:
                                      break;
                                  }
                                },
                                itemBuilder: (_) => [
                                  if (onMoveUp != null)
                                    PopupMenuItem(
                                      key: Key('trip-stop-up-${place.slug}'),
                                      value: _StopMenuAction.up,
                                      child: const Text('Move earlier'),
                                    ),
                                  if (onMoveDown != null)
                                    PopupMenuItem(
                                      key: Key('trip-stop-down-${place.slug}'),
                                      value: _StopMenuAction.down,
                                      child: const Text('Move later'),
                                    ),
                                  for (final day in moveTargets)
                                    PopupMenuItem(
                                      key: Key(
                                        'trip-stop-move-to-${day.dayNumber}',
                                      ),
                                      value: _StopMenuAction.moveDay,
                                      onTap: () => onMove(day.dayNumber),
                                      child: Text('Move to ${day.title}'),
                                    ),
                                  if (priced && included)
                                    PopupMenuItem(
                                      key: Key(
                                        'trip-activity-remove-${place.slug}',
                                      ),
                                      value: _StopMenuAction.removeEstimate,
                                      child:
                                          const Text('Remove from estimate'),
                                    ),
                                  if (priced && !included)
                                    PopupMenuItem(
                                      key: Key(
                                        'trip-activity-add-${place.slug}',
                                      ),
                                      value: _StopMenuAction.restoreEstimate,
                                      child:
                                          const Text('Add back to estimate'),
                                    ),
                                  if (priced)
                                    PopupMenuItem(
                                      key: Key(
                                        'trip-activity-remove-scheduled-${place.slug}',
                                      ),
                                      value: _StopMenuAction.removeScheduled,
                                      enabled: onRemoveScheduled != null,
                                      child:
                                          const Text('Remove from itinerary'),
                                    ),
                                ],
                                child: const SizedBox(
                                  width: 48,
                                  height: 48,
                                  child: Icon(Icons.more_vert),
                                ),
                              ),
                            ],
                          ),
                          if (priced &&
                              place.activityDescriptionEn != null) ...[
                            ExpansionTile(
                              key: Key(
                                'trip-activity-details-${place.slug}',
                              ),
                              tilePadding: EdgeInsets.zero,
                              expandedAlignment: Alignment.centerLeft,
                              expandedCrossAxisAlignment:
                                  CrossAxisAlignment.start,
                              title: Text(
                                'Activity details',
                                style: theme.textTheme.labelLarge,
                              ),
                              children: [
                                if (place.area case final area?)
                                  Padding(
                                    padding: const EdgeInsets.only(
                                      bottom: HelmSpacing.xs,
                                    ),
                                    child: Text(
                                      area,
                                      style: theme.textTheme.titleSmall,
                                    ),
                                  ),
                                Text(place.activityDescriptionEn!),
                                const SizedBox(height: HelmSpacing.xs),
                                Text(
                                  'Confirm the duration, meeting point, and what to bring with the activity provider.',
                                  style: theme.textTheme.bodySmall,
                                ),
                              ],
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

enum _StopMenuAction {
  up,
  down,
  moveDay,
  removeEstimate,
  restoreEstimate,
  removeScheduled,
}
