import 'dart:math' as math;

import 'package:flutter/material.dart';

/// Approved compact globe-loader silhouette colors (fixed in both app themes).
///
/// Only the surrounding stage chrome adapts to light/dark; the 76 dp globe
/// itself always uses forest ocean, solid mint continents, and sage outline.
abstract final class HelmGlobeLoaderColors {
  static const Color ocean = Color(0xFF173D35); // HelmColors.lightPrimary
  static const Color continents = Color(0xFFD9F3EB);
  static const Color outline = Color(0xFF789D8C); // HelmColors.sage
}

/// 76 dp silhouette globe — solid mint continents on forest ocean.
class HelmGlobeLoaderPainter extends CustomPainter {
  HelmGlobeLoaderPainter({
    required this.rotationTurns,
    this.reduceMotion = false,
  });

  /// Full turns around the polar axis (0–1 loops).
  final double rotationTurns;
  final bool reduceMotion;

  static const double diameter = 76;

  @override
  void paint(Canvas canvas, Size size) {
    final side = math.min(size.width, size.height);
    final radius = side / 2;
    final center = Offset(size.width / 2, size.height / 2);
    final rotLon = (reduceMotion ? 0.18 : rotationTurns) * 2 * math.pi;

    canvas.save();
    canvas.translate(center.dx, center.dy);

    final disk = Path()
      ..addOval(Rect.fromCircle(center: Offset.zero, radius: radius));
    canvas.drawPath(
      disk,
      Paint()..color = HelmGlobeLoaderColors.ocean,
    );

    canvas.save();
    canvas.clipPath(disk);

    final landPaint = Paint()
      ..color = HelmGlobeLoaderColors.continents
      ..style = PaintingStyle.fill
      ..isAntiAlias = true;

    for (final continent in _continents) {
      final path = _projectContinent(continent, radius, rotLon);
      if (path != null) canvas.drawPath(path, landPaint);
    }
    canvas.restore();

    canvas.drawPath(
      disk,
      Paint()
        ..color = HelmGlobeLoaderColors.outline
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.25
        ..isAntiAlias = true,
    );
    canvas.restore();
  }

  Path? _projectContinent(
    List<Offset> lonLatDegrees,
    double radius,
    double rotLon,
  ) {
    final points = <Offset>[];
    for (final raw in lonLatDegrees) {
      final lon = raw.dx * math.pi / 180;
      final lat = raw.dy * math.pi / 180;
      final x = math.cos(lat) * math.sin(lon - rotLon);
      final y = math.sin(lat);
      final z = math.cos(lat) * math.cos(lon - rotLon);
      if (z <= 0.02) continue;
      points.add(Offset(x * radius, -y * radius));
    }
    if (points.length < 3) return null;
    return Path()..addPolygon(points, true);
  }

  @override
  bool shouldRepaint(covariant HelmGlobeLoaderPainter oldDelegate) {
    return oldDelegate.rotationTurns != rotationTurns ||
        oldDelegate.reduceMotion != reduceMotion;
  }
}

/// Simplified but recognizable landmass rings (lon°, lat°).
///
/// Rings are ordered for a closed fill under orthographic projection.
final List<List<Offset>> _continents = [
  // North America
  const [
    Offset(-168, 66),
    Offset(-141, 70),
    Offset(-95, 73),
    Offset(-56, 60),
    Offset(-55, 47),
    Offset(-66, 44),
    Offset(-75, 35),
    Offset(-81, 25),
    Offset(-97, 18),
    Offset(-105, 22),
    Offset(-117, 32),
    Offset(-124, 48),
    Offset(-140, 60),
    Offset(-166, 62),
  ],
  // South America
  const [
    Offset(-81, 12),
    Offset(-60, 8),
    Offset(-35, -5),
    Offset(-35, -20),
    Offset(-40, -35),
    Offset(-55, -50),
    Offset(-68, -55),
    Offset(-75, -45),
    Offset(-72, -20),
    Offset(-80, -5),
  ],
  // Europe
  const [
    Offset(-10, 36),
    Offset(-9, 44),
    Offset(-5, 48),
    Offset(-1, 51),
    Offset(8, 55),
    Offset(12, 60),
    Offset(24, 70),
    Offset(40, 68),
    Offset(40, 60),
    Offset(30, 46),
    Offset(28, 41),
    Offset(20, 40),
    Offset(10, 38),
    Offset(0, 36),
  ],
  // Africa
  const [
    Offset(-17, 28),
    Offset(-5, 36),
    Offset(10, 37),
    Offset(32, 31),
    Offset(43, 12),
    Offset(51, 12),
    Offset(43, -10),
    Offset(40, -26),
    Offset(32, -35),
    Offset(18, -35),
    Offset(12, -18),
    Offset(8, 5),
    Offset(-5, 5),
    Offset(-15, 16),
  ],
  // Asia (broad mainland + India)
  const [
    Offset(40, 68),
    Offset(60, 70),
    Offset(90, 72),
    Offset(130, 70),
    Offset(160, 66),
    Offset(180, 65),
    Offset(170, 55),
    Offset(145, 45),
    Offset(140, 35),
    Offset(130, 30),
    Offset(122, 22),
    Offset(105, 8),
    Offset(98, 8),
    Offset(90, 15),
    Offset(80, 8),
    Offset(72, 8),
    Offset(68, 22),
    Offset(60, 25),
    Offset(48, 30),
    Offset(44, 40),
    Offset(40, 55),
  ],
  // Australia
  const [
    Offset(114, -22),
    Offset(128, -14),
    Offset(142, -11),
    Offset(153, -26),
    Offset(150, -38),
    Offset(138, -38),
    Offset(128, -34),
    Offset(116, -35),
    Offset(114, -28),
  ],
  // Greenland (readable polar mass)
  const [
    Offset(-55, 60),
    Offset(-45, 70),
    Offset(-30, 76),
    Offset(-20, 70),
    Offset(-40, 60),
  ],
];
