import 'planner_rollout.dart';
import 'thailand_expansion_demo_screen.dart';
import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../auth/traveler_session.dart';
import '../../theme/helm_theme.dart';
import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import '../../theme/helm_wordmark.dart';
import '../../discover/destination_group.dart';
import 'overnight_stops.dart';
import 'published_catalog.dart';
import 'route_intent_screen.dart';
import 'thailand_trip_preview.dart';
import 'suggested_route.dart';
import 'trip_answers.dart';
import 'trip_flow_routes.dart';
import 'trip_planner.dart';
import 'phuket_planner_eligibility.dart';
import 'phuket_trip_preview.dart';
import 'trip_planner_destination_eligibility.dart';
import 'trip_preview_draft.dart';
import 'trip_preview_screen.dart';
import 'trip_egp_input.dart';
import 'trip_questionnaire_budget_step.dart';
import 'trip_questionnaire_constraints_step.dart';
import 'trip_questionnaire_destination_step.dart';
import 'trip_questionnaire_feel_step.dart';
import 'trip_questionnaire_progress.dart';
import 'trip_questionnaire_when_step.dart';
import 'trip_questionnaire_who_step.dart';
import '../money_takes_you/money_budget.dart';
import '../money_takes_you/money_takes_you_entry_screen.dart';
import '../money_takes_you/money_takes_you_options_screen.dart';

/// Collects Build trip answers and opens a local Trip preview.
class TripQuestionnaireScreen extends StatefulWidget {
  const TripQuestionnaireScreen({
    super.key,
    required this.auth,
    required this.apiClient,
    required this.initialAnswers,
    required this.onAnswersChanged,
    this.returnAnswersOnSubmit = false,
    this.initialStep = 0,
    this.draftId,
    this.onDraftIdChanged,
    this.onExitToExplore,
    this.onOpenTrips,
    this.onViewBookingInTrips,
    this.onDraftsChanged,
    this.allowDemoStaffConfirmation = false,
    this.budgetFirst = false,
  });

  final TravelerAuth auth;
  final HelmApiClient apiClient;
  final TripAnswers initialAnswers;
  final ValueChanged<TripAnswers> onAnswersChanged;

  /// When true, a valid submit pops [TripAnswers] instead of opening preview.
  final bool returnAnswersOnSubmit;

  /// 0-based questionnaire step to open on (clamped to the valid range).
  /// Used for direct edits from Trip preview (pace, budget, reservations).
  final int initialStep;

  /// Optional draft id when continuing an already-saved preview.
  final String? draftId;
  final ValueChanged<String?>? onDraftIdChanged;
  final VoidCallback? onExitToExplore;
  final VoidCallback? onOpenTrips;
  final ValueChanged<DemoTripBooking>? onViewBookingInTrips;
  final VoidCallback? onDraftsChanged;
  final bool allowDemoStaffConfirmation;

  /// Money Takes You: skip destination, keep entered budget, compare options.
  final bool budgetFirst;

  @override
  State<TripQuestionnaireScreen> createState() =>
      _TripQuestionnaireScreenState();
}

class _TripQuestionnaireScreenState extends State<TripQuestionnaireScreen> {
  static const _stepCount = 6;

  late final TextEditingController _budgetController;
  late final TextEditingController _adultsController;
  late final TextEditingController _childrenController;
  late final TextEditingController _nightsController;
  late final TextEditingController _dietaryController;
  late final TextEditingController _accessibilityController;
  late final TextEditingController _maxDriveController;

  late TripAnswers _answers;
  late List<TextEditingController> _childAgeControllers;
  TripAnswersValidation? _validation;
  String? _stepError;
  late int _step;
  late int _boundGeneration;
  late String? _boundUserId;
  late String? _draftId;

  /// Exact preview [Route] from [_preview]; cleared when that route completes.
  Route<void>? _activePreviewRoute;

