import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../theme/helm_colors.dart';
import '../theme/helm_motion.dart';
import '../theme/helm_tokens.dart';
import '../theme/helm_typography.dart';
import 'helm_globe_loader_painter.dart';

/// Approved cinematic loading variants — presentation only.
enum HelmLoadingVariant {
  flightPath,
  spinningGlobe,
  passportStamp,
}

/// Layout density for [HelmLoadingExperience].
enum HelmLoadingDensity {
  /// Full-bleed midnight stage for long waits.
  immersive,

  /// Compact strip for sticky footers / inline waits.
  compact,
}

/// Lifecycle phase driven by the caller from real request state.
enum HelmLoadingPhase {
  /// No active request.
  idle,

  /// Request in flight — motion may loop until the caller advances.
  pending,

  /// Confirmed success (passport stamp only).
  success,

  /// Terminal failure — motion stops; caller shows its own error UI.
  error,
}

/// Shared HELM cinematic loading stage.
///
/// Variants are independent of API / business logic. Callers own when to show
/// pending/success/error from real Futures. Immersive surfaces should be gated
/// with [HelmDelayedPending] (400 ms) so short requests stay lightweight.
class HelmLoadingExperience extends StatefulWidget {
  const HelmLoadingExperience({
    super.key,
    required this.variant,
    required this.phase,
    this.density = HelmLoadingDensity.immersive,
    this.title,
    this.subtitle,
    this.onStampComplete,
    this.enableHaptics = true,
    this.semanticLabel,
  });

  static const Key rootKey = Key('helm-loading-experience');
  static const Key flightKey = Key('helm-loading-flight');
  static const Key globeKey = Key('helm-loading-globe');
  static const Key stampKey = Key('helm-loading-stamp');
  static const Key titleKey = Key('helm-loading-title');
  static const Key subtitleKey = Key('helm-loading-subtitle');

  final HelmLoadingVariant variant;
  final HelmLoadingPhase phase;
  final HelmLoadingDensity density;
  final String? title;
  final String? subtitle;

  /// Fires once after the passport stamp settle when [phase] is success.
  final VoidCallback? onStampComplete;

  /// Native haptic on stamp impact; ignored on platforms without haptics.
  final bool enableHaptics;

  final String? semanticLabel;

  /// Full-page theme-adaptive globe loader — replaces generic Material spinners.
  ///
  /// Stage chrome follows [ColorScheme.surface] / [ColorScheme.onSurface] /
  /// [ColorScheme.onSurfaceVariant]. The 76 dp silhouette globe itself stays
  /// forest / mint / sage in both themes. Flight path and passport stamp keep
  /// the fixed midnight cinematic stage.
  const HelmLoadingExperience.globePage({
    super.key,
    this.title,
    this.subtitle,
    this.semanticLabel,
  })  : variant = HelmLoadingVariant.spinningGlobe,
        phase = HelmLoadingPhase.pending,
        density = HelmLoadingDensity.immersive,
        onStampComplete = null,
        enableHaptics = true;

  @override
  State<HelmLoadingExperience> createState() => _HelmLoadingExperienceState();
}

