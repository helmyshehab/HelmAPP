import 'package:flutter/material.dart';

import '../theme/helm_tokens.dart';
import '../theme/helm_typography.dart';
import 'continue_your_trip.dart';

/// Compact Explore resume card — one title, body, and primary action.
class ContinueYourTripCard extends StatelessWidget {
  const ContinueYourTripCard({
    super.key,
    required this.item,
    required this.onAction,
  });

  final ContinueYourTripItem item;
  final VoidCallback onAction;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;

    return Semantics(
      container: true,
      label: 'Continue your trip. ${item.title}. ${item.body}',
      child: Container(
        key: const Key('explore-continue-card'),
        width: double.infinity,
        margin: const EdgeInsets.only(bottom: HelmSpacing.xl),
        padding: const EdgeInsets.all(HelmSpacing.lg),
        decoration: BoxDecoration(
          color: scheme.surface,
          borderRadius: BorderRadius.circular(HelmRadius.md),
          border: Border.all(color: scheme.outlineVariant),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Continue your trip',
              key: const Key('explore-continue-eyebrow'),
              style: theme.textTheme.labelLarge?.copyWith(
                color: scheme.onSurfaceVariant,
                fontFamily: HelmFonts.outfit,
              ),
            ),
            const SizedBox(height: HelmSpacing.xs),
            Text(
              item.title,
              key: const Key('explore-continue-title'),
              style: TextStyle(
                color: scheme.onSurface,
                fontFamily: HelmFonts.fraunces,
                fontSize: HelmTypeSize.card,
                fontWeight: FontWeight.w600,
                height: 1.25,
              ),
            ),
            const SizedBox(height: HelmSpacing.sm),
            Text(
              item.body,
              key: const Key('explore-continue-body'),
              style: theme.textTheme.bodyMedium?.copyWith(
                color: scheme.onSurfaceVariant,
                fontFamily: HelmFonts.outfit,
                height: 1.45,
              ),
            ),
            const SizedBox(height: HelmSpacing.lg),
            FilledButton(
              key: const Key('explore-continue-action'),
              onPressed: onAction,
              child: Text(item.actionLabel),
            ),
          ],
        ),
      ),
    );
  }
}
