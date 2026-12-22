import 'package:flutter/material.dart';

import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'breathtaking_trip.dart';
import 'trip_mode_theme.dart';

/// Presentation-only daily assistance. Callbacks and eligibility stay on the screen.
class TripModeAssistance extends StatelessWidget {
  const TripModeAssistance({
    super.key,
    required this.mood,
    required this.onMood,
    this.showActions = true,
    this.detoursEnabled = true,
    this.detourBusy = false,
    this.onSaveMyDay,
    this.onDetour,
    this.onNightEdit,
  });

  static const heading = 'Make the day yours';

  final TripMood mood;
  final ValueChanged<TripMood> onMood;
  final bool showActions;
  final bool detoursEnabled;
  final bool detourBusy;
  final VoidCallback? onSaveMyDay;
  final VoidCallback? onDetour;
  final VoidCallback? onNightEdit;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: HelmSpacing.xl),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            heading,
            style: TextStyle(
              color: TripModeTheme.ivory,
              fontFamily: HelmFonts.fraunces,
              fontFamilyFallback: HelmFonts.arabicFallback,
              fontSize: HelmTypeSize.section,
              height: 1.15,
            ),
          ),
          const SizedBox(height: HelmSpacing.md),
          const Text(
            'Today’s mood',
            style: TextStyle(
              color: TripModeTheme.champagne,
              fontFamily: HelmFonts.outfit,
              fontFamilyFallback: HelmFonts.arabicFallback,
              fontSize: HelmTypeSize.meta,
              letterSpacing: 1.4,
              height: 1.3,
            ),
          ),
          const SizedBox(height: HelmSpacing.sm),
          Wrap(
            spacing: HelmSpacing.sm,
            runSpacing: HelmSpacing.xs,
            children: [
              for (final (option, name) in const [
                (TripMood.original, 'As planned'),
                (TripMood.slow, 'Take it slow'),
                (TripMood.explore, 'Explore more'),
                (TripMood.rainy, 'Rainy day'),
              ])
                ChoiceChip(
                  label: Text(name),
                  selected: mood == option,
                  onSelected: (_) => onMood(option),
                ),
            ],
          ),
          if (showActions) ...[
            const SizedBox(height: HelmSpacing.md),
            _AssistanceRow(
              icon: Icons.umbrella_outlined,
              title: 'Save My Day',
              description: detourBusy
                  ? 'Checking a safer plan for today…'
                  : 'Look for a calmer plan around today’s bookings.',
              onTap: detoursEnabled ? onSaveMyDay : null,
            ),
            const Divider(height: 1, color: TripModeTheme.border),
            _AssistanceRow(
              icon: Icons.explore_outlined,
              title: 'One Good Detour',
              description: detourBusy
                  ? 'Checking whether one stop still fits…'
                  : 'See if one indoor stop fits before the next booking.',
              onTap: detoursEnabled ? onDetour : null,
            ),
            const Divider(height: 1, color: TripModeTheme.border),
            _AssistanceRow(
              icon: Icons.nights_stay_outlined,
              title: 'The Night Edit',
              description:
                  'Evening options that still get you back to the hotel.',
              onTap: onNightEdit,
            ),
          ],
        ],
      ),
    );
  }
}

class _AssistanceRow extends StatelessWidget {
  const _AssistanceRow({
    required this.icon,
    required this.title,
    required this.description,
    this.onTap,
  });

  final IconData icon;
  final String title;
  final String description;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final enabled = onTap != null;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: HelmSpacing.md),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Icon(
                icon,
                color:
                    enabled ? TripModeTheme.champagne : TripModeTheme.disabled,
                size: 22,
              ),
            ),
            const SizedBox(width: HelmSpacing.md),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: TextStyle(
                      color: enabled
                          ? TripModeTheme.ivory
                          : TripModeTheme.disabled,
                      fontFamily: HelmFonts.outfit,
                      fontFamilyFallback: HelmFonts.arabicFallback,
                      fontSize: HelmTypeSize.body,
                      height: 1.3,
                    ),
                  ),
                  const SizedBox(height: HelmSpacing.xs),
                  Text(
                    description,
                    style: TextStyle(
                      color:
                          enabled ? TripModeTheme.sage : TripModeTheme.disabled,
                      fontFamily: HelmFonts.outfit,
                      fontFamilyFallback: HelmFonts.arabicFallback,
                      fontSize: HelmTypeSize.bodySmall,
                      height: 1.35,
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