class _HelmLoadingExperienceState extends State<HelmLoadingExperience>
    with TickerProviderStateMixin {
  AnimationController? _flight;
  AnimationController? _globe;
  AnimationController? _stamp;
  bool _stampCompleted = false;
  bool _hapticFired = false;

  bool get _reduceMotion => MediaQuery.disableAnimationsOf(context);
  bool get _isGlobe => widget.variant == HelmLoadingVariant.spinningGlobe;

  bool _didSyncDeps = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_didSyncDeps) return;
    _didSyncDeps = true;
    _syncControllers();
  }

  @override
  void didUpdateWidget(covariant HelmLoadingExperience oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.variant != widget.variant ||
        oldWidget.phase != widget.phase ||
        oldWidget.density != widget.density) {
      _syncControllers(previousPhase: oldWidget.phase);
    }
  }

  @override
  void dispose() {
    _flight?.dispose();
    _globe?.dispose();
    _stamp?.dispose();
    super.dispose();
  }

  void _syncControllers({HelmLoadingPhase? previousPhase}) {
    final reduce = mounted ? MediaQuery.maybeDisableAnimationsOf(context) : null;
    final reduceMotion = reduce ?? false;

    if (widget.variant == HelmLoadingVariant.flightPath &&
        widget.phase == HelmLoadingPhase.pending) {
      _flight ??= AnimationController(
        vsync: this,
        duration: HelmMotion.flightLoop,
      );
      if (reduceMotion) {
        _flight!.value = 0.55;
        _flight!.stop();
      } else if (!_flight!.isAnimating) {
        _flight!.repeat();
      }
    } else {
      _flight?.stop();
    }

    if (widget.variant == HelmLoadingVariant.spinningGlobe &&
        widget.phase == HelmLoadingPhase.pending) {
      _globe ??= AnimationController(
        vsync: this,
        duration: HelmMotion.globeRevolution,
      );
      if (reduceMotion) {
        _globe!.value = 0.18;
        _globe!.stop();
      } else if (!_globe!.isAnimating) {
        _globe!.repeat();
      }
    } else {
      _globe?.stop();
    }

    final enteringStampSuccess = widget.variant ==
            HelmLoadingVariant.passportStamp &&
        widget.phase == HelmLoadingPhase.success &&
        previousPhase != HelmLoadingPhase.success;
    if (enteringStampSuccess ||
        (widget.variant == HelmLoadingVariant.passportStamp &&
            widget.phase == HelmLoadingPhase.success &&
            previousPhase == null &&
            !_stampCompleted &&
            (_stamp == null || _stamp!.status == AnimationStatus.dismissed))) {
      _stamp ??= AnimationController(
        vsync: this,
        duration: HelmMotion.stampImpact,
      );
      _stampCompleted = false;
      _hapticFired = false;
      _stamp!.removeStatusListener(_onStampStatus);
      _stamp!.addStatusListener(_onStampStatus);
      if (reduceMotion) {
        _stamp!.value = 1;
        _fireStampComplete();
      } else {
        _stamp!.forward(from: 0);
      }
    }
  }

  void _onStampStatus(AnimationStatus status) {
    if (status == AnimationStatus.completed) {
      _fireStampComplete();
    }
  }

  void _fireStampComplete() {
    if (_stampCompleted) return;
    _stampCompleted = true;
    widget.onStampComplete?.call();
  }

  void _maybeHaptic(double t) {
    if (_hapticFired || !widget.enableHaptics || _reduceMotion) return;
    // Impact near the stamp contact frame.
    if (t >= 0.42 && t < 0.55) {
      _hapticFired = true;
      HapticFeedback.mediumImpact();
    }
  }

  @override
  Widget build(BuildContext context) {
    // Controllers may need MediaQuery; ensure sync after first frame deps.
    final reduceMotion = MediaQuery.disableAnimationsOf(context);
    final immersive = widget.density == HelmLoadingDensity.immersive;
    final scheme = Theme.of(context).colorScheme;
    final label = widget.semanticLabel ??
        widget.title ??
        switch (widget.variant) {
          HelmLoadingVariant.flightPath => 'Loading',
          HelmLoadingVariant.spinningGlobe => 'Loading globe',
          HelmLoadingVariant.passportStamp => 'Payment received',
        };

    final stage = switch (widget.variant) {
      HelmLoadingVariant.flightPath => _buildFlight(reduceMotion),
      HelmLoadingVariant.spinningGlobe => _buildGlobe(reduceMotion),
      HelmLoadingVariant.passportStamp => _buildStamp(reduceMotion),
    };

    final titleSize = _isGlobe
        ? HelmTypeSize.bodySmall
        : (immersive ? HelmTypeSize.section : HelmTypeSize.card);
    final titleFamily = _isGlobe ? HelmFonts.outfit : HelmFonts.fraunces;
    // Globe stage follows the app theme; flight/stamp stay cinematic midnight.
    final titleColor = _isGlobe ? scheme.onSurface : HelmColors.ivory;
    final subtitleColor = _isGlobe ? scheme.onSurfaceVariant : HelmColors.darkMuted;

    final copy = <Widget>[
      if (widget.title != null)
        Text(
          widget.title!,
          key: HelmLoadingExperience.titleKey,
          textAlign: TextAlign.center,
          style: TextStyle(
            color: titleColor,
            fontFamily: titleFamily,
            fontFamilyFallback: HelmFonts.arabicFallback,
            fontSize: titleSize,
            fontWeight: FontWeight.w600,
            height: 1.3,
          ),
        ),
      if (widget.subtitle != null) ...[
        SizedBox(height: _isGlobe ? HelmSpacing.xs : HelmSpacing.sm),
        Text(
          widget.subtitle!,
          key: HelmLoadingExperience.subtitleKey,
          textAlign: TextAlign.center,
          style: TextStyle(
            color: subtitleColor,
            fontFamily: HelmFonts.outfit,
            fontFamilyFallback: HelmFonts.arabicFallback,
            fontSize: HelmTypeSize.meta,
            height: 1.35,
          ),
        ),
      ],
    ];

    final content = Column(
      mainAxisSize: immersive ? MainAxisSize.max : MainAxisSize.min,
      mainAxisAlignment: MainAxisAlignment.center,
      crossAxisAlignment: CrossAxisAlignment.center,
      children: [
        stage,
        if (copy.isNotEmpty) ...[
          SizedBox(height: _isGlobe ? HelmSpacing.lg : HelmSpacing.xl),
          ...copy,
        ],
      ],
    );

    final padded = Padding(
      padding: EdgeInsets.symmetric(
        horizontal: HelmSpacing.screen,
        vertical: _isGlobe ? HelmSpacing.lg : HelmSpacing.lg,
      ),
      child: content,
    );

    // Globe loader: flat theme surface only — no card, glow, or gradient wash.
    // Flight/stamp keep a fixed midnight stage with restrained teal atmosphere.
    final decoration = _isGlobe
        ? BoxDecoration(color: scheme.surface)
        : BoxDecoration(
            color: HelmColors.midnight,
            borderRadius: immersive
                ? null
                : BorderRadius.circular(HelmRadius.md),
            boxShadow: immersive
                ? null
                : [
                    BoxShadow(
                      color: HelmColors.teal.withValues(alpha: 0.22),
                      blurRadius: 18,
                      spreadRadius: 0,
                    ),
                  ],
            gradient: RadialGradient(
              center: const Alignment(0, -0.2),
              radius: 1.1,
              colors: [
                HelmColors.darkPrimary.withValues(alpha: 0.18),
                HelmColors.midnight,
              ],
            ),
          );

    return Semantics(
      key: HelmLoadingExperience.rootKey,
      liveRegion: true,
      label: label,
      child: DecoratedBox(
        decoration: decoration,
        child: immersive ? SizedBox.expand(child: padded) : padded,
      ),
    );
  }

  Widget _buildFlight(bool reduceMotion) {
    final controller = _flight;
    final height = widget.density == HelmLoadingDensity.immersive ? 168.0 : 72.0;
    final child = controller == null
        ? SizedBox(height: height)
        : AnimatedBuilder(
            animation: controller,
            builder: (context, _) {
              return CustomPaint(
                key: HelmLoadingExperience.flightKey,
                painter: _FlightPathPainter(
                  progress: reduceMotion ? 0.55 : controller.value,
                  reduceMotion: reduceMotion,
                  textDirection: Directionality.of(context),
                ),
                child: const SizedBox.expand(),
              );
            },
          );
    return SizedBox(height: height, width: double.infinity, child: child);
  }

  Widget _buildGlobe(bool reduceMotion) {
    const size = HelmGlobeLoaderPainter.diameter;
    final controller = _globe;
    Widget globe;
    if (controller == null) {
      globe = CustomPaint(
        key: HelmLoadingExperience.globeKey,
        painter: HelmGlobeLoaderPainter(
          rotationTurns: reduceMotion ? 0.18 : 0,
          reduceMotion: reduceMotion,
        ),
        size: const Size.square(size),
      );
    } else {
      globe = AnimatedBuilder(
        animation: controller,
        builder: (context, _) {
          return CustomPaint(
            key: HelmLoadingExperience.globeKey,
            painter: HelmGlobeLoaderPainter(
              rotationTurns: reduceMotion ? 0.18 : controller.value,
              reduceMotion: reduceMotion,
            ),
            size: const Size.square(size),
          );
        },
      );
    }
    return SizedBox(
      width: size,
      height: size,
      child: globe,
    );
  }

  Widget _buildStamp(bool reduceMotion) {
    final controller = _stamp;
    final height =
        widget.density == HelmLoadingDensity.immersive ? 220.0 : 120.0;
    if (reduceMotion || controller == null) {
      return SizedBox(
        height: height,
        child: CustomPaint(
          key: HelmLoadingExperience.stampKey,
          painter: const _PassportStampPainter(progress: 1),
          child: const SizedBox.expand(),
        ),
      );
    }
    return SizedBox(
      height: height,
      child: AnimatedBuilder(
        animation: controller,
        builder: (context, _) {
          final t = controller.value;
          _maybeHaptic(t);
          return CustomPaint(
            key: HelmLoadingExperience.stampKey,
            painter: _PassportStampPainter(progress: t),
            child: const SizedBox.expand(),
          );
        },
      ),
    );
  }
}

