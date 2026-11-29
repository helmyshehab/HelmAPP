import 'package:flutter/material.dart';

import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'trip_answers.dart';

/// UI segment for the approved three-way WHEN control.
///
/// Maps onto existing [TripDateMode] values without dropping enum cases:
/// Exact → [TripDateMode.exactDates],
/// Approx. dates → [TripDateMode.preferredMonth] or [TripDateMode.flexibleRange],
/// Flexible → [TripDateMode.nightsOnly].
enum TripWhenSegment { exact, approx, flexible }

/// Adaptive travel-dates step for questionnaire WHEN.
class TripQuestionnaireWhenStep extends StatefulWidget {
  const TripQuestionnaireWhenStep({
    super.key,
    required this.answers,
    required this.onAnswersChanged,
    this.nightsError,
    this.datesError,
  });

  static const Key segmentExactKey = Key('trip-date-mode-exactDates');
  static const Key segmentApproxKey = Key('trip-date-mode-preferredMonth');
  static const Key segmentFlexibleKey = Key('trip-date-mode-flexible');
  static const Key approxMonthOptionKey = Key('trip-approx-month');
  /// Also used by helpers/tests that previously toggled Flexible window.
  static const Key approxWindowOptionKey = Key('trip-flexible-add-window');
  static const Key nightsValueKey = Key('trip-nights');
  static const Key nightsDecrementKey = Key('trip-nights-decrement');
  static const Key nightsIncrementKey = Key('trip-nights-increment');
  static const Key addWindowKey = approxWindowOptionKey;
  static const Key bookedFlightsKey = Key('trip-booked-flights');
  static const int minNights = 1;
  static const int maxNights = 14;

  /// Legacy alias used by existing helpers/tests.
  static const Key segmentMonthKey = segmentApproxKey;

  final TripAnswers answers;
  final ValueChanged<TripAnswers> onAnswersChanged;
  final String? nightsError;
  final String? datesError;

  static TripWhenSegment segmentFor(TripDateMode mode) {
    switch (mode) {
      case TripDateMode.exactDates:
        return TripWhenSegment.exact;
      case TripDateMode.preferredMonth:
      case TripDateMode.flexibleRange:
        return TripWhenSegment.approx;
      case TripDateMode.nightsOnly:
        return TripWhenSegment.flexible;
    }
  }

  @override
  State<TripQuestionnaireWhenStep> createState() =>
      _TripQuestionnaireWhenStepState();
}

class _TripQuestionnaireWhenStepState extends State<TripQuestionnaireWhenStep> {
  late bool _bookedFlightsExpanded;
  final ExpansionTileController _bookedFlightsController =
      ExpansionTileController();

  @override
  void initState() {
    super.initState();
    _bookedFlightsExpanded = _hasBookedTimes(widget.answers);
  }

