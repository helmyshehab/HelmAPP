import 'package:flutter/material.dart';

import '../theme/helm_tokens.dart';
import '../theme/helm_typography.dart';
import 'destination_card.dart';
import 'destination_group.dart';
import 'destination_list_item.dart';

/// Cities & areas inside a destination group.
class DestinationGroupScreen extends StatelessWidget {
  const DestinationGroupScreen({
    super.key,
    required this.group,
    required this.countryNames,
    required this.onDestinationSelected,
  });

  final DestinationGroupView group;
  final Map<String, String> countryNames;
  final void Function(DestinationListItem item) onDestinationSelected;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(
        title: Text(group.labelEn),
      ),
      body: ListView(
        key: Key('explore-group-screen-${group.id}'),
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
        children: [
          if (group.summaryEn case final summary?) ...[
            Text(
              summary,
              key: const Key('explore-group-summary'),
              style: TextStyle(
                color: scheme.onSurfaceVariant,
                fontFamily: HelmFonts.outfit,
                fontSize: HelmTypeSize.bodySmall,
                height: 1.45,
              ),
            ),
            const SizedBox(height: HelmSpacing.lg),
          ],
          Text(
            'Cities & areas',
            key: const Key('explore-group-cities-heading'),
            style: TextStyle(
              color: scheme.onSurface,
              fontFamily: HelmFonts.fraunces,
              fontSize: HelmTypeSize.section,
              fontWeight: FontWeight.w600,
              height: 1.25,
            ),
          ),
          const SizedBox(height: HelmSpacing.md),
          for (var i = 0; i < group.members.length; i++) ...[
            if (i > 0) const SizedBox(height: 12),
            DestinationCard(
              item: group.members[i],
              countryNames: countryNames,
              onTap: () => onDestinationSelected(group.members[i]),
            ),
          ],
        ],
      ),
    );
  }
}
