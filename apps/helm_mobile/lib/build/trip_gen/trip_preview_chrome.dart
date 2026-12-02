import 'package:flutter/material.dart';

import '../../theme/helm_colors.dart';
import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import '../../theme/helm_wordmark.dart';
import '../../widgets/helm_loading_experience.dart';
import 'trip_preview_editorial.dart';

/// Shared bilingual header for the feasible trip preview.
///
/// Equal 48 dp side slots keep the wordmark centered and its diacritics
/// inside the bar. Bookmark reflects saved / dirty / unsaved state.
class TripPreviewHeader extends StatelessWidget {
  const TripPreviewHeader({
    super.key,
    required this.onBack,
    required this.onBookmark,
    required this.saving,
    required this.saved,
    required this.dirty,
  });

  final VoidCallback onBack;
  final VoidCallback? onBookmark;
  final bool saving;

  /// True when a server draft id is bound to this preview.
  final bool saved;

  /// True when local edits are ahead of the last successful save.
  final bool dirty;

  String get _tooltip {
    if (!saved) return 'Save trip';
    if (dirty) return 'Save changes';
    return 'Remove saved trip';
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final scaler = MediaQuery.textScalerOf(context);
    final fontSize = theme.textTheme.titleLarge?.fontSize ?? HelmTypeSize.card;

    return Material(
      color: scheme.surface,
      child: SafeArea(
        bottom: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            LayoutBuilder(
              builder: (context, constraints) {
                const sideSlot = 48.0;
                final titleSlot = (constraints.maxWidth - 2 * sideSlot)
                    .clamp(0.0, double.infinity)
                    .toDouble();
                final height = HelmWordmark.toolbarHeight(
                  maxWidth: titleSlot,
                  fontSize: fontSize,
                  textScaler: scaler,
                );
                return SizedBox(
                  height: height,
                  child: Row(
                    children: [
                      SizedBox(
                        width: sideSlot,
                        height: sideSlot,
                        child: BackButton(onPressed: onBack),
                      ),
                      Expanded(
                        child: IconTheme(
                          data: IconThemeData(color: scheme.onSurface),
                          child: DefaultTextStyle(
                            style: HelmWordmark.runStyle(
                              fontSize: fontSize,
                              fontFamily: HelmFonts.fraunces,
                              color: scheme.onSurface,
                            ),
                            child: const Center(child: HelmWordmark()),
                          ),
                        ),
                      ),
                      SizedBox(
                        width: sideSlot,
                        height: sideSlot,
                        child: IconButton(
                          key: const Key('trip-preview-save'),
                          tooltip: _tooltip,
                          padding: EdgeInsets.zero,
                          constraints: const BoxConstraints.tightFor(
                            width: sideSlot,
                            height: sideSlot,
                          ),
                          onPressed: saving ? null : onBookmark,
                          icon: saving
                              ? SizedBox.square(
                                  dimension: 18,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: scheme.primary,
                                  ),
                                )
                              : _BookmarkIcon(
                                  saved: saved,
                                  dirty: dirty,
                                  color: scheme.primary,
                                  surface: scheme.surface,
                                ),
                        ),
                      ),
                    ],
                  ),
                );
              },
            ),
            Divider(height: 1, thickness: 1, color: scheme.outlineVariant),
          ],
        ),
      ),
    );
  }
}

class _BookmarkIcon extends StatelessWidget {
  const _BookmarkIcon({
    required this.saved,
    required this.dirty,
    required this.color,
    required this.surface,
  });

  final bool saved;
  final bool dirty;
  final Color color;
  final Color surface;

  @override
  Widget build(BuildContext context) {
    if (!saved) {
      return const Icon(Icons.bookmark_border);
    }
    return Stack(
      key: dirty ? const Key('trip-preview-save-dirty') : null,
      clipBehavior: Clip.none,
      alignment: Alignment.center,
      children: [
        Icon(Icons.bookmark, color: color),
        if (dirty)
          Positioned(
            right: -1,
            top: -1,
            child: Container(
              width: 8,
              height: 8,
              decoration: BoxDecoration(
                color: color,
                shape: BoxShape.circle,
                border: Border.all(color: surface, width: 1.5),
              ),
            ),
          ),
      ],
    );
  }
}

