import 'package:flutter/material.dart';

import '../theme/helm_tokens.dart';
import '../theme/helm_typography.dart';
import '../theme/helm_wrapping_text.dart';

/// Bundled Build editorial hero (Cappadocia balloons). See `assets/build/LICENSE.txt`.
const String buildEditorialHeroAsset =
    'assets/build/build_editorial_hero.jpg';

/// Full-width editorial hero: 4:3 photograph, then left-aligned copy.
///
/// Natural photo colors are preserved — no filters, scrims, or text overlays.
class BuildLandingHero extends StatelessWidget {
  const BuildLandingHero({
    super.key,
    this.compact = false,
  });

  /// Slightly shorter frame for the signed-out panel.
  final bool compact;

  static const Key heroKey = Key('build-landing-hero');
  static const Key eyebrowKey = Key('build-landing-eyebrow');
  static const Key headlineKey = Key('build-landing-headline');
  static const Key subtitleKey = Key('build-landing-subtitle');

  /// Editorial frame (width : height).
  static const double aspectRatio = 4 / 3;

  /// Caps height on short viewports so the primary CTA stays reachable.
  static const double maxImageHeight = 240;
  static const double compactMaxImageHeight = 168;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final maxHeroHeight = compact ? compactMaxImageHeight : maxImageHeight;
    final radius = BorderRadius.circular(HelmRadius.lg);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        KeyedSubtree(
          key: heroKey,
          child: LayoutBuilder(
            builder: (context, constraints) {
              var width = constraints.maxWidth;
              if (!width.isFinite || width <= 0) {
                width = MediaQuery.sizeOf(context).width;
              }
              var height = width / aspectRatio;
              if (height > maxHeroHeight) {
                height = maxHeroHeight;
              }
              return SizedBox(
                width: width,
                height: height,
                child: Material(
                  color: scheme.surfaceContainerHighest,
                  shape: RoundedRectangleBorder(
                    borderRadius: radius,
                    side: BorderSide(color: scheme.outlineVariant),
                  ),
                  clipBehavior: Clip.antiAlias,
                  child: ClipRRect(
                    borderRadius: radius,
                    clipBehavior: Clip.antiAlias,
                    child: Image.asset(
                      buildEditorialHeroAsset,
                      fit: BoxFit.cover,
                      // Keep the balloon field and sky from the top of the
                      // portrait source inside the 4:3 landscape frame.
                      alignment: Alignment.topCenter,
                      filterQuality: FilterQuality.medium,
                      excludeFromSemantics: false,
                      semanticLabel:
                          'Hot air balloons over Cappadocia valleys at sunrise',
                      errorBuilder: (context, error, stackTrace) {
                        return ColoredBox(
                          color: scheme.surfaceContainerHighest,
                          child: Center(
                            child: Icon(
                              Icons.landscape_outlined,
                              size: compact ? 36 : 48,
                              color: scheme.onSurfaceVariant,
                            ),
                          ),
                        );
                      },
                    ),
                  ),
                ),
              );
            },
          ),
        ),
        SizedBox(height: compact ? HelmSpacing.md : HelmSpacing.lg),
        Text(
          'THE ART OF TRAVEL',
          key: eyebrowKey,
          textAlign: TextAlign.start,
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.meta,
            fontWeight: FontWeight.w500,
            letterSpacing: 1.4,
            height: 1.2,
          ),
        ),
        const SizedBox(height: HelmSpacing.sm),
        HelmWrappingText(
          'Somewhere in your dreams.',
          textKey: headlineKey,
          textAlign: TextAlign.start,
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.fraunces,
            fontSize: compact ? HelmTypeSize.section : HelmTypeSize.page,
            // Regular cut — slightly lighter than the SemiBold wordmark.
            fontWeight: FontWeight.w400,
            height: 1.2,
            letterSpacing: -0.3,
          ),
        ),
        const SizedBox(height: HelmSpacing.sm),
        HelmWrappingText(
          "Let's make it a journey.",
          textKey: subtitleKey,
          textAlign: TextAlign.start,
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.body,
            fontWeight: FontWeight.w400,
            height: 1.4,
          ),
        ),
      ],
    );
  }
}
