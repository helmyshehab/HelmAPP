import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_globe/flutter_globe.dart';

import '../theme/helm_colors.dart';
import '../theme/helm_motion.dart';
import '../theme/helm_tokens.dart';

/// Plottable pin for [HelmGlobeCanvas] — no destination-specific hardcoding.
class HelmGlobeMarkerData {
  const HelmGlobeMarkerData({
    required this.id,
    required this.latitude,
    required this.longitude,
    required this.label,
    this.data,
  });

  final String id;
  final double latitude;
  final double longitude;
  final String label;

  /// Opaque payload returned via [HelmGlobeCanvas.onMarkerTap].
  final Object? data;
}

/// Subtle great-circle link between two plottable markers (split-stay routes).
class HelmGlobeArcData {
  const HelmGlobeArcData({
    required this.startId,
    required this.endId,
  });

  final String startId;
  final String endId;
}

/// Shared, parameterized flutter_globe canvas for Explore and Surprise me.
class HelmGlobeCanvas extends StatefulWidget {
  const HelmGlobeCanvas({
    super.key,
    required this.markers,
    this.focusedId,
    this.highlightedIds = const {},
    this.connectionArcs = const [],
    this.height = 320,
    this.expand = false,
    this.canvasKey,
    this.onMarkerTap,
    this.autoRotateWhenIdle = true,
    this.idleResumeDelay = const Duration(seconds: 8),
    this.semanticLabel = 'Interactive globe',
    this.onReady,
    this.loadingSpin = false,
    this.interactive = true,
  });

  final List<HelmGlobeMarkerData> markers;
  final String? focusedId;
  final Set<String> highlightedIds;

  /// Optional split-stay / multi-stop arcs between existing markers only.
  final List<HelmGlobeArcData> connectionArcs;
  final double height;

  /// When true, ignores [height] and expands to fill the parent.
  final bool expand;
  final Key? canvasKey;
  final ValueChanged<HelmGlobeMarkerData>? onMarkerTap;
  final bool autoRotateWhenIdle;
  final Duration idleResumeDelay;
  final String semanticLabel;
  final VoidCallback? onReady;

  /// Smooth accel/decel auto-rotate while a long request is pending.
  final bool loadingSpin;

  /// When false, disables pan/zoom gestures (loading stage).
  final bool interactive;

  static const double markerSize = 6;
  static const double markerSizeSelected = 9;

  /// Angular separation (degrees) treated as “nearby” — needs tighter zoom.
  static const double nearbySeparationDegrees = 2.5;

  static final GlobeTheme helmTheme = GlobeSkins.classic.copyWith(
    accentColor: HelmColors.globeAccent,
    surface: const GlobeSurfaceStyle(
      surfaceColor: HelmColors.globeOcean,
      landColor: HelmColors.globeLand,
      pointSize: 1.55,
      pointOpacity: 0.92,
    ),
    atmosphere: const GlobeAtmosphereStyle(
      visible: true,
      color: HelmColors.globeAccent,
      altitude: 0.18,
      glowIntensity: 0.55,
    ),
  );

  @override
  State<HelmGlobeCanvas> createState() => HelmGlobeCanvasState();
}

