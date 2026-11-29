import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../auth/traveler_session.dart';
import '../../theme/helm_theme.dart';
import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import '../../theme/helm_wordmark.dart';
import 'trip_answers.dart';
import 'trip_flow_routes.dart';
import 'trip_planner.dart';
import 'trip_preview_screen.dart';
import 'trip_questionnaire_destination_step.dart';
import 'trip_questionnaire_progress.dart';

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
    this.allowDemoStaffConfirmation = false,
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
  final ValueChanged<String>? onDraftIdChanged;
  final bool allowDemoStaffConfirmation;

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
  late final TextEditingController _departureController;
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
      text: initial.budgetEgp?.toString() ?? '',
    );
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
    _departureController = TextEditingController(
      text: initial.departureCity ?? '',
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
    _step = widget.initialStep.clamp(0, _stepCount - 1);
    _boundGeneration = widget.auth.authGeneration;
    _boundUserId = widget.auth.session?.userId;
    _draftId = widget.draftId;
    widget.auth.sessionListenable.addListener(_onAuthChanged);
  }

  TripAnswers _hydrate(TripAnswers raw) {
    final interests = raw.interests.isEmpty
        ? {interestFromLifestyle(raw.lifestyle)}
        : raw.interests;
    final adults = raw.adultCount ?? raw.travelerCount;
    // Fresh questionnaire starts balanced; saved/edited answers keep pace.
    final fresh = raw.nights == null && raw.travelerCount == null;
    return raw.copyWith(
      interests: interests,
      adultCount: adults,
      travelerCount: adults == null ? null : adults + raw.childCount,
      lifestyle: lifestyleFromInterest(interests.first),
      pace: fresh ? TripPace.balanced : raw.pace,
    );
  }

  @override
  void dispose() {
    widget.auth.sessionListenable.removeListener(_onAuthChanged);
    _budgetController.dispose();
    _adultsController.dispose();
    _childrenController.dispose();
    _nightsController.dispose();
    _departureController.dispose();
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
    final maxDrive = int.tryParse(_maxDriveController.text.trim());
    final interests = _answers.interests.isEmpty
        ? {interestFromLifestyle(_answers.lifestyle)}
        : _answers.interests;

    return TripAnswers(
      budgetEgp: int.tryParse(_budgetController.text.trim()),
      destination: _answers.destination,
      travelerCount: adults == null ? null : adults + children,
      lifestyle: lifestyleFromInterest(interests.first),
      nights: int.tryParse(_nightsController.text.trim()) ?? _answers.nights,
      amenities: {..._answers.amenities},
      departureCity: _departureController.text.trim().isEmpty
          ? null
          : _departureController.text.trim(),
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
      budgetCategories: {..._answers.budgetCategories},
      interests: interests,
      pace: _answers.pace,
      nothingSpecific: _answers.nothingSpecific,
      mustSeePlaces: {..._answers.mustSeePlaces},
      fixedReservations: _answers.reservationItems.isEmpty
          ? _answers.fixedReservations
          : _answers.reservationItems.map((e) => e.displayLabel).join('; '),
      reservationItems: [..._answers.reservationItems],
      dietaryNeeds: _dietaryController.text,
      accessibilityNeeds: _accessibilityController.text,
      maxDriveTimeHours: maxDrive,
      transportPreferences: {..._answers.transportPreferences},
    );
  }

  void _persistAnswers([TripAnswers? answers]) {
    final next = answers ?? _collectAnswers();
    _answers = next;
    widget.onAnswersChanged(next);
  }

  void _updateFromPreview(TripAnswers answers) {
    if (!mounted) return;
    final hydrated = _hydrate(answers);
    _budgetController.text = hydrated.budgetEgp?.toString() ?? '';
    _adultsController.text = hydrated.resolvedAdultCount.toString();
    _childrenController.text = hydrated.childCount.toString();
    _nightsController.text = hydrated.nights?.toString() ?? '';
    _departureController.text = hydrated.departureCity ?? '';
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
        error = departureCityError(answers);
      case 1:
        final validation = validateTripAnswers(answers);
        error = validation.nightsError ?? validation.datesError;
      case 2:
        final validation = validateTripAnswers(answers);
        error = validation.travelersError ?? validation.childrenError;
      case 3:
        error = validateTripAnswers(answers).budgetError ??
            departureCityError(answers);
      case 4:
        if (answers.interests.isEmpty) {
          error = 'Choose at least one interest.';
        } else {
          error = validateTripAnswers(answers).interestsError;
        }
      case 5:
        error = null;
    }
    setState(() => _stepError = error);
    return error == null;
  }

  void _goNext() {
    if (!_validateCurrentStep()) return;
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
    final validation = validateTripAnswers(answers);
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

    final plan = planDemoTrip(answers);
    if (!mounted) return;
    final route = MaterialPageRoute<void>(
      settings: const RouteSettings(name: tripPreviewRouteName),
      builder: (_) => TripPreviewScreen(
        plan: plan,
        auth: widget.auth,
        apiClient: widget.apiClient,
        draftId: _draftId,
        onAnswersChanged: _updateFromPreview,
        allowDemoStaffConfirmation: widget.allowDemoStaffConfirmation,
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

  Future<void> _pickDate({
    required DateTime? current,
    required ValueChanged<DateTime> onPicked,
  }) async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: current ?? now.add(const Duration(days: 30)),
      firstDate: now,
      lastDate: now.add(const Duration(days: 365 * 2)),
    );
    if (picked != null) onPicked(picked);
  }

  Future<void> _pickTime({
    required int? currentMinutes,
    required ValueChanged<int?> onPicked,
  }) async {
    final initial = currentMinutes == null
        ? const TimeOfDay(hour: 14, minute: 0)
        : TimeOfDay(hour: currentMinutes ~/ 60, minute: currentMinutes % 60);
    final picked = await showTimePicker(context: context, initialTime: initial);
    if (picked == null) return;
    onPicked(picked.hour * 60 + picked.minute);
  }

  static const _sectionLabels = <String>[
    'DESTINATION',
    'WHEN',
    'WHO',
    'BUDGET',
    'PREFERENCES',
    'CONSTRAINTS',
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
    final sectionLabel = _sectionLabels[_step.clamp(0, _sectionLabels.length - 1)];

    final primaryLabel = showUpdatePreview
        ? (editingFromPreview ? 'Update preview' : 'See trip preview')
        : 'Continue';
    final primaryKey = Key(
      showUpdatePreview ? 'trip-preview-submit' : 'trip-questionnaire-next',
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
          Padding(
            padding: const EdgeInsets.fromLTRB(
              HelmSpacing.screen,
              HelmSpacing.md,
              HelmSpacing.screen,
              0,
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
              ],
            ),
          ),
          Expanded(
            child: SingleChildScrollView(
              key: const Key('trip-questionnaire'),
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              padding: const EdgeInsets.fromLTRB(
                HelmSpacing.screen,
                HelmSpacing.lg,
                HelmSpacing.screen,
                HelmSpacing.xl,
              ),
              child: _buildStep(theme),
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
              child: Row(
                children: [
                  if (_step > 0) ...[
                    OutlinedButton(
                      key: const Key('trip-questionnaire-prev'),
                      onPressed: _goBack,
                      child: const Text('Back'),
                    ),
                    const SizedBox(width: HelmSpacing.md),
                  ],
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
        return _whenStep(theme);
      case 2:
        return _whoStep(theme);
      case 3:
        return _budgetStep(theme);
      case 4:
        return _feelStep(theme);
      default:
        return _constraintsStep(theme);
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
    final showDeparture = tripAnswersNeedDepartureCity(_answers) ||
        _answers.destination == TripDestinationChoice.surprise;
    final scheme = theme.colorScheme;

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
          onSelected: _selectDestination,
        ),
        if (showDeparture) ...[
          const SizedBox(height: HelmSpacing.lg),
          Row(
            children: [
              Icon(
                Icons.flight_takeoff_rounded,
                size: 18,
                color: scheme.onSurfaceVariant,
              ),
              const SizedBox(width: HelmSpacing.sm),
              Expanded(
                child: Text(
                  'Where are you departing from?',
                  style: TextStyle(
                    color: scheme.onSurfaceVariant,
                    fontFamily: HelmFonts.outfit,
                    fontSize: HelmTypeSize.bodySmall,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: HelmSpacing.sm),
          TextField(
            key: const Key('trip-departure-city'),
            controller: _departureController,
            decoration: const InputDecoration(
              labelText: 'Departure city',
              border: OutlineInputBorder(),
              helperText: 'Used when flights or Surprise me need a home base.',
            ),
            onChanged: (_) => _persistAnswers(),
          ),
        ],
      ],
    );
  }

  void _selectDestination(TripDestinationChoice destination) {
    if (_answers.destination == destination) return;
    setState(() {
      _answers = _answers.copyWith(destination: destination);
    });
    _persistAnswers();
  }

  Widget _whenStep(ThemeData theme) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _stepIntro(
          theme,
          'When can you travel?',
          'Choose exact dates, a flexible window, or a preferred month.',
        ),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: TripDateMode.values.map((mode) {
            return ChoiceChip(
              key: Key('trip-date-mode-${mode.name}'),
              label: Text(dateModeLabel(mode)),
              selected: _answers.dateMode == mode,
              onSelected: (_) {
                setState(() {
                  _answers = _answers.copyWith(dateMode: mode);
                });
                _persistAnswers();
              },
            );
          }).toList(),
        ),
        const SizedBox(height: HelmSpacing.lg),
        if (_answers.dateMode == TripDateMode.nightsOnly ||
            _answers.dateMode == TripDateMode.flexibleRange ||
            _answers.dateMode == TripDateMode.preferredMonth)
          TextField(
            key: const Key('trip-nights'),
            controller: _nightsController,
            keyboardType: TextInputType.number,
            inputFormatters: [FilteringTextInputFormatter.digitsOnly],
            decoration: InputDecoration(
              labelText: 'Nights',
              border: const OutlineInputBorder(),
              errorText: _validation?.nightsError,
            ),
            onChanged: (_) => _persistAnswers(),
          ),
        if (_answers.dateMode == TripDateMode.exactDates) ...[
          ListTile(
            key: const Key('trip-exact-start'),
            contentPadding: EdgeInsets.zero,
            title: const Text('Arrival date'),
            subtitle: Text(
              _answers.exactStartDate == null
                  ? 'Choose date'
                  : _answers.exactStartDate!.toIso8601String().split('T').first,
            ),
            onTap: () => _pickDate(
              current: _answers.exactStartDate,
              onPicked: (date) {
                setState(() {
                  _answers = _answers.copyWith(exactStartDate: date);
                  if (_answers.exactEndDate != null) {
                    final nights =
                        _answers.exactEndDate!.difference(date).inDays;
                    if (nights > 0) {
                      _nightsController.text = nights.toString();
                    }
                  }
                });
                _persistAnswers();
              },
            ),
          ),
          ListTile(
            key: const Key('trip-exact-end'),
            contentPadding: EdgeInsets.zero,
            title: const Text('Departure date'),
            subtitle: Text(
              _answers.exactEndDate == null
                  ? 'Choose date'
                  : _answers.exactEndDate!.toIso8601String().split('T').first,
            ),
            onTap: () => _pickDate(
              current: _answers.exactEndDate,
              onPicked: (date) {
                setState(() {
                  _answers = _answers.copyWith(exactEndDate: date);
                  if (_answers.exactStartDate != null) {
                    final nights =
                        date.difference(_answers.exactStartDate!).inDays;
                    if (nights > 0) {
                      _nightsController.text = nights.toString();
                    }
                  }
                });
                _persistAnswers();
              },
            ),
          ),
        ],
        if (_answers.dateMode == TripDateMode.flexibleRange) ...[
          ListTile(
            key: const Key('trip-flexible-start'),
            contentPadding: EdgeInsets.zero,
            title: const Text('Earliest date'),
            subtitle: Text(
              _answers.flexibleStartDate == null
                  ? 'Choose date'
                  : _answers.flexibleStartDate!
                      .toIso8601String()
                      .split('T')
                      .first,
            ),
            onTap: () => _pickDate(
              current: _answers.flexibleStartDate,
              onPicked: (date) {
                setState(() {
                  _answers = _answers.copyWith(flexibleStartDate: date);
                });
                _persistAnswers();
              },
            ),
          ),
          ListTile(
            key: const Key('trip-flexible-end'),
            contentPadding: EdgeInsets.zero,
            title: const Text('Latest date'),
            subtitle: Text(
              _answers.flexibleEndDate == null
                  ? 'Choose date'
                  : _answers.flexibleEndDate!
                      .toIso8601String()
                      .split('T')
                      .first,
            ),
            onTap: () => _pickDate(
              current: _answers.flexibleEndDate,
              onPicked: (date) {
                setState(() {
                  _answers = _answers.copyWith(flexibleEndDate: date);
                });
                _persistAnswers();
              },
            ),
          ),
        ],
        if (_answers.dateMode == TripDateMode.preferredMonth) ...[
          Text('Preferred month', style: theme.textTheme.titleSmall),
          const SizedBox(height: 8),
          DropdownButtonFormField<int>(
            key: const Key('trip-preferred-month'),
            value: _answers.preferredMonth,
            decoration: const InputDecoration(border: OutlineInputBorder()),
            items: [
              for (var m = 1; m <= 12; m++)
                DropdownMenuItem(value: m, child: Text(_monthName(m))),
            ],
            onChanged: (value) {
              setState(() {
                _answers = _answers.copyWith(preferredMonth: value);
              });
              _persistAnswers();
            },
          ),
        ],
        const SizedBox(height: HelmSpacing.lg),
        Text(
          'Booked arrival / departure times (optional)',
          style: theme.textTheme.titleSmall,
        ),
        const SizedBox(height: 4),
        Text(
          'Helps leave room on travel days.',
          style: theme.textTheme.bodySmall,
        ),
        ListTile(
          key: const Key('trip-arrival-time'),
          contentPadding: EdgeInsets.zero,
          title: const Text('Arrival time'),
          subtitle: Text(formatTripTimeMinutes(_answers.arrivalTimeMinutes)),
          trailing: _answers.arrivalTimeMinutes == null
              ? null
              : IconButton(
                  key: const Key('trip-arrival-time-clear'),
                  icon: const Icon(Icons.clear),
                  onPressed: () {
                    setState(() {
                      _answers = _answers.copyWith(clearArrivalTime: true);
                    });
                    _persistAnswers();
                  },
                ),
          onTap: () => _pickTime(
            currentMinutes: _answers.arrivalTimeMinutes,
            onPicked: (minutes) {
              setState(() {
                _answers = _answers.copyWith(arrivalTimeMinutes: minutes);
              });
              _persistAnswers();
            },
          ),
        ),
        ListTile(
          key: const Key('trip-departure-time'),
          contentPadding: EdgeInsets.zero,
          title: const Text('Departure time'),
          subtitle: Text(formatTripTimeMinutes(_answers.departureTimeMinutes)),
          trailing: _answers.departureTimeMinutes == null
              ? null
              : IconButton(
                  key: const Key('trip-departure-time-clear'),
                  icon: const Icon(Icons.clear),
                  onPressed: () {
                    setState(() {
                      _answers = _answers.copyWith(clearDepartureTime: true);
                    });
                    _persistAnswers();
                  },
                ),
          onTap: () => _pickTime(
            currentMinutes: _answers.departureTimeMinutes,
            onPicked: (minutes) {
              setState(() {
                _answers = _answers.copyWith(departureTimeMinutes: minutes);
              });
              _persistAnswers();
            },
          ),
        ),
      ],
    );
  }

  Widget _whoStep(ThemeData theme) {
    final children = int.tryParse(_childrenController.text.trim()) ?? 0;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _stepIntro(
          theme,
          'Who’s coming?',
          'Adult and child counts shape group size. Ages are used when they '
              'affect activity eligibility.',
        ),
        TextField(
          key: const Key('trip-travelers'),
          controller: _adultsController,
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          decoration: InputDecoration(
            labelText: 'Adults',
            border: const OutlineInputBorder(),
            errorText: _validation?.travelersError,
          ),
          onChanged: (_) => _persistAnswers(),
        ),
        const SizedBox(height: HelmSpacing.md),
        TextField(
          key: const Key('trip-children'),
          controller: _childrenController,
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          decoration: InputDecoration(
            labelText: 'Children',
            border: const OutlineInputBorder(),
            errorText: _validation?.childrenError,
          ),
          onChanged: (value) {
            final count = int.tryParse(value.trim()) ?? 0;
            setState(() => _syncChildAgeControllers(count));
            _persistAnswers();
          },
        ),
        if (children > 0) ...[
          const SizedBox(height: HelmSpacing.md),
          Text('Children’s ages', style: theme.textTheme.titleSmall),
          const SizedBox(height: 8),
          for (var i = 0; i < children; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: TextField(
                key: Key('trip-child-age-$i'),
                controller: _childAgeControllers[i],
                keyboardType: TextInputType.number,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                decoration: InputDecoration(
                  labelText: 'Child ${i + 1} age',
                  border: const OutlineInputBorder(),
                ),
                onChanged: (_) => _persistAnswers(),
              ),
            ),
        ],
      ],
    );
  }

  Widget _budgetStep(ThemeData theme) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _stepIntro(
          theme,
          'What’s your total budget for everyone?',
          'Amounts are in $tripBudgetCurrency. Mark which categories this '
              'covers, and whether it is a firm cap or a target.',
        ),
        TextField(
          key: const Key('trip-budget'),
          controller: _budgetController,
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          decoration: InputDecoration(
            labelText: 'Total trip budget ($tripBudgetCurrency)',
            border: const OutlineInputBorder(),
            errorText: _validation?.budgetError,
          ),
          onChanged: (_) => _persistAnswers(),
        ),
        const SizedBox(height: HelmSpacing.lg),
        Text('This amount covers', style: theme.textTheme.titleSmall),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: TripBudgetCategory.values.map((category) {
            final selected = _answers.budgetCategories.contains(category);
            return FilterChip(
              key: Key('trip-budget-category-${category.name}'),
              label: Text(budgetCategoryLabel(category)),
              selected: selected,
              onSelected: (on) {
                setState(() {
                  final next = {..._answers.budgetCategories};
                  if (on) {
                    next.add(category);
                  } else {
                    next.remove(category);
                  }
                  _answers = _answers.copyWith(budgetCategories: next);
                });
                _persistAnswers();
              },
            );
          }).toList(),
        ),
        const SizedBox(height: HelmSpacing.sm),
        Text(
          'Meals cannot be estimated in this demo preview. Local transport '
          'beyond a fixed airport-transfer example is also unverified.',
          key: const Key('trip-budget-estimate-limits'),
          style: theme.textTheme.bodySmall,
        ),
        const SizedBox(height: HelmSpacing.lg),
        Text('Budget type', style: theme.textTheme.titleSmall),
        RadioListTile<TripBudgetKind>(
          key: const Key('trip-budget-kind-target'),
          title: Text(budgetKindLabel(TripBudgetKind.target)),
          value: TripBudgetKind.target,
          groupValue: _answers.budgetKind,
          onChanged: (value) {
            if (value == null) return;
            setState(() {
              _answers = _answers.copyWith(budgetKind: value);
            });
            _persistAnswers();
          },
        ),
        RadioListTile<TripBudgetKind>(
          key: const Key('trip-budget-kind-firm'),
          title: Text(budgetKindLabel(TripBudgetKind.firmCap)),
          value: TripBudgetKind.firmCap,
          groupValue: _answers.budgetKind,
          onChanged: (value) {
            if (value == null) return;
            setState(() {
              _answers = _answers.copyWith(budgetKind: value);
            });
            _persistAnswers();
          },
        ),
        if (_answers.budgetCategories.contains(TripBudgetCategory.flights)) ...[
          const SizedBox(height: HelmSpacing.md),
          TextField(
            key: const Key('trip-departure-city'),
            controller: _departureController,
            decoration: const InputDecoration(
              labelText: 'Departure city',
              border: OutlineInputBorder(),
              helperText: 'Needed for flight planning in this budget.',
            ),
            onChanged: (_) => _persistAnswers(),
          ),
        ],
      ],
    );
  }

  Widget _feelStep(ThemeData theme) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _stepIntro(
          theme,
          'What would make this trip feel right for you?',
          'Pick up to three interests and a daily pace. Interests rank '
              'activities; pace sets how full each day feels.',
        ),
        Text('Interests (up to 3)', style: theme.textTheme.titleSmall),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: TripInterest.values.map((interest) {
            final selected = _answers.interests.contains(interest);
            return FilterChip(
              key: Key('trip-interest-${interest.name}'),
              label: Text(interestLabel(interest)),
              selected: selected,
              onSelected: (on) {
                setState(() {
                  final next = {..._answers.interests};
                  if (on) {
                    if (next.length >= 3 && !next.contains(interest)) return;
                    next.add(interest);
                  } else {
                    next.remove(interest);
                  }
                  _answers = _answers.copyWith(
                    interests: next,
                    lifestyle: next.isEmpty
                        ? _answers.lifestyle
                        : lifestyleFromInterest(next.first),
                  );
                });
                _persistAnswers();
              },
            );
          }).toList(),
        ),
        const SizedBox(height: HelmSpacing.lg),
        Text('Daily pace', style: theme.textTheme.titleSmall),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: TripPace.values.map((pace) {
            return ChoiceChip(
              key: Key('trip-pace-${pace.name}'),
              label: Text(paceLabel(pace)),
              selected: _answers.pace == pace,
              onSelected: (_) {
                setState(() {
                  _answers = _answers.copyWith(pace: pace);
                });
                _persistAnswers();
              },
            );
          }).toList(),
        ),
      ],
    );
  }

  Widget _constraintsStep(ThemeData theme) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _stepIntro(
          theme,
          'Is there anything we must include, avoid, or plan around?',
          'Firm requirements are treated as constraints. Amenities and '
              'transport notes are optional preferences.',
        ),
        CheckboxListTile(
          key: const Key('trip-nothing-specific'),
          contentPadding: EdgeInsets.zero,
          title: const Text('Nothing specific'),
          value: _answers.nothingSpecific,
          onChanged: (value) {
            setState(() {
              _answers = _answers.copyWith(
                nothingSpecific: value ?? true,
                mustSeePlaces:
                    (value ?? true) ? {} : _answers.mustSeePlaces,
              );
            });
            _persistAnswers();
          },
        ),
        if (!_answers.nothingSpecific) ...[
          Text('Must-see places', style: theme.textTheme.titleSmall),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: tripMustSeeOptions.map((label) {
              final selected = _answers.mustSeePlaces.contains(label);
              return FilterChip(
                key: Key('trip-must-see-$label'),
                label: Text(label),
                selected: selected,
                onSelected: (on) {
                  setState(() {
                    final next = {..._answers.mustSeePlaces};
                    if (on) {
                      next.add(label);
                    } else {
                      next.remove(label);
                    }
                    _answers = _answers.copyWith(mustSeePlaces: next);
                  });
                  _persistAnswers();
                },
              );
            }).toList(),
          ),
          const SizedBox(height: HelmSpacing.md),
          Text('Fixed reservations', style: theme.textTheme.titleSmall),
          const SizedBox(height: 4),
          Text(
            'Add a name, trip day, and start/end time so the planner can '
            'leave that slot open.',
            style: theme.textTheme.bodySmall,
          ),
          if (_answers.fixedReservations.trim().isNotEmpty &&
              _answers.reservationItems.isEmpty) ...[
            const SizedBox(height: 8),
            Text(
              'Saved note: ${_answers.fixedReservations.trim()}',
              key: const Key('trip-fixed-reservations-legacy'),
              style: theme.textTheme.bodySmall,
            ),
          ],
          const SizedBox(height: 8),
          for (var i = 0; i < _answers.reservationItems.length; i++)
            _reservationEditor(theme, i),
          Align(
            alignment: Alignment.centerLeft,
            child: OutlinedButton.icon(
              key: const Key('trip-reservation-add'),
              onPressed: () {
                setState(() {
                  _answers = _answers.copyWith(
                    nothingSpecific: false,
                    reservationItems: [
                      ..._answers.reservationItems,
                      const TripFixedReservation(
                        name: '',
                        dayNumber: 1,
                        startTimeMinutes: 12 * 60,
                        durationMinutes: 120,
                      ),
                    ],
                  );
                });
                _persistAnswers();
              },
              icon: const Icon(Icons.add),
              label: const Text('Add reservation'),
            ),
          ),
          const SizedBox(height: HelmSpacing.md),
          TextField(
            key: const Key('trip-dietary'),
            controller: _dietaryController,
            decoration: const InputDecoration(
              labelText: 'Dietary needs (optional)',
              border: OutlineInputBorder(),
            ),
            onChanged: (_) => _persistAnswers(),
          ),
          const SizedBox(height: HelmSpacing.md),
          TextField(
            key: const Key('trip-accessibility'),
            controller: _accessibilityController,
            decoration: const InputDecoration(
              labelText: 'Accessibility needs (optional)',
              border: OutlineInputBorder(),
            ),
            onChanged: (_) => _persistAnswers(),
          ),
          const SizedBox(height: HelmSpacing.md),
          TextField(
            key: const Key('trip-max-drive'),
            controller: _maxDriveController,
            keyboardType: TextInputType.number,
            inputFormatters: [FilteringTextInputFormatter.digitsOnly],
            decoration: const InputDecoration(
              labelText: 'Max drive time in hours (optional)',
              border: OutlineInputBorder(),
            ),
            onChanged: (_) => _persistAnswers(),
          ),
        ],
        const SizedBox(height: HelmSpacing.lg),
        Text(
          'Hotel amenities (optional)',
          style: theme.textTheme.titleSmall,
        ),
        const SizedBox(height: 4),
        Text(
          'Requested only — catalog amenities are not verified yet.',
          style: theme.textTheme.bodySmall,
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: tripAmenityOptions.map((amenity) {
            final selected = _answers.amenities.contains(amenity);
            return FilterChip(
              key: Key('trip-amenity-$amenity'),
              label: Text(amenity),
              selected: selected,
              onSelected: (on) {
                setState(() {
                  final next = {..._answers.amenities};
                  if (on) {
                    next.add(amenity);
                  } else {
                    next.remove(amenity);
                  }
                  _answers = _answers.copyWith(amenities: next);
                });
                _persistAnswers();
              },
            );
          }).toList(),
        ),
        const SizedBox(height: HelmSpacing.lg),
        Text(
          'Transport preferences (optional)',
          style: theme.textTheme.titleSmall,
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: tripTransportPreferenceOptions.map((pref) {
            final selected = _answers.transportPreferences.contains(pref);
            return FilterChip(
              key: Key('trip-transport-$pref'),
              label: Text(pref),
              selected: selected,
              onSelected: (on) {
                setState(() {
                  final next = {..._answers.transportPreferences};
                  if (on) {
                    next.add(pref);
                  } else {
                    next.remove(pref);
                  }
                  _answers = _answers.copyWith(transportPreferences: next);
                });
                _persistAnswers();
              },
            );
          }).toList(),
        ),
      ],
    );
  }

  Widget _reservationEditor(ThemeData theme, int index) {
    final item = _answers.reservationItems[index];
    final nights = int.tryParse(_nightsController.text.trim()) ??
        _answers.nights ??
        3;
    return Card(
      key: Key('trip-reservation-$index'),
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: TextFormField(
                    key: Key('trip-reservation-name-$index'),
                    initialValue: item.name,
                    decoration: const InputDecoration(
                      labelText: 'Reservation name',
                      border: OutlineInputBorder(),
                    ),
                    onChanged: (value) {
                      _updateReservation(
                        index,
                        item.copyWith(name: value),
                      );
                    },
                  ),
                ),
                IconButton(
                  key: Key('trip-reservation-remove-$index'),
                  onPressed: () {
                    setState(() {
                      final next = [..._answers.reservationItems]..removeAt(index);
                      _answers = _answers.copyWith(reservationItems: next);
                    });
                    _persistAnswers();
                  },
                  icon: const Icon(Icons.delete_outline),
                ),
              ],
            ),
            const SizedBox(height: 8),
            DropdownButtonFormField<int>(
              key: Key('trip-reservation-day-$index'),
              value: (item.dayNumber ?? 1).clamp(1, nights),
              decoration: const InputDecoration(
                labelText: 'Trip day',
                border: OutlineInputBorder(),
              ),
              items: [
                for (var day = 1; day <= nights; day++)
                  DropdownMenuItem(value: day, child: Text('Day $day')),
              ],
              onChanged: (value) {
                if (value == null) return;
                _updateReservation(index, item.copyWith(dayNumber: value));
              },
            ),
            ListTile(
              key: Key('trip-reservation-start-$index'),
              contentPadding: EdgeInsets.zero,
              title: const Text('Start time'),
              subtitle: Text(formatTripTimeMinutes(item.startTimeMinutes)),
              onTap: () => _pickTime(
                currentMinutes: item.startTimeMinutes,
                onPicked: (minutes) {
                  _updateReservation(
                    index,
                    item.copyWith(startTimeMinutes: minutes),
                  );
                },
              ),
            ),
            ListTile(
              key: Key('trip-reservation-end-$index'),
              contentPadding: EdgeInsets.zero,
              title: const Text('End time'),
              subtitle: Text(
                formatTripTimeMinutes(
                  item.endTimeMinutes ?? item.resolvedEndMinutes,
                ),
              ),
              onTap: () => _pickTime(
                currentMinutes:
                    item.endTimeMinutes ?? item.resolvedEndMinutes,
                onPicked: (minutes) {
                  _updateReservation(
                    index,
                    item.copyWith(
                      endTimeMinutes: minutes,
                      clearDuration: true,
                    ),
                  );
                },
              ),
            ),
            TextFormField(
              key: Key('trip-reservation-duration-$index'),
              initialValue: item.durationMinutes?.toString() ?? '',
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              decoration: const InputDecoration(
                labelText: 'Duration (minutes, optional if end time set)',
                border: OutlineInputBorder(),
              ),
              onChanged: (value) {
                final minutes = int.tryParse(value.trim());
                _updateReservation(
                  index,
                  item.copyWith(
                    durationMinutes: minutes,
                    clearDuration: minutes == null,
                    clearEnd: minutes != null,
                  ),
                );
              },
            ),
          ],
        ),
      ),
    );
  }

  void _updateReservation(int index, TripFixedReservation updated) {
    setState(() {
      final next = [..._answers.reservationItems];
      next[index] = updated;
      _answers = _answers.copyWith(
        nothingSpecific: false,
        reservationItems: next,
      );
    });
    _persistAnswers();
  }

  String _monthName(int month) {
    const names = [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ];
    return names[month - 1];
  }
}
