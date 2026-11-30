import 'package:flutter/material.dart';

import '../theme/helm_tokens.dart';
import '../theme/helm_typography.dart';
import '../widgets/helm_editorial_row.dart';
import 'destination_group.dart';

/// Explore entry card for a destination group (country or region).
class DestinationGroupCard extends StatelessWidget {
  const DestinationGroupCard({
    super.key,
    required this.group,
    required this.onTap,
  });

  final DestinationGroupView group;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kindLabel =
        group.kind == DestinationGroupKind.region ? 'Region' : 'Country';
    final memberPreview = group.members
        .take(3)
        .map((m) => m.nameEn)
        .join(' · ');
    final more = group.members.length > 3
        ? ' · +${group.members.length - 3}'
        : '';
    return HelmEditorialRow(
      rowKey: Key('explore-group-${group.id}'),
      meta: kindLabel,
      title: group.labelEn,
      body: group.summaryEn ??
          (memberPreview.isEmpty ? null : '$memberPreview$more'),
      imageUrl: group.coverImageUrl,
      actionLabel: 'Browse',
      onTap: onTap,
    );
  }
}

/// Section heading above group cards on Explore.
class DestinationGroupsSectionHeader extends StatelessWidget {
  const DestinationGroupsSectionHeader({super.key});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: HelmSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Where we take you',
            key: const Key('explore-section-heading'),
            style: TextStyle(
              color: scheme.onSurface,
              fontFamily: HelmFonts.fraunces,
              fontSize: 28,
              fontWeight: FontWeight.w600,
              height: 1.25,
              letterSpacing: -0.3,
            ),
          ),
          const SizedBox(height: HelmSpacing.sm),
          Text(
            "Through HELM's eyes.",
            key: const Key('explore-section-subtitle'),
            style: TextStyle(
              color: scheme.onSurfaceVariant,
              fontFamily: HelmFonts.outfit,
              fontSize: 16,
              fontStyle: FontStyle.italic,
              height: 1.45,
            ),
          ),
        ],
      ),
    );
  }
}