  @override
  void didUpdateWidget(covariant TripQuestionnaireWhenStep oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!_bookedFlightsExpanded &&
        !_hasBookedTimes(oldWidget.answers) &&
        _hasBookedTimes(widget.answers)) {
      _bookedFlightsExpanded = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        _bookedFlightsController.expand();
      });
    }
  }

  bool _hasBookedTimes(TripAnswers answers) =>
      answers.arrivalTimeMinutes != null ||
      answers.departureTimeMinutes != null;

  void _emit(TripAnswers next) => widget.onAnswersChanged(next);

  void _selectSegment(TripWhenSegment segment) {
    final current =
        TripQuestionnaireWhenStep.segmentFor(widget.answers.dateMode);
    if (current == segment) return;
    switch (segment) {
      case TripWhenSegment.exact:
        _emit(widget.answers.copyWith(dateMode: TripDateMode.exactDates));
      case TripWhenSegment.approx:
        // Default Approx to month; flexibleRange drafts already map here.
        _emit(widget.answers.copyWith(dateMode: TripDateMode.preferredMonth));
      case TripWhenSegment.flexible:
        _emit(widget.answers.copyWith(dateMode: TripDateMode.nightsOnly));
    }
  }

  void _selectApproxMonth() {
    if (widget.answers.dateMode == TripDateMode.preferredMonth) return;
    _emit(widget.answers.copyWith(dateMode: TripDateMode.preferredMonth));
  }

  void _selectApproxWindow() {
    if (widget.answers.dateMode == TripDateMode.flexibleRange) return;
    _emit(widget.answers.copyWith(dateMode: TripDateMode.flexibleRange));
  }

  void _setNights(int nights) {
    final clamped = nights.clamp(
      TripQuestionnaireWhenStep.minNights,
      TripQuestionnaireWhenStep.maxNights,
    );
    if (widget.answers.nights == clamped) return;
    _emit(widget.answers.copyWith(nights: clamped));
  }

  void _adjustNights(int delta) {
    final current = widget.answers.nights;
    if (current == null) {
      if (delta > 0) _setNights(TripQuestionnaireWhenStep.minNights);
      return;
    }
    _setNights(current + delta);
  }

  Future<void> _pickDate({
    required DateTime? current,
    required ValueChanged<DateTime> onPicked,
  }) async {
    final now = DateTime.now();
    final initial = current ?? now.add(const Duration(days: 30));
    final safeInitial = initial.isBefore(now) ? now : initial;
    final picked = await showDatePicker(
      context: context,
      initialDate: safeInitial,
      firstDate: now,
      lastDate: now.add(const Duration(days: 365 * 2)),
    );
    if (picked != null) onPicked(picked);
  }

  Future<void> _pickTime({
    required int? currentMinutes,
    required ValueChanged<int> onPicked,
  }) async {
    final initial = currentMinutes == null
        ? const TimeOfDay(hour: 14, minute: 0)
        : TimeOfDay(hour: currentMinutes ~/ 60, minute: currentMinutes % 60);
    final picked = await showTimePicker(context: context, initialTime: initial);
    if (picked == null) return;
    onPicked(picked.hour * 60 + picked.minute);
  }

  void _onExactStart(DateTime date) {
    var next = widget.answers.copyWith(exactStartDate: date);
    final end = next.exactEndDate;
    if (end != null) {
      final nights = end.difference(date).inDays;
      if (nights >= TripQuestionnaireWhenStep.minNights &&
          nights <= TripQuestionnaireWhenStep.maxNights) {
        next = next.copyWith(nights: nights);
      }
    }
    _emit(next);
  }

  void _onExactEnd(DateTime date) {
    var next = widget.answers.copyWith(exactEndDate: date);
    final start = next.exactStartDate;
    if (start != null) {
      final nights = date.difference(start).inDays;
      if (nights >= TripQuestionnaireWhenStep.minNights &&
          nights <= TripQuestionnaireWhenStep.maxNights) {
        next = next.copyWith(nights: nights);
      }
    }
    _emit(next);
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final segment =
        TripQuestionnaireWhenStep.segmentFor(widget.answers.dateMode);
    final showNightsStepper = segment != TripWhenSegment.exact;
    final approxUsesWindow =
        widget.answers.dateMode == TripDateMode.flexibleRange;
    final approxUsesMonth =
        widget.answers.dateMode == TripDateMode.preferredMonth;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'When shall we escape?',
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.fraunces,
            fontSize: HelmTypeSize.section,
            fontWeight: FontWeight.w600,
            height: 1.2,
          ),
        ),
        const SizedBox(height: HelmSpacing.sm),
        Text(
          'A little planning, a lot of possibilities.',
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.bodySmall,
            height: 1.35,
          ),
        ),
        const SizedBox(height: HelmSpacing.lg),
        Row(
          children: [
            Expanded(
              child: _SegmentHitTarget(
                segmentKey: TripQuestionnaireWhenStep.segmentExactKey,
                selected: segment == TripWhenSegment.exact,
                label: 'Exact dates',
                onTap: () => _selectSegment(TripWhenSegment.exact),
              ),
            ),
            const SizedBox(width: HelmSpacing.sm),
            Expanded(
              child: _SegmentHitTarget(
                segmentKey: TripQuestionnaireWhenStep.segmentApproxKey,
                selected: segment == TripWhenSegment.approx,
                label: 'Approx. dates',
                onTap: () => _selectSegment(TripWhenSegment.approx),
              ),
            ),
            const SizedBox(width: HelmSpacing.sm),
            Expanded(
              child: _SegmentHitTarget(
                segmentKey: TripQuestionnaireWhenStep.segmentFlexibleKey,
                selected: segment == TripWhenSegment.flexible,
                label: 'Flexible',
                onTap: () => _selectSegment(TripWhenSegment.flexible),
              ),
            ),
          ],
        ),
        const SizedBox(height: HelmSpacing.lg),
        if (segment == TripWhenSegment.exact) ...[
          _DateField(
            fieldKey: const Key('trip-exact-start'),
            label: 'Arrival date',
            value: widget.answers.exactStartDate,
            onTap: () => _pickDate(
              current: widget.answers.exactStartDate,
              onPicked: _onExactStart,
            ),
          ),
          const SizedBox(height: HelmSpacing.sm),
          _DateField(
            fieldKey: const Key('trip-exact-end'),
            label: 'Departure date',
            value: widget.answers.exactEndDate,
            onTap: () => _pickDate(
              current: widget.answers.exactEndDate,
              onPicked: _onExactEnd,
            ),
          ),
          if (widget.answers.exactStartDate != null &&
              widget.answers.exactEndDate != null) ...[
            const SizedBox(height: HelmSpacing.sm),
            Text(
              key: TripQuestionnaireWhenStep.nightsValueKey,
              '${widget.answers.exactEndDate!.difference(widget.answers.exactStartDate!).inDays} nights',
              style: TextStyle(
                color: scheme.onSurfaceVariant,
                fontFamily: HelmFonts.outfit,
                fontSize: HelmTypeSize.bodySmall,
              ),
            ),
          ],
        ],
        if (segment == TripWhenSegment.approx) ...[
          Row(
            children: [
              Expanded(
                child: _ApproxOptionChip(
                  optionKey: TripQuestionnaireWhenStep.approxMonthOptionKey,
                  label: 'By month',
                  selected: approxUsesMonth,
                  onTap: _selectApproxMonth,
                ),
              ),
              const SizedBox(width: HelmSpacing.sm),
              Expanded(
                child: _ApproxOptionChip(
                  optionKey: TripQuestionnaireWhenStep.approxWindowOptionKey,
                  label: 'Custom window',
                  selected: approxUsesWindow,
                  onTap: _selectApproxWindow,
                ),
              ),
            ],
          ),
          const SizedBox(height: HelmSpacing.md),
          if (approxUsesMonth)
            KeyedSubtree(
              key: const Key('trip-preferred-month'),
              child: _BoardingPassMonthSelector(
                selectedMonth: widget.answers.preferredMonth,
                onSelected: (month) {
                  _emit(
                    widget.answers.copyWith(
                      dateMode: TripDateMode.preferredMonth,
                      preferredMonth: month,
                    ),
                  );
                },
              ),
            ),
          if (approxUsesWindow) ...[
            _DateField(
              fieldKey: const Key('trip-flexible-start'),
              label: 'Earliest date',
              value: widget.answers.flexibleStartDate,
              onTap: () => _pickDate(
                current: widget.answers.flexibleStartDate,
                onPicked: (date) {
                  _emit(widget.answers.copyWith(flexibleStartDate: date));
                },
              ),
            ),
            const SizedBox(height: HelmSpacing.sm),
            _DateField(
              fieldKey: const Key('trip-flexible-end'),
              label: 'Latest date',
              value: widget.answers.flexibleEndDate,
              onTap: () => _pickDate(
                current: widget.answers.flexibleEndDate,
                onPicked: (date) {
                  _emit(widget.answers.copyWith(flexibleEndDate: date));
                },
              ),
            ),
          ],
        ],
        if (showNightsStepper) ...[
          const SizedBox(height: HelmSpacing.md),
          _NightsStepper(
            nights: widget.answers.nights,
            errorText: widget.nightsError,
            onDecrement: () => _adjustNights(-1),
            onIncrement: () => _adjustNights(1),
          ),
        ],
        if (widget.datesError != null) ...[
          const SizedBox(height: HelmSpacing.sm),
          Text(
            widget.datesError!,
            style: TextStyle(
              color: scheme.error,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.bodySmall,
            ),
          ),
        ],
        const SizedBox(height: HelmSpacing.lg),
        Material(
          key: TripQuestionnaireWhenStep.bookedFlightsKey,
          color: scheme.surfaceContainer,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(HelmRadius.md),
            side: BorderSide(color: scheme.outlineVariant),
          ),
          clipBehavior: Clip.antiAlias,
          child: ExpansionTile(
            controller: _bookedFlightsController,
            initiallyExpanded: _bookedFlightsExpanded,
            onExpansionChanged: (expanded) {
              setState(() => _bookedFlightsExpanded = expanded);
            },
            title: Text(
              'Booked flight details',
              style: TextStyle(
                color: scheme.onSurface,
                fontFamily: HelmFonts.fraunces,
                fontSize: HelmTypeSize.body,
                fontWeight: FontWeight.w600,
              ),
            ),
            subtitle: Text(
              'Optional arrival and departure times for travel days.',
              style: TextStyle(
                color: scheme.onSurfaceVariant,
                fontFamily: HelmFonts.outfit,
                fontSize: HelmTypeSize.meta,
              ),
            ),
            children: [
              ListTile(
                key: const Key('trip-arrival-time'),
                title: const Text('Arrival time'),
                subtitle: Text(
                  formatTripTimeMinutes(widget.answers.arrivalTimeMinutes),
                ),
                trailing: widget.answers.arrivalTimeMinutes == null
                    ? null
                    : IconButton(
                        key: const Key('trip-arrival-time-clear'),
                        icon: const Icon(Icons.clear),
                        onPressed: () {
                          _emit(
                            widget.answers.copyWith(clearArrivalTime: true),
                          );
                        },
                      ),
                onTap: () => _pickTime(
                  currentMinutes: widget.answers.arrivalTimeMinutes,
                  onPicked: (minutes) {
                    _emit(
                      widget.answers.copyWith(arrivalTimeMinutes: minutes),
                    );
                  },
                ),
              ),
              ListTile(
                key: const Key('trip-departure-time'),
                title: const Text('Departure time'),
                subtitle: Text(
                  formatTripTimeMinutes(widget.answers.departureTimeMinutes),
                ),
                trailing: widget.answers.departureTimeMinutes == null
                    ? null
                    : IconButton(
                        key: const Key('trip-departure-time-clear'),
                        icon: const Icon(Icons.clear),
                        onPressed: () {
                          _emit(
                            widget.answers.copyWith(clearDepartureTime: true),
                          );
                        },
                      ),
                onTap: () => _pickTime(
                  currentMinutes: widget.answers.departureTimeMinutes,
                  onPicked: (minutes) {
                    _emit(
                      widget.answers.copyWith(departureTimeMinutes: minutes),
                    );
                  },
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _SegmentHitTarget extends StatelessWidget {
  const _SegmentHitTarget({
    required this.segmentKey,
    required this.selected,
    required this.label,
    required this.onTap,
  });

  final Key segmentKey;
  final bool selected;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Material(
      key: segmentKey,
      color: selected ? scheme.primaryContainer : scheme.surfaceContainer,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HelmRadius.sm),
        side: BorderSide(
          color: selected ? scheme.primary : scheme.outlineVariant,
          width: selected ? 2 : 1,
        ),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(HelmRadius.sm),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: HelmSpacing.sm,
            vertical: HelmSpacing.md,
          ),
          child: Text(
            label,
            textAlign: TextAlign.center,
            style: TextStyle(
              color: selected ? scheme.onPrimaryContainer : scheme.onSurface,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.meta,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
      ),
    );
  }
}

class _ApproxOptionChip extends StatelessWidget {
  const _ApproxOptionChip({
    required this.optionKey,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final Key optionKey;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Material(
      key: optionKey,
      color: selected ? scheme.primaryContainer : scheme.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HelmRadius.sm),
        side: BorderSide(
          color: selected ? scheme.primary : scheme.outlineVariant,
        ),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(HelmRadius.sm),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: HelmSpacing.md,
            vertical: HelmSpacing.sm,
          ),
          child: Text(
            label,
            textAlign: TextAlign.center,
            style: TextStyle(
              color: selected ? scheme.onPrimaryContainer : scheme.onSurface,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.meta,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
      ),
    );
  }
}

class _NightsStepper extends StatelessWidget {
  const _NightsStepper({
    required this.nights,
    required this.onDecrement,
    required this.onIncrement,
    this.errorText,
  });

  final int? nights;
  final VoidCallback onDecrement;
  final VoidCallback onIncrement;
  final String? errorText;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final atMin =
        nights == null || nights! <= TripQuestionnaireWhenStep.minNights;
    final atMax =
        nights != null && nights! >= TripQuestionnaireWhenStep.maxNights;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Material(
          color: scheme.surfaceContainer,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(HelmRadius.md),
            side: BorderSide(color: scheme.outlineVariant),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: HelmSpacing.md,
              vertical: HelmSpacing.sm,
            ),
            child: Row(
              children: [
                Text(
                  'Nights',
                  style: TextStyle(
                    color: scheme.onSurface,
                    fontFamily: HelmFonts.outfit,
                    fontSize: HelmTypeSize.bodySmall,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const Spacer(),
                IconButton.filledTonal(
                  key: TripQuestionnaireWhenStep.nightsDecrementKey,
                  visualDensity: VisualDensity.compact,
                  onPressed: atMin ? null : onDecrement,
                  icon: const Icon(Icons.remove, size: 18),
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: HelmSpacing.sm),
                  child: Text(
                    key: TripQuestionnaireWhenStep.nightsValueKey,
                    nights?.toString() ?? '—',
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      color: scheme.onSurface,
                      fontFamily: HelmFonts.outfit,
                      fontSize: HelmTypeSize.card,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                IconButton.filledTonal(
                  key: TripQuestionnaireWhenStep.nightsIncrementKey,
                  visualDensity: VisualDensity.compact,
                  onPressed: atMax ? null : onIncrement,
                  icon: const Icon(Icons.add, size: 18),
                ),
              ],
            ),
          ),
        ),
        if (errorText != null) ...[
          const SizedBox(height: HelmSpacing.xs),
          Text(
            errorText!,
            style: TextStyle(
              color: scheme.error,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.bodySmall,
            ),
          ),
        ],
      ],
    );
  }
}

