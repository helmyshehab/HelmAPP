import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../auth/traveler_session.dart';
import '../../discover/place_list_item.dart';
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
import 'trip_preview_draft.dart';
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
  final ValueChanged<String>? onDraftIdChanged;

  /// Shell: leave Build overlays and select Explore.
  final VoidCallback? onExitToExplore;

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
  String? _saveError;
  String? _saveMessage;
  TripDraftQuote? _quote;
  String? _quoteConstraints;
  String? _quoteError;
  Timer? _quoteExpiration;
  bool _requestingQuote = false;
  String? _requestStatus;
  bool _cleared = false;
  Set<String>? _publishedSlugs;
  Map<String, PlaceListItem> _publishedPlacesBySlug = const {};
  bool _catalogFailed = false;
  int? _activityPickerDay;
  bool _addingAnotherStay = false;
  String? _addStayAreaLabel;
  String? _addStayLodgingSlug;
  int _addStayFirstNights = 0;
  Route<void>? _checkoutRoute;
  Route<void>? _tripModeRoute;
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
      final items =
          await widget.apiClient.listTripRequests(accessToken: session.accessToken);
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
      });
    }
    try {
      final coverage = await loadPublishedCatalogCoverage(
        widget.apiClient,
        primaryDestinationSlug: _plan.destinationSlug,
        companionDestinationSlugs: _plan.destinationSlug == 'ubud'
            ? baliCompanionDestinationSlugs
            : const [],
      );
      final slugs = coverage.slugs;
      final bySlug = coverage.bySlug;
      if (!mounted || _cleared) return;
      setState(() {
        _publishedSlugs = slugs;
        _publishedPlacesBySlug = Map.unmodifiable(bySlug);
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

  PlaceListItem? _publishedPlace(String slug) =>
      _publishedPlacesBySlug[slug];

  Widget? _placeCoverThumb(String slug, {Key? key}) {
    final place = _publishedPlace(slug);
    final url = place?.coverImageUrl;
    if (!helmResolvableMediaUrl(url)) return null;
    return SizedBox(
      key: key,
      width: 48,
      height: 48,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(8),
        child: Image.network(
          url!.trim(),
          fit: BoxFit.cover,
          semanticLabel: place?.availableCoverAlt ?? place?.nameEn,
          errorBuilder: (context, error, stackTrace) => const SizedBox.shrink(),
        ),
      ),
    );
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
    widget.auth.sessionListenable.removeListener(_onAuthChanged);
    super.dispose();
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
      _saveError = null;
      _saveMessage = null;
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
    _saveMessage = null;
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
    if (_currentQuote == null) await _saveDraft(requestQuote: true);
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
      secondId: 'seg-$area'.toLowerCase().replaceAll(RegExp(r'[^a-z0-9]+'), '-'),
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
          for (final label in areas)
            RadioListTile<String>(
              key: Key('trip-add-stay-area-$label'),
              dense: true,
              contentPadding: EdgeInsets.zero,
              title: Text(label),
              value: label,
              groupValue: area,
              onChanged: _saving
                  ? null
                  : (value) {
                      if (value == null) return;
                      String? lodging;
                      for (final option
                          in baliSecondaryOvernightStayOptions()) {
                        if (option.areaLabel == value) {
                          lodging = option.lodgingSlug;
                          break;
                        }
                      }
                      setState(() {
                        _addStayAreaLabel = value;
                        _addStayLodgingSlug = lodging;
                      });
                    },
            ),
          const SizedBox(height: 8),
          Text('Hotel for that stay', style: theme.textTheme.labelLarge),
          if (hotels.isEmpty)
            Text(
              'No overnight hotels are available for this area yet.',
              style: theme.textTheme.bodySmall,
            )
          else
            for (final option in hotels)
              RadioListTile<String>(
                key: Key('trip-add-stay-hotel-${option.lodgingSlug}'),
                dense: true,
                contentPadding: EdgeInsets.zero,
                title: Text(option.hotelNameEn),
                value: option.lodgingSlug,
                groupValue: _addStayLodgingSlug,
                onChanged: _saving
                    ? null
                    : (value) {
                        if (value == null) return;
                        setState(() => _addStayLodgingSlug = value);
                      },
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
        OutlinedButton.icon(
          key: Key('trip-day-add-activity-${day.dayNumber}'),
          onPressed: _saving
              ? null
              : () => setState(() {
                    _activityPickerDay = expanded ? null : day.dayNumber;
                  }),
          icon: Icon(expanded ? Icons.close : Icons.add),
          label: Text(expanded ? 'Close activity list' : 'Add activity'),
        ),
        if (expanded && options.isEmpty)
          const Text('No additional published activities are available.'),
        for (final place in options)
          ListTile(
            key: Key('trip-catalog-activity-${place.slug}'),
            contentPadding: EdgeInsets.zero,
            leading: _placeCoverThumb(
              place.slug,
              key: Key('trip-catalog-activity-cover-${place.slug}'),
            ),
            title: Text(place.nameEn),
            subtitle: Text('${place.shortDescriptionEn}\n'
                'Demo ${formatDemoEgp(demoActivityRateForSlug(place.slug)! * travelers)} for group'),
            trailing: const Icon(Icons.add),
            enabled: !_saving,
            onTap: () => _addActivity(day.dayNumber, place),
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

  Future<void> _saveDraft({bool requestQuote = false}) async {
    if (!canStartMutation(_saving) || _cleared) return;
    final session = widget.auth.session;
    if (session == null || session.userId != _boundUserId) return;
    final generation = widget.auth.authGeneration;
    final shouldRequestQuote = requestQuote && _supportsDemoQuote;

    _quoteExpiration?.cancel();
    setState(() {
      _saving = true;
      _requestingQuote = shouldRequestQuote;
      _saveError = null;
      _saveMessage = null;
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
        _saveMessage =
            'Trip saved. Reopen it anytime from the Trips tab.';
      });
      widget.onDraftIdChanged?.call(saved.id);
      if (shouldRequestQuote) {
        await _requestQuote(saved.id, constraints, generation);
      }
    } catch (e) {
      if (!mounted || !_isAuthCurrent(generation) || _cleared) return;
      // Keep traveler edits; do not assign a draft id after a failed create.
      // Replay key + first payload stay set so a retry can recover safely.
      setState(() {
        _saveError = e.toString();
      });
    } finally {
      if (mounted && _isAuthCurrent(generation) && !_cleared) {
        setState(() {
          _saving = false;
          _requestingQuote = false;
        });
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
    final quote = _currentQuote;
    final travelers = _plan.answers.travelerCount!;
    final nights = _plan.answers.nights!;
    final interestSummary = _plan.answers.resolvedInterests
        .map(interestLabel)
        .join(', ');
    final fitReasons = tripFitReasons(_plan);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Trip preview'),
      ),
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
            const SizedBox(height: 4),
            Text(
              '${_plan.days.length} day${_plan.days.length == 1 ? '' : 's'} · '
              '$interestSummary · ${paceLabel(_plan.answers.pace)} · '
              '$travelers traveler${travelers == 1 ? '' : 's'}',
              style: theme.textTheme.titleSmall,
            ),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                key: const Key('trip-preview-edit-pace'),
                onPressed: _saving
                    ? null
                    : () => _editAnswers(initialStep: _paceEditStep),
                child: const Text('Edit pace'),
              ),
            ),
            if (_plan.surpriseResolvedToUbud) ...[
              const SizedBox(height: 8),
              Text(
                'Surprise me resolved to Ubud for this demo preview.',
                key: const Key('trip-preview-surprise'),
                style: theme.textTheme.bodySmall,
              ),
            ],
            if (_plan.uncertainties.isNotEmpty) ...[
              const SizedBox(height: 16),
              Text(
                'Could not verify',
                key: const Key('trip-preview-uncertainty-title'),
                style: theme.textTheme.titleSmall,
              ),
              const SizedBox(height: 8),
              ..._plan.uncertainties.map(
                (line) => Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: Text('• $line', style: theme.textTheme.bodyMedium),
                ),
              ),
            ],
            const SizedBox(height: 12),
            _EstimateCard(
              estimate: estimate,
              onEditBudget: _saving
                  ? null
                  : () => _editAnswers(initialStep: _budgetEditStep),
            ),
            const SizedBox(height: 20),
            Text('Example flights', style: theme.textTheme.titleSmall),
            const SizedBox(height: 4),
            Text(
              'Demo rates in EGP per traveler. Not live fares.',
              style: theme.textTheme.bodySmall,
            ),
            const SizedBox(height: 8),
            ...demoFlightOptions.map((option) {
              final selected = option.id == _flightId;
              final groupFare = option.rateEgpPerTraveler * travelers;
              return RadioListTile<String>(
                key: Key('trip-flight-${option.id}'),
                dense: true,
                contentPadding: EdgeInsets.zero,
                title: Text(option.label),
                subtitle: Text(
                  '${formatDemoEgp(option.rateEgpPerTraveler)} per traveler\n'
                  '${formatDemoEgp(groupFare)} for the group'
                  '${_priceChange(groupFare - estimate.flightTotalEgp, selected: selected)}',
                ),
                value: option.id,
                groupValue: _flightId,
                onChanged: (value) {
                  if (value != null) _selectFlight(value);
                },
                selected: selected,
              );
            }),
            if (_routeAdjustmentNote != null ||
                _sparseCoverageNote != null) ...[
              const SizedBox(height: 16),
              if (_routeAdjustmentNote case final adjustment?)
                Text(
                  adjustment,
                  key: const Key('trip-preview-route-adjustment'),
                  style: theme.textTheme.bodyMedium,
                ),
              if (_sparseCoverageNote case final sparse?) ...[
                if (_routeAdjustmentNote != null) const SizedBox(height: 8),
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
            ],
            const SizedBox(height: 16),
            Text('Lodging', style: theme.textTheme.titleSmall),
            const SizedBox(height: 4),
            if (_hasOvernightStaySummary) ...[
              Text(
                _isMultiOvernight
                    ? 'Overnight bases for this trip (day visits do not add stays):'
                    : 'Where you stay (day visits do not add stays):',
                style: theme.textTheme.bodySmall,
              ),
              const SizedBox(height: 8),
              for (final stop in _overnightStops)
                Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: Text(
                    '${stop.areaLabel ?? stop.lodgingSlug}: '
                    '${stop.nightCount} night${stop.nightCount == 1 ? '' : 's'} '
                    '(nights ${stop.fromNight}–${stop.toNight}) · '
                    '${demoPlaceBySlug(stop.lodgingSlug)?.nameEn ?? stop.lodgingSlug}',
                    key: Key('trip-overnight-stop-${stop.id}'),
                    style: theme.textTheme.bodyMedium,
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
              const SizedBox(height: 8),
              for (final tier in DemoHotelTier.values)
                if (_availableHotels.any((option) => option.tier == tier)) ...[
                  Text(
                      tier == DemoHotelTier.base
                          ? 'Base tier'
                          : 'Upgrade tier',
                      style: theme.textTheme.labelLarge),
                  for (final option in _availableHotels
                      .where((option) => option.tier == tier))
                    _HotelTile(
                      option: option,
                      selectedSlug: _hotelSlug,
                      suggestedSlug: _plan.staySuggestion.slug,
                      nights: nights,
                      selectedStayTotal: estimate.lodgingTotalEgp,
                      onSelect: _selectHotel,
                    ),
                ],
              if (_canAddAnotherStay || _addingAnotherStay) ...[
                const SizedBox(height: 12),
                OutlinedButton.icon(
                  key: const Key('trip-add-another-stay'),
                  onPressed: _saving ? null : _toggleAddAnotherStay,
                  icon: Icon(_addingAnotherStay ? Icons.close : Icons.add),
                  label: Text(
                    _addingAnotherStay
                        ? 'Close add stay'
                        : 'Add another stay',
                  ),
                ),
                if (_addingAnotherStay) _addAnotherStayEditor(theme, nights),
              ],
            ],
            const SizedBox(height: 20),
            Text(
              'Requested preferences',
              style: theme.textTheme.titleSmall,
            ),
            const SizedBox(height: 8),
            ..._plan.requestedPreferences.map(
              (line) => Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Text('• $line', style: theme.textTheme.bodyMedium),
              ),
            ),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                key: const Key('trip-preview-edit-reservations'),
                onPressed: _saving
                    ? null
                    : () => _editAnswers(initialStep: _reservationsEditStep),
                child: const Text('Edit reservations'),
              ),
            ),
            const SizedBox(height: 8),
            Text(
              'Place details below come from the ${_plan.destinationName} catalog. '
              'Demo prices are separate from catalog facts and are not '
              'confirmed rates or amenity inventory.',
              style: theme.textTheme.bodySmall,
            ),
            if (fitReasons.isNotEmpty) ...[
              const SizedBox(height: 20),
              Text(
                'Why this fits your trip',
                key: const Key('trip-preview-fit-title'),
                style: theme.textTheme.titleSmall,
              ),
              const SizedBox(height: 8),
              ...fitReasons.asMap().entries.map(
                (entry) => Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: Text(
                    '• ${entry.value}',
                    key: Key('trip-preview-fit-reason-${entry.key}'),
                    style: theme.textTheme.bodyMedium,
                  ),
                ),
              ),
            ],
            const SizedBox(height: 20),
            ..._plan.days.map(
              (day) => _DayCard(
                day: day,
                destinationSlug: _plan.destinationSlug,
                activityPicker: _activityPicker(day, travelers),
                includedActivitySlugs: _includedActivitySlugs,
                travelers: travelers,
                coverForSlug: _placeCoverThumb,
                onRemove: _removeActivity,
                onRestore: _restoreActivity,
                onRemoveScheduled: _saving
                    ? null
                    : (slug) => _removeScheduledActivity(day, slug),
                onReorder:
                    _saving ? null : (from, to) => _reorderStops(day, from, to),
                moveTargets: [
                  for (final target in _plan.days)
                    if (target.dayNumber != day.dayNumber) target,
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
                    _markUnsaved();
                  });
                },
              ),
            ),
            _TripReview(
              plan: _plan,
              flight: _flight,
              stay: demoPlaceBySlug(_hotelSlug)!,
              overnightStops: _overnightStops,
              includedActivitySlugs: _includedActivitySlugs,
              estimate: estimate,
              quote: quote,
              supportsDemoQuote: _supportsDemoQuote,
              isMultiOvernight: _isMultiOvernight,
              requestingQuote: _requestingQuote,
              onRequestQuote: !_supportsDemoQuote || _saving
                  ? null
                  : () => _saveDraft(requestQuote: true),
            ),
            const SizedBox(height: 16),
            _TripCoverage(
              includesDomesticFlights: _flight.includesDomesticFlights,
              activities: {
                for (final day in _plan.days)
                  for (final stop in day.stops)
                    if (_includedActivitySlugs.contains(stop.place.slug))
                      stop.place.nameEn,
              },
              onPreviewTripMode: _cleared || _saving ? null : _openTripModePreview,
            ),
            if (_saveError != null) ...[
              const SizedBox(height: 8),
              Text(
                _saveError!,
                key: const Key('trip-preview-save-error'),
                style: TextStyle(color: theme.colorScheme.error),
              ),
            ],
            if (_saveMessage != null) ...[
              const SizedBox(height: 8),
              Text(
                _saveMessage!,
                key: const Key('trip-preview-save-success'),
              ),
            ],
            if (_quoteError case final quoteError?)
              Text(quoteError, key: const Key('trip-review-quote-error')),
            const SizedBox(height: 8),
            FilledButton(
              key: const Key('trip-preview-save'),
              onPressed: _saving ? null : () => _saveDraft(),
              child: Text(_saving ? 'Saving…' : 'Save trip'),
            ),
            if (_supportsDemoQuote) ...[
              const SizedBox(height: 8),
              FilledButton(
                key: const Key('trip-demo-checkout'),
                onPressed: _saving ? null : _continueToPayment,
                child: Text(
                  _requestingQuote ? 'Getting quote…' : 'Continue to payment',
                ),
              ),
            ] else if (_isMultiOvernight) ...[
              const SizedBox(height: 8),
              Text(
                'Split-stay checkout is unavailable until each overnight stay '
                'has a demo rate. Choose priced lodging for both stays to '
                'continue to payment.',
                key: const Key('trip-preview-multistop-checkout-unavailable'),
                style: theme.textTheme.bodyMedium,
              ),
            ] else if (_hasOvernightStaySummary) ...[
              const SizedBox(height: 8),
              Text(
                'Demo checkout is available for single-stay Ubud trips with '
                'published Ubud lodging. This overnight plan is not on that '
                'quote path yet.',
                key: const Key('trip-preview-non-ubud-checkout-unavailable'),
                style: theme.textTheme.bodyMedium,
              ),
            ],
            if (_requestStatus case final requestStatus?) ...[
              const SizedBox(height: 8),
              Text(
                'Trip request status: ${_requestStatusLabel(requestStatus)}',
                key: const Key('trip-preview-request-status'),
              ),
            ],
            const SizedBox(height: 8),
            OutlinedButton(
              key: const Key('trip-preview-edit'),
              onPressed: _saving ? null : _editAnswers,
              child: const Text('Edit answers'),
            ),
            const SizedBox(height: 8),
            OutlinedButton(
              key: const Key('trip-preview-back-to-explore'),
              onPressed:
                  _saving || _requestingQuote ? null : _backToExplore,
              child: const Text('Back to Explore'),
            ),
          ],
        ),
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