class HelmGlobeCanvasState extends State<HelmGlobeCanvas>
    with TickerProviderStateMixin {
  final GlobeController _controller = GlobeController(
    autoRotate: true,
    autoRotateSpeed: HelmMotion.globeIdleSpeed,
  );

  bool _autoRotatePaused = false;
  bool _didApplyInitialFocus = false;
  Timer? _idleResumeTimer;
  AnimationController? _loadingSpin;

  double get _currentSpinSpeed =>
      _loadingSpin == null || !widget.loadingSpin
          ? HelmMotion.globeIdleSpeed
          : uiLerpSpeed(_loadingSpin!.value);

  @visibleForTesting
  static double uiLerpSpeed(double t) {
    // Ease 0→1→0 mapped onto floor→peak→floor within one ramp cycle.
    final wave = t <= 0.5 ? (t * 2) : (2 - t * 2);
    final eased = HelmMotion.globeSpinEase.transform(wave.clamp(0.0, 1.0));
    return HelmMotion.globeLoadingFloorSpeed +
        (HelmMotion.globeLoadingPeakSpeed - HelmMotion.globeLoadingFloorSpeed) *
            eased;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncAutoRotate();
    _syncLoadingSpin();
  }

  @override
  void didUpdateWidget(covariant HelmGlobeCanvas oldWidget) {
    super.didUpdateWidget(oldWidget);
    final focusChanged = oldWidget.focusedId != widget.focusedId;
    final highlightChanged = !_sameStringSet(
      oldWidget.highlightedIds,
      widget.highlightedIds,
    );
    if (focusChanged || highlightChanged) {
      final ids = _focusTargetIds();
      if (ids.isNotEmpty) {
        focusIds(ids, animate: true);
      }
    }
    if (oldWidget.autoRotateWhenIdle != widget.autoRotateWhenIdle ||
        oldWidget.loadingSpin != widget.loadingSpin) {
      _syncAutoRotate();
      _syncLoadingSpin();
    }
  }

  @override
  void dispose() {
    _cancelIdleResume();
    _loadingSpin?.removeListener(_onLoadingSpinTick);
    _loadingSpin?.dispose();
    _controller.dispose();
    super.dispose();
  }

  void _syncLoadingSpin() {
    final reduceMotion = MediaQuery.disableAnimationsOf(context);
    if (!widget.loadingSpin || reduceMotion) {
      _loadingSpin?.stop();
      _controller.autoRotateSpeed = HelmMotion.globeIdleSpeed;
      return;
    }
    _loadingSpin ??= AnimationController(
      vsync: this,
      duration: HelmMotion.globeSpinRamp,
    )..addListener(_onLoadingSpinTick);
    if (!_loadingSpin!.isAnimating) {
      _loadingSpin!.repeat();
    }
  }

  void _onLoadingSpinTick() {
    if (!mounted) return;
    _controller.autoRotateSpeed = _currentSpinSpeed;
  }

  void _cancelIdleResume() {
    _idleResumeTimer?.cancel();
    _idleResumeTimer = null;
  }

  void _syncAutoRotate() {
    final reduceMotion = MediaQuery.disableAnimationsOf(context);
    final shouldRotate = (widget.loadingSpin || widget.autoRotateWhenIdle) &&
        !reduceMotion &&
        !_autoRotatePaused;
    _controller.autoRotate = shouldRotate;
    if (!widget.loadingSpin) {
      _controller.autoRotateSpeed = HelmMotion.globeIdleSpeed;
    }
  }

  void _scheduleIdleResume() {
    _cancelIdleResume();
    if (!mounted || !widget.autoRotateWhenIdle) return;
    final reduceMotion = MediaQuery.disableAnimationsOf(context);
    if (reduceMotion) return;
    _idleResumeTimer = Timer(widget.idleResumeDelay, () {
      if (!mounted) return;
      setState(() {
        _autoRotatePaused = false;
        _syncAutoRotate();
      });
    });
  }

  HelmGlobeMarkerData? _markerById(String id) {
    for (final marker in widget.markers) {
      if (marker.id == id) return marker;
    }
    return null;
  }

  List<String> _focusTargetIds() {
    final highlighted = [
      for (final id in widget.highlightedIds)
        if (_markerById(id) != null) id,
    ];
    if (highlighted.length > 1) return highlighted;
    final focused = widget.focusedId;
    if (focused != null && _markerById(focused) != null) return [focused];
    if (highlighted.length == 1) return highlighted;
    return const [];
  }

  /// Focus a marker by [id]. Used by Explore, Surprise reveal, and tests.
  void focusId(String id, {bool animate = true}) {
    focusIds([id], animate: animate);
  }

  /// Focus one or many markers — multi-marker uses centroid + tighter zoom.
  void focusIds(List<String> ids, {bool animate = true}) {
    final markers = <HelmGlobeMarkerData>[
      for (final id in ids)
        if (_markerById(id) case final marker?) marker,
    ];
    if (markers.isEmpty) return;

    setState(() => _autoRotatePaused = true);
    _controller.stopAutoRotation();
    _syncAutoRotate();
    if (widget.autoRotateWhenIdle) {
      _scheduleIdleResume();
    }
    if (!mounted) return;

    final reduceMotion = MediaQuery.disableAnimationsOf(context);
    final target = _focusCoordinate(markers);
    final zoom = _zoomForMarkers(markers);

    if (!animate || reduceMotion) {
      _controller.lookAt(target);
      _controller.zoom = zoom;
    } else {
      _controller.flyTo(
        coordinate: target,
        vsync: this,
        duration: const Duration(milliseconds: 1000),
        curve: Curves.easeOutCubic,
        zoom: zoom,
      );
    }
  }

  void lookAtId(String id) {
    final marker = _markerById(id);
    if (marker == null) return;
    _controller.lookAt(
      GlobeCoordinate(
        latitude: marker.latitude,
        longitude: marker.longitude,
      ),
    );
  }

  void clearFocus() {
    _cancelIdleResume();
    setState(() {
      _autoRotatePaused = false;
      _syncAutoRotate();
    });
  }

  void _applyInitialFocusIfNeeded() {
    if (_didApplyInitialFocus || widget.markers.isEmpty) return;
    _didApplyInitialFocus = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final ids = _focusTargetIds();
      if (ids.isNotEmpty) {
        focusIds(ids, animate: false);
      } else {
        final first = widget.markers.first;
        _controller.lookAt(
          GlobeCoordinate(
            latitude: first.latitude,
            longitude: first.longitude,
          ),
        );
      }
      widget.onReady?.call();
    });
  }

  static GlobeCoordinate _focusCoordinate(List<HelmGlobeMarkerData> markers) {
    if (markers.length == 1) {
      final m = markers.first;
      return GlobeCoordinate(latitude: m.latitude, longitude: m.longitude);
    }
    var lat = 0.0;
    var lon = 0.0;
    for (final m in markers) {
      lat += m.latitude;
      lon += m.longitude;
    }
    return GlobeCoordinate(
      latitude: lat / markers.length,
      longitude: lon / markers.length,
    );
  }

  static double _angularSeparationDegrees(
    HelmGlobeMarkerData a,
    HelmGlobeMarkerData b,
  ) {
    final dLat = (a.latitude - b.latitude).abs();
    final dLon = _normalizeLonDelta((a.longitude - b.longitude).abs());
    return math.sqrt(dLat * dLat + dLon * dLon);
  }

  static double _normalizeLonDelta(double degrees) {
    var d = degrees;
    while (d > 180) {
      d = 360 - d;
    }
    return d;
  }

  static double _maxPairSeparation(List<HelmGlobeMarkerData> markers) {
    var maxSep = 0.0;
    for (var i = 0; i < markers.length; i++) {
      for (var j = i + 1; j < markers.length; j++) {
        final sep = _angularSeparationDegrees(markers[i], markers[j]);
        if (sep > maxSep) maxSep = sep;
      }
    }
    return maxSep;
  }

  static double _zoomForMarkers(List<HelmGlobeMarkerData> markers) {
    if (markers.length < 2) return 1.25;
    final sep = _maxPairSeparation(markers);
    if (sep <= 0.15) return 2.8;
    if (sep <= HelmGlobeCanvas.nearbySeparationDegrees) {
      // Nearby regional stops (e.g. Bali areas) need a closer camera.
      return (2.6 - sep * 0.15).clamp(1.9, 2.8);
    }
    if (sep <= 15) return 1.6;
    return 1.25;
  }

  static bool _sameStringSet(Set<String> a, Set<String> b) {
    if (identical(a, b)) return true;
    if (a.length != b.length) return false;
    return a.containsAll(b);
  }

  /// Staggered screen offsets so nearby labels do not stack.
  static Offset labelOffsetForIndex(int index, {required bool emphasized}) {
    const pattern = <Offset>[
      Offset(14, -16),
      Offset(-16, 14),
      Offset(16, 12),
      Offset(-14, -14),
      Offset(18, -4),
      Offset(-18, 4),
    ];
    final base = pattern[index % pattern.length];
    if (!emphasized) return base;
    return Offset(base.dx * 1.05, base.dy * 1.05);
  }

  List<GlobeMarker> get _globeMarkers {
    final reduceMotion = MediaQuery.disableAnimationsOf(context);
    final focused = widget.focusedId;
    final highlighted = widget.highlightedIds;
    return [
      for (final item in widget.markers)
        GlobeMarker(
          coordinate: GlobeCoordinate(
            latitude: item.latitude,
            longitude: item.longitude,
          ),
          // Labels come from [GlobeLabelLayer] with staggered offsets.
          color: item.id == focused || highlighted.contains(item.id)
              ? HelmColors.globeMarkerSelected
              : HelmColors.globeAccent,
          size: item.id == focused || highlighted.contains(item.id)
              ? HelmGlobeCanvas.markerSizeSelected
              : HelmGlobeCanvas.markerSize,
          pulse: !reduceMotion,
          pulseColor: (item.id == focused || highlighted.contains(item.id)
                  ? HelmColors.globeMarkerSelected
                  : HelmColors.globeAccent)
              .withValues(alpha: 0.45),
          data: item,
        ),
    ];
  }

  List<GlobeArc> get _globeArcs {
    final reduceMotion = MediaQuery.disableAnimationsOf(context);
    final arcs = <GlobeArc>[];
    for (final link in widget.connectionArcs) {
      final start = _markerById(link.startId);
      final end = _markerById(link.endId);
      if (start == null || end == null) continue;
      arcs.add(
        GlobeArc(
          start: GlobeCoordinate(
            latitude: start.latitude,
            longitude: start.longitude,
          ),
          end: GlobeCoordinate(
            latitude: end.latitude,
            longitude: end.longitude,
          ),
          color: HelmColors.champagne.withValues(alpha: 0.75),
          altitude: 0.1,
          strokeWidth: 1.4,
          dashLength: 0.28,
          glowRadius: 2.0,
          duration: const Duration(milliseconds: 3600),
          repeat: !reduceMotion,
          showBaseLine: true,
          baseLineOpacity: 0.4,
        ),
      );
    }
    return arcs;
  }

  List<GlobeLayer> get _labelLayers {
    final focused = widget.focusedId;
    final highlighted = widget.highlightedIds;
    final labeled = <HelmGlobeMarkerData>[];
    // Prefer highlighted overnight markers; fall back to focused only.
    for (final item in widget.markers) {
      if (highlighted.contains(item.id) || item.id == focused) {
        labeled.add(item);
      }
    }
    if (labeled.isEmpty) return const [];

    final nearby = labeled.length > 1 &&
        _maxPairSeparation(labeled) <= HelmGlobeCanvas.nearbySeparationDegrees;

    final labels = <GlobeLabel>[
      for (var i = 0; i < labeled.length; i++)
        GlobeLabel(
          coordinate: GlobeCoordinate(
            latitude: labeled[i].latitude,
            longitude: labeled[i].longitude,
          ),
          text: labeled[i].label,
          offset: labelOffsetForIndex(i, emphasized: nearby),
          backgroundColor: const Color(0xE6142831),
          borderColor: HelmColors.champagne.withValues(alpha: 0.45),
          style: const TextStyle(
            color: HelmColors.darkText,
            fontSize: 11,
            fontWeight: FontWeight.w600,
            letterSpacing: 0.2,
          ),
          showConnectorLine: true,
        ),
    ];
    return [GlobeLabelLayer(labels: labels)];
  }

  @override
  Widget build(BuildContext context) {
    final reduceMotion = MediaQuery.disableAnimationsOf(context);
    final framed = Container(
      key: widget.canvasKey,
      height: widget.expand ? null : widget.height,
      decoration: BoxDecoration(
        color: HelmColors.globeOcean,
        borderRadius: BorderRadius.circular(HelmRadius.lg),
        border: Border.all(color: HelmColors.globeFrameBorder),
      ),
      clipBehavior: Clip.antiAlias,
      child: Globe(
        controller: _controller,
        markers: _globeMarkers,
        arcs: _globeArcs,
        layers: _labelLayers,
        theme: HelmGlobeCanvas.helmTheme,
        projection: GlobeProjection.perspective,
        autoRotate: (widget.loadingSpin || widget.autoRotateWhenIdle) &&
            !reduceMotion &&
            !_autoRotatePaused,
        autoRotateSpeed: _currentSpinSpeed,
        enableZoom: false,
        interactive: widget.interactive && !widget.loadingSpin,
        introAnimation: reduceMotion
            ? GlobeIntroAnimations.none
            : GlobeIntroAnimations.gentle,
        semanticLabel: widget.semanticLabel,
        onReady: _applyInitialFocusIfNeeded,
        onMarkerTap: (marker) {
          final data = marker.data;
          if (data is HelmGlobeMarkerData) {
            widget.onMarkerTap?.call(data);
          }
        },
      ),
    );

    return Semantics(
      label: widget.semanticLabel,
      child: widget.expand ? SizedBox.expand(child: framed) : framed,
    );
  }
}
