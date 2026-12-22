import 'package:flutter/material.dart';

import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'trip_mode_theme.dart';

/// Presentation-only upcoming experience. Data and actions stay on the screen.
class TripModeNextMoment extends StatelessWidget {
  const TripModeNextMoment({
    super.key,
    this.title,
    this.timeLabel,
    this.meetingPoint,
    this.paymentStatus,
    this.detailLines = const [],
    this.loading = false,
    this.unavailable = false,
    this.onTakeMeThere,
    this.onShowDriver,
  });

  static const sectionTitle = 'Your next moment';
  static const takeMeThereLabel = 'Take me there';

  final String? title;
  final String? timeLabel;
  final String? meetingPoint;
  final String? paymentStatus;
  final List<String> detailLines;
  final bool loading;
  final bool unavailable;
  final VoidCallback? onTakeMeThere;
  final VoidCallback? onShowDriver;

  @override
  Widget build(BuildContext context) {
    final activity = title?.trim();
    final time = timeLabel?.trim();
    final meeting = meetingPoint?.trim();
    final payment = paymentStatus?.trim();
    final hasActivity = activity != null && activity.isNotEmpty;
    final showMeeting = meeting != null &&
        meeting.isNotEmpty &&
        (!hasActivity || meeting != activity);

    return Padding(
      padding:
          const EdgeInsets.only(top: HelmSpacing.md, bottom: HelmSpacing.sm),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: TripModeTheme.deepTeal,
          borderRadius: BorderRadius.circular(HelmRadius.lg),
          border: Border.all(color: TripModeTheme.border),
        ),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(
            HelmSpacing.lg,
            HelmSpacing.lg,
            HelmSpacing.lg,
            HelmSpacing.md,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text(
                sectionTitle,
                style: TextStyle(
                  color: TripModeTheme.champagne,
                  fontFamily: HelmFonts.outfit,
                  fontFamilyFallback: HelmFonts.arabicFallback,
                  fontSize: HelmTypeSize.meta,
                  letterSpacing: 1.4,
                  height: 1.3,
                ),
              ),
              const SizedBox(height: HelmSpacing.sm),
              if (unavailable)
                const _StatusCopy(
                  title: 'Booking confirmation needs attention',
                  detail: 'Refresh the booking before relying on pickup times.',
                )
              else if (!hasActivity && loading)
                const _StatusCopy(title: 'Checking booking details…')
              else if (!hasActivity)
                const _StatusCopy(
                    title: 'No upcoming stop remains on this day.')
              else ...[
                Text(
                  activity,
                  style: const TextStyle(
                    color: TripModeTheme.ivory,
                    fontFamily: HelmFonts.fraunces,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.section,
                    height: 1.15,
                  ),
                ),
                if (time != null && time.isNotEmpty) ...[
                  const SizedBox(height: HelmSpacing.sm),
                  _MetaLine(label: 'Scheduled', value: time),
                ],
                if (showMeeting) ...[
                  const SizedBox(height: HelmSpacing.xs),
                  _MetaLine(label: 'Meeting point', value: meeting),
                ],
                if (payment != null && payment.isNotEmpty) ...[
                  const SizedBox(height: HelmSpacing.xs),
                  _MetaLine(label: 'Payment', value: payment),
                ],
                for (final line in detailLines)
                  if (line.trim().isNotEmpty) ...[
                    const SizedBox(height: HelmSpacing.xs),
                    Text(
                      line,
                      style: const TextStyle(
                        color: TripModeTheme.sage,
                        fontFamily: HelmFonts.outfit,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.bodySmall,
                        height: 1.35,
                      ),
                    ),
                  ],
                if (onTakeMeThere != null) ...[
                  const SizedBox(height: HelmSpacing.md),
                  FilledButton.icon(
                    icon: const Icon(Icons.directions_outlined),
                    label: const Text(takeMeThereLabel),
                    onPressed: onTakeMeThere,
                  ),
                ],
                if (onShowDriver != null)
                  TextButton.icon(
                    icon: const Icon(Icons.local_taxi_outlined),
                    label: const Text('Show My Driver'),
                    onPressed: onShowDriver,
                  ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _StatusCopy extends StatelessWidget {
  const _StatusCopy({required this.title, this.detail});

  final String title;
  final String? detail;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: const TextStyle(
            color: TripModeTheme.ivory,
            fontFamily: HelmFonts.outfit,
            fontFamilyFallback: HelmFonts.arabicFallback,
            fontSize: HelmTypeSize.body,
            height: 1.35,
          ),
        ),
        if (detail != null) ...[
          const SizedBox(height: HelmSpacing.xs),
          Text(
            detail!,
            style: const TextStyle(
              color: TripModeTheme.sage,
              fontFamily: HelmFonts.outfit,
              fontFamilyFallback: HelmFonts.arabicFallback,
              fontSize: HelmTypeSize.bodySmall,
              height: 1.35,
            ),
          ),
        ],
      ],
    );
  }
}

class _MetaLine extends StatelessWidget {
  const _MetaLine({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(
            color: TripModeTheme.sage,
            fontFamily: HelmFonts.outfit,
            fontFamilyFallback: HelmFonts.arabicFallback,
            fontSize: HelmTypeSize.bodySmall,
            height: 1.35,
          ),
        ),
        const SizedBox(width: HelmSpacing.sm),
        Expanded(
          child: Text(
            value,
            style: const TextStyle(
              color: TripModeTheme.ivory,
              fontFamily: HelmFonts.outfit,
              fontFamilyFallback: HelmFonts.arabicFallback,
              fontSize: HelmTypeSize.bodySmall,
              height: 1.35,
            ),
          ),
        ),
      ],
    );
  }
}
