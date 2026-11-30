import 'package:flutter/material.dart';

import '../build/trip_gen/trip_answers.dart';
import '../widgets/helm_editorial_row.dart';
import 'explore_interest_match.dart';

/// Destination card with why-match + concrete example for an Explore interest.
class InterestMatchCard extends StatelessWidget {
  const InterestMatchCard({
    super.key,
    required this.match,
    required this.onTap,
  });

  final InterestDestinationMatch match;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final languageCode = Localizations.localeOf(context).languageCode;
    final destination = match.destination;
    return HelmEditorialRow(
      rowKey: Key('explore-interest-match-${destination.slug}'),
      meta: exploreInterestLabel(match.interest),
      title: destination.nameForLanguage(languageCode),
      subtitle: destination.alternateNameForLanguage(languageCode),
      body: '${match.whyMatch}\n${match.exampleActivity}',
      imageUrl: destination.coverImageUrl,
      imageAlt: destination.coverAltForLanguage(languageCode),
      actionLabel: 'Explore',
      onTap: onTap,
    );
  }
}
