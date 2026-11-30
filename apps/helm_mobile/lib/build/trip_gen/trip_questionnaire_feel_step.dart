import 'package:flutter/material.dart';

import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'trip_answers.dart';

/// Interests + pace step — photographic 2×2 cards and descriptive pace options.
class TripQuestionnaireFeelStep extends StatelessWidget {
  const TripQuestionnaireFeelStep({
    super.key,
    required this.answers,
    required this.onAnswersChanged,
    this.stepError,
  });

  static const Key selectedCountKey = Key('trip-interest-selected-count');

  static const int maxInterests = 3;

  static const Map<TripInterest, String> interestAssetPaths = {
    TripInterest.culture: 'assets/build/interests/interest_culture.jpg',
    TripInterest.adventure: 'assets/build/interests/interest_adventure.jpg',
    TripInterest.food: 'assets/build/interests/interest_food.jpg',
    TripInterest.nature: 'assets/build/interests/interest_nature.jpg',
    // Temporary stand-in until a dedicated Nightlife still is approved.
    TripInterest.nightlife: 'assets/build/interests/interest_nightlife.jpg',
  };

  /// Cover crop bias — Food favors the pasta plate (lower in the source).
  static Alignment interestImageAlignment(TripInterest interest) {
    switch (interest) {
      case TripInterest.food:
        return const Alignment(0, 0.55);
      case TripInterest.culture:
      case TripInterest.adventure:
      case TripInterest.nature:
      case TripInterest.nightlife:
        return Alignment.center;
    }
  }

  /// Gradient stops for the label scrim. Culture keeps most of the frame clear.
  static List<double> interestOverlayStops(TripInterest interest) {
    switch (interest) {
      case TripInterest.culture:
        return const <double>[0.0, 0.58, 1.0];
      case TripInterest.adventure:
      case TripInterest.food:
      case TripInterest.nature:
      case TripInterest.nightlife:
        return const <double>[0.0, 1.0];
    }
  }

  /// Bottom-weighted scrim for label contrast. Culture uses a lighter,
  /// label-only pass because the source photo is already dark.
  static List<Color> interestOverlayColors(TripInterest interest) {
    switch (interest) {
      case TripInterest.culture:
        return <Color>[
          Colors.black.withValues(alpha: 0.0),
          Colors.black.withValues(alpha: 0.0),
          Colors.black.withValues(alpha: 0.34),
        ];
      case TripInterest.adventure:
      case TripInterest.food:
      case TripInterest.nature:
      case TripInterest.nightlife:
        return <Color>[
          Colors.black.withValues(alpha: 0.05),
          Colors.black.withValues(alpha: 0.55),
        ];
    }
  }

  /// UI pace descriptions (planner keeps [paceLabel] wording).
  static String paceDescription(TripPace pace) {
    switch (pace) {
      case TripPace.relaxed:
        return 'Slow mornings, room to breathe.';
      case TripPace.balanced:
        return 'A little exploring, a little unwinding.';
      case TripPace.packed:
        return 'Make the most of every moment.';
    }
  }

  final TripAnswers answers;
  final ValueChanged<TripAnswers> onAnswersChanged;
  final String? stepError;

  void _toggleInterest(TripInterest interest) {
    final next = {...answers.interests};
    if (next.contains(interest)) {
      next.remove(interest);
    } else {
      if (next.length >= maxInterests) return;
      next.add(interest);
    }
    onAnswersChanged(
      answers.copyWith(
        interests: next,
        lifestyle: next.isEmpty
            ? answers.lifestyle
            : lifestyleFromInterest(next.first),
      ),
    );
  }

  void _setPace(TripPace pace) {
    if (answers.pace == pace) return;
    onAnswersChanged(answers.copyWith(pace: pace));
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final selectedCount = answers.interests.length;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'What makes your soul wander?',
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
          'Every traveler sees the world differently.',
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.bodySmall,
            height: 1.4,
          ),
        ),
        if (stepError != null) ...[
          const SizedBox(height: HelmSpacing.md),
          Text(
            stepError!,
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
        Row(
          children: [
            Expanded(
              child: Text(
                'Interests',
                style: TextStyle(
                  color: scheme.onSurface,
                  fontFamily: HelmFonts.outfit,
                  fontSize: HelmTypeSize.bodySmall,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            Text(
              '$selectedCount of $maxInterests selected',
              key: selectedCountKey,
              style: TextStyle(
                color: scheme.onSurfaceVariant,
                fontFamily: HelmFonts.outfit,
                fontSize: HelmTypeSize.meta,
                height: 1.3,
              ),
            ),
          ],
        ),
        const SizedBox(height: HelmSpacing.sm),
        _InterestGrid(
          selected: answers.interests,
          onToggle: _toggleInterest,
        ),
        const SizedBox(height: HelmSpacing.xl),
        Text(
          'Daily pace',
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.bodySmall,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: HelmSpacing.sm),
        for (var i = 0; i < TripPace.values.length; i++) ...[
          if (i > 0) const SizedBox(height: HelmSpacing.sm),
          _PaceOption(
            pace: TripPace.values[i],
            selected: answers.pace == TripPace.values[i],
            onTap: () => _setPace(TripPace.values[i]),
          ),
        ],
      ],
    );
  }
}

class _InterestGrid extends StatelessWidget {
  const _InterestGrid({
    required this.selected,
    required this.onToggle,
  });

  final Set<TripInterest> selected;
  final ValueChanged<TripInterest> onToggle;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        const gap = HelmSpacing.sm;
        final tileWidth = (constraints.maxWidth - gap) / 2;
        // Keep a consistent cinematic card height across themes/widths.
        final tileHeight = (tileWidth * 1.15).clamp(132.0, 188.0);
        return Wrap(
          spacing: gap,
          runSpacing: gap,
          children: [
            for (final interest in TripInterest.values)
              SizedBox(
                width: tileWidth,
                height: tileHeight,
                child: _InterestCard(
                  interest: interest,
                  selected: selected.contains(interest),
                  onTap: () => onToggle(interest),
                ),
              ),
          ],
        );
      },
    );
  }
}

