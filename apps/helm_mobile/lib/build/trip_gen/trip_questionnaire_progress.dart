import 'package:flutter/material.dart';

import '../../theme/helm_tokens.dart';

/// Discrete six-segment questionnaire progress (completed / current / upcoming).
class TripQuestionnaireProgress extends StatelessWidget {
  const TripQuestionnaireProgress({
    super.key,
    required this.stepIndex,
    this.stepCount = 6,
  });

  /// Zero-based current step.
  final int stepIndex;
  final int stepCount;

  static const Key segmentsKey = Key('trip-questionnaire-progress');

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final current = stepIndex.clamp(0, stepCount - 1);

    return Semantics(
      label: 'Step ${current + 1} of $stepCount',
      child: Row(
        key: segmentsKey,
        children: [
          for (var i = 0; i < stepCount; i++) ...[
            if (i > 0) const SizedBox(width: HelmSpacing.xs),
            Expanded(
              child: _Segment(
                state: i < current
                    ? _SegmentState.completed
                    : i == current
                        ? _SegmentState.current
                        : _SegmentState.upcoming,
                scheme: scheme,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

enum _SegmentState { completed, current, upcoming }

class _Segment extends StatelessWidget {
  const _Segment({
    required this.state,
    required this.scheme,
  });

  final _SegmentState state;
  final ColorScheme scheme;

  @override
  Widget build(BuildContext context) {
    final Color color;
    switch (state) {
      case _SegmentState.completed:
      case _SegmentState.current:
        color = scheme.primary;
      case _SegmentState.upcoming:
        color = scheme.outlineVariant;
    }
    final height = state == _SegmentState.current ? 4.0 : 3.0;

    return AnimatedContainer(
      duration: const Duration(milliseconds: 200),
      curve: Curves.easeOut,
      height: height,
      decoration: BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(HelmRadius.sm / 2),
      ),
    );
  }
}
