import 'package:flutter/material.dart';

/// Family names declared in `pubspec.yaml`.
///
/// Fraunces is the foundry's static 9pt optical-size cut (version 1.003).
/// The name table says `Fraunces 9pt`; Flutter selects the files through
/// [fraunces]. Outfit is the English UI face.
///
/// Arabic roles:
/// - [plexArabic] / [arabic] — default functional Arabic (UI, mixed runs,
///   temporary [HelmWordmark] Arabic run).
/// - [gulzar] / [editorialArabic] — poetic / editorial Arabic only when a
///   call site opts in explicitly (e.g. WHO companionship quote).
abstract final class HelmFonts {
  static const String fraunces = 'Fraunces';
  static const String outfit = 'Outfit';

  /// Default functional Arabic face (IBM Plex Sans Arabic).
  static const String plexArabic = 'IBM Plex Sans Arabic';

  /// Alias for the default functional Arabic face.
  static const String arabic = plexArabic;

  /// Editorial / poetic Arabic face (Gulzar Regular). Opt-in only.
  static const String gulzar = 'Gulzar';

  /// Alias for the editorial Arabic face.
  static const String editorialArabic = gulzar;

  /// Fallback for mixed English/Arabic runs whose primary family is Fraunces
  /// or Outfit. Resolves Arabic glyphs with Plex — not Gulzar.
  static const List<String> arabicFallback = <String>[arabic];
}

/// Approved HELM type scale (logical pixels).
abstract final class HelmTypeSize {
  /// Fraunces page title.
  static const double page = 32;

  /// Fraunces section heading.
  static const double section = 24;

  /// Fraunces card title.
  static const double card = 20;

  /// Outfit body (comfortable).
  static const double body = 16;

  /// Outfit body (compact) and action labels.
  static const double bodySmall = 14;
  static const double action = 14;

  /// Outfit metadata.
  static const double meta = 12;

  /// Editorial Arabic quote on the WHO questionnaire step.
  static const double arabicQuote = 22;
}

/// Comfortable line heights for Arabic (especially with تشكيل).
abstract final class HelmArabicType {
  /// Functional Arabic body / subtitle runs.
  static const double bodyLineHeight = 1.5;

  /// Editorial / poetic quote (WHO companionship line).
  static const double quoteLineHeight = 1.7;
}

/// Maps Material 3 roles onto the HELM families and Phase 1A sizes.
///
/// Primary families stay English (Fraunces / Outfit). Arabic glyphs in mixed
/// strings resolve through [HelmFonts.arabicFallback] (Plex). Gulzar is never
/// applied via theme fallback — use [editorialArabic] at approved call sites.
abstract final class HelmTypography {
  static TextTheme apply(TextTheme base) {
    return base.copyWith(
      displayLarge: _fraunces(base.displayLarge, HelmTypeSize.page),
      displayMedium: _fraunces(base.displayMedium, HelmTypeSize.page),
      displaySmall: _fraunces(base.displaySmall, HelmTypeSize.page),
      headlineLarge: _fraunces(base.headlineLarge, HelmTypeSize.page),
      headlineMedium: _fraunces(base.headlineMedium, HelmTypeSize.section),
      headlineSmall: _fraunces(base.headlineSmall, HelmTypeSize.section),
      titleLarge: _fraunces(base.titleLarge, HelmTypeSize.card),
      titleMedium: _outfit(base.titleMedium, HelmTypeSize.body),
      titleSmall: _outfit(base.titleSmall, HelmTypeSize.bodySmall),
      bodyLarge: _outfit(base.bodyLarge, HelmTypeSize.body),
      bodyMedium: _outfit(base.bodyMedium, HelmTypeSize.bodySmall),
      bodySmall: _outfit(base.bodySmall, HelmTypeSize.meta),
      labelLarge: _outfit(base.labelLarge, HelmTypeSize.action),
      labelMedium: _outfit(base.labelMedium, HelmTypeSize.meta),
      labelSmall: _outfit(base.labelSmall, HelmTypeSize.meta),
    );
  }

  /// Functional Arabic run (IBM Plex Sans Arabic).
  static TextStyle arabic({
    required double fontSize,
    Color? color,
    FontWeight fontWeight = FontWeight.w400,
    double height = HelmArabicType.bodyLineHeight,
  }) {
    return TextStyle(
      color: color,
      fontFamily: HelmFonts.arabic,
      fontSize: fontSize,
      fontWeight: fontWeight,
      height: height,
    );
  }

  /// Editorial / poetic Arabic run (Gulzar). Explicit opt-in only.
  static TextStyle editorialArabic({
    required double fontSize,
    Color? color,
    FontWeight fontWeight = FontWeight.w400,
    double height = HelmArabicType.quoteLineHeight,
  }) {
    return TextStyle(
      color: color,
      fontFamily: HelmFonts.editorialArabic,
      fontSize: fontSize,
      fontWeight: fontWeight,
      height: height,
    );
  }

  static TextStyle? _fraunces(TextStyle? style, double size) => style?.copyWith(
        fontFamily: HelmFonts.fraunces,
        fontFamilyFallback: HelmFonts.arabicFallback,
        fontSize: size,
      );

  static TextStyle? _outfit(TextStyle? style, double size) => style?.copyWith(
        fontFamily: HelmFonts.outfit,
        fontFamilyFallback: HelmFonts.arabicFallback,
        fontSize: size,
      );
}
