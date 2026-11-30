import 'package:flutter/material.dart';

import '../build/trip_gen/trip_answers.dart';
import '../theme/helm_tokens.dart';
import '../theme/helm_typography.dart';
import 'explore_interest_match.dart';
import 'interest_match_card.dart';

/// Explore “Find your kind of trip” chips + match results.
class ExploreInterestSection extends StatelessWidget {
  const ExploreInterestSection({
    super.key,
    required this.selected,
    required this.onSelected,
    this.matches = const [],
    this.loadingMatches = false,
    this.onMatchTap,
  });

  final TripInterest? selected;
  final ValueChanged<TripInterest?> onSelected;
  final List<InterestDestinationMatch> matches;
  final bool loadingMatches;
  final ValueChanged<InterestDestinationMatch>? onMatchTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Column(
      key: const Key('explore-interest-section'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'Find your kind of trip',
          key: const Key('explore-interest-heading'),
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
          'Pick an interest to see published places that fit.',
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.bodySmall,
            height: 1.35,
          ),
        ),
        const SizedBox(height: HelmSpacing.sm),
        Wrap(
          spacing: HelmSpacing.sm,
          runSpacing: HelmSpacing.sm,
          children: [
            for (final interest in exploreTripInterests)
              FilterChip(
                key: Key('explore-interest-${interest.name}'),
                label: Text(exploreInterestLabel(interest)),
                selected: selected == interest,
                onSelected: (value) {
                  onSelected(value ? interest : null);
                },
                showCheckmark: false,
                selectedColor: scheme.primaryContainer,
                checkmarkColor: scheme.onPrimaryContainer,
                labelStyle: TextStyle(
                  color: selected == interest
                      ? scheme.onPrimaryContainer
                      : scheme.onSurface,
                  fontFamily: HelmFonts.outfit,
                  fontSize: HelmTypeSize.bodySmall,
                  fontWeight: FontWeight.w500,
                ),
                side: BorderSide(
                  color: selected == interest
                      ? scheme.primary
                      : scheme.outlineVariant,
                ),
              ),
          ],
        ),
        if (selected != null) ...[
          const SizedBox(height: HelmSpacing.md),
          if (loadingMatches)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: HelmSpacing.md),
              child: Center(
                child: SizedBox(
                  key: Key('explore-interest-matches-loading'),
                  width: 24,
                  height: 24,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ),
              ),
            )
          else if (matches.isEmpty)
            Text(
              'Not enough published catalog for '
              '${exploreInterestLabel(selected!)} yet. '
              'Try another interest, search, or browse below.',
              key: const Key('explore-interest-sparse'),
              style: TextStyle(
                color: scheme.onSurfaceVariant,
                fontFamily: HelmFonts.outfit,
                fontSize: HelmTypeSize.bodySmall,
                height: 1.4,
              ),
            )
          else ...[
            for (var i = 0; i < matches.length; i++) ...[
              if (i > 0) const SizedBox(height: HelmSpacing.sm),
              InterestMatchCard(
                match: matches[i],
                onTap: () => onMatchTap?.call(matches[i]),
              ),
            ],
          ],
        ],
      ],
    );
  }
}
