import 'package:flutter/material.dart';

import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'trip_mode_theme.dart';

/// One itinerary row already computed by [BreathtakingScreen].
class TripModeTimelineStop {
  const TripModeTimelineStop({
    required this.id,
    required this.title,
    required this.timeLabel,
    this.paymentLabel,
    this.meetingPoint,
    this.locked = false,
    this.upcoming = false,
    this.visited = false,
    this.canArrive = false,
    this.arriveEnabled = false,
    this.onArrive,
    this.onVoucher,
    this.onShowDriver,
  });

  final String id;
  final String title;
  final String timeLabel;
  final String? paymentLabel;
  final String? meetingPoint;
  final bool locked;
  final bool upcoming;
  final bool visited;
  final bool canArrive;
  final bool arriveEnabled;
  final VoidCallback? onArrive;
  final VoidCallback? onVoucher;
  final VoidCallback? onShowDriver;
}

/// Presentation-only daily itinerary timeline.
class TripModeTimeline extends StatelessWidget {
  const TripModeTimeline({
    super.key,
    required this.stops,
  });

  static const heading = 'The day ahead';
  static const emptyLabel = 'Free time near the hotel';

  final List<TripModeTimelineStop> stops;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: HelmSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            heading,
            style: TextStyle(
              color: TripModeTheme.ivory,
              fontFamily: HelmFonts.fraunces,
              fontFamilyFallback: HelmFonts.arabicFallback,
              fontSize: HelmTypeSize.section,
              height: 1.15,
            ),
          ),
          const SizedBox(height: HelmSpacing.md),
          if (stops.isEmpty)
            const Text(
              emptyLabel,
              style: TextStyle(
                color: TripModeTheme.sage,
                fontFamily: HelmFonts.outfit,
                fontFamilyFallback: HelmFonts.arabicFallback,
                fontSize: HelmTypeSize.bodySmall,
                height: 1.35,
              ),
            )
          else
            for (var i = 0; i < stops.length; i++)
              _TimelineRow(
                stop: stops[i],
                isFirst: i == 0,
                isLast: i == stops.length - 1,
              ),
        ],
      ),
    );
  }
}

class _TimelineRow extends StatelessWidget {
  const _TimelineRow({
    required this.stop,
    required this.isFirst,
    required this.isLast,
  });

  final TripModeTimelineStop stop;
  final bool isFirst;
  final bool isLast;

  @override
  Widget build(BuildContext context) {
    final meeting = stop.meetingPoint?.trim();
    final title = stop.title.trim();
    final showMeeting =
        meeting != null && meeting.isNotEmpty && meeting != title;
    final payment = stop.paymentLabel?.trim();
    final marker = stop.upcoming ? TripModeTheme.champagne : TripModeTheme.sage;

    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            width: 72,
            child: Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(
                stop.timeLabel,
                style: TextStyle(
                  color:
                      stop.upcoming ? TripModeTheme.ivory : TripModeTheme.sage,
                  fontFamily: HelmFonts.outfit,
                  fontFamilyFallback: HelmFonts.arabicFallback,
                  fontSize: HelmTypeSize.meta,
                  height: 1.3,
                ),
              ),
            ),
          ),
          SizedBox(
            width: 20,
            child: Column(
              children: [
                Expanded(
                  child: Container(
                    width: 1,
                    color: isFirst ? Colors.transparent : TripModeTheme.border,
                  ),
                ),
                Container(
                  width: stop.upcoming ? 10 : 8,
                  height: stop.upcoming ? 10 : 8,
                  decoration: BoxDecoration(
                    color: marker,
                    shape: BoxShape.circle,
                  ),
                ),
                Expanded(
                  child: Container(
                    width: 1,
                    color: isLast ? Colors.transparent : TripModeTheme.border,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: HelmSpacing.sm),
          Expanded(
            child: Padding(
              key: ValueKey(stop.id),
              padding: const EdgeInsets.only(bottom: HelmSpacing.lg),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: const TextStyle(
                      color: TripModeTheme.ivory,
                      fontFamily: HelmFonts.fraunces,
                      fontFamilyFallback: HelmFonts.arabicFallback,
                      fontSize: HelmTypeSize.card,
                      height: 1.2,
                    ),
                  ),
                  if (payment != null && payment.isNotEmpty) ...[
                    const SizedBox(height: HelmSpacing.xs),
                    Text(
                      payment,
                      style: const TextStyle(
                        color: TripModeTheme.sage,
                        fontFamily: HelmFonts.outfit,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.bodySmall,
                        height: 1.35,
                      ),
                    ),
                  ],
                  if (showMeeting) ...[
                    const SizedBox(height: HelmSpacing.xs),
                    Text(
                      meeting,
                      style: const TextStyle(
                        color: TripModeTheme.sage,
                        fontFamily: HelmFonts.outfit,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.bodySmall,
                        height: 1.35,
                      ),
                    ),
                  ],
                  if (stop.locked &&
                      (payment == null || !payment.contains('fixed time'))) ...[
                    const SizedBox(height: HelmSpacing.xs),
                    const Text(
                      'Fixed time',
                      style: TextStyle(
                        color: TripModeTheme.sage,
                        fontFamily: HelmFonts.outfit,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.meta,
                        height: 1.3,
                      ),
                    ),
                  ],
                  if (stop.canArrive) ...[
                    const SizedBox(height: HelmSpacing.xs),
                    if (stop.visited)
                      const Icon(
                        Icons.check_circle_outline,
                        semanticLabel: 'Visited',
                        color: TripModeTheme.sage,
                        size: 20,
                      )
                    else
                      TextButton(
                        onPressed: stop.arriveEnabled ? stop.onArrive : null,
                        child: const Text('I’m here'),
                      ),
                  ],
                  if (stop.onVoucher != null || stop.onShowDriver != null) ...[
                    const SizedBox(height: HelmSpacing.xs),
                    Wrap(
                      spacing: HelmSpacing.sm,
                      children: [
                        if (stop.onVoucher != null)
                          TextButton(
                            onPressed: stop.onVoucher,
                            child: const Text('Show voucher'),
                          ),
                        if (stop.onShowDriver != null)
                          TextButton(
                            onPressed: stop.onShowDriver,
                            child: const Text('Show My Driver'),
                          ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