  @override
  void initState() {
    super.initState();
    final initial = _hydrate(widget.initialAnswers);
    _answers = initial;
    _budgetController = TextEditingController(
      text: TripEgpInput.format(initial.budgetEgp),
    );
    // Controller matches the hydrated count before the first frame, including
    // the solo adult committed for a fresh questionnaire.
    _adultsController = TextEditingController(
      text: initial.resolvedAdultCount > 0
          ? initial.resolvedAdultCount.toString()
          : '',
    );
    _childrenController = TextEditingController(
      text: initial.childCount.toString(),
    );
    _nightsController = TextEditingController(
      text: initial.nights?.toString() ?? '',
    );
    _dietaryController = TextEditingController(text: initial.dietaryNeeds);
    _accessibilityController =
        TextEditingController(text: initial.accessibilityNeeds);
    _maxDriveController = TextEditingController(
      text: initial.maxDriveTimeHours?.toString() ?? '',
    );
    _childAgeControllers = [
      for (final age in initial.childAges)
        TextEditingController(text: age.toString()),
    ];
    _syncChildAgeControllers(initial.childCount);
    // Explore → Bali area → route intent already chose the destination; start
    // at When. Money Takes You also skips destination. Preview direct-edits
    // and Create-my-journey keep step 0.
    final skipDestination = widget.budgetFirst ||
        (widget.initialStep == 0 &&
            !widget.returnAnswersOnSubmit &&
            initial.routeIntent != null &&
            (initial.originatingAreaSlug != null ||
                initial.destinationGroupId != null) &&
            (initial.destination == TripDestinationChoice.ubud ||
                initial.destination == TripDestinationChoice.thailand));
    _step = (skipDestination ? 1 : widget.initialStep).clamp(0, _stepCount - 1);
    _boundGeneration = widget.auth.authGeneration;
    _boundUserId = widget.auth.session?.userId;
    _draftId = widget.draftId;
    widget.auth.sessionListenable.addListener(_onAuthChanged);
  }

  TripAnswers _hydrate(TripAnswers raw) {
    final interests = raw.interests.isEmpty
        ? {interestFromLifestyle(raw.lifestyle)}
        : raw.interests;
    // Unanswered party size is a fresh questionnaire. Commit one adult so the
    // WHO label and Continue read the same count. Explicit restored and
    // direct-edit counts, including children, are left as given.
    final adults = raw.adultCount ?? raw.travelerCount ?? 1;
    // Fresh questionnaire starts balanced; saved/edited answers keep pace.
    final fresh = raw.nights == null && raw.travelerCount == null;
    return inertFirmConstraintsIfNothingSpecific(
      raw.copyWith(
        interests: interests,
        adultCount: adults,
        travelerCount: adults + raw.childCount,
        lifestyle: lifestyleFromInterest(interests.first),
        pace: fresh ? TripPace.balanced : raw.pace,
      ),
    );
  }

  @override
  void dispose() {
    widget.auth.sessionListenable.removeListener(_onAuthChanged);
    _budgetController.dispose();
    _adultsController.dispose();
    _childrenController.dispose();
    _nightsController.dispose();
    _dietaryController.dispose();
    _accessibilityController.dispose();
    _maxDriveController.dispose();
    for (final c in _childAgeControllers) {
      c.dispose();
    }
    super.dispose();
  }

  void _onAuthChanged() {
    final session = widget.auth.session;
    final generationChanged = widget.auth.authGeneration != _boundGeneration;
    final identityChanged = session?.userId != _boundUserId;
    if (!identityChanged && !generationChanged) return;
    if (!mounted) return;
    final navigator = Navigator.of(context);
    final preview = _activePreviewRoute;
    if (preview != null && preview.isActive) {
      navigator.removeRoute(preview);
    }
    _activePreviewRoute = null;
    final self = ModalRoute.of(context);
    if (self != null && self.isActive) {
      navigator.removeRoute(self);
    }
  }

  void _syncChildAgeControllers(int childCount) {
    while (_childAgeControllers.length < childCount) {
      _childAgeControllers.add(TextEditingController());
    }
    while (_childAgeControllers.length > childCount) {
      _childAgeControllers.removeLast().dispose();
    }
  }

