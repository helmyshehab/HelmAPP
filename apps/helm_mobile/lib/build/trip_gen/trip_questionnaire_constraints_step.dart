import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'trip_answers.dart';

/// Final questionnaire step — firm requirements, stay comforts, getting around.
///
/// Firm-field editors keep their existing keys. Opening or closing the
/// requirements card does not change [TripAnswers.nothingSpecific] and does
/// not clear answers. [inertFirmConstraintsIfNothingSpecific] still owns that
/// flag.
class TripQuestionnaireConstraintsStep extends StatefulWidget {
  const TripQuestionnaireConstraintsStep({
    super.key,
    required this.answers,
    required this.dietaryController,
    required this.accessibilityController,
    required this.maxDriveController,
    required this.nights,
    required this.onAnswersChanged,
    this.stepError,
  });

  static const Key requirementsToggleKey = Key('trip-specific-requirements');

  /// Stored value for the "Walking" chip. Drafts already use this string.
  static const String walkingPreference = 'Prefer walking / short hops';

  static const String shortJourneysPreference = 'Short journeys';

  /// True when restored firm requirements should open the card.
  ///
  /// Amenities and transport stay outside this card. A true
  /// [TripAnswers.nothingSpecific] flag still means those firm fields are
  /// inert, so they do not count as active.
  static bool hasActiveFirmRequirements(TripAnswers answers) {
    if (answers.nothingSpecific) return false;
    return answers.mustSeePlaces.isNotEmpty ||
        answers.fixedReservations.trim().isNotEmpty ||
        answers.reservationItems.isNotEmpty ||
        answers.dietaryNeeds.trim().isNotEmpty ||
        answers.accessibilityNeeds.trim().isNotEmpty ||
        answers.maxDriveTimeHours != null;
  }

  final TripAnswers answers;
  final TextEditingController dietaryController;
  final TextEditingController accessibilityController;
  final TextEditingController maxDriveController;
  final int nights;
  final ValueChanged<TripAnswers> onAnswersChanged;
  final String? stepError;

  @override
  State<TripQuestionnaireConstraintsStep> createState() =>
      _TripQuestionnaireConstraintsStepState();
}