/// Shows [child] only after [pending] stays true for [delay] continuously.
///
/// Used to keep short requests on lightweight feedback without flashing cinema.
class HelmDelayedPending extends StatefulWidget {
  const HelmDelayedPending({
    super.key,
    required this.pending,
    required this.child,
    this.delay = HelmMotion.immersiveRevealDelay,
    this.placeholder = const SizedBox.shrink(),
  });

  final bool pending;
  final Widget child;
  final Duration delay;
  final Widget placeholder;

  @override
  State<HelmDelayedPending> createState() => HelmDelayedPendingState();
}

@visibleForTesting
class HelmDelayedPendingState extends State<HelmDelayedPending> {
  Timer? _timer;
  bool _revealed = false;

  @visibleForTesting
  bool get revealed => _revealed;

  @override
  void initState() {
    super.initState();
    _sync();
  }

  @override
  void didUpdateWidget(covariant HelmDelayedPending oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.pending != widget.pending ||
        oldWidget.delay != widget.delay) {
      _sync();
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  void _sync() {
    _timer?.cancel();
    _timer = null;
    if (!widget.pending) {
      if (_revealed) {
        setState(() => _revealed = false);
      }
      return;
    }
    if (_revealed) return;
    _timer = Timer(widget.delay, () {
      if (!mounted || !widget.pending) return;
      setState(() => _revealed = true);
    });
  }

  @override
  Widget build(BuildContext context) {
    return _revealed && widget.pending ? widget.child : widget.placeholder;
  }
}

/// Flight path: curved champagne dotted trail + airplane, progressive draw.
class _FlightPathPainter extends CustomPainter {
  _FlightPathPainter({
    required this.progress,
    required this.reduceMotion,
    required this.textDirection,
  });