  TripAnswers _collectAnswers() {
    final adults = int.tryParse(_adultsController.text.trim());
    final children = int.tryParse(_childrenController.text.trim()) ?? 0;
    final ages = <int>[];
    for (var i = 0; i < children && i < _childAgeControllers.length; i++) {
      final age = int.tryParse(_childAgeControllers[i].text.trim());
      if (age != null) ages.add(age);
    }
    final nothingSpecific = _answers.nothingSpecific;
    final maxDrive =
        nothingSpecific ? null : int.tryParse(_maxDriveController.text.trim());
    final interests = _answers.interests.isEmpty
        ? {interestFromLifestyle(_answers.lifestyle)}
        : _answers.interests;

    final collected = inertFirmConstraintsIfNothingSpecific(
      TripAnswers(
        budgetEgp: widget.budgetFirst
            ? _answers.budgetEgp
            : TripEgpInput.parse(_budgetController.text),
        budgetEnteredEgp: _answers.budgetEnteredEgp,
        budgetEntryMode: _answers.budgetEntryMode,
        destination: _answers.destination,
        travelerCount: adults == null ? null : adults + children,
        lifestyle: lifestyleFromInterest(interests.first),
        nights: int.tryParse(_nightsController.text.trim()) ?? _answers.nights,
        amenities: {..._answers.amenities},
        departureCity: _answers.departureCity,
        departureCityId: _answers.departureCityId,
        savedDepartureAirportCode: _answers.savedDepartureAirportCode,
        dateMode: _answers.dateMode,
        exactStartDate: _answers.exactStartDate,
        exactEndDate: _answers.exactEndDate,
        flexibleStartDate: _answers.flexibleStartDate,
        flexibleEndDate: _answers.flexibleEndDate,
        preferredMonth: _answers.preferredMonth,
        arrivalTimeMinutes: _answers.arrivalTimeMinutes,
        departureTimeMinutes: _answers.departureTimeMinutes,
        adultCount: adults,
        childCount: children,
        childAges: ages,
        budgetKind: _answers.budgetKind,
        budgetCategories: {
          ...withPlannerRequiredCoverage(_answers).budgetCategories,
        },
        interests: interests,
        pace: _answers.pace,
        nothingSpecific: nothingSpecific,
        mustSeePlaces: nothingSpecific ? const {} : {..._answers.mustSeePlaces},
        fixedReservations: nothingSpecific
            ? ''
            : (_answers.reservationItems.isEmpty
                ? _answers.fixedReservations
                : _answers.reservationItems
                    .map((e) => e.displayLabel)
                    .join('; ')),
        reservationItems:
            nothingSpecific ? const [] : [..._answers.reservationItems],
        dietaryNeeds: nothingSpecific ? '' : _dietaryController.text,
        accessibilityNeeds:
            nothingSpecific ? '' : _accessibilityController.text,
        maxDriveTimeHours: maxDrive,
        transportPreferences: {..._answers.transportPreferences},
        destinationGroupId: _answers.destinationGroupId,
        originatingAreaSlug: _answers.originatingAreaSlug,
        routeIntent: _answers.routeIntent,
        selectedAreaSlugs: [..._answers.selectedAreaSlugs],
      ),
    );
    if (!widget.budgetFirst) return collected;
    final synced = syncGroupBudgetFromEntry(collected);
    _budgetController.text = TripEgpInput.format(synced.budgetEgp);
    return synced;
  }

  void _persistAnswers([TripAnswers? answers]) {
    final next = answers ?? _collectAnswers();
    _answers = next;
    widget.onAnswersChanged(next);
  }

  void _updateFromPreview(TripAnswers answers) {
    if (!mounted) return;
    final hydrated = _hydrate(answers);
    _budgetController.text = TripEgpInput.format(hydrated.budgetEgp);
    _adultsController.text = hydrated.resolvedAdultCount.toString();
    _childrenController.text = hydrated.childCount.toString();
    _nightsController.text = hydrated.nights?.toString() ?? '';
    _dietaryController.text = hydrated.dietaryNeeds;
    _accessibilityController.text = hydrated.accessibilityNeeds;
    _maxDriveController.text = hydrated.maxDriveTimeHours?.toString() ?? '';
    _syncChildAgeControllers(hydrated.childCount);
    for (var i = 0; i < hydrated.childAges.length; i++) {
      _childAgeControllers[i].text = hydrated.childAges[i].toString();
    }
    setState(() {
      _answers = hydrated;
      _step = 0;
      _validation = null;
      _stepError = null;
    });
    _persistAnswers(hydrated);
  }

  bool _validateCurrentStep() {
    final answers = _collectAnswers();
    _persistAnswers(answers);
    String? error;
    switch (_step) {
      case 0:
        error = null;
      case 1:
        final validation = validateTripAnswers(answers, now: DateTime.now());
        error = validation.nightsError ?? validation.datesError;
      case 2:
        final validation = validateTripAnswers(answers, now: DateTime.now());
        error = validation.travelersError ?? validation.childrenError;
      case 3:
        error = validateTripAnswers(answers, now: DateTime.now()).budgetError ??
            departureCityError(answers);
      case 4:
        if (answers.interests.isEmpty) {
          error = 'Choose at least one interest.';
        } else {
          error =
              validateTripAnswers(answers, now: DateTime.now()).interestsError;
        }
      case 5:
        error = null;
    }
    setState(() => _stepError = error);
    return error == null;
  }

  /// Hands Surprise me into the shared Money Takes You budget-first path.
  Future<void> _openMoneyTakesYouFromSurprise() async {
    final seed = _collectAnswers();
    _persistAnswers(seed);
    final entryResult = await Navigator.of(context).push<TripAnswers>(
      MaterialPageRoute<TripAnswers>(
        settings: const RouteSettings(name: 'money-takes-you-budget'),
        builder: (_) => MoneyTakesYouEntryScreen(
          initialAnswers: seed,
          onContinue: (next) => Navigator.of(context).pop(next),
        ),
      ),
    );
    if (!mounted || entryResult == null) return;
    _persistAnswers(entryResult);
    await Navigator.of(context).pushReplacement(
      MaterialPageRoute<void>(
        settings: const RouteSettings(name: tripQuestionnaireRouteName),
        builder: (_) => TripQuestionnaireScreen(
          auth: widget.auth,
          apiClient: widget.apiClient,
          initialAnswers: entryResult,
          budgetFirst: true,
          draftId: _draftId,
          onDraftIdChanged: widget.onDraftIdChanged,
          allowDemoStaffConfirmation: widget.allowDemoStaffConfirmation,
          onExitToExplore: widget.onExitToExplore,
          onOpenTrips: widget.onOpenTrips,
          onViewBookingInTrips: widget.onViewBookingInTrips,
          onDraftsChanged: widget.onDraftsChanged,
          onAnswersChanged: widget.onAnswersChanged,
        ),
      ),
    );
  }