class _TripReview extends StatelessWidget {
  const _TripReview({
    required this.plan,
    required this.flight,
    required this.stay,
    required this.overnightStops,
    required this.includedActivitySlugs,
    required this.estimate,
    required this.quote,
    required this.supportsDemoQuote,
    required this.isMultiOvernight,
    required this.requestingQuote,
    required this.onRequestQuote,
  });

  final TripPreviewPlan plan;
  final DemoFlightOption flight;
  final UbudDemoPlace stay;
  final List<OvernightStop> overnightStops;
  final Set<String> includedActivitySlugs;
  final TripDemoEstimate estimate;
  final TripDraftQuote? quote;
  final bool supportsDemoQuote;
  final bool isMultiOvernight;
  final bool requestingQuote;
  final VoidCallback? onRequestQuote;

  @override
  Widget build(BuildContext context) {
    final textTheme = Theme.of(context).textTheme;
    final currentQuote = quote;
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: ExpansionTile(
        key: const Key('trip-review'),
        title: const Text('Review your trip'),
        subtitle: Text(_tripLabel(plan)),
        expandedAlignment: Alignment.centerLeft,
        expandedCrossAxisAlignment: CrossAxisAlignment.start,
        childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
        children: [
          Text('Demo group estimate', style: textTheme.labelLarge),
          Text(
            formatDemoEgp(estimate.totalEgp),
            key: const Key('trip-review-total'),
            style: textTheme.headlineSmall,
          ),
          const SizedBox(height: 12),
          Text('Flight', style: textTheme.titleSmall),
          Text('${flight.label} · ${formatDemoEgp(estimate.flightTotalEgp)}'),
          const SizedBox(height: 8),
          Text('Stay', style: textTheme.titleSmall),
          if (isMultiOvernight) ...[
            for (final stop in overnightStops) ...[
              Text(
                '${stop.areaLabel ?? 'Stay'}: nights ${stop.fromNight}–'
                '${stop.toNight} · '
                '${demoPlaceBySlug(stop.lodgingSlug)?.nameEn ?? stop.lodgingSlug}'
                '${demoLodgingRateEgpPerNight(stop.lodgingSlug) == null ? '' : ' · ${formatDemoEgp(demoLodgingRateEgpPerNight(stop.lodgingSlug)! * stop.nightCount)}'}',
              ),
            ],
            if (supportsDemoQuote)
              Text(
                'Lodging total · ${formatDemoEgp(estimate.lodgingTotalEgp)}',
                key: const Key('trip-review-multistop-lodging-total'),
              )
            else
              Text(
                'Lodging total is not quoted for split stays yet.',
                key: const Key('trip-review-multistop-lodging-unpriced'),
                style: textTheme.bodySmall,
              ),
          ] else
            Text('${stay.nameEn} · ${formatDemoEgp(estimate.lodgingTotalEgp)}'),
          if (estimate.airportTransfersTotalEgp case final transferTotal?) ...[
            const SizedBox(height: 8),
            Text('Airport transfers', style: textTheme.titleSmall),
            Text(formatDemoEgp(transferTotal)),
          ],
          const SizedBox(height: 12),
          Text('Activity estimate', style: textTheme.titleSmall),
          Text(formatDemoEgp(estimate.activitiesTotalEgp)),
          for (final day in plan.days) ...[
            const SizedBox(height: 12),
            Text(day.title, style: textTheme.titleSmall),
            if (day.note case final note?) Text(note, style: textTheme.bodySmall),
            if (day.stops.isEmpty) const Text('Open time'),
            for (final stop in day.stops)
              Text(
                '${stop.place.nameEn}'
                '${isPricedDemoActivity(stop.place) && !includedActivitySlugs.contains(stop.place.slug) ? ' (excluded from estimate)' : ''}',
              ),
          ],
          const SizedBox(height: 16),
          if (isMultiOvernight && !supportsDemoQuote) ...[
            Text(
              'Split-stay checkout is unavailable until each overnight stay '
              'can be priced and booked separately.',
              key: const Key('trip-review-quote-unavailable'),
              style: textTheme.bodyMedium,
            ),
          ] else if (!supportsDemoQuote) ...[
            Text(
              'Demo quote and checkout are available for Ubud only right now.',
              key: const Key('trip-review-quote-unavailable'),
              style: textTheme.bodyMedium,
            ),
          ] else ...[
            if (currentQuote != null) ...[
              Text('Saved demo quote', style: textTheme.labelLarge),
              Text(
                formatDemoEgp(currentQuote.totalEgp),
                key: const Key('trip-review-server-quote-total'),
                style: textTheme.headlineSmall,
              ),
              Text(_quoteExpiryLabel(context, currentQuote.expiresAt)),
            ],
            OutlinedButton(
              key: const Key('trip-review-request-quote'),
              onPressed: onRequestQuote,
              child: Text(requestingQuote
                  ? 'Getting quote…'
                  : 'Save and get demo quote'),
            ),
          ],
        ],
      ),
    );
  }

  String _quoteExpiryLabel(BuildContext context, String expiresAt) {
    final local = DateTime.parse(expiresAt).toLocal();
    final formats = MaterialLocalizations.of(context);
    final date = formats.formatCompactDate(local);
    final time = formats.formatTimeOfDay(TimeOfDay.fromDateTime(local));
    return 'Expires $date at $time';
  }
}