  final double progress;
  final bool reduceMotion;
  final TextDirection textDirection;

  @override
  void paint(Canvas canvas, Size size) {
    final rtl = textDirection == TextDirection.rtl;
    final path = _curve(size, rtl: rtl);
    final metrics = path.computeMetrics().toList(growable: false);
    if (metrics.isEmpty) return;
    final metric = metrics.first;
    final trailEnd = reduceMotion ? metric.length * 0.7 : metric.length * progress.clamp(0.0, 1.0);

    final glow = Paint()
      ..color = HelmColors.darkPrimary.withValues(alpha: 0.28)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 10
      ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 8);
    canvas.drawPath(path, glow);

    _drawDotted(canvas, metric, trailEnd);

    final planeT = reduceMotion ? 0.7 : progress.clamp(0.0, 1.0);
    final tangent = metric.getTangentForOffset(metric.length * planeT);
    if (tangent == null) return;
    _drawPlane(canvas, tangent.position, tangent.angle, rtl: rtl);
  }

  Path _curve(Size size, {required bool rtl}) {
    final left = size.width * 0.08;
    final right = size.width * 0.92;
    final start = Offset(rtl ? right : left, size.height * 0.72);
    final end = Offset(rtl ? left : right, size.height * 0.28);
    final c1 = Offset(size.width * (rtl ? 0.72 : 0.28), size.height * 0.05);
    final c2 = Offset(size.width * (rtl ? 0.28 : 0.72), size.height * 0.95);
    return Path()
      ..moveTo(start.dx, start.dy)
      ..cubicTo(c1.dx, c1.dy, c2.dx, c2.dy, end.dx, end.dy);
  }