  Future<void> _goNext() async {
    if (!_validateCurrentStep()) return;
    // Surprise me → existing Money Takes You budget-first compare flow.
    if (_step == 0 &&
        !widget.budgetFirst &&
        _answers.destination == TripDestinationChoice.surprise) {
      await _openMoneyTakesYouFromSurprise();
      return;
    }
    // From Build-tab entry, collect Bali route intent right after destination.
    if (_step == 0 &&
        (_answers.destination == TripDestinationChoice.ubud ||
            _answers.destination == TripDestinationChoice.thailand) &&
        _answers.routeIntent == null) {
      final isThailand = _answers.destination == TripDestinationChoice.thailand;
      final group = destinationGroupById(
        isThailand ? 'thailand' : (_answers.destinationGroupId ?? 'bali'),
      );
      final result = await Navigator.of(context).push<TripAnswers>(
        MaterialPageRoute<TripAnswers>(
          settings: const RouteSettings(name: 'route-intent'),
          builder: (_) => RouteIntentScreen(
            initialAnswers: _answers.copyWith(
              destinationGroupId: isThailand
                  ? 'thailand'
                  : (_answers.destinationGroupId ?? 'bali'),
              originatingAreaSlug: _answers.originatingAreaSlug ??
                  (isThailand ? 'bangkok' : 'ubud'),
            ),
            eligibleAreaSlugs: isThailand
                ? (group?.plannableMemberSlugs.toList() ??
                    const ['bangkok', 'phuket'])
                : (group?.memberSlugs ?? const ['ubud']),
            apiClient: widget.apiClient,
            groupLabel: group?.labelEn ?? (isThailand ? 'Thailand' : 'Bali'),
          ),
        ),
      );
      if (!mounted) return;
      if (result == null) return;
      setState(() {
        _answers = result;
        _step = 1;
        _stepError = null;
      });
      _persistAnswers(result);
      return;
    }
    if (_step < _stepCount - 1) {
      setState(() {
        _step += 1;
        _stepError = null;
      });
      return;
    }
    _preview();
  }

  /// From preview direct-edit / return-answers mode, submit without walking
  /// every remaining step when the current step is valid.
  void _updatePreviewFromEdit() {
    if (!_validateCurrentStep()) return;
    _preview();
  }

  void _goBack() {
    if (_step == 0) {
      Navigator.of(context).maybePop();
      return;
    }
    setState(() {
      _step -= 1;
      _stepError = null;
    });
  }

  void _cancelEdit() {
    Navigator.of(context).maybePop();
  }