class _EstimateCard extends StatelessWidget {
  const _EstimateCard({
    required this.estimate,
    this.onEditBudget,
  });

  final TripDemoEstimate estimate;
  final VoidCallback? onEditBudget;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final vs = estimate.amountOverBudgetEgp;
    final coveredLabels = estimate.coveredCategories
        .map(budgetCategoryLabel)
        .join(', ');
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
    if (estimate.knownCostsExceedBudget) {
      final overPrefix = estimate.budgetKind == TripBudgetKind.firmCap
          ? '${formatDemoEgp(vs)} over the firm cap for known covered costs'
          : '${formatDemoEgp(vs)} over the questionnaire budget for known '
              'covered costs';
      vsLabel = estimate.canConfirmAgainstBudget
          ? '$overPrefix ($coveredLabels).'
          : '$overPrefix ($coveredLabels). Remaining covered costs are still '
              'incomplete in this demo: $incompleteLabels.';
    } else if (!estimate.canConfirmAgainstBudget) {
      final partialNote = estimate.hasPartiallyEstimatedCoveredCategories
          ? ' Local transport includes the known airport-transfer example, '
              'but other rides are unpriced.'
          : '';
      vsLabel = estimate.budgetKind == TripBudgetKind.firmCap
          ? 'Cannot confirm within the firm cap — covered costs are '
              'incomplete in this demo: $incompleteLabels.$partialNote'
          : 'Budget comparison is incomplete — covered costs are incomplete '
              'in this demo: $incompleteLabels.$partialNote';
    } else if (estimate.isOnBudget) {
      vsLabel = estimate.budgetKind == TripBudgetKind.firmCap
          ? 'Covered demo costs match the firm cap ($coveredLabels).'
          : 'Covered demo costs match the questionnaire budget ($coveredLabels).';
    } else {
      vsLabel = estimate.budgetKind == TripBudgetKind.firmCap
          ? '${formatDemoEgp(-vs)} under the firm cap for $coveredLabels.'
          : '${formatDemoEgp(-vs)} under the questionnaire budget for $coveredLabels.';
    }