class _TripQuestionnaireConstraintsStepState
    extends State<TripQuestionnaireConstraintsStep> {
  late bool _expanded;
  bool _userCollapsed = false;

  @override
  void initState() {
    super.initState();
    _expanded = TripQuestionnaireConstraintsStep.hasActiveFirmRequirements(
      widget.answers,
    );
  }

  @override
  void didUpdateWidget(TripQuestionnaireConstraintsStep oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (_userCollapsed) return;
    if (TripQuestionnaireConstraintsStep.hasActiveFirmRequirements(
      widget.answers,
    )) {
      _expanded = true;
    }
  }

  void _toggleExpanded() {
    setState(() {
      _expanded = !_expanded;
      if (!_expanded) _userCollapsed = true;
    });
  }

  void _emit(TripAnswers next) => widget.onAnswersChanged(next);

  void _emitFirmText() {
    final hours = int.tryParse(widget.maxDriveController.text.trim());
    _emit(
      widget.answers.copyWith(
        nothingSpecific: false,
        dietaryNeeds: widget.dietaryController.text,
        accessibilityNeeds: widget.accessibilityController.text,
        maxDriveTimeHours: hours,
        clearMaxDriveTime: hours == null,
      ),
    );
  }

  void _toggleMustSee(String label, bool selected) {
    final next = {...widget.answers.mustSeePlaces};
    if (selected) {
      next.add(label);
    } else {
      next.remove(label);
    }
    _emit(
      widget.answers.copyWith(
        nothingSpecific: selected ? false : widget.answers.nothingSpecific,
        mustSeePlaces: next,
      ),
    );
  }

  void _toggleAmenity(String amenity, bool selected) {
    final next = {...widget.answers.amenities};
    if (selected) {
      next.add(amenity);
    } else {
      next.remove(amenity);
    }
    _emit(widget.answers.copyWith(amenities: next));
  }

  void _toggleTransport(String preference, bool selected) {
    final next = {...widget.answers.transportPreferences};
    if (selected) {
      next.add(preference);
    } else {
      next.remove(preference);
    }
    _emit(widget.answers.copyWith(transportPreferences: next));
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'The little things that matter.',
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
          'Make this journey feel truly yours.',
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.bodySmall,
            height: 1.4,
          ),
        ),
        if (widget.stepError != null) ...[
          const SizedBox(height: HelmSpacing.md),
          Text(
            widget.stepError!,
            key: const Key('trip-questionnaire-step-error'),
            style: TextStyle(
              color: scheme.error,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.bodySmall,
              height: 1.35,
            ),
          ),
        ],
        const SizedBox(height: HelmSpacing.md),
        Text(
          'Firm requirements are treated as constraints. Amenities and '
          'transport notes are optional preferences.',
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.meta,
            height: 1.4,
          ),
        ),
        const SizedBox(height: HelmSpacing.xl),
        const _SectionHeading(
          title: 'Personal requirements',
          subtitle: 'Anything we should plan around?',
        ),
        const SizedBox(height: HelmSpacing.sm),
        _RequirementsCard(
          expanded: _expanded,
          onToggle: _toggleExpanded,
          child: _expanded
              ? _firmEditors(theme)
              : const SizedBox.shrink(),
        ),
        const SizedBox(height: HelmSpacing.xxl),
        const _SectionHeading(
          title: 'Your ideal stay',
          subtitle: 'Little comforts that make a difference.',
        ),
        const SizedBox(height: HelmSpacing.xs),
        Text(
          'Requested only — catalog amenities are not verified yet.',
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.meta,
            height: 1.4,
          ),
        ),
        const SizedBox(height: HelmSpacing.sm),
        _ChoiceWrap(
          children: [
            for (final amenity in tripAmenityOptions)
              _ChoiceChip(
                chipKey: Key('trip-amenity-$amenity'),
                label: amenity,
                icon: _amenityIcon(amenity),
                selected: widget.answers.amenities.contains(amenity),
                onTap: () => _toggleAmenity(
                  amenity,
                  !widget.answers.amenities.contains(amenity),
                ),
              ),
          ],
        ),
        const SizedBox(height: HelmSpacing.xxl),
        const _SectionHeading(
          title: 'Getting around',
          subtitle: 'Travel at a pace that feels comfortable.',
        ),
        const SizedBox(height: HelmSpacing.sm),
        _ChoiceWrap(
          children: [
            for (final option in _transportOptions)
              _ChoiceChip(
                chipKey: Key('trip-transport-${option.value}'),
                label: option.label,
                icon: option.icon,
                selected: widget.answers.transportPreferences.contains(
                  option.value,
                ),
                onTap: () => _toggleTransport(
                  option.value,
                  !widget.answers.transportPreferences.contains(option.value),
                ),
              ),
          ],
        ),
      ],
    );
  }

  Widget _firmEditors(ThemeData theme) {
    final scheme = theme.colorScheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'Must-see places',
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.bodySmall,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: HelmSpacing.sm),
        Wrap(
          spacing: HelmSpacing.sm,
          runSpacing: HelmSpacing.sm,
          children: [
            for (final label in tripMustSeeOptions)
              FilterChip(
                key: Key('trip-must-see-$label'),
                label: Text(label),
                selected: widget.answers.mustSeePlaces.contains(label),
                onSelected: (selected) => _toggleMustSee(label, selected),
              ),
          ],
        ),
        const SizedBox(height: HelmSpacing.md),
        Text(
          'Fixed reservations',
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.bodySmall,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: HelmSpacing.xs),
        Text(
          'Add a name, trip day, and start/end time so the planner can '
          'leave that slot open.',
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.meta,
            height: 1.4,
          ),
        ),
        if (widget.answers.fixedReservations.trim().isNotEmpty &&
            widget.answers.reservationItems.isEmpty) ...[
          const SizedBox(height: HelmSpacing.sm),
          Text(
            'Saved note: ${widget.answers.fixedReservations.trim()}',
            key: const Key('trip-fixed-reservations-legacy'),
            style: theme.textTheme.bodySmall,
          ),
        ],
        const SizedBox(height: HelmSpacing.sm),
        for (var i = 0; i < widget.answers.reservationItems.length; i++)
          _reservationEditor(theme, i),
        Align(
          alignment: AlignmentDirectional.centerStart,
          child: OutlinedButton.icon(
            key: const Key('trip-reservation-add'),
            onPressed: () {
              _emit(
                widget.answers.copyWith(
                  nothingSpecific: false,
                  reservationItems: [
                    ...widget.answers.reservationItems,
                    const TripFixedReservation(
                      name: '',
                      dayNumber: 1,
                      startTimeMinutes: 12 * 60,
                      durationMinutes: 120,
                    ),
                  ],
                ),
              );
            },
            icon: const Icon(Icons.add),
            label: const Text('Add reservation'),
          ),
        ),
        const SizedBox(height: HelmSpacing.md),
        TextField(
          key: const Key('trip-dietary'),
          controller: widget.dietaryController,
          decoration: const InputDecoration(
            labelText: 'Dietary needs (optional)',
            border: OutlineInputBorder(),
          ),
          onChanged: (_) => _emitFirmText(),
        ),
        const SizedBox(height: HelmSpacing.md),
        TextField(
          key: const Key('trip-accessibility'),
          controller: widget.accessibilityController,
          decoration: const InputDecoration(
            labelText: 'Accessibility needs (optional)',
            border: OutlineInputBorder(),
          ),
          onChanged: (_) => _emitFirmText(),
        ),
        const SizedBox(height: HelmSpacing.md),
        TextField(
          key: const Key('trip-max-drive'),
          controller: widget.maxDriveController,
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          decoration: const InputDecoration(
            labelText: 'Max drive time in hours (optional)',
            border: OutlineInputBorder(),
          ),
          onChanged: (_) => _emitFirmText(),
        ),
      ],
    );
  }

  Widget _reservationEditor(ThemeData theme, int index) {
    final item = widget.answers.reservationItems[index];
    final nights = widget.nights < 1 ? 1 : widget.nights;
    return Card(
      key: Key('trip-reservation-$index'),
      margin: const EdgeInsets.only(bottom: HelmSpacing.md),
      child: Padding(
        padding: const EdgeInsets.all(HelmSpacing.md),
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
                      _updateReservation(index, item.copyWith(name: value));
                    },
                  ),
                ),
                IconButton(
                  key: Key('trip-reservation-remove-$index'),
                  onPressed: () {
                    final next = [...widget.answers.reservationItems]
                      ..removeAt(index);
                    _emit(widget.answers.copyWith(reservationItems: next));
                  },
                  icon: const Icon(Icons.delete_outline),
                ),
              ],
            ),
            const SizedBox(height: HelmSpacing.sm),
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
                currentMinutes: item.endTimeMinutes ?? item.resolvedEndMinutes,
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
    final next = [...widget.answers.reservationItems];
    next[index] = updated;
    _emit(
      widget.answers.copyWith(
        nothingSpecific: false,
        reservationItems: next,
      ),
    );
  }

  Future<void> _pickTime({
    required int? currentMinutes,
    required ValueChanged<int?> onPicked,
  }) async {
    final initial = currentMinutes == null
        ? const TimeOfDay(hour: 14, minute: 0)
        : TimeOfDay(hour: currentMinutes ~/ 60, minute: currentMinutes % 60);
    final picked = await showTimePicker(
      context: context,
      initialTime: initial,
    );
    if (picked == null) return;
    onPicked(picked.hour * 60 + picked.minute);
  }
}