  void _drawDotted(Canvas canvas, ui.PathMetric metric, double end) {
    const dash = 7.0;
    const gap = 9.0;
    var distance = 0.0;
    final paint = Paint()
      ..color = HelmColors.champagne
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.4
      ..strokeCap = StrokeCap.round;
    while (distance < end) {
      final next = math.min(distance + dash, end);
      final extract = metric.extractPath(distance, next);
      canvas.drawPath(extract, paint);
      distance = next + gap;
    }
  }

  void _drawPlane(Canvas canvas, Offset at, double angle, {required bool rtl}) {
    canvas.save();
    canvas.translate(at.dx, at.dy);
    canvas.rotate(angle + (rtl ? math.pi : 0));
    final body = Path()
      ..moveTo(14, 0)
      ..lineTo(-10, 5)
      ..lineTo(-6, 0)
      ..lineTo(-10, -5)
      ..close();
    final wing = Path()
      ..moveTo(0, 0)
      ..lineTo(-4, 11)
      ..lineTo(4, 0)
      ..lineTo(-4, -11)
      ..close();
    final fill = Paint()..color = HelmColors.ivory;
    final stroke = Paint()
      ..color = HelmColors.champagne
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.2;
    canvas.drawPath(wing, fill);
    canvas.drawPath(wing, stroke);
    canvas.drawPath(body, fill);
    canvas.drawPath(body, stroke);
    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant _FlightPathPainter oldDelegate) {
    return oldDelegate.progress != progress ||
        oldDelegate.reduceMotion != reduceMotion ||
        oldDelegate.textDirection != textDirection;
  }
}

/// Passport stamp — one-shot press with champagne ink ring.
class _PassportStampPainter extends CustomPainter {
  const _PassportStampPainter({required this.progress});

  final double progress;

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final t = progress.clamp(0.0, 1.0);
    // Drop in, impact squash, settle.
    final scale = t < 0.45
        ? Curves.easeIn.transform(t / 0.45) * 1.12
        : t < 0.6
            ? 1.12 - (t - 0.45) / 0.15 * 0.22
            : 0.9 + Curves.easeOutBack.transform((t - 0.6) / 0.4) * 0.1;
    final opacity = Curves.easeOut.transform(t.clamp(0.0, 1.0));

    canvas.save();
    canvas.translate(center.dx, center.dy);
    canvas.scale(scale);

    final glow = Paint()
      ..color = HelmColors.darkPrimary.withValues(alpha: 0.35 * opacity)
      ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 16);
    canvas.drawCircle(Offset.zero, 54, glow);

    final ring = Paint()
      ..color = HelmColors.champagne.withValues(alpha: opacity)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 3;
    canvas.drawRRect(
      RRect.fromRectAndRadius(
        const Rect.fromLTWH(-58, -42, 116, 84),
        const Radius.circular(10),
      ),
      ring,
    );
    canvas.drawRRect(
      RRect.fromRectAndRadius(
        const Rect.fromLTWH(-50, -34, 100, 68),
        const Radius.circular(6),
      ),
      ring..strokeWidth = 1.5,
    );

    final textPainter = TextPainter(
      text: TextSpan(
        text: 'PAYMENT\nRECEIVED',
        style: TextStyle(
          color: HelmColors.champagne.withValues(alpha: opacity),
          fontFamily: HelmFonts.outfit,
          fontSize: 13,
          fontWeight: FontWeight.w700,
          height: 1.25,
          letterSpacing: 1.4,
        ),
      ),
      textAlign: TextAlign.center,
      textDirection: TextDirection.ltr,
    )..layout();
    textPainter.paint(
      canvas,
      Offset(-textPainter.width / 2, -textPainter.height / 2),
    );
    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant _PassportStampPainter oldDelegate) {
    return oldDelegate.progress != progress;
  }
}