  Future<void> _preview() async {
    final answers = normalizeTripAnswers(_collectAnswers());
    _persistAnswers(answers);
    final validation = validateTripAnswers(answers, now: DateTime.now());
    final departureError = departureCityError(answers);
    setState(() {
      _validation = validation;
      _stepError = departureError;
    });
    if (!validation.isValid || departureError != null) {
      if (validation.budgetError != null || departureError != null) {
        setState(() => _step = 3);
      } else if (validation.travelersError != null ||
          validation.childrenError != null) {
        setState(() => _step = 2);
      } else if (validation.nightsError != null ||
          validation.datesError != null) {
        setState(() => _step = 1);
      } else if (validation.interestsError != null) {
        setState(() => _step = 4);
      }
      return;
    }

    if (widget.returnAnswersOnSubmit) {
      Navigator.of(context).pop<TripAnswers>(answers);
      return;
    }

    if (widget.budgetFirst) {
      await Navigator.of(context).push<void>(
        MaterialPageRoute<void>(
          settings: const RouteSettings(name: 'money-takes-you-options'),
          builder: (_) => MoneyTakesYouOptionsScreen(
            auth: widget.auth,
            apiClient: widget.apiClient,
            answers: syncGroupBudgetFromEntry(answers),
            draftId: _draftId,
            onDraftIdChanged: (id) {
              _draftId = id;
              widget.onDraftIdChanged?.call(id);
            },
            onAnswersChanged: _updateFromPreview,
            onExitToExplore: widget.onExitToExplore,
            onOpenTrips: widget.onOpenTrips,
            onViewBookingInTrips: widget.onViewBookingInTrips,
            onDraftsChanged: widget.onDraftsChanged,
            allowDemoStaffConfirmation: widget.allowDemoStaffConfirmation,
            onEditBudget: () {
              Navigator.of(context).pop();
              Navigator.of(context).maybePop();
            },
            onEditTripDetails: () {
              Navigator.of(context).pop();
              setState(() {
                _step = 1;
                _stepError = null;
              });
            },
          ),
        ),
      );
      return;
    }

    // Rules-based route calculation stays separate from UI so a future AI
    // planner can replace buildSuggestedRoute without changing this handoff.
    if (PlannerRollout.isThailandExpansionDemoEnabled &&
        answers.destination == TripDestinationChoice.thailand) {
      final cities = thailandDemoCities(answers);
      if (cities.contains('krabi')) {
        if (answers.selectedAreaSlugs.any((city) => !cities.contains(city))) {
          setState(() => _stepError = 'Choose Bangkok, Krabi, or Phuket for this sample route.');
          return;
        }
        final date = answers.exactStartDate;
        final nights = answers.nights;
        if (answers.dateMode != TripDateMode.exactDates || date == null ||
            nights == null || nights < cities.length || nights > 14) {
          setState(() => _stepError =
              'Choose exact dates and at least one night per city (up to 14 nights).');
          return;
        }
        if (widget.auth.session == null) {
          setState(() => _stepError = 'Sign in to save a Thailand trip preview.');
          return;
        }
        await Navigator.of(context).push<void>(MaterialPageRoute(
          settings: const RouteSettings(name: tripPreviewRouteName),
          builder: (_) => ThailandExpansionDemoScreen(
            apiClient: widget.apiClient, auth: widget.auth,
            request: thailandDemoRequest(answers, cities, date, nights),
            onOpenTrips: widget.onOpenTrips,
            onDraftsChanged: widget.onDraftsChanged,
          ),
        ));
        return;
      }
    }
    if (isPhuketPlannerBuild(answers)) {
      final comboGate = thailandComboExactDatesGateMessage(answers);
      if (comboGate != null) {
        setState(() {
          _stepError = comboGate;
        });
        return;
      }
      final session = widget.auth.session;
      if (session == null) {
        setState(() {
          _stepError = isThailandComboBuild(answers)
              ? 'Sign in to plan Bangkok → Phuket with HELM.'
              : 'Sign in to plan Thailand with HELM.';
        });
        return;
      }
      await Navigator.of(context).push<void>(
        MaterialPageRoute<void>(
          settings: const RouteSettings(name: tripPreviewRouteName),
          builder: (_) => PhuketTripPreview(
            answers: answers,
            apiClient: widget.apiClient,
            auth: widget.auth,
            draftId: _draftId,
            onDraftIdChanged: (id) {
              _draftId = id;
              widget.onDraftIdChanged?.call(id);
            },
            onExitToExplore: widget.onExitToExplore,
            onOpenTrips: widget.onOpenTrips,
            onDraftsChanged: widget.onDraftsChanged,
          ),
        ),
      );
      return;
    }
    if (answers.destination == TripDestinationChoice.thailand) {
      await Navigator.of(context).push<void>(MaterialPageRoute(
        settings: const RouteSettings(name: tripPreviewRouteName),
        builder: (_) => ThailandTripPreview(
          answers: answers,
          apiClient: widget.apiClient,
          auth: widget.auth,
          draftId: _draftId,
          onDraftIdChanged: (id) {
            _draftId = id;
            widget.onDraftIdChanged?.call(id);
          },
          onExitToExplore: widget.onExitToExplore,
          onOpenTrips: widget.onOpenTrips,
          onViewBookingInTrips: widget.onViewBookingInTrips,
          onDraftsChanged: widget.onDraftsChanged,
        ),
      ));
      return;
    }
    var plan = planDemoTrip(answers);
    SuggestedRouteProposal? routeProposal;
    if (answers.destination == TripDestinationChoice.ubud &&
        (answers.nights ?? 0) >= 1) {
      var publishedSlugs = const <String>{};
      try {
        final coverage = await loadPublishedCatalogCoverage(
          widget.apiClient,
          primaryDestinationSlug: 'ubud',
          companionDestinationSlugs: baliCompanionDestinationSlugs,
        );
        publishedSlugs = coverage.slugs;
      } catch (_) {
        // Offline / thin staging: still open preview with demo lodging rules.
      }
      if (!mounted) return;
      routeProposal = buildSuggestedRoute(
        answers: answers,
        publishedSlugs: publishedSlugs,
        primaryLodgingSlug: plan.staySuggestion.slug,
      );
    }

    if (!mounted) return;
    if (routeProposal != null && routeProposal.isBlocked) {
      final reason = routeProposal.blockedReason!.trim();
      setState(() {
        _step = 0;
        _stepError = reason;
      });
      return;
    }
    final overnightStops =
        routeProposal?.overnightStops ?? const <OvernightStop>[];
    final keepOvernightStops = overnightStops.length > 1 ||
        (overnightStops.length == 1 &&
            (overnightStops.first.areaLabel ?? '').trim().toLowerCase() !=
                'ubud');
    if (routeProposal != null) {
      plan = applySuggestedDayVisitsToPlan(
        plan,
        routeProposal.dayVisits,
        overnightStops: overnightStops,
      );
      // Keep single-Ubud day titles unchanged so Trip Mode / short trips stay
      // on the existing "Day N of M" copy; label multi-base and non-Ubud stays.
      if (keepOvernightStops) {
        plan = applyOvernightLabelsToPlan(plan, overnightStops);
      }
    }
    final primaryHotelSlug = overnightStops.isNotEmpty
        ? overnightStops.first.lodgingSlug
        : plan.staySuggestion.slug;
    final route = MaterialPageRoute<void>(
      settings: const RouteSettings(name: tripPreviewRouteName),
      builder: (_) => TripPreviewScreen(
        plan: plan,
        auth: widget.auth,
        apiClient: widget.apiClient,
        draftId: _draftId,
        initialHotelSlug: primaryHotelSlug,
        initialOvernightStops: keepOvernightStops ? overnightStops : const [],
        routeAdjustmentNote: routeProposal?.adjustmentNote,
        sparseCoverageNote: routeProposal?.sparseCoverageNote,
        onAnswersChanged: _updateFromPreview,
        allowDemoStaffConfirmation: widget.allowDemoStaffConfirmation,
        onExitToExplore: widget.onExitToExplore,
        onOpenTrips: widget.onOpenTrips,
        onViewBookingInTrips: widget.onViewBookingInTrips,
        onDraftsChanged: widget.onDraftsChanged,
        onDraftIdChanged: (id) {
          _draftId = id;
          widget.onDraftIdChanged?.call(id);
        },
      ),
    );
    _activePreviewRoute = route;
    try {
      await Navigator.of(context).push<void>(route);
    } finally {
      if (identical(_activePreviewRoute, route)) {
        _activePreviewRoute = null;
      }
    }
  }