class _BoardingPassMonthSelector extends StatelessWidget {
  const _BoardingPassMonthSelector({
    required this.selectedMonth,
    required this.onSelected,
  });

  final int? selectedMonth;
  final ValueChanged<int> onSelected;

  static const _names = [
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

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return SizedBox(
      height: 56,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        itemCount: 12,
        separatorBuilder: (_, __) => const SizedBox(width: HelmSpacing.sm),
        itemBuilder: (context, index) {
          final month = index + 1;
          final selected = selectedMonth == month;
          return Material(
            key: Key('trip-preferred-month-$month'),
            color: selected ? scheme.primaryContainer : scheme.surface,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(HelmRadius.md),
              side: BorderSide(
                color: selected ? scheme.primary : scheme.outlineVariant,
                width: selected ? 2 : 1,
              ),
            ),
            child: InkWell(
              onTap: () => onSelected(month),
              borderRadius: BorderRadius.circular(HelmRadius.md),
              child: ConstrainedBox(
                constraints: const BoxConstraints(minWidth: 96),
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: HelmSpacing.md,
                    vertical: HelmSpacing.sm,
                  ),
                  child: Center(
                    child: Text(
                      _names[index],
                      style: TextStyle(
                        color: selected
                            ? scheme.onPrimaryContainer
                            : scheme.onSurface,
                        fontFamily: HelmFonts.fraunces,
                        fontSize: HelmTypeSize.bodySmall,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

class _DateField extends StatelessWidget {
  const _DateField({
    required this.fieldKey,
    required this.label,
    required this.value,
    required this.onTap,
  });

  final Key fieldKey;
  final String label;
  final DateTime? value;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final display = value == null
        ? 'Choose date'
        : value!.toIso8601String().split('T').first;

    return Material(
      key: fieldKey,
      color: scheme.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HelmRadius.md),
        side: BorderSide(color: scheme.outlineVariant),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(HelmRadius.md),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: HelmSpacing.md,
            vertical: HelmSpacing.md,
          ),
          child: Row(
            children: [
              Icon(
                Icons.calendar_today_outlined,
                size: 18,
                color: scheme.primary,
              ),
              const SizedBox(width: HelmSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      label,
                      style: TextStyle(
                        color: scheme.onSurfaceVariant,
                        fontFamily: HelmFonts.outfit,
                        fontSize: HelmTypeSize.meta,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    const SizedBox(height: HelmSpacing.xs),
                    Text(
                      display,
                      style: TextStyle(
                        color: scheme.onSurface,
                        fontFamily: HelmFonts.outfit,
                        fontSize: HelmTypeSize.body,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
              Icon(
                Icons.chevron_right,
                color: scheme.onSurfaceVariant,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
