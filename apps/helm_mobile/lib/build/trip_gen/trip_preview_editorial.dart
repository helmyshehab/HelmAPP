import 'package:flutter/material.dart';

import '../../theme/helm_colors.dart';
import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import '../../widgets/helm_editorial_row.dart';
import 'trip_answers.dart';
import 'trip_planner.dart';

/// Fixed media frame. Destination/hotel use 16:9; experience cards may pass
/// [height] so browsing stays compact while proportions stay reserved.
class HelmPreviewMediaFrame extends StatefulWidget {
  const HelmPreviewMediaFrame({
    super.key,
    this.imageUrl,
    this.semanticLabel,
    this.placeholderIcon = Icons.landscape_outlined,
    this.borderRadius,
    this.height,
  });

  final String? imageUrl;
  final String? semanticLabel;
  final IconData placeholderIcon;
  final BorderRadius? borderRadius;

  /// When set, paints a fixed height instead of 16:9.
  final double? height;

  static const aspectRatio = 16 / 9;

  /// ~130 dp at a 390 dp viewport; clamps for 320–430.
  static double experienceHeightForWidth(double width) {
    return (width * 130 / 390).clamp(112.0, 148.0);
  }

  @override
  State<HelmPreviewMediaFrame> createState() => _HelmPreviewMediaFrameState();
}

class _HelmPreviewMediaFrameState extends State<HelmPreviewMediaFrame> {
  bool _failed = false;

  @override
  void didUpdateWidget(covariant HelmPreviewMediaFrame oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.imageUrl != widget.imageUrl) {
      _failed = false;
    }
  }

  bool get _showImage => !_failed && helmResolvableMediaUrl(widget.imageUrl);

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final radius = widget.borderRadius ??
        const BorderRadius.all(Radius.circular(HelmRadius.md));
    final placeholderFill = scheme.brightness == Brightness.dark
        ? scheme.surfaceContainerHighest
        : HelmColors.sand;
    final iconColor = scheme.primary;
    final media = ColoredBox(
      color: placeholderFill,
      child: _showImage
          ? Image.network(
              widget.imageUrl!.trim(),
              fit: BoxFit.cover,
              width: double.infinity,
              height: double.infinity,
              semanticLabel: widget.semanticLabel,
              errorBuilder: (context, error, stackTrace) {
                WidgetsBinding.instance.addPostFrameCallback((_) {
                  if (mounted && !_failed) setState(() => _failed = true);
                });
                return _PlaceholderMark(
                  icon: widget.placeholderIcon,
                  color: iconColor,
                );
              },
            )
          : _PlaceholderMark(
              icon: widget.placeholderIcon,
              color: iconColor,
            ),
    );
    final clipped = ClipRRect(borderRadius: radius, child: media);
    final height = widget.height;
    if (height != null) {
      return SizedBox(width: double.infinity, height: height, child: clipped);
    }
    return AspectRatio(
      aspectRatio: HelmPreviewMediaFrame.aspectRatio,
      child: clipped,
    );
  }
}

class _PlaceholderMark extends StatelessWidget {
  const _PlaceholderMark({required this.icon, required this.color});

  final IconData icon;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Icon(icon, size: 28, color: color.withValues(alpha: 0.55)),
    );
  }
}

IconData tripPreviewTimeOfDayIcon(String roleLabel) {
  switch (roleLabel) {
    case 'Morning':
      return Icons.wb_sunny_outlined;
    case 'Afternoon':
      return Icons.light_mode_outlined;
    case 'Evening':
      return Icons.nights_stay_outlined;
    default:
      return Icons.place_outlined;
  }
}

/// Editorial day heading derived from scheduled places — never invents content.
String tripPreviewEditorialDayTitle(
  TripPreviewDay day,
  String destinationName,
) {
  // Overnight-base move labels are planner-authored context, not invented.
  final move =
      RegExp(r'Move to .+$', caseSensitive: false).firstMatch(day.title);
  if (move != null) return move.group(0)!;

  final featured = day.stops.where((stop) {
    final category = stop.place.category;
    return category != 'restaurant' && category != 'cafe';
  });
  if (featured.isEmpty) {
    if (day.note != null && day.note!.toLowerCase().contains('travel')) {
      return 'Travel day in $destinationName';
    }
    return 'A day in $destinationName';
  }
  final first = featured.first.place;
  if (first.area != null && first.area!.trim().isNotEmpty) {
    final area = first.area!.split(',').first.trim();
    if (area.isNotEmpty) return 'Discover $area';
  }
  return 'Discover $destinationName';
}

String tripPreviewEditorialDaySubtitle(
  TripPreviewDay day,
  Set<TripInterest> interests,
) {
  final labels = <String>[
    for (final interest in interests) exploreInterestLabel(interest),
  ];
  final interestBit = labels.isEmpty ? 'Your pace' : labels.take(2).join(' · ');
  if (day.stops.isEmpty) return '$interestBit · Open time';
  return '$interestBit · A day of exploration';
}

