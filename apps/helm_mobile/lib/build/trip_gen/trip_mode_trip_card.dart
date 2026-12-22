import 'package:flutter/material.dart';

import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'driver_destination.dart';
import 'trip_mode_theme.dart';
import 'trip_wayfinding.dart';

/// Presentation-only Trip Mode trip card body. Used inside the IndexedStack pane.
/// Trips-tab offline cards continue to use [TripCardPage].
class TripModeTripCard extends StatelessWidget {
  const TripModeTripCard({
    super.key,
    required this.card,
    required this.account,
  });

  static const saveLabel = 'Save trip card offline';
  static const driversLabel = 'Show My Driver';
  static const vouchersNote =
      'Downloaded vouchers are available in Trips under Saved vouchers.';

  final OfflineTripCard card;
  final String account;

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.fromLTRB(
        HelmSpacing.screen,
        HelmSpacing.lg,
        HelmSpacing.screen,
        HelmSpacing.xl,
      ),
      children: [
        Text(
          card.title,
          style: const TextStyle(
            color: TripModeTheme.ivory,
            fontFamily: HelmFonts.fraunces,
            fontFamilyFallback: HelmFonts.arabicFallback,
            fontSize: HelmTypeSize.section,
            height: 1.15,
          ),
        ),
        const SizedBox(height: HelmSpacing.md),
        FilledButton.icon(
          icon: const Icon(Icons.download_outlined),
          label: const Text(saveLabel),
          onPressed: () async {
            final messenger = ScaffoldMessenger.of(context);
            try {
              await card.save(account);
              if (context.mounted) {
                messenger.showSnackBar(const SnackBar(
                    content: Text('Trip card saved to Trips.')));
              }
            } catch (_) {
              if (context.mounted) {
                messenger.showSnackBar(const SnackBar(
                    content: Text('Trip card could not be saved.')));
              }
            }
          },
        ),
        if (card.driverDestinations.isNotEmpty) ...[
          const SizedBox(height: HelmSpacing.md),
          const Divider(height: 1, color: TripModeTheme.border),
          Theme(
            data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
            child: ExpansionTile(
              tilePadding: EdgeInsets.zero,
              childrenPadding: EdgeInsets.zero,
              leading: const Icon(
                Icons.local_taxi_outlined,
                color: TripModeTheme.champagne,
              ),
              title: const Text(
                driversLabel,
                style: TextStyle(
                  color: TripModeTheme.ivory,
                  fontFamily: HelmFonts.fraunces,
                  fontFamilyFallback: HelmFonts.arabicFallback,
                  fontSize: HelmTypeSize.body,
                  height: 1.25,
                ),
              ),
              iconColor: TripModeTheme.champagne,
              collapsedIconColor: TripModeTheme.sage,
              children: [
                for (final destination in card.driverDestinations)
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text(
                      destination.title,
                      style: const TextStyle(
                        color: TripModeTheme.ivory,
                        fontFamily: HelmFonts.outfit,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.bodySmall,
                        height: 1.35,
                      ),
                    ),
                    onTap: () => showDriverCard(context, destination),
                  ),
              ],
            ),
          ),
        ],
        for (final section in card.sections) ...[
          const SizedBox(height: HelmSpacing.lg),
          const Divider(height: 1, color: TripModeTheme.border),
          const SizedBox(height: HelmSpacing.md),
          Text(
            section.title,
            style: const TextStyle(
              color: TripModeTheme.champagne,
              fontFamily: HelmFonts.fraunces,
              fontFamilyFallback: HelmFonts.arabicFallback,
              fontSize: HelmTypeSize.card,
              height: 1.2,
            ),
          ),
          const SizedBox(height: HelmSpacing.sm),
          for (final line in section.lines)
            Padding(
              padding: const EdgeInsets.only(bottom: HelmSpacing.xs),
              child: SelectableText(
                line,
                style: const TextStyle(
                  color: TripModeTheme.ivory,
                  fontFamily: HelmFonts.outfit,
                  fontFamilyFallback: HelmFonts.arabicFallback,
                  fontSize: HelmTypeSize.bodySmall,
                  height: 1.4,
                ),
              ),
            ),
        ],
        const SizedBox(height: HelmSpacing.xl),
        const Text(
          vouchersNote,
          style: TextStyle(
            color: TripModeTheme.sage,
            fontFamily: HelmFonts.outfit,
            fontFamilyFallback: HelmFonts.arabicFallback,
            fontSize: HelmTypeSize.meta,
            height: 1.35,
          ),
        ),
      ],
    );
  }
}
