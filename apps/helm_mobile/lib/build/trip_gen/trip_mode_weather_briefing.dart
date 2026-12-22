import 'package:flutter/material.dart';

import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'trip_mode_theme.dart';

/// View-only compact weather briefing. Refresh stays a callback from the screen.
class TripModeWeatherBriefing extends StatelessWidget {
  const TripModeWeatherBriefing({
    super.key,
    required this.summary,
    required this.raining,
    this.advice,
    this.onRefresh,
  });

  final String summary;
  final String? advice;
  final bool raining;
  final VoidCallback? onRefresh;

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 10, right: HelmSpacing.sm),
          child: Icon(
            raining ? Icons.umbrella_outlined : Icons.wb_sunny_outlined,
            color: TripModeTheme.champagne,
            size: 22,
          ),
        ),
        Expanded(
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  summary,
                  style: const TextStyle(
                    color: TripModeTheme.ivory,
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.bodySmall,
                    height: 1.35,
                  ),
                ),
                if (advice != null) ...[
                  const SizedBox(height: HelmSpacing.xs),
                  Text(
                    advice!,
                    style: const TextStyle(
                      color: TripModeTheme.sage,
                      fontFamily: HelmFonts.outfit,
                      fontFamilyFallback: HelmFonts.arabicFallback,
                      fontSize: HelmTypeSize.meta,
                      height: 1.4,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
        if (onRefresh != null)
          IconButton(
            tooltip: 'Refresh weather',
            onPressed: onRefresh,
            icon: const Icon(Icons.refresh),
          ),
      ],
    );
  }
}