class _TransportOption {
  const _TransportOption(this.value, this.label, this.icon);

  final String value;
  final String label;
  final IconData icon;
}

const _transportOptions = <_TransportOption>[
  _TransportOption(
    TripQuestionnaireConstraintsStep.walkingPreference,
    'Walking',
    Icons.directions_walk_outlined,
  ),
  _TransportOption(
    TripQuestionnaireConstraintsStep.shortJourneysPreference,
    'Short journeys',
    Icons.route_outlined,
  ),
  _TransportOption(
    'Private transfers OK',
    'Private transfers OK',
    Icons.airport_shuttle_outlined,
  ),
  _TransportOption(
    'Avoid long drives',
    'Avoid long drives',
    Icons.do_not_disturb_on_outlined,
  ),
];

IconData _amenityIcon(String amenity) {
  switch (amenity) {
    case 'Pool':
      return Icons.pool_outlined;
    case 'Spa':
      return Icons.spa_outlined;
    case 'Breakfast included':
      return Icons.free_breakfast_outlined;
    case 'Family-friendly':
      return Icons.family_restroom_outlined;
    case 'Quiet location':
      return Icons.nightlight_outlined;
    default:
      return Icons.check_outlined;
  }
}

class _SectionHeading extends StatelessWidget {
  const _SectionHeading({required this.title, required this.subtitle});