  static const _sectionLabels = <String>[
    'DESTINATION',
    'WHEN',
    'WHO',
    'BUDGET',
    'PREFERENCES',
    'THE FINER DETAILS',
  ];

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final editingFromPreview = widget.returnAnswersOnSubmit;
    final onLastStep = _step == _stepCount - 1;
    final showUpdatePreview = editingFromPreview || onLastStep;
    final scaler = MediaQuery.textScalerOf(context);
    final fontSize = theme.textTheme.titleLarge?.fontSize ?? 22;
    final sideSlot = HelmTheme.minTapTarget.width;
    final titleSlot =
        HelmWordmark.titleSlotWidth(MediaQuery.sizeOf(context).width) -
            2 * sideSlot;
    final sectionLabel =
        _sectionLabels[_step.clamp(0, _sectionLabels.length - 1)];

    final surpriseDiscover = !widget.budgetFirst &&
        _step == 0 &&
        _answers.destination == TripDestinationChoice.surprise;
    final primaryLabel = showUpdatePreview
        ? (editingFromPreview
            ? 'Update preview'
            : (widget.budgetFirst ? 'See trip options' : 'See trip preview'))
        : (surpriseDiscover ? 'Discover my possibilities' : 'Continue');
    final primaryKey = Key(
      showUpdatePreview
          ? 'trip-preview-submit'
          : (surpriseDiscover
              ? 'trip-questionnaire-discover'
              : 'trip-questionnaire-next'),
    );
    final VoidCallback primaryAction = showUpdatePreview
        ? (editingFromPreview ? _updatePreviewFromEdit : _goNext)
        : _goNext;

