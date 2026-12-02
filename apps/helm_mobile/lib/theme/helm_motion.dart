import 'package:flutter/animation.dart';

/// Approved HELM cinematic loading motion tokens.
///
/// Progress and completion always follow real request lifecycle — these
/// durations style motion only; they never invent waiting or fake progress.
abstract final class HelmMotion {
  /// Immersive loaders appear only after a request stays pending this long.
  static const Duration immersiveRevealDelay = Duration(milliseconds: 400);

  /// One full flight-path loop (airplane + trail redraw).
  static const Duration flightLoop = Duration(milliseconds: 2600);

  /// Compact loader globe — one full revolution.
  static const Duration globeRevolution = Duration(milliseconds: 1800);

  /// Legacy accel ramp for interactive [HelmGlobeCanvas.loadingSpin] only.
  static const Duration globeSpinRamp = Duration(milliseconds: 1600);

  /// Passport stamp impact + settle.
  static const Duration stampImpact = Duration(milliseconds: 720);

  /// Cross-fade between loading cinema and real results.
  static const Duration handoffFade = Duration(milliseconds: 280);

  static const Curve flightEase = Curves.easeInOutCubic;
  static const Curve globeSpinEase = Curves.easeInOutCubic;
  static const Curve stampEase = Curves.easeOutBack;
  static const Curve handoffEase = Curves.easeOutCubic;

  /// Idle globe spin used outside loading.
  static const double globeIdleSpeed = 0.35;

  /// Peak loading spin (radians/sec) before decelerating.
  static const double globeLoadingPeakSpeed = 1.15;

  /// Floor loading spin at the start/end of a ramp cycle.
  static const double globeLoadingFloorSpeed = 0.2;
}