/// Cinematic itinerary hero: 16:9 media over a forest editorial panel.
///
/// [imageUrl] comes from the destination catalog cover when available;
/// missing or failed loads keep the reserved frame and landscape icon.
class TripPreviewHero extends StatelessWidget {
  const TripPreviewHero({
    super.key,
    required this.destinationName,
    required this.nightsLabel,
    required this.travelersLabel,
    this.imageUrl,
    this.imageAlt,
  });

  final String destinationName;
  final String nightsLabel;
  final String travelersLabel;
  final String? imageUrl;
  final String? imageAlt;

  @override
  Widget build(BuildContext context) {
    const ink = HelmColors.lightSurface;
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        HelmSpacing.screen,
        HelmSpacing.md,
        HelmSpacing.screen,
        HelmSpacing.sm,
      ),
      child: DecoratedBox(
        decoration: const BoxDecoration(
          color: HelmColors.lightPrimary,
          borderRadius: BorderRadius.all(Radius.circular(HelmRadius.lg)),
        ),
        child: ClipRRect(
          borderRadius: const BorderRadius.all(Radius.circular(HelmRadius.lg)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              HelmPreviewMediaFrame(
                key: const Key('trip-preview-destination-media'),
                imageUrl: imageUrl,
                semanticLabel: imageAlt ?? destinationName,
                placeholderIcon: Icons.landscape_outlined,
                borderRadius: BorderRadius.zero,
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(
                  HelmSpacing.lg,
                  HelmSpacing.md,
                  HelmSpacing.lg,
                  HelmSpacing.md,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      destinationName,
                      key: const Key('trip-preview-destination'),
                      style: const TextStyle(
                        color: ink,
                        fontFamily: HelmFonts.fraunces,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.card,
                        height: 1.2,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    const SizedBox(height: HelmSpacing.xs),
                    Text(
                      '$nightsLabel · $travelersLabel',
                      style: TextStyle(
                        color: ink.withValues(alpha: 0.85),
                        fontFamily: HelmFonts.outfit,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.bodySmall,
                        height: HelmArabicType.bodyLineHeight,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Interests + pace chips below the destination hero.
class TripPreviewInterestPaceTags extends StatelessWidget {
  const TripPreviewInterestPaceTags({
    super.key,
    required this.paceText,
    required this.onEditPace,
    this.interestsLabel,
    this.showPaceEdit = true,
  });

  final String paceText;
  final VoidCallback? onEditPace;
  final String? interestsLabel;

  /// Bali and Istanbul keep the pace control. Thailand omits it.
  final bool showPaceEdit;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    Widget chip(String label) {
      return DecoratedBox(
        decoration: BoxDecoration(
          color: scheme.brightness == Brightness.dark
              ? scheme.surfaceContainerHighest
              : HelmColors.sand.withValues(alpha: 0.65),
          borderRadius: const BorderRadius.all(Radius.circular(HelmRadius.md)),
        ),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: HelmSpacing.md,
            vertical: HelmSpacing.sm,
          ),
          child: Text(
            label,
            style: TextStyle(
              color: scheme.onSurface,
              fontFamily: HelmFonts.outfit,
              fontFamilyFallback: HelmFonts.arabicFallback,
              fontSize: HelmTypeSize.meta,
              fontWeight: FontWeight.w600,
              height: 1.2,
            ),
          ),
        ),
      );
    }

    return Padding(
      padding: const EdgeInsets.fromLTRB(
        HelmSpacing.screen,
        0,
        HelmSpacing.screen,
        HelmSpacing.sm,
      ),
      child: Row(
        children: [
          Expanded(
            child: Wrap(
              spacing: HelmSpacing.sm,
              runSpacing: HelmSpacing.sm,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                if (interestsLabel != null && interestsLabel!.isNotEmpty)
                  chip(interestsLabel!),
                chip(paceText),
              ],
            ),
          ),
          if (showPaceEdit)
            IconButton(
              key: const Key('trip-preview-edit-pace'),
              tooltip: 'Edit pace',
              onPressed: onEditPace,
              icon: const Icon(Icons.edit_outlined, size: 18),
            ),
        ],
      ),
    );
  }
}

/// Compact inset forest-green estimated total + budget status above the tabs.
class TripPreviewBudgetSummary extends StatelessWidget {
  const TripPreviewBudgetSummary({
    super.key,
    required this.totalEgpLabel,
    required this.differenceLabel,
    required this.overBudget,
    required this.onOpenBreakdown,
  });

  final String totalEgpLabel;
  final String differenceLabel;
  final bool overBudget;
  final VoidCallback onOpenBreakdown;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    const ink = HelmColors.lightSurface;
    final statusColor = overBudget ? HelmColors.champagne : ink;
    final radius = BorderRadius.circular(HelmRadius.md);
    return ColoredBox(
      color: scheme.surface,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(
          HelmSpacing.screen,
          HelmSpacing.sm,
          HelmSpacing.screen,
          HelmSpacing.sm,
        ),
        child: Material(
          key: const Key('trip-preview-estimate'),
          color: HelmColors.lightPrimary,
          borderRadius: radius,
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: onOpenBreakdown,
            borderRadius: radius,
            child: Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: HelmSpacing.lg,
                vertical: HelmSpacing.md,
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          'Estimated total',
                          style: TextStyle(
                            color: ink.withValues(alpha: 0.78),
                            fontFamily: HelmFonts.outfit,
                            fontFamilyFallback: HelmFonts.arabicFallback,
                            fontSize: HelmTypeSize.meta,
                            fontWeight: FontWeight.w500,
                            height: 1.2,
                          ),
                        ),
                        const SizedBox(height: HelmSpacing.xxs),
                        Text(
                          totalEgpLabel,
                          key: const Key('trip-preview-estimate-total'),
                          style: const TextStyle(
                            color: ink,
                            fontFamily: HelmFonts.fraunces,
                            fontFamilyFallback: HelmFonts.arabicFallback,
                            fontSize: HelmTypeSize.card,
                            height: 1.15,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: HelmSpacing.md),
                  Flexible(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          differenceLabel,
                          key: const Key('trip-preview-estimate-difference'),
                          textAlign: TextAlign.end,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: statusColor,
                            fontFamily: HelmFonts.outfit,
                            fontFamilyFallback: HelmFonts.arabicFallback,
                            fontSize: HelmTypeSize.meta,
                            fontWeight: FontWeight.w600,
                            height: 1.25,
                          ),
                        ),
                        const SizedBox(height: HelmSpacing.xxs),
                        Row(
                          key: const Key('trip-preview-estimate-breakdown'),
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              'View budget',
                              style: TextStyle(
                                color: ink.withValues(alpha: 0.9),
                                fontFamily: HelmFonts.outfit,
                                fontFamilyFallback: HelmFonts.arabicFallback,
                                fontSize: HelmTypeSize.meta,
                                fontWeight: FontWeight.w600,
                                height: 1.2,
                              ),
                            ),
                            Icon(
                              Icons.chevron_right,
                              size: 16,
                              color: ink.withValues(alpha: 0.9),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Pinned section control.
///
/// [sections] defaults to Itinerary, Flights, Stays, and Details. Trip Mode is
/// paid Trip Brief only — adapters pass labels from [TripPreviewCapabilities].
class TripPreviewSectionNav extends StatelessWidget {
  const TripPreviewSectionNav({
    super.key,
    required this.activeIndex,
    required this.onSelected,
    this.sections,
  });

  static const labels = <String>[
    'Itinerary',
    'Flights',
    'Stays',
    'Details',
  ];
  static const extent = 48.0;

  final int activeIndex;
  final ValueChanged<int> onSelected;

  /// Null keeps [labels]. Prefer capability-derived section labels from the shell.
  final List<String>? sections;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final items = sections ?? labels;
    return Material(
      color: scheme.surface,
      child: DecoratedBox(
        decoration: BoxDecoration(
          border: Border(
            bottom: BorderSide(color: scheme.outlineVariant),
          ),
        ),
        child: Row(
          children: [
            for (var i = 0; i < items.length; i++)
              Expanded(
                child: _SectionTab(
                  label: items[i],
                  selected: i == activeIndex,
                  onPressed: () => onSelected(i),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _SectionTab extends StatelessWidget {
  const _SectionTab({
    required this.label,
    required this.selected,
    required this.onPressed,
  });

  final String label;
  final bool selected;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final foreground = selected ? scheme.onSurface : scheme.onSurfaceVariant;
    final underline = scheme.primary;
    return Semantics(
      selected: selected,
      button: true,
      child: DecoratedBox(
        decoration: BoxDecoration(
          border: Border(
            bottom: BorderSide(
              color: selected ? underline : Colors.transparent,
              width: 2,
            ),
          ),
        ),
        child: TextButton(
          onPressed: onPressed,
          style: TextButton.styleFrom(
            foregroundColor: foreground,
            backgroundColor: Colors.transparent,
            minimumSize: const Size(48, TripPreviewSectionNav.extent),
            padding: const EdgeInsets.symmetric(horizontal: 4),
            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
            shape: const RoundedRectangleBorder(),
            textStyle: TextStyle(
              fontFamily: HelmFonts.outfit,
              fontFamilyFallback: HelmFonts.arabicFallback,
              fontSize: HelmTypeSize.meta,
              fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
            ),
          ),
          child: FittedBox(
            fit: BoxFit.scaleDown,
            child: Text(label),
          ),
        ),
      ),
    );
  }
}

/// Sticky checkout only — pricing lives in [TripPreviewBudgetSummary].
class TripPreviewStickyFooter extends StatelessWidget {
  const TripPreviewStickyFooter({
    super.key,
    required this.showCheckout,
    required this.continuing,
    required this.onContinue,
    this.restriction,
    this.restrictionKey,
    this.quoteError,
  });

  final bool showCheckout;
  final bool continuing;
  final VoidCallback? onContinue;
  final String? restriction;
  final Key? restrictionKey;
  final String? quoteError;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return Material(
      key: const Key('trip-preview-sticky-footer'),
      color: scheme.surface,
      elevation: scheme.brightness == Brightness.dark ? 2 : 0,
      child: DecoratedBox(
        decoration: BoxDecoration(
          border: Border(top: BorderSide(color: scheme.outlineVariant)),
        ),
        child: SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(
              HelmSpacing.screen,
              HelmSpacing.md,
              HelmSpacing.screen,
              HelmSpacing.md,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (quoteError != null) ...[
                  Text(
                    quoteError!,
                    key: const Key('trip-review-quote-error'),
                    style: TextStyle(color: scheme.error),
                  ),
                  const SizedBox(height: HelmSpacing.sm),
                ],
                if (continuing) ...[
                  const HelmLoadingExperience(
                    key: Key('trip-preview-quote-flight'),
                    variant: HelmLoadingVariant.flightPath,
                    phase: HelmLoadingPhase.pending,
                    density: HelmLoadingDensity.compact,
                    title: 'Securing your quote',
                    subtitle: 'Checking rates and availability.',
                  ),
                  const SizedBox(height: HelmSpacing.sm),
                ],
                if (showCheckout)
                  FilledButton(
                    key: const Key('trip-demo-checkout'),
                    onPressed: onContinue,
                    style: FilledButton.styleFrom(
                      minimumSize: const Size(48, 48),
                      textStyle: const TextStyle(
                        fontFamily: HelmFonts.outfit,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.action,
                        fontWeight: FontWeight.w600,
                        height: 1.2,
                      ),
                    ),
                    child: Text(
                      continuing ? 'Getting quote…' : 'Review & continue',
                    ),
                  )
                else
                  const SizedBox.shrink(),
                const SizedBox(height: HelmSpacing.sm),
                Text(
                  'Demo estimate · Not a confirmed rate',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: scheme.onSurfaceVariant,
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.meta,
                    height: HelmArabicType.bodyLineHeight,
                  ),
                ),
                if (restriction != null) ...[
                  const SizedBox(height: HelmSpacing.sm),
                  Text(
                    restriction!,
                    key: restrictionKey,
                    textAlign: TextAlign.center,
                    style: theme.textTheme.bodyMedium,
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Persistent estimated total and review action.
class TripPreviewFooter extends StatelessWidget {
  const TripPreviewFooter({
    super.key,
    required this.totalEgpLabel,
    required this.showCheckout,
    required this.continuing,
    required this.onContinue,
    this.restriction,
    this.restrictionKey,
  });

  final String totalEgpLabel;
  final bool showCheckout;
  final bool continuing;
  final VoidCallback? onContinue;
  final String? restriction;
  final Key? restrictionKey;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return Material(
      color: scheme.surface,
      child: DecoratedBox(
        decoration: BoxDecoration(
          border: Border(top: BorderSide(color: scheme.outlineVariant)),
        ),
        child: SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(
              HelmSpacing.screen,
              HelmSpacing.md,
              HelmSpacing.screen,
              HelmSpacing.md,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _FooterActionRow(
                  totalEgpLabel: totalEgpLabel,
                  showCheckout: showCheckout,
                  continuing: continuing,
                  onContinue: onContinue,
                ),
                const SizedBox(height: HelmSpacing.xs),
                Text(
                  'Demo estimate. Not a booking or a confirmed rate.',
                  style: TextStyle(
                    color: scheme.onSurfaceVariant,
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.meta,
                    height: HelmArabicType.bodyLineHeight,
                  ),
                ),
                if (restriction != null) ...[
                  const SizedBox(height: HelmSpacing.sm),
                  Text(
                    restriction!,
                    key: restrictionKey,
                    style: theme.textTheme.bodyMedium,
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _FooterActionRow extends StatelessWidget {
  const _FooterActionRow({
    required this.totalEgpLabel,
    required this.showCheckout,
    required this.continuing,
    required this.onContinue,
  });

  final String totalEgpLabel;
  final bool showCheckout;
  final bool continuing;
  final VoidCallback? onContinue;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return _footerActions(scheme);
  }

  Widget _footerActions(ColorScheme scheme) {
    final total = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          'Estimated total',
          textWidthBasis: TextWidthBasis.longestLine,
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontFamilyFallback: HelmFonts.arabicFallback,
            fontSize: HelmTypeSize.meta,
            height: HelmArabicType.bodyLineHeight,
          ),
        ),
        Text(
          totalEgpLabel,
          key: const Key('trip-preview-estimate-total'),
          textWidthBasis: TextWidthBasis.longestLine,
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.fraunces,
            fontFamilyFallback: HelmFonts.arabicFallback,
            fontSize: HelmTypeSize.card,
            height: 1.2,
          ),
        ),
      ],
    );
    if (!showCheckout) return total;
    return OverflowBar(
      spacing: HelmSpacing.md,
      overflowSpacing: HelmSpacing.sm,
      alignment: MainAxisAlignment.spaceBetween,
      overflowAlignment: OverflowBarAlignment.start,
      children: [
        total,
        UnconstrainedBox(
          alignment: AlignmentDirectional.centerStart,
          child: FilledButton(
            key: const Key('trip-demo-checkout'),
            onPressed: onContinue,
            style: FilledButton.styleFrom(
              minimumSize: const Size(48, 48),
              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              padding: const EdgeInsets.symmetric(horizontal: HelmSpacing.md),
              textStyle: const TextStyle(
                fontFamily: HelmFonts.outfit,
                fontFamilyFallback: HelmFonts.arabicFallback,
                fontSize: HelmTypeSize.action,
                fontWeight: FontWeight.w600,
                height: 1.2,
              ),
            ),
            child: Text(continuing ? 'Getting quote…' : 'Review & continue'),
          ),
        ),
      ],
    );
  }
}