    return Scaffold(
      resizeToAvoidBottomInset: true,
      appBar: AppBar(
        centerTitle: true,
        leadingWidth: sideSlot,
        leading: SizedBox(
          width: sideSlot,
          height: sideSlot,
          child: IconButton(
            key: const Key('trip-questionnaire-back'),
            icon: const Icon(Icons.arrow_back),
            tooltip: 'Back',
            onPressed: editingFromPreview ? _cancelEdit : _goBack,
          ),
        ),
        toolbarHeight: HelmWordmark.toolbarHeight(
          maxWidth: titleSlot,
          fontSize: fontSize,
          textScaler: scaler,
        ),
        title: MediaQuery(
          data: MediaQuery.of(context).copyWith(textScaler: scaler),
          child: const HelmWordmark(),
        ),
        actions: [
          SizedBox(width: sideSlot, height: sideSlot),
        ],
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(1),
          child: Divider(height: 1, thickness: 1, color: scheme.outlineVariant),
        ),
      ),
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Shared progress chrome — sits above the scroll region (not stacked
          // over it). Bottom padding + ClipRect below stop Fraunces titles and
          // scrolled content from painting into the meta row.
          Material(
            color: scheme.surface,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(
                HelmSpacing.screen,
                HelmSpacing.md,
                HelmSpacing.screen,
                HelmSpacing.sm,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  TripQuestionnaireProgress(
                    stepIndex: _step,
                    stepCount: _stepCount,
                  ),
                  const SizedBox(height: HelmSpacing.md),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          sectionLabel,
                          style: TextStyle(
                            color: scheme.onSurfaceVariant,
                            fontFamily: HelmFonts.outfit,
                            fontSize: HelmTypeSize.meta,
                            fontWeight: FontWeight.w500,
                            letterSpacing: 1.4,
                            height: 1.2,
                          ),
                        ),
                      ),
                      Text(
                        'Question ${_step + 1} of $_stepCount',
                        key: const Key('trip-questionnaire-step-label'),
                        style: TextStyle(
                          color: scheme.onSurfaceVariant,
                          fontFamily: HelmFonts.outfit,
                          fontSize: HelmTypeSize.meta,
                          fontWeight: FontWeight.w400,
                          height: 1.2,
                        ),
                      ),
                    ],
                  ),
                  if (_answers.areasSummaryLabel case final areas?) ...[
                    const SizedBox(height: HelmSpacing.sm),
                    Text(
                      'Planning: $areas',
                      key: const Key('trip-questionnaire-areas-summary'),
                      style: TextStyle(
                        color: scheme.onSurface,
                        fontFamily: HelmFonts.outfit,
                        fontSize: HelmTypeSize.meta,
                        fontWeight: FontWeight.w500,
                        height: 1.3,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          Expanded(
            child: ClipRect(
              child: SingleChildScrollView(
                key: const Key('trip-questionnaire'),
                keyboardDismissBehavior:
                    ScrollViewKeyboardDismissBehavior.onDrag,
                padding: const EdgeInsets.fromLTRB(
                  HelmSpacing.screen,
                  HelmSpacing.md,
                  HelmSpacing.screen,
                  HelmSpacing.xl,
                ),
                child: _buildStep(theme),
              ),
            ),
          ),
        ],
      ),
      bottomNavigationBar: Material(
        color: scheme.surface,
        elevation: 0,
        child: DecoratedBox(
          decoration: BoxDecoration(
            border: Border(
              top: BorderSide(color: scheme.outlineVariant),
            ),
          ),
          child: SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(
                HelmSpacing.screen,
                HelmSpacing.sm,
                HelmSpacing.screen,
                HelmSpacing.lg,
              ),
              // Header back arrow owns step-back / cancel; footer is full-width CTA.
              child: Row(
                children: [
                  if (editingFromPreview && !onLastStep) ...[
                    Expanded(
                      child: OutlinedButton(
                        key: const Key('trip-questionnaire-next'),
                        onPressed: _goNext,
                        child: const Text('Continue'),
                      ),
                    ),
                    const SizedBox(width: HelmSpacing.md),
                  ],
                  Expanded(
                    child: FilledButton(
                      key: primaryKey,
                      onPressed: primaryAction,
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              primaryLabel,
                              textAlign: TextAlign.start,
                            ),
                          ),
                          const Icon(Icons.arrow_forward, size: 18),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildStep(ThemeData theme) {
    switch (_step) {
      case 0:
        return _destinationStep(theme);
      case 1:
        return _whenStep();
      case 2:
        return _whoStep();
      case 3:
        return _budgetStep();
      case 4:
        return _feelStep();
      default:
        return _constraintsStep();
    }
  }

  Widget _stepIntro(ThemeData theme, String title, String body) {
    final scheme = theme.colorScheme;
    return Column(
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
        const SizedBox(height: HelmSpacing.sm),
        Text(
          body,
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.bodySmall,
            fontWeight: FontWeight.w400,
            height: 1.4,
          ),
        ),
        if (_stepError != null) ...[
          const SizedBox(height: HelmSpacing.md),
          Text(
            _stepError!,
            key: const Key('trip-questionnaire-step-error'),
            style: TextStyle(
              color: scheme.error,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.bodySmall,
              height: 1.35,
            ),
          ),
        ],
        const SizedBox(height: HelmSpacing.lg),
      ],
    );
  }

  Widget _destinationStep(ThemeData theme) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _stepIntro(
          theme,
          'Where are you dreaming of?',
          'Every great journey begins somewhere.',
        ),
        TripQuestionnaireDestinationStep(
          // Keep loads/selection across parent setState on destination change.
          key: const Key('trip-questionnaire-destination-step'),
          apiClient: widget.apiClient,
          selected: _answers.destination,
          selectedAreaSlug: _answers.originatingAreaSlug,
          onSelected: _selectDestination,
          onAreaSelected: _selectDestinationArea,
        ),
      ],
    );
  }

  void _selectDestinationArea(String slug) {
    final normalized = slug.trim().toLowerCase();
    if (normalized.isEmpty) {
      setState(() {
        _answers = _answers.copyWith(
          clearOriginatingAreaSlug: true,
          clearDestinationGroupId: true,
          clearRouteIntent: true,
          selectedAreaSlugs: const [],
        );
      });
      _persistAnswers();
      return;
    }
    final group = destinationGroupForSlug(normalized);
    if (group == null || !isTripPlannerDestinationSlugSupported(normalized)) {
      return;
    }
    setState(() {
      _answers = _answers.copyWith(
        originatingAreaSlug: normalized,
        destinationGroupId: group.id,
        clearRouteIntent: true,
        selectedAreaSlugs: const [],
      );
    });
    _persistAnswers();
  }

  void _selectDestination(TripDestinationChoice destination) {
    setState(() {
      if (destination != TripDestinationChoice.ubud &&
          destination != TripDestinationChoice.thailand) {
        _answers = _answers.copyWith(
          destination: destination,
          clearOriginatingAreaSlug: true,
          clearDestinationGroupId: true,
          clearRouteIntent: true,
          selectedAreaSlugs: const [],
        );
      } else {
        _answers = _answers.copyWith(
          destination: destination,
          destinationGroupId: _answers.destinationGroupId ?? 'bali',
          originatingAreaSlug: _answers.originatingAreaSlug ?? 'ubud',
          clearRouteIntent: true,
          selectedAreaSlugs: const [],
        );
      }
    });
    _persistAnswers();
  }

  Widget _whenStep() {
    return TripQuestionnaireWhenStep(
      answers: _answers,
      nightsError: _validation?.nightsError,
      datesError: _validation?.datesError,
      onAnswersChanged: (next) {
        setState(() {
          _answers = next;
          final nights = next.nights;
          _nightsController.text = nights?.toString() ?? '';
        });
        _persistAnswers(next);
      },
    );
  }

  Widget _whoStep() {
    return TripQuestionnaireWhoStep(
      answers: _answers,
      travelersError: _validation?.travelersError,
      childrenError: _validation?.childrenError,
      stepError: _stepError,
      onAnswersChanged: (next) {
        setState(() {
          _answers = next;
          _adultsController.text = next.resolvedAdultCount.toString();
          _childrenController.text = next.childCount.toString();
          _syncChildAgeControllers(next.childCount);
          for (var i = 0; i < next.childAges.length; i++) {
            _childAgeControllers[i].text = next.childAges[i].toString();
          }
        });
        _persistAnswers(next);
      },
    );
  }

  Widget _budgetStep() {
    final locked = widget.budgetFirst && _answers.budgetEnteredEgp != null;
    final entered = _answers.budgetEnteredEgp;
    final modeNote = locked
        ? (_answers.budgetEntryMode == MoneyBudgetEntryMode.perPerson
            ? 'You entered ${TripEgpInput.format(entered)} EGP per person · '
                'group total updates with party size.'
            : 'You entered ${TripEgpInput.format(entered)} EGP for the whole group.')
        : null;
    final answers = withPlannerRequiredCoverage(_answers);
    return TripQuestionnaireBudgetStep(
      answers: answers,
      budgetController: _budgetController,
      apiClient: widget.apiClient,
      budgetError: _validation?.budgetError,
      departureError: departureCityError(answers),
      stepError: _stepError,
      amountLocked: locked,
      amountLockedNote: modeNote,
      flightsRequired: plannerRequiresFlights(_answers),
      onBudgetTextChanged: () {
        setState(() {});
        _persistAnswers();
      },
      onDepartureChanged: (selection) {
        setState(() {
          _answers = selection == null
              ? _answers.copyWith(
                  clearDepartureCity: true,
                  clearDepartureCityId: true,
                )
              : _answers.copyWith(
                  departureCity: selection.label,
                  departureCityId: selection.id,
                );
        });
        _persistAnswers();
      },
      onAnswersChanged: (next) {
        // Keep kind/categories from the step; re-collect so EGP/departure
        // stay synced from the live controllers.
        setState(() => _answers = next);
        _persistAnswers();
      },
    );
  }

  Widget _feelStep() {
    return TripQuestionnaireFeelStep(
      answers: _answers,
      stepError: _stepError,
      onAnswersChanged: (next) {
        setState(() => _answers = next);
        _persistAnswers();
      },
    );
  }

  Widget _constraintsStep() {
    final nights =
        int.tryParse(_nightsController.text.trim()) ?? _answers.nights ?? 3;
    return TripQuestionnaireConstraintsStep(
      answers: _answers,
      dietaryController: _dietaryController,
      accessibilityController: _accessibilityController,
      maxDriveController: _maxDriveController,
      nights: nights < 1 ? 1 : nights,
      stepError: _stepError,
      onAnswersChanged: (next) {
        setState(() => _answers = next);
        _persistAnswers();
      },
    );
  }
}
