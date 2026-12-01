import 'package:flutter/material.dart';

import '../theme/helm_colors.dart';
import '../theme/helm_tokens.dart';
import '../theme/helm_typography.dart';
import 'trip_brief.dart';

/// Editorial Trip Mode surface for paid Trip Brief (locked preparing / unlocked).
///
/// Reuses Phase 1A primary card tokens and Fraunces/Outfit. Locked shows
/// preparation copy and unlock messaging — never a disabled CTA. Unlocked
/// surfaces the ivory Open Trip Mode control.
class TripModeCompanionCard extends StatefulWidget {
  const TripModeCompanionCard({
    super.key,
    required this.state,
    this.onOpenTripMode,
  });

  final TripBriefTripModeState state;
  final VoidCallback? onOpenTripMode;

  @override
  State<TripModeCompanionCard> createState() => _TripModeCompanionCardState();
}

class _TripModeCompanionCardState extends State<TripModeCompanionCard>
    with SingleTickerProviderStateMixin {
  late final AnimationController _unlock;
  late final Animation<double> _fade;
  late final Animation<double> _lift;

  bool get _locked => widget.state == TripBriefTripModeState.preparing;

  @override
  void initState() {
    super.initState();
    _unlock = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 420),
    );
    _fade = CurvedAnimation(parent: _unlock, curve: Curves.easeOutCubic);
    _lift = Tween<double>(begin: 6, end: 0).animate(
      CurvedAnimation(parent: _unlock, curve: Curves.easeOutCubic),
    );
    if (!_locked) _unlock.value = 1;
  }

  @override
  void didUpdateWidget(covariant TripModeCompanionCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.state == widget.state) return;
    final reduceMotion = MediaQuery.disableAnimationsOf(context);
    if (_locked) {
      _unlock.value = 0;
      return;
    }
    if (reduceMotion) {
      _unlock.value = 1;
    } else {
      _unlock.forward(from: 0);
    }
  }

  @override
  void dispose() {
    _unlock.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    const ink = HelmColors.lightSurface;
    final locked = _locked;
    return Semantics(
      container: true,
      label: locked
          ? 'Trip Mode locked. Unlocks after booking confirmation.'
          : 'Trip Mode unlocked. Open Trip Mode.',
      child: DecoratedBox(
        key: const Key('trips-trip-mode-companion'),
        decoration: const BoxDecoration(
          color: HelmColors.lightPrimary,
          borderRadius: BorderRadius.all(Radius.circular(HelmRadius.lg)),
        ),
        child: AnimatedBuilder(
          animation: _unlock,
          builder: (context, _) {
            final t = locked ? 0.0 : _fade.value;
            return Transform.translate(
              offset: Offset(0, locked ? 0 : _lift.value),
              child: Opacity(
                opacity: locked ? 1 : (0.88 + 0.12 * t),
                child: Padding(
                  padding: const EdgeInsets.all(HelmSpacing.lg),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              'YOUR TRAVEL COMPANION',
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
                          ),
                          _PadlockMark(locked: locked),
                        ],
                      ),
                      const SizedBox(height: HelmSpacing.lg),
                      Center(
                        child: _TripModePathMark(
                          locked: locked,
                          illuminate: t,
                        ),
                      ),
                      const SizedBox(height: HelmSpacing.lg),
                      Text(
                        locked
                            ? 'The adventure is getting closer.'
                            : 'Your world awaits.',
                        style: const TextStyle(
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
                        locked
                            ? 'Trip Mode will be ready once your bookings are '
                                'confirmed.'
                            : 'Your itinerary, bookings and travel essentials. '
                                'All in one place.',
                        style: TextStyle(
                          color: ink.withValues(alpha: 0.9),
                          fontFamily: HelmFonts.outfit,
                          fontFamilyFallback: HelmFonts.arabicFallback,
                          fontSize: HelmTypeSize.bodySmall,
                          height: HelmArabicType.bodyLineHeight,
                        ),
                      ),
                      if (locked) ...[
                        const SizedBox(height: HelmSpacing.lg),
                        Divider(
                          height: 1,
                          thickness: 1,
                          color: ink.withValues(alpha: 0.18),
                        ),
                        const SizedBox(height: HelmSpacing.md),
                        Row(
                          children: [
                            Icon(
                              Icons.lock_outline,
                              size: 16,
                              color: HelmColors.champagne.withValues(alpha: 0.9),
                            ),
                            const SizedBox(width: HelmSpacing.sm),
                            Expanded(
                              child: Text(
                                'Unlocks after booking confirmation',
                                style: TextStyle(
                                  color: ink.withValues(alpha: 0.78),
                                  fontFamily: HelmFonts.outfit,
                                  fontFamilyFallback: HelmFonts.arabicFallback,
                                  fontSize: HelmTypeSize.meta,
                                  height: HelmArabicType.bodyLineHeight,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ] else ...[
                        const SizedBox(height: HelmSpacing.lg),
                        FilledButton(
                          key: const Key('trips-open-trip-mode'),
                          onPressed: widget.onOpenTripMode,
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
                              Expanded(child: Text('Open Trip Mode')),
                              Icon(Icons.arrow_forward, size: 18),
                            ],
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}

/// Champagne padlock in a soft circular container.
class _PadlockMark extends StatelessWidget {
  const _PadlockMark({required this.locked});

  final bool locked;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: locked ? 'Locked' : 'Unlocked',
      child: DecoratedBox(
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: HelmColors.lightSurface.withValues(alpha: 0.1),
          border: Border.all(
            color: HelmColors.champagne.withValues(alpha: 0.55),
          ),
        ),
        child: SizedBox(
          width: 36,
          height: 36,
          child: Icon(
            locked ? Icons.lock_outline : Icons.lock_open_outlined,
            size: 18,
            color: HelmColors.champagne,
          ),
        ),
      ),
    );
  }
}

/// Route mark: muted dashes when locked; continuous champagne when unlocked.
class _TripModePathMark extends StatelessWidget {
  const _TripModePathMark({
    required this.locked,
    required this.illuminate,
  });

  final bool locked;
  final double illuminate;

  @override
  Widget build(BuildContext context) {
    final mutedPath = HelmColors.lightSurface.withValues(alpha: 0.28);
    final mutedAccent = HelmColors.champagne.withValues(alpha: 0.45);
    final litPath = HelmColors.champagne.withValues(alpha: 0.95);
    final litAccent = HelmColors.champagne;
    final t = locked ? 0.0 : illuminate.clamp(0.0, 1.0);
    return SizedBox(
      width: 160,
      height: 56,
      child: CustomPaint(
        painter: _PathMarkPainter(
          dashed: locked || t < 0.98,
          path: Color.lerp(mutedPath, litPath, t)!,
          accent: Color.lerp(mutedAccent, litAccent, t)!,
          strokeWidth: 2 + t,
        ),
      ),
    );
  }
}

class _PathMarkPainter extends CustomPainter {
  _PathMarkPainter({
    required this.accent,
    required this.path,
    required this.dashed,
    required this.strokeWidth,
  });

  final Color accent;
  final Color path;
  final bool dashed;
  final double strokeWidth;

  @override
  void paint(Canvas canvas, Size size) {
    final route = Path()
      ..moveTo(size.width * 0.08, size.height * 0.72)
      ..quadraticBezierTo(
        size.width * 0.32,
        size.height * 0.18,
        size.width * 0.52,
        size.height * 0.55,
      )
      ..quadraticBezierTo(
        size.width * 0.7,
        size.height * 0.82,
        size.width * 0.9,
        size.height * 0.35,
      );
    final stroke = Paint()
      ..color = path
      ..style = PaintingStyle.stroke
      ..strokeWidth = strokeWidth
      ..strokeCap = StrokeCap.round;
    if (dashed) {
      _drawDashedPath(canvas, route, stroke);
    } else {
      canvas.drawPath(route, stroke);
    }
    for (final sample in const [0.08, 0.38, 0.62]) {
      final pos = _pointOnCubicApprox(size, sample);
      canvas.drawCircle(pos, 3.5 + (dashed ? 0 : 0.5), Paint()..color = accent);
    }
    final end = Offset(size.width * 0.9, size.height * 0.35);
    canvas.drawCircle(
      end,
      7,
      Paint()
        ..color = accent
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2,
    );
    canvas.drawCircle(end, 3, Paint()..color = accent);
  }

  Offset _pointOnCubicApprox(Size size, double t) {
    final p0 = Offset(size.width * 0.08, size.height * 0.72);
    final p1 = Offset(size.width * 0.32, size.height * 0.18);
    final p2 = Offset(size.width * 0.52, size.height * 0.55);
    final p3 = Offset(size.width * 0.7, size.height * 0.82);
    final p4 = Offset(size.width * 0.9, size.height * 0.35);
    if (t <= 0.5) {
      return _quad(p0, p1, p2, t / 0.5);
    }
    return _quad(p2, p3, p4, (t - 0.5) / 0.5);
  }

  Offset _quad(Offset a, Offset b, Offset c, double t) {
    final u = 1 - t;
    return a * (u * u) + b * (2 * u * t) + c * (t * t);
  }

  void _drawDashedPath(Canvas canvas, Path path, Paint paint) {
    for (final metric in path.computeMetrics()) {
      var distance = 0.0;
      const dashLength = 5.0;
      const gap = 4.0;
      while (distance < metric.length) {
        final next = (distance + dashLength).clamp(0.0, metric.length);
        canvas.drawPath(metric.extractPath(distance, next), paint);
        distance = next + gap;
      }
    }
  }

  @override
  bool shouldRepaint(covariant _PathMarkPainter oldDelegate) {
    return oldDelegate.accent != accent ||
        oldDelegate.path != path ||
        oldDelegate.dashed != dashed ||
        oldDelegate.strokeWidth != strokeWidth;
  }
}