  final String title;
  final String subtitle;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          title,
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.fraunces,
            fontSize: HelmTypeSize.card,
            fontWeight: FontWeight.w600,
            height: 1.25,
          ),
        ),
        const SizedBox(height: HelmSpacing.xs),
        Text(
          subtitle,
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.bodySmall,
            height: 1.4,
          ),
        ),
      ],
    );
  }
}

class _RequirementsCard extends StatelessWidget {
  const _RequirementsCard({
    required this.expanded,
    required this.onToggle,
    required this.child,
  });

  final bool expanded;
  final VoidCallback onToggle;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Material(
      color: scheme.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HelmRadius.lg),
        side: BorderSide(color: scheme.outlineVariant),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          InkWell(
            key: TripQuestionnaireConstraintsStep.requirementsToggleKey,
            onTap: onToggle,
            child: Semantics(
              expanded: expanded,
              label:
                  'Specific requirements. Reservations, dietary needs and more.',
              child: ConstrainedBox(
                constraints: const BoxConstraints(
                  minHeight: 48,
                  minWidth: double.infinity,
                ),
                child: Padding(
                  padding: const EdgeInsetsDirectional.all(HelmSpacing.lg),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Specific requirements',
                              style: TextStyle(
                                color: scheme.onSurface,
                                fontFamily: HelmFonts.outfit,
                                fontSize: HelmTypeSize.body,
                                fontWeight: FontWeight.w600,
                                height: 1.3,
                              ),
                            ),
                            const SizedBox(height: HelmSpacing.xs),
                            Text(
                              'Reservations, dietary needs and more.',
                              style: TextStyle(
                                color: scheme.onSurfaceVariant,
                                fontFamily: HelmFonts.outfit,
                                fontSize: HelmTypeSize.bodySmall,
                                height: 1.35,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: HelmSpacing.sm),
                      Icon(
                        expanded ? Icons.expand_less : Icons.expand_more,
                        color: scheme.onSurfaceVariant,
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          if (expanded)
            Padding(
              padding: const EdgeInsetsDirectional.fromSTEB(
                HelmSpacing.lg,
                0,
                HelmSpacing.lg,
                HelmSpacing.lg,
              ),
              child: child,
            ),
        ],
      ),
    );
  }
}

class _ChoiceWrap extends StatelessWidget {
  const _ChoiceWrap({required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        return Wrap(
          spacing: HelmSpacing.sm,
          runSpacing: HelmSpacing.sm,
          children: [
            for (final child in children)
              ConstrainedBox(
                constraints: BoxConstraints(maxWidth: constraints.maxWidth),
                child: child,
              ),
          ],
        );
      },
    );
  }
}

class _ChoiceChip extends StatelessWidget {
  const _ChoiceChip({
    required this.chipKey,
    required this.label,
    required this.icon,
    required this.selected,
    required this.onTap,
  });

  final Key chipKey;
  final String label;
  final IconData icon;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final foreground = selected ? scheme.onPrimary : scheme.onSurface;
    return Material(
      key: chipKey,
      color: selected ? scheme.primary : scheme.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HelmRadius.lg),
        side: BorderSide(
          color: selected ? scheme.primary : scheme.outlineVariant,
        ),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(HelmRadius.lg),
        child: Semantics(
          button: true,
          selected: selected,
          label: label,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 48),
            child: Padding(
              padding: const EdgeInsetsDirectional.symmetric(
                horizontal: HelmSpacing.md,
                vertical: HelmSpacing.sm,
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(icon, size: 18, color: foreground),
                  const SizedBox(width: HelmSpacing.sm),
                  Flexible(
                    child: Text(
                      label,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: foreground,
                        fontFamily: HelmFonts.outfit,
                        fontSize: HelmTypeSize.bodySmall,
                        fontWeight: FontWeight.w500,
                        height: 1.25,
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
}