class _InterestCard extends StatelessWidget {
  const _InterestCard({
    required this.interest,
    required this.selected,
    required this.onTap,
  });

  final TripInterest interest;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final label = interestLabel(interest);
    final asset = TripQuestionnaireFeelStep.interestAssetPaths[interest]!;

    return Material(
      key: Key('trip-interest-${interest.name}'),
      color: scheme.surfaceContainer,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HelmRadius.md),
        side: BorderSide(
          color: selected ? scheme.primary : scheme.outlineVariant,
          width: selected ? 2.5 : 1,
        ),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(HelmRadius.md),
        child: Semantics(
          button: true,
          selected: selected,
          label: label,
          child: Stack(
            fit: StackFit.expand,
            children: [
              Image.asset(
                asset,
                fit: BoxFit.cover,
                alignment:
                    TripQuestionnaireFeelStep.interestImageAlignment(interest),
                filterQuality: FilterQuality.medium,
                errorBuilder: (context, error, stackTrace) {
                  return ColoredBox(color: scheme.surfaceContainerHighest);
                },
              ),
              DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    stops: TripQuestionnaireFeelStep.interestOverlayStops(
                      interest,
                    ),
                    colors: TripQuestionnaireFeelStep.interestOverlayColors(
                      interest,
                    ),
                  ),
                ),
              ),
              if (selected)
                Positioned(
                  top: HelmSpacing.sm,
                  right: HelmSpacing.sm,
                  child: Icon(
                    Icons.check_circle,
                    size: 22,
                    color: scheme.primary,
                    shadows: const [
                      Shadow(color: Colors.black54, blurRadius: 4),
                    ],
                  ),
                ),
              Positioned(
                left: HelmSpacing.sm,
                right: HelmSpacing.sm,
                bottom: HelmSpacing.sm,
                child: Text(
                  label,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: Colors.white,
                    fontFamily: HelmFonts.outfit,
                    fontSize: HelmTypeSize.bodySmall,
                    fontWeight: FontWeight.w600,
                    height: 1.2,
                    shadows: const [
                      Shadow(color: Colors.black54, blurRadius: 6),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _PaceOption extends StatelessWidget {
  const _PaceOption({
    required this.pace,
    required this.selected,
    required this.onTap,
  });

  final TripPace pace;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final label = paceLabel(pace);
    final description = TripQuestionnaireFeelStep.paceDescription(pace);

    return Material(
      key: Key('trip-pace-${pace.name}'),
      color: selected ? scheme.primaryContainer : scheme.surfaceContainer,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HelmRadius.md),
        side: BorderSide(
          color: selected ? scheme.primary : scheme.outlineVariant,
          width: selected ? 2 : 1,
        ),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(HelmRadius.md),
        child: Semantics(
          button: true,
          selected: selected,
          label: '$label. $description',
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: HelmSpacing.md,
              vertical: HelmSpacing.md,
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(
                  selected
                      ? Icons.radio_button_checked
                      : Icons.radio_button_off,
                  size: 22,
                  color: selected ? scheme.primary : scheme.onSurfaceVariant,
                ),
                const SizedBox(width: HelmSpacing.sm),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        label,
                        style: TextStyle(
                          color: selected
                              ? scheme.onPrimaryContainer
                              : scheme.onSurface,
                          fontFamily: HelmFonts.outfit,
                          fontSize: HelmTypeSize.bodySmall,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      const SizedBox(height: HelmSpacing.xs),
                      Text(
                        description,
                        style: TextStyle(
                          color: selected
                              ? scheme.onPrimaryContainer
                                  .withValues(alpha: 0.85)
                              : scheme.onSurfaceVariant,
                          fontFamily: HelmFonts.outfit,
                          fontSize: HelmTypeSize.meta,
                          height: 1.35,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