/// Calendar label only for exact-date trips. Never invents flexible dates.
String? tripPreviewExactDayDateLabel(
  BuildContext context,
  TripAnswers answers,
  int dayNumber,
) {
  if (answers.dateMode != TripDateMode.exactDates) return null;
  final start = answers.exactStartDate;
  if (start == null) return null;
  final date = DateTime(start.year, start.month, start.day)
      .add(Duration(days: dayNumber - 1));
  return MaterialLocalizations.of(context).formatMediumDate(date);
}

String tripPreviewFlightTitle(String optionId, String label) {
  final lower = label.toLowerCase();
  if (optionId.contains('flexible') || lower.contains('flexible')) {
    return 'Flexible';
  }
  if (lower.contains('economy')) return 'Economy';
  return label
      .replaceFirst(RegExp(r'^example\s+', caseSensitive: false), '')
      .replaceFirst(RegExp(r'\s*round-trip\s*$', caseSensitive: false), '')
      .trim();
}

/// Compact destination strip for Flights, Stays, and Details.
class TripPreviewJourneySummary extends StatelessWidget {
  const TripPreviewJourneySummary({
    super.key,
    required this.destinationName,
    required this.nightsLabel,
    required this.travelersLabel,
    required this.paceText,
    required this.onEditPace,
    this.interestsLabel,
    this.showPaceEdit = true,
  });

  final String destinationName;
  final String nightsLabel;
  final String travelersLabel;
  final String paceText;
  final VoidCallback? onEditPace;
  final String? interestsLabel;

  /// Bali and Istanbul keep the pace control. Thailand omits it.
  final bool showPaceEdit;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        HelmSpacing.screen,
        HelmSpacing.md,
        HelmSpacing.screen,
        HelmSpacing.sm,
      ),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: scheme.surface,
          borderRadius: const BorderRadius.all(Radius.circular(HelmRadius.md)),
          border: Border.all(color: scheme.outlineVariant),
        ),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(
            HelmSpacing.md,
            HelmSpacing.sm,
            HelmSpacing.xs,
            HelmSpacing.sm,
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
                      destinationName,
                      key: const Key('trip-preview-destination'),
                      style: TextStyle(
                        color: scheme.onSurface,
                        fontFamily: HelmFonts.fraunces,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.body,
                        height: 1.2,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: HelmSpacing.xs),
                    Text(
                      [
                        nightsLabel,
                        travelersLabel,
                        if (interestsLabel != null &&
                            interestsLabel!.isNotEmpty)
                          interestsLabel!,
                        paceText,
                      ].join(' · '),
                      style: TextStyle(
                        color: scheme.onSurfaceVariant,
                        fontFamily: HelmFonts.outfit,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.meta,
                        height: HelmArabicType.bodyLineHeight,
                      ),
                    ),
                  ],
                ),
              ),
              if (showPaceEdit)
                IconButton(
                  key: const Key('trip-preview-edit-pace'),
                  tooltip: 'Edit pace',
                  onPressed: onEditPace,
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints.tightFor(
                    width: 48,
                    height: 48,
                  ),
                  icon: const Icon(Icons.edit_outlined, size: 18),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class TripPreviewSectionHeading extends StatelessWidget {
  const TripPreviewSectionHeading(
    this.title, {
    super.key,
    this.subtitle,
  });

  final String title;
  final String? subtitle;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.fraunces,
            fontFamilyFallback: HelmFonts.arabicFallback,
            fontSize: HelmTypeSize.section,
            height: 1.2,
            fontWeight: FontWeight.w500,
          ),
        ),
        if (subtitle != null && subtitle!.isNotEmpty) ...[
          const SizedBox(height: HelmSpacing.xs),
          Text(
            subtitle!,
            style: TextStyle(
              color: scheme.onSurfaceVariant,
              fontFamily: HelmFonts.outfit,
              fontFamilyFallback: HelmFonts.arabicFallback,
              fontSize: HelmTypeSize.bodySmall,
              height: HelmArabicType.bodyLineHeight,
            ),
          ),
        ],
      ],
    );
  }
}

/// Forest day tile + editorial title + optional exact date + chevron.
class TripPreviewDayHeader extends StatelessWidget {
  const TripPreviewDayHeader({
    super.key,
    required this.dayNumber,
    required this.title,
    required this.subtitle,
    required this.expanded,
    required this.onToggle,
    this.dateLabel,
  });