    return Card(
      key: const Key('trip-preview-estimate'),
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Demo price estimate', style: theme.textTheme.titleMedium),
            const SizedBox(height: 4),
            Text(
              formatDemoEgp(estimate.totalEgp),
              key: const Key('trip-preview-estimate-total'),
              style: theme.textTheme.headlineSmall,
            ),
            if (estimate.coveredTotalEgp != null) ...[
              const SizedBox(height: 4),
              Text(
                'Estimated covered subtotal: '
                '${formatDemoEgp(estimate.coveredTotalEgp!)}',
                key: const Key('trip-preview-estimate-covered-total'),
                style: theme.textTheme.bodyMedium,
              ),
            ],
            if (unpricedLabels.isNotEmpty) ...[
              const SizedBox(height: 4),
              Text(
                'Fully unpriced covered categories: '
                '${unpricedLabels.join(', ')}.',
                key: const Key('trip-preview-estimate-unpriced'),
                style: theme.textTheme.bodySmall,
              ),
            ],
            if (partialLabels.isNotEmpty) ...[
              const SizedBox(height: 4),
              Text(
                'Partially estimated: ${partialLabels.join(', ')}'
                '${estimate.partiallyEstimatedCoveredCategories.contains(TripBudgetCategory.localTransport) && estimate.airportTransfersTotalEgp != null ? ' (airport transfer estimate only; other local rides unpriced)' : ''}.',
                key: const Key('trip-preview-estimate-partial'),
                style: theme.textTheme.bodySmall,
              ),
            ],
            const SizedBox(height: 8),
            Text(
              vsLabel,
              key: const Key('trip-preview-estimate-vs-budget'),
              style: theme.textTheme.bodyMedium,
            ),
            const SizedBox(height: 12),
            Text('Breakdown', style: theme.textTheme.titleSmall),
            const SizedBox(height: 6),
            Text(
              'Flights: ${formatDemoEgp(estimate.flightTotalEgp)}',
              key: const Key('trip-preview-estimate-flights'),
            ),
            Text(
              'Lodging: ${formatDemoEgp(estimate.lodgingTotalEgp)}',
              key: const Key('trip-preview-estimate-lodging'),
            ),
            Text(
              'Activities: ${formatDemoEgp(estimate.activitiesTotalEgp)}',
              key: const Key('trip-preview-estimate-activities'),
            ),
            if (estimate.airportTransfersTotalEgp case final transferTotal?)
              Text(
                'Airport transfers: ${formatDemoEgp(transferTotal)}',
                key: const Key('trip-preview-estimate-airport-transfers'),
              ),
            const SizedBox(height: 8),
            Text(
              'Excluded from this demo estimate: taxes and fees, local '
              'transportation within the city beyond the airport-transfer '
              'example, meals and drinks not listed as priced activities, '
              'travel insurance, tips, and any live booking or inventory costs.',
              style: theme.textTheme.bodySmall,
            ),
            if (onEditBudget != null)
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton(
                  key: const Key('trip-preview-edit-budget'),
                  onPressed: onEditBudget,
                  child: const Text('Edit budget'),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

String _priceChange(int delta, {required bool selected}) {
  if (selected) return '';
  if (delta == 0) return ' · No change to trip total';
  final sign = delta < 0 ? '−' : '+';
  return ' · $sign${formatDemoEgp(delta.abs())} to trip total';
}

class _HotelTile extends StatelessWidget {
  const _HotelTile({
    required this.option,
    required this.selectedSlug,
    required this.suggestedSlug,
    required this.nights,
    required this.selectedStayTotal,
    required this.onSelect,
  });

  final DemoHotelOption option;
  final String selectedSlug;
  final String suggestedSlug;
  final int nights;
  final int selectedStayTotal;
  final ValueChanged<String> onSelect;

  @override
  Widget build(BuildContext context) {
    final place = demoPlaceBySlug(option.slug)!;
    final selected = option.slug == selectedSlug;
    final suggested = option.slug == suggestedSlug;
    final stayTotal = demoHotelRateEgpPerNight(option.tier) * nights;
    return RadioListTile<String>(
      key: Key('trip-hotel-${option.slug}'),
      dense: true,
      contentPadding: EdgeInsets.zero,
      title: Text(
        suggested ? '${place.nameEn} (suggested)' : place.nameEn,
      ),
      subtitle: Text(
        '${place.shortDescriptionEn}\n'
        '${formatDemoEgp(stayTotal)} for the stay'
        '${_priceChange(stayTotal - selectedStayTotal, selected: selected)}',
      ),
      value: option.slug,
      groupValue: selectedSlug,
      onChanged: (value) {
        if (value != null) onSelect(value);
      },
      selected: selected,
    );
  }
}

class _TripCoverage extends StatelessWidget {
  const _TripCoverage({
    required this.includesDomesticFlights,
    required this.activities,
    required this.onPreviewTripMode,
  });

  final bool includesDomesticFlights;
  final Set<String> activities;
  final VoidCallback? onPreviewTripMode;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      key: const Key('trip-preview-coverage'),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Inclusions', style: theme.textTheme.titleMedium),
            const SizedBox(height: 8),
            const Text('• International flights'),
            if (includesDomesticFlights) const Text('• Domestic flights'),
            const Text('• Accommodation'),
            const Text('• Airport transfers'),
            const Text('• Visa assistance'),
            const Text('• Activities selected in your itinerary'),
            for (final activity in activities)
              Padding(
                padding: const EdgeInsetsDirectional.only(start: 16),
                child: Text('• $activity'),
              ),
            const SizedBox(height: 12),
            Text('Trip Mode', style: theme.textTheme.titleSmall),
            const Text(
              'Your travel companion for your day-by-day itinerary, trip '
              'alerts, and a chatbot for questions on the go.',
            ),
            const SizedBox(height: 4),
            Text(
              'Preview your current itinerary in Trip Mode without saving or '
              'checking out. Trip alerts and Travel chat are planned features.',
              style: theme.textTheme.bodySmall,
            ),
            const SizedBox(height: 12),
            FilledButton(
              key: const Key('trip-preview-open-trip-mode'),
              onPressed: onPreviewTripMode,
              child: const Text('Preview Trip Mode'),
            ),
            const SizedBox(height: 16),
            Text('Exclusions', style: theme.textTheme.titleMedium),
            const SizedBox(height: 8),
            const Text('• Meals and drinks. See suggestions in each day.'),
            const Text('• Shopping and personal expenses'),
            const Text('• Local transportation within the city'),
          ],
        ),
      ),
    );
  }
}

