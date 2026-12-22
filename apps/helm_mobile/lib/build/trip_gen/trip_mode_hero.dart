import 'package:flutter/material.dart';

import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'trip_mode_theme.dart';

/// View-only cinematic destination hero for Trip Mode.
class TripModeHero extends StatefulWidget {
  const TripModeHero({
    super.key,
    required this.cityLabel,
    required this.countryLabel,
    required this.chapterLabel,
    required this.dateLabel,
    required this.progressLabel,
    required this.dayIndex,
    required this.dayCount,
    required this.weather,
    this.imageUrl,
  });

  final String cityLabel;
  final String countryLabel;
  final String chapterLabel;
  final String dateLabel;
  final String progressLabel;
  final int dayIndex;
  final int dayCount;
  final Widget weather;
  final String? imageUrl;

  @override
  State<TripModeHero> createState() => _TripModeHeroState();
}

class _TripModeHeroState extends State<TripModeHero> {
  bool _imageFailed = false;

  @override
  void didUpdateWidget(covariant TripModeHero oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.imageUrl != widget.imageUrl) _imageFailed = false;
  }

  @override
  Widget build(BuildContext context) {
    final width = MediaQuery.sizeOf(context).width;
    final headlineSize = width < 360 ? 36.0 : 48.0;
    final photo = widget.imageUrl?.trim();
    final hasPhoto = !_imageFailed && photo != null && photo.isNotEmpty;

    return Semantics(
      container: true,
      label:
          '${widget.cityLabel}, ${widget.countryLabel}. ${widget.chapterLabel}. ${widget.dateLabel}. ${widget.progressLabel}',
      child: ConstrainedBox(
        constraints: BoxConstraints(
          minHeight: hasPhoto ? (width < 360 ? 280 : 320) : 0,
        ),
        child: Stack(
        children: [
          if (hasPhoto)
            Positioned.fill(
              child: Image.network(
                photo,
                fit: BoxFit.cover,
                alignment: Alignment.center,
                excludeFromSemantics: true,
                errorBuilder: (_, __, ___) {
                  WidgetsBinding.instance.addPostFrameCallback((_) {
                    if (mounted && !_imageFailed) {
                      setState(() => _imageFailed = true);
                    }
                  });
                  return const ColoredBox(color: TripModeTheme.midnight);
                },
              ),
            )
          else
            const Positioned.fill(
              child: ColoredBox(color: TripModeTheme.midnight),
            ),
          if (hasPhoto)
            const Positioned.fill(
              child: DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [
                      Color(0x660B151C),
                      Color(0x000B151C),
                      Color(0xCC0B151C),
                      TripModeTheme.midnight,
                    ],
                    stops: [0, 0.28, 0.72, 1],
                  ),
                ),
              ),
            ),
          Padding(
            padding: const EdgeInsets.fromLTRB(
              HelmSpacing.screen,
              HelmSpacing.lg,
              HelmSpacing.screen,
              HelmSpacing.xs,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${widget.countryLabel}  ·  ${widget.chapterLabel}',
                  style: const TextStyle(
                    color: TripModeTheme.champagne,
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.meta,
                    letterSpacing: 1.4,
                    height: 1.3,
                  ),
                ),
                const SizedBox(height: HelmSpacing.sm),
                SizedBox(
                  width: double.infinity,
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    alignment: Alignment.centerLeft,
                    child: Text(
                      widget.cityLabel,
                      key: const Key('breathtaking-city'),
                      maxLines: 1,
                      softWrap: false,
                      overflow: TextOverflow.visible,
                      style: TextStyle(
                        color: TripModeTheme.ivory,
                        fontFamily: HelmFonts.fraunces,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: headlineSize,
                        height: 1.08,
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: HelmSpacing.sm),
                Text(
                  widget.dateLabel,
                  style: const TextStyle(
                    color: TripModeTheme.ivory,
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.body,
                    height: 1.35,
                  ),
                ),
                Text(
                  widget.progressLabel,
                  style: const TextStyle(
                    color: TripModeTheme.sage,
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.bodySmall,
                    height: 1.35,
                  ),
                ),
                const SizedBox(height: HelmSpacing.md),
                _DayProgress(dayIndex: widget.dayIndex, dayCount: widget.dayCount),
                const SizedBox(height: HelmSpacing.md),
                widget.weather,
              ],
            ),
          ),
        ],
        ),
      ),
    );
  }
}

class _DayProgress extends StatelessWidget {
  const _DayProgress({required this.dayIndex, required this.dayCount});

  final int dayIndex;
  final int dayCount;

  @override
  Widget build(BuildContext context) {
    if (dayCount <= 0) return const SizedBox.shrink();
    return Semantics(
      label: 'Day ${dayIndex + 1} of $dayCount',
      child: Row(
        children: [
          for (var i = 0; i < dayCount; i++) ...[
            if (i > 0) const SizedBox(width: HelmSpacing.xs),
            Expanded(
              child: Container(
                height: 3,
                decoration: BoxDecoration(
                  color: i <= dayIndex
                      ? TripModeTheme.champagne
                      : TripModeTheme.border,
                  borderRadius: BorderRadius.circular(99),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