  final int dayNumber;
  final String title;
  final String subtitle;
  final bool expanded;
  final VoidCallback onToggle;
  final String? dateLabel;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final padded = dayNumber.toString().padLeft(2, '0');
    return Material(
      color: Colors.transparent,
      child: InkWell(
        key: Key('trip-preview-day-toggle-$dayNumber'),
        onTap: onToggle,
        borderRadius: const BorderRadius.all(Radius.circular(HelmRadius.md)),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: HelmSpacing.xs),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              DecoratedBox(
                decoration: const BoxDecoration(
                  color: HelmColors.lightPrimary,
                  borderRadius:
                      BorderRadius.all(Radius.circular(HelmRadius.md)),
                ),
                child: SizedBox(
                  width: 56,
                  height: 56,
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const Text(
                        'DAY',
                        style: TextStyle(
                          color: HelmColors.lightSurface,
                          fontFamily: HelmFonts.outfit,
                          fontSize: 10,
                          fontWeight: FontWeight.w600,
                          letterSpacing: 1.1,
                          height: 1.1,
                        ),
                      ),
                      Text(
                        padded,
                        key: Key('trip-preview-day-number-$dayNumber'),
                        style: const TextStyle(
                          color: HelmColors.lightSurface,
                          fontFamily: HelmFonts.outfit,
                          fontSize: 22,
                          fontWeight: FontWeight.w600,
                          height: 1.1,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: HelmSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: TextStyle(
                        color: scheme.onSurface,
                        fontFamily: HelmFonts.fraunces,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.card,
                        height: 1.2,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      subtitle,
                      style: TextStyle(
                        color: scheme.onSurfaceVariant,
                        fontFamily: HelmFonts.outfit,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.meta,
                        height: HelmArabicType.bodyLineHeight,
                      ),
                    ),
                    if (dateLabel != null) ...[
                      const SizedBox(height: 2),
                      Text(
                        dateLabel!,
                        key: Key('trip-preview-day-date-$dayNumber'),
                        style: TextStyle(
                          color: scheme.onSurfaceVariant,
                          fontFamily: HelmFonts.outfit,
                          fontFamilyFallback: HelmFonts.arabicFallback,
                          fontSize: HelmTypeSize.meta,
                          height: HelmArabicType.bodyLineHeight,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              Icon(
                expanded ? Icons.expand_less : Icons.expand_more,
                color: scheme.onSurfaceVariant,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Premium flight comparison card.
class TripPreviewFlightCard extends StatelessWidget {
  const TripPreviewFlightCard({
    super.key,
    required this.selected,
    required this.onTap,
    required this.title,
    required this.priceLabel,
    required this.basisLabel,
    required this.statusLabel,
  });

  final bool selected;
  final VoidCallback? onTap;
  final String title;
  final String priceLabel;
  final String basisLabel;
  final String statusLabel;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final borderColor = selected ? scheme.primary : scheme.outlineVariant;
    final borderWidth = selected ? 2.0 : 1.0;
    return Semantics(
      selected: selected,
      button: true,
      child: Material(
        color: scheme.surface,
        shape: RoundedRectangleBorder(
          borderRadius: const BorderRadius.all(Radius.circular(HelmRadius.lg)),
          side: BorderSide(color: borderColor, width: borderWidth),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(HelmSpacing.lg),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Icon(Icons.flight_outlined, color: scheme.primary),
                    const SizedBox(width: HelmSpacing.sm),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            title,
                            style: TextStyle(
                              color: scheme.onSurface,
                              fontFamily: HelmFonts.outfit,
                              fontFamilyFallback: HelmFonts.arabicFallback,
                              fontSize: HelmTypeSize.body,
                              fontWeight: FontWeight.w600,
                              height: HelmArabicType.bodyLineHeight,
                            ),
                          ),
                          Text(
                            'Round-trip',
                            style: TextStyle(
                              color: scheme.onSurfaceVariant,
                              fontFamily: HelmFonts.outfit,
                              fontFamilyFallback: HelmFonts.arabicFallback,
                              fontSize: HelmTypeSize.meta,
                              height: HelmArabicType.bodyLineHeight,
                            ),
                          ),
                        ],
                      ),
                    ),
                    Icon(
                      selected
                          ? Icons.check_circle
                          : Icons.radio_button_unchecked,
                      color:
                          selected ? scheme.primary : scheme.onSurfaceVariant,
                    ),
                  ],
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: HelmSpacing.md),
                  child: Divider(height: 1, color: scheme.outlineVariant),
                ),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            priceLabel,
                            style: TextStyle(
                              color: scheme.onSurface,
                              fontFamily: HelmFonts.fraunces,
                              fontFamilyFallback: HelmFonts.arabicFallback,
                              fontSize: HelmTypeSize.card,
                              height: 1.15,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            basisLabel,
                            style: TextStyle(
                              color: scheme.onSurfaceVariant,
                              fontFamily: HelmFonts.outfit,
                              fontFamilyFallback: HelmFonts.arabicFallback,
                              fontSize: HelmTypeSize.meta,
                              height: HelmArabicType.bodyLineHeight,
                            ),
                          ),
                        ],
                      ),
                    ),
                    Text(
                      statusLabel,
                      style: TextStyle(
                        color:
                            selected ? scheme.primary : scheme.onSurfaceVariant,
                        fontFamily: HelmFonts.outfit,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.meta,
                        fontWeight: FontWeight.w600,
                        height: HelmArabicType.bodyLineHeight,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Compact selectable card for secondary stay / area choices.
class TripPreviewChoiceCard extends StatelessWidget {
  const TripPreviewChoiceCard({
    super.key,
    required this.selected,
    required this.onTap,
    required this.title,
    this.subtitle,
  });

  final bool selected;
  final VoidCallback? onTap;
  final String title;
  final String? subtitle;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final borderColor = selected ? scheme.primary : scheme.outlineVariant;
    return Semantics(
      selected: selected,
      button: true,
      child: Material(
        color: scheme.surface,
        shape: RoundedRectangleBorder(
          borderRadius: const BorderRadius.all(Radius.circular(HelmRadius.md)),
          side: BorderSide(
            color: borderColor,
            width: selected ? 2 : 1,
          ),
        ),
        child: InkWell(
          onTap: onTap,
          borderRadius: const BorderRadius.all(Radius.circular(HelmRadius.md)),
          child: Padding(
            padding: const EdgeInsets.all(HelmSpacing.md),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        style: TextStyle(
                          color: scheme.onSurface,
                          fontFamily: HelmFonts.outfit,
                          fontFamilyFallback: HelmFonts.arabicFallback,
                          fontSize: HelmTypeSize.bodySmall,
                          fontWeight: FontWeight.w600,
                          height: HelmArabicType.bodyLineHeight,
                        ),
                      ),
                      if (subtitle != null && subtitle!.isNotEmpty)
                        Text(
                          subtitle!,
                          style: TextStyle(
                            color: scheme.onSurfaceVariant,
                            fontFamily: HelmFonts.outfit,
                            fontFamilyFallback: HelmFonts.arabicFallback,
                            fontSize: HelmTypeSize.meta,
                            height: HelmArabicType.bodyLineHeight,
                          ),
                        ),
                    ],
                  ),
                ),
                Icon(
                  selected ? Icons.check_circle : Icons.radio_button_unchecked,
                  color: selected ? scheme.primary : scheme.onSurfaceVariant,
                  size: 20,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Large stay option with reserved 16:9 media.
class TripPreviewStayCard extends StatelessWidget {
  const TripPreviewStayCard({
    super.key,
    required this.selected,
    required this.onTap,
    required this.tierLabel,
    required this.name,
    required this.description,
    required this.priceLabel,
    this.priceDelta,
    this.imageUrl,
    this.imageAlt,
  });

  final bool selected;
  final VoidCallback? onTap;
  final String tierLabel;
  final String name;
  final String description;
  final String priceLabel;
  final String? priceDelta;
  final String? imageUrl;
  final String? imageAlt;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final borderColor = selected ? scheme.primary : scheme.outlineVariant;
    final borderWidth = selected ? 2.0 : 1.0;
    return Semantics(
      selected: selected,
      button: true,
      child: Material(
        color: scheme.surface,
        shape: RoundedRectangleBorder(
          borderRadius: const BorderRadius.all(Radius.circular(HelmRadius.lg)),
          side: BorderSide(color: borderColor, width: borderWidth),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              HelmPreviewMediaFrame(
                imageUrl: imageUrl,
                semanticLabel: imageAlt ?? name,
                placeholderIcon: Icons.hotel_outlined,
                borderRadius: BorderRadius.zero,
              ),
              Padding(
                padding: const EdgeInsets.all(HelmSpacing.lg),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            tierLabel,
                            style: TextStyle(
                              color: scheme.primary,
                              fontFamily: HelmFonts.outfit,
                              fontFamilyFallback: HelmFonts.arabicFallback,
                              fontSize: HelmTypeSize.meta,
                              fontWeight: FontWeight.w600,
                              letterSpacing: 0.8,
                              height: 1.3,
                            ),
                          ),
                        ),
                        Icon(
                          selected
                              ? Icons.check_circle
                              : Icons.radio_button_unchecked,
                          size: 22,
                          color: selected
                              ? scheme.primary
                              : scheme.onSurfaceVariant,
                        ),
                      ],
                    ),
                    const SizedBox(height: HelmSpacing.xs),
                    Text(
                      name,
                      style: TextStyle(
                        color: scheme.onSurface,
                        fontFamily: HelmFonts.fraunces,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.card,
                        height: 1.2,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    const SizedBox(height: HelmSpacing.xs),
                    Text(
                      description,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: scheme.onSurfaceVariant,
                        fontFamily: HelmFonts.outfit,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.bodySmall,
                        height: HelmArabicType.bodyLineHeight,
                      ),
                    ),
                    const SizedBox(height: HelmSpacing.sm),
                    Text(
                      priceLabel,
                      style: TextStyle(
                        color: scheme.onSurface,
                        fontFamily: HelmFonts.fraunces,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.body,
                        height: 1.2,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    if (priceDelta != null && priceDelta!.isNotEmpty) ...[
                      const SizedBox(height: HelmSpacing.xs),
                      Text(
                        priceDelta!,
                        style: TextStyle(
                          color: scheme.onSurfaceVariant,
                          fontFamily: HelmFonts.outfit,
                          fontFamilyFallback: HelmFonts.arabicFallback,
                          fontSize: HelmTypeSize.meta,
                          height: HelmArabicType.bodyLineHeight,
                        ),
                      ),
                    ],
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

class TripPreviewPreferenceRow extends StatelessWidget {
  const TripPreviewPreferenceRow({
    super.key,
    required this.icon,
    required this.label,
    required this.value,
    this.showDivider = true,
  });

  final IconData icon;
  final String label;
  final String value;
  final bool showDivider;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(vertical: HelmSpacing.md),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(icon, size: 18, color: scheme.primary),
              const SizedBox(width: HelmSpacing.sm),
              Expanded(
                child: Text(
                  label,
                  style: TextStyle(
                    color: scheme.onSurfaceVariant,
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.bodySmall,
                    height: HelmArabicType.bodyLineHeight,
                  ),
                ),
              ),
              const SizedBox(width: HelmSpacing.sm),
              Flexible(
                child: Text(
                  value,
                  textAlign: TextAlign.end,
                  style: TextStyle(
                    color: scheme.onSurface,
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.bodySmall,
                    fontWeight: FontWeight.w600,
                    height: HelmArabicType.bodyLineHeight,
                  ),
                ),
              ),
            ],
          ),
        ),
        if (showDivider) Divider(height: 1, color: scheme.outlineVariant),
      ],
    );
  }
}

/// Quiet or bordered row used at the bottom of preview Details.
class TripPreviewDetailAction extends StatelessWidget {
  const TripPreviewDetailAction({
    super.key,
    required this.icon,
    required this.label,
    required this.filled,
    required this.onPressed,
    this.quiet = false,
  });

  final IconData icon;
  final String label;
  final bool filled;
  final bool quiet;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final bg = quiet
        ? Colors.transparent
        : filled
            ? (scheme.brightness == Brightness.dark
                ? scheme.surfaceContainerHighest
                : HelmColors.sand.withValues(alpha: 0.7))
            : scheme.surface;
    final border = quiet || filled
        ? BorderSide.none
        : BorderSide(color: scheme.primary, width: 1.2);
    final labelColor = quiet ? scheme.onSurfaceVariant : scheme.onSurface;
    final iconColor = quiet ? scheme.onSurfaceVariant : scheme.primary;
    return Material(
      color: bg,
      shape: RoundedRectangleBorder(
        borderRadius: const BorderRadius.all(Radius.circular(HelmRadius.md)),
        side: border,
      ),
      child: InkWell(
        onTap: onPressed,
        borderRadius: const BorderRadius.all(Radius.circular(HelmRadius.md)),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 48),
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: HelmSpacing.lg,
              vertical: HelmSpacing.md,
            ),
            child: Row(
              children: [
                Icon(icon, size: 20, color: iconColor),
                const SizedBox(width: HelmSpacing.md),
                Expanded(
                  child: Text(
                    label,
                    style: TextStyle(
                      color: labelColor,
                      fontFamily: HelmFonts.outfit,
                      fontFamilyFallback: HelmFonts.arabicFallback,
                      fontSize: HelmTypeSize.action,
                      fontWeight: quiet ? FontWeight.w500 : FontWeight.w600,
                      height: 1.2,
                    ),
                  ),
                ),
                Icon(Icons.chevron_right, color: scheme.onSurfaceVariant),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

({String label, String value, IconData icon}) tripPreviewPreferenceParts(
  String line,
) {
  final trimmed = line.trim();
  final colon = trimmed.indexOf(':');
  if (colon <= 0 || colon >= trimmed.length - 1) {
    return (
      label: 'Note',
      value: trimmed,
      icon: Icons.info_outline,
    );
  }
  final label = trimmed.substring(0, colon).trim();
  final value = trimmed.substring(colon + 1).trim();
  return (label: label, value: value, icon: _preferenceIcon(label));
}

IconData _preferenceIcon(String label) {
  final lower = label.toLowerCase();
  if (lower.contains('budget')) return Icons.account_balance_wallet_outlined;
  if (lower.contains('traveler')) return Icons.people_outline;
  if (lower.contains('interest')) return Icons.interests_outlined;
  if (lower.contains('pace')) return Icons.directions_walk_outlined;
  if (lower.contains('departure')) return Icons.flight_takeoff;
  if (lower.contains('amenit')) return Icons.hotel_outlined;
  if (lower.contains('must-see') || lower.contains('must see')) {
    return Icons.place_outlined;
  }
  if (lower.contains('reservation')) return Icons.event_outlined;
  if (lower.contains('duration') || lower.contains('night')) {
    return Icons.nights_stay_outlined;
  }
  return Icons.info_outline;
}

class TripPreviewFoodSuggestion extends StatelessWidget {
  const TripPreviewFoodSuggestion({
    super.key,
    required this.text,
  });

  final String text;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final tint = scheme.brightness == Brightness.dark
        ? scheme.surfaceContainerHighest
        : HelmColors.sand.withValues(alpha: 0.55);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: tint,
        borderRadius: const BorderRadius.all(Radius.circular(HelmRadius.md)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(HelmSpacing.md),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(Icons.restaurant_outlined, size: 18, color: scheme.primary),
            const SizedBox(width: HelmSpacing.sm),
            Expanded(
              child: Text(
                text,
                style: TextStyle(
                  color: scheme.onSurface,
                  fontFamily: HelmFonts.outfit,
                  fontFamilyFallback: HelmFonts.arabicFallback,
                  fontSize: HelmTypeSize.bodySmall,
                  height: HelmArabicType.bodyLineHeight,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class TripPreviewDashedAdd extends StatelessWidget {
  const TripPreviewDashedAdd({
    super.key,
    required this.label,
    required this.onPressed,
    this.expanded = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final bool expanded;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onPressed,
        borderRadius: const BorderRadius.all(Radius.circular(HelmRadius.md)),
        child: CustomPaint(
          painter: _DashedBorderPainter(
            color: scheme.outlineVariant,
            radius: HelmRadius.md,
          ),
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 48),
            child: Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: HelmSpacing.lg,
                vertical: HelmSpacing.md,
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(
                    expanded ? Icons.close : Icons.add,
                    size: 18,
                    color: scheme.primary,
                  ),
                  const SizedBox(width: HelmSpacing.sm),
                  Text(
                    label,
                    style: TextStyle(
                      color: scheme.primary,
                      fontFamily: HelmFonts.outfit,
                      fontFamilyFallback: HelmFonts.arabicFallback,
                      fontSize: HelmTypeSize.action,
                      fontWeight: FontWeight.w600,
                      height: 1.2,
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

class _DashedBorderPainter extends CustomPainter {
  _DashedBorderPainter({required this.color, required this.radius});

  final Color color;
  final double radius;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.2;
    final rrect = RRect.fromRectAndRadius(
      Offset.zero & size,
      Radius.circular(radius),
    );
    final path = Path()..addRRect(rrect);
    for (final metric in path.computeMetrics()) {
      var distance = 0.0;
      const dash = 5.0;
      const gap = 4.0;
      while (distance < metric.length) {
        final next = (distance + dash).clamp(0.0, metric.length);
        canvas.drawPath(metric.extractPath(distance, next), paint);
        distance = next + gap;
      }
    }
  }

  @override
  bool shouldRepaint(covariant _DashedBorderPainter oldDelegate) {
    return oldDelegate.color != color || oldDelegate.radius != radius;
  }
}

class TripPreviewCoverageCard extends StatelessWidget {
  const TripPreviewCoverageCard({
    super.key,
    required this.includesDomesticFlights,
    required this.activities,
  });

  final bool includesDomesticFlights;
  final Set<String> activities;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Material(
      color: scheme.surface,
      shape: RoundedRectangleBorder(
        borderRadius: const BorderRadius.all(Radius.circular(HelmRadius.lg)),
        side: BorderSide(color: scheme.outlineVariant),
      ),
      child: Padding(
        padding: const EdgeInsets.all(HelmSpacing.lg),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              "What's included",
              style: TextStyle(
                color: scheme.onSurface,
                fontFamily: HelmFonts.fraunces,
                fontFamilyFallback: HelmFonts.arabicFallback,
                fontSize: HelmTypeSize.card,
                height: 1.2,
                fontWeight: FontWeight.w500,
              ),
            ),
            const SizedBox(height: HelmSpacing.sm),
            const _CoverageLine(
              icon: Icons.check,
              label: 'International flights',
              positive: true,
            ),
            if (includesDomesticFlights)
              const _CoverageLine(
                icon: Icons.check,
                label: 'Domestic flights',
                positive: true,
              ),
            const _CoverageLine(
              icon: Icons.check,
              label: 'Accommodation',
              positive: true,
            ),
            const _CoverageLine(
              icon: Icons.check,
              label: 'Airport transfers',
              positive: true,
            ),
            const _CoverageLine(
              icon: Icons.check,
              label: 'Visa assistance',
              positive: true,
            ),
            const _CoverageLine(
              icon: Icons.check,
              label: 'Selected experiences',
              positive: true,
            ),
            for (final activity in activities)
              _CoverageLine(
                icon: Icons.check,
                label: activity,
                positive: true,
                indented: true,
              ),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: HelmSpacing.md),
              child: Divider(height: 1, color: scheme.outlineVariant),
            ),
            Text(
              'Not included',
              style: TextStyle(
                color: scheme.onSurface,
                fontFamily: HelmFonts.fraunces,
                fontFamilyFallback: HelmFonts.arabicFallback,
                fontSize: HelmTypeSize.card,
                height: 1.2,
                fontWeight: FontWeight.w500,
              ),
            ),
            const SizedBox(height: HelmSpacing.sm),
            const _CoverageLine(
              icon: Icons.remove,
              label: 'Meals and drinks. See suggestions in each day.',
              positive: false,
            ),
            const _CoverageLine(
              icon: Icons.remove,
              label: 'Shopping and personal expenses',
              positive: false,
            ),
            const _CoverageLine(
              icon: Icons.remove,
              label: 'Local transportation within the city',
              positive: false,
            ),
          ],
        ),
      ),
    );
  }
}

class _CoverageLine extends StatelessWidget {
  const _CoverageLine({
    required this.icon,
    required this.label,
    required this.positive,
    this.indented = false,
  });

  final IconData icon;
  final String label;
  final bool positive;
  final bool indented;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final color = positive ? scheme.primary : scheme.onSurfaceVariant;
    return Padding(
      padding: EdgeInsetsDirectional.only(
        start: indented ? HelmSpacing.lg : 0,
        bottom: HelmSpacing.sm,
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 18, color: color),
          const SizedBox(width: HelmSpacing.sm),
          Expanded(
            child: Text(
              label,
              style: TextStyle(
                color: scheme.onSurface,
                fontFamily: HelmFonts.outfit,
                fontFamilyFallback: HelmFonts.arabicFallback,
                fontSize: HelmTypeSize.bodySmall,
                height: HelmArabicType.bodyLineHeight,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Dedicated Trip Mode tab: editorial hero + planned feature rows.
class TripPreviewTripModePanel extends StatelessWidget {
  const TripPreviewTripModePanel({
    super.key,
    required this.onPreview,
  });

  final VoidCallback? onPreview;

  @override
  Widget build(BuildContext context) {
    const ink = HelmColors.lightSurface;
    final scheme = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        HelmSpacing.screen,
        HelmSpacing.md,
        HelmSpacing.screen,
        HelmSpacing.xl,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          DecoratedBox(
            decoration: const BoxDecoration(
              color: HelmColors.lightPrimary,
              borderRadius: BorderRadius.all(Radius.circular(HelmRadius.lg)),
            ),
            child: Padding(
              padding: const EdgeInsets.all(HelmSpacing.lg),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'BEYOND THE PLANNING',
                    style: TextStyle(
                      color: ink.withValues(alpha: 0.72),
                      fontFamily: HelmFonts.outfit,
                      fontFamilyFallback: HelmFonts.arabicFallback,
                      fontSize: HelmTypeSize.meta,
                      fontWeight: FontWeight.w600,
                      letterSpacing: 1.2,
                      height: 1.3,
                    ),
                  ),
                  const SizedBox(height: HelmSpacing.md),
                  const Center(child: _TripModePhoneMark()),
                  const SizedBox(height: HelmSpacing.lg),
                  const Text(
                    "The journey doesn't end here.",
                    style: TextStyle(
                      color: ink,
                      fontFamily: HelmFonts.fraunces,
                      fontFamilyFallback: HelmFonts.arabicFallback,
                      fontSize: HelmTypeSize.section,
                      height: 1.2,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                  const SizedBox(height: HelmSpacing.sm),
                  Text(
                    'Meet your travel companion, designed to be with you every '
                    'step of the way.',
                    style: TextStyle(
                      color: ink.withValues(alpha: 0.9),
                      fontFamily: HelmFonts.outfit,
                      fontFamilyFallback: HelmFonts.arabicFallback,
                      fontSize: HelmTypeSize.bodySmall,
                      height: HelmArabicType.bodyLineHeight,
                    ),
                  ),
                  const SizedBox(height: HelmSpacing.lg),
                  FilledButton(
                    key: const Key('trip-preview-open-trip-mode'),
                    onPressed: onPreview,
                    style: FilledButton.styleFrom(
                      backgroundColor: ink,
                      foregroundColor: HelmColors.lightPrimary,
                      minimumSize: const Size(48, 48),
                      padding: const EdgeInsets.symmetric(
                        horizontal: HelmSpacing.lg,
                      ),
                    ),
                    child: const Row(
                      children: [
                        Expanded(child: Text('Preview Trip Mode')),
                        Icon(Icons.arrow_forward, size: 18),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: HelmSpacing.lg),
          Text(
            'Travel with confidence',
            style: TextStyle(
              color: scheme.onSurface,
              fontFamily: HelmFonts.fraunces,
              fontFamilyFallback: HelmFonts.arabicFallback,
              fontSize: HelmTypeSize.card,
              height: 1.2,
              fontWeight: FontWeight.w500,
            ),
          ),
          const SizedBox(height: HelmSpacing.md),
          const _TripModeFeatureRow(
            icon: Icons.calendar_today_outlined,
            title: 'Your daily itinerary',
            subtitle: "Know what's planned for each day.",
          ),
          const _TripModeFeatureRow(
            icon: Icons.notifications_outlined,
            title: 'Trip alerts',
            subtitle: 'Stay informed throughout your journey.',
            planned: true,
          ),
          const _TripModeFeatureRow(
            icon: Icons.chat_bubble_outline,
            title: 'Travel chat',
            subtitle: 'Help when you need it along the way.',
            planned: true,
          ),
        ],
      ),
    );
  }
}

class _TripModePhoneMark extends StatelessWidget {
  const _TripModePhoneMark();

  @override
  Widget build(BuildContext context) {
    const ink = HelmColors.lightSurface;
    return SizedBox(
      width: 96,
      height: 140,
      child: CustomPaint(
        painter: _PhoneMapPainter(
          frame: ink.withValues(alpha: 0.9),
          accent: HelmColors.champagne,
          path: ink.withValues(alpha: 0.55),
        ),
      ),
    );
  }
}

class _PhoneMapPainter extends CustomPainter {
  _PhoneMapPainter({
    required this.frame,
    required this.accent,
    required this.path,
  });

  final Color frame;
  final Color accent;
  final Color path;

  @override
  void paint(Canvas canvas, Size size) {
    final r = RRect.fromRectAndRadius(
      Rect.fromLTWH(8, 4, size.width - 16, size.height - 8),
      const Radius.circular(14),
    );
    final stroke = Paint()
      ..color = frame
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.5;
    canvas.drawRRect(r, stroke);
    final screen = RRect.fromRectAndRadius(
      Rect.fromLTWH(16, 18, size.width - 32, size.height - 40),
      const Radius.circular(6),
    );
    canvas.drawRRect(
      screen,
      Paint()..color = frame.withValues(alpha: 0.08),
    );
    final route = Path()
      ..moveTo(size.width * 0.32, size.height * 0.72)
      ..quadraticBezierTo(
        size.width * 0.45,
        size.height * 0.45,
        size.width * 0.68,
        size.height * 0.38,
      );
    canvas.drawPath(
      route,
      Paint()
        ..color = path
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2
        ..strokeCap = StrokeCap.round,
    );
    canvas.drawCircle(
      Offset(size.width * 0.32, size.height * 0.72),
      4,
      Paint()..color = accent,
    );
    canvas.drawCircle(
      Offset(size.width * 0.68, size.height * 0.38),
      6,
      Paint()
        ..color = accent
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2,
    );
  }

  @override
  bool shouldRepaint(covariant _PhoneMapPainter oldDelegate) {
    return oldDelegate.frame != frame ||
        oldDelegate.accent != accent ||
        oldDelegate.path != path;
  }
}

class _TripModeFeatureRow extends StatelessWidget {
  const _TripModeFeatureRow({
    required this.icon,
    required this.title,
    required this.subtitle,
    this.planned = false,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final bool planned;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final tint = scheme.brightness == Brightness.dark
        ? scheme.surfaceContainerHighest
        : HelmColors.sand.withValues(alpha: 0.55);
    return Padding(
      padding: const EdgeInsets.only(bottom: HelmSpacing.md),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          DecoratedBox(
            decoration: BoxDecoration(
              color: tint,
              borderRadius:
                  const BorderRadius.all(Radius.circular(HelmRadius.md)),
            ),
            child: SizedBox(
              width: 44,
              height: 44,
              child: Icon(icon, size: 20, color: scheme.primary),
            ),
          ),
          const SizedBox(width: HelmSpacing.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: TextStyle(
                    color: scheme.onSurface,
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.bodySmall,
                    fontWeight: FontWeight.w600,
                    height: HelmArabicType.bodyLineHeight,
                  ),
                ),
                Text(
                  subtitle,
                  style: TextStyle(
                    color: scheme.onSurfaceVariant,
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.meta,
                    height: HelmArabicType.bodyLineHeight,
                  ),
                ),
                if (planned)
                  Text(
                    'Coming later',
                    style: TextStyle(
                      color: scheme.onSurfaceVariant,
                      fontFamily: HelmFonts.outfit,
                      fontFamilyFallback: HelmFonts.arabicFallback,
                      fontSize: HelmTypeSize.meta,
                      height: HelmArabicType.bodyLineHeight,
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