class _DayCard extends StatelessWidget {
  const _DayCard({
    required this.day,
    required this.destinationSlug,
    required this.activityPicker,
    required this.includedActivitySlugs,
    required this.travelers,
    required this.coverForSlug,
    required this.onRemove,
    required this.onRestore,
    required this.onRemoveScheduled,
    required this.onReorder,
    required this.moveTargets,
    required this.onMove,
  });

  final TripPreviewDay day;
  final String destinationSlug;
  final Widget activityPicker;
  final Set<String> includedActivitySlugs;
  final int travelers;
  final Widget? Function(String slug, {Key? key}) coverForSlug;
  final ValueChanged<String> onRemove;
  final ValueChanged<String> onRestore;
  final ValueChanged<String>? onRemoveScheduled;
  final void Function(int, int)? onReorder;
  final List<TripPreviewDay> moveTargets;
  final void Function(TripPreviewStop, int) onMove;

  @override
  Widget build(BuildContext context) {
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
    return Card(
      key: Key('trip-preview-day-${day.dayNumber}'),
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              day.title,
              style: Theme.of(context).textTheme.titleMedium,
            ),
            if (day.note != null) ...[
              const SizedBox(height: 4),
              Text(
                day.note!,
                key: Key('trip-preview-day-note-${day.dayNumber}'),
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
            const SizedBox(height: 12),
            if (day.stops.isEmpty)
              Text(
                'Open time — explore at your pace.',
                key: Key('trip-preview-day-${day.dayNumber}-open'),
                style: Theme.of(context).textTheme.bodyMedium,
              )
            else
              ...day.stops.asMap().entries.map((entry) {
                final index = entry.key;
                final stop = entry.value;
                return _StopBlock(
                  key: Key('trip-stop-${stop.place.slug}'),
                  stop: stop,
                  included: includedActivitySlugs.contains(stop.place.slug),
                  travelers: travelers,
                  cover: coverForSlug(
                    stop.place.slug,
                    key: Key('trip-stop-cover-${stop.place.slug}'),
                  ),
                  onRemove: onRemove,
                  onRestore: onRestore,
                  onRemoveScheduled: onRemoveScheduled,
                  showReorder: day.stops.length > 1,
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
            activityPicker,
            const SizedBox(height: 12),
            Text(
              'Food suggestions',
              style: Theme.of(context).textTheme.titleSmall,
            ),
            Text(
              diningStops.isEmpty
                  ? suggestions[(day.dayNumber - 1) % suggestions.length]
                  : diningStops.join(', '),
              key: Key('trip-preview-day-${day.dayNumber}-food'),
            ),
          ],
        ),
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
    required this.cover,
    required this.onRemove,
    required this.onRestore,
    required this.onRemoveScheduled,
    required this.showReorder,
    required this.onMoveUp,
    required this.onMoveDown,
    required this.moveTargets,
    required this.onMove,
  });

  final TripPreviewStop stop;
  final bool included;
  final int travelers;
  final Widget? cover;
  final ValueChanged<String> onRemove;
  final ValueChanged<String> onRestore;
  final ValueChanged<String>? onRemoveScheduled;
  final bool showReorder;
  final VoidCallback? onMoveUp;
  final VoidCallback? onMoveDown;
  final List<TripPreviewDay> moveTargets;
  final ValueChanged<int> onMove;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final place = stop.place;
    final priced = isPricedDemoActivity(place);
    final rate = demoActivityRateForSlug(place.slug);
    final removed = priced && !included;

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              if (cover != null) ...[
                cover!,
                const SizedBox(width: 12),
              ],
              Expanded(
                child: Text(
                  stop.roleLabel == TripPreviewStop.unscheduledRole
                      ? place.nameEn
                      : '${stop.roleLabel} · ${place.nameEn}',
                  style: theme.textTheme.titleSmall?.copyWith(
                    decoration: removed ? TextDecoration.lineThrough : null,
                  ),
                ),
              ),
              if (showReorder) ...[
                IconButton(
                  key: Key('trip-stop-up-${place.slug}'),
                  tooltip: 'Move ${place.nameEn} earlier in the day',
                  onPressed: onMoveUp,
                  icon: const Icon(Icons.arrow_upward),
                ),
                IconButton(
                  key: Key('trip-stop-down-${place.slug}'),
                  tooltip: 'Move ${place.nameEn} later in the day',
                  onPressed: onMoveDown,
                  icon: const Icon(Icons.arrow_downward),
                ),
              ],
            ],
          ),
          const SizedBox(height: 2),
          Text(
            place.shortDescriptionEn,
            style: theme.textTheme.bodyMedium,
          ),
          Text(place.category, style: theme.textTheme.bodySmall),
          if (moveTargets.isNotEmpty)
            PopupMenuButton<int>(
              key: Key('trip-stop-move-${place.slug}'),
              tooltip: 'Move ${place.nameEn} to another day',
              onSelected: onMove,
              itemBuilder: (_) => [
                for (final day in moveTargets)
                  PopupMenuItem(
                    key: Key('trip-stop-move-to-${day.dayNumber}'),
                    value: day.dayNumber,
                    child: Text(day.title),
                  ),
              ],
              child: const Padding(
                padding: EdgeInsets.symmetric(vertical: 12, horizontal: 8),
                child: Text('Move to day'),
              ),
            ),
          if (priced && rate != null) ...[
            const SizedBox(height: 4),
            Text(
              'Demo ${formatDemoEgp(rate)} per traveler'
              '${included ? ' · ${formatDemoEgp(rate * travelers)} for group' : ''}',
              key: Key('trip-activity-price-${place.slug}'),
              style: theme.textTheme.bodySmall,
            ),
            if (place.activityDescriptionEn case final description?)
              ExpansionTile(
                key: Key('trip-activity-details-${place.slug}'),
                tilePadding: EdgeInsets.zero,
                expandedAlignment: Alignment.centerLeft,
                expandedCrossAxisAlignment: CrossAxisAlignment.start,
                title:
                    Text('Activity details', style: theme.textTheme.labelLarge),
                children: [
                  if (place.area case final area?)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 4),
                      child: Text(area, style: theme.textTheme.titleSmall),
                    ),
                  Text(description),
                  const SizedBox(height: 6),
                  Text(
                    'Confirm the duration, meeting point, and what to bring with the activity provider.',
                    style: theme.textTheme.bodySmall,
                  ),
                ],
              ),
            const SizedBox(height: 4),
            if (included)
              TextButton(
                key: Key('trip-activity-remove-${place.slug}'),
                onPressed: () => onRemove(place.slug),
                child: const Text('Remove from estimate'),
              )
            else
              TextButton(
                key: Key('trip-activity-add-${place.slug}'),
                onPressed: () => onRestore(place.slug),
                child: const Text('Add back to estimate'),
              ),
            TextButton(
              key: Key('trip-activity-remove-scheduled-${place.slug}'),
              onPressed: onRemoveScheduled == null
                  ? null
                  : () => onRemoveScheduled!(place.slug),
              child: const Text('Remove from itinerary'),
            ),
          ],
        ],
      ),
    );
  }
}
