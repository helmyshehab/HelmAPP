import 'package:flutter/material.dart';

import '../../theme/helm_colors.dart';
import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import '../../theme/helm_wordmark.dart';

/// Presentation tokens for Trip Mode. Applied locally to [BreathtakingScreen].
abstract final class TripModeTheme {
  static const Color midnight = Color(0xFF0B151C);
  static const Color deepTeal = Color(0xFF142831);
  static const Color champagne = Color(0xFFBCA47E);
  static const Color ivory = Color(0xFFF3EFE6);
  static const Color sage = Color(0xFFA6C0BC);

  static const Color border = Color(0x33F3EFE6);
  static const Color disabled = Color(0x61A6C0BC);
  static const Size minTapTarget = Size(48, 48);

  static const ColorScheme scheme = ColorScheme(
    brightness: Brightness.dark,
    primary: champagne,
    onPrimary: midnight,
    primaryContainer: HelmColors.darkSelected,
    onPrimaryContainer: ivory,
    secondary: sage,
    onSecondary: midnight,
    secondaryContainer: deepTeal,
    onSecondaryContainer: ivory,
    tertiary: champagne,
    onTertiary: midnight,
    tertiaryContainer: deepTeal,
    onTertiaryContainer: ivory,
    error: Color(0xFFF2B8B5),
    onError: Color(0xFF601410),
    errorContainer: Color(0xFF8C1D18),
    onErrorContainer: Color(0xFFF9DEDC),
    surface: midnight,
    onSurface: ivory,
    onSurfaceVariant: sage,
    surfaceContainerLowest: midnight,
    surfaceContainerLow: deepTeal,
    surfaceContainer: deepTeal,
    surfaceContainerHigh: deepTeal,
    surfaceContainerHighest: deepTeal,
    outline: champagne,
    outlineVariant: border,
    inverseSurface: ivory,
    onInverseSurface: midnight,
    inversePrimary: champagne,
    surfaceTint: Color(0x00000000),
  );

  static ThemeData data() {
    final radiusMd = BorderRadius.circular(HelmRadius.md);
    final radiusLg = BorderRadius.circular(HelmRadius.lg);
    final controlShape = RoundedRectangleBorder(borderRadius: radiusMd);
    final textTheme = HelmTypography.apply(
      ThemeData(useMaterial3: true, colorScheme: scheme).textTheme,
    ).apply(
      bodyColor: ivory,
      displayColor: ivory,
    );

    return ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      colorScheme: scheme,
      fontFamily: HelmFonts.outfit,
      fontFamilyFallback: HelmFonts.arabicFallback,
      scaffoldBackgroundColor: midnight,
      canvasColor: midnight,
      dividerColor: border,
      textTheme: textTheme,
      primaryTextTheme: textTheme,
      iconTheme: const IconThemeData(color: ivory, size: 24),
      appBarTheme: AppBarTheme(
        backgroundColor: midnight,
        foregroundColor: ivory,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 0,
        shadowColor: Colors.transparent,
        centerTitle: true,
        toolbarHeight: HelmWordmark.materialToolbarHeight,
        iconTheme: const IconThemeData(color: ivory, size: 24),
        actionsIconTheme: const IconThemeData(color: ivory, size: 24),
        titleTextStyle: textTheme.titleLarge?.copyWith(color: ivory),
        shape: const Border(bottom: BorderSide(color: border)),
      ),
      cardTheme: CardThemeData(
        color: deepTeal,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        margin: const EdgeInsets.symmetric(vertical: 8),
        shape: RoundedRectangleBorder(
          borderRadius: radiusLg,
          side: const BorderSide(color: border),
        ),
        clipBehavior: Clip.antiAlias,
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: _buttonStyle(
          shape: controlShape,
          foreground: midnight,
          background: champagne,
          overlay: midnight,
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: _buttonStyle(
          shape: controlShape,
          foreground: ivory,
          background: Colors.transparent,
          overlay: ivory,
          side: const BorderSide(color: champagne),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: _buttonStyle(
          shape: controlShape,
          foreground: champagne,
          background: Colors.transparent,
          overlay: champagne,
        ),
      ),
      chipTheme: ChipThemeData(
        backgroundColor: deepTeal,
        selectedColor: champagne,
        disabledColor: disabled.withValues(alpha: 0.16),
        selectedShadowColor: Colors.transparent,
        secondarySelectedColor: champagne,
        labelStyle: textTheme.labelLarge?.copyWith(color: ivory),
        secondaryLabelStyle: textTheme.labelLarge?.copyWith(color: midnight),
        padding: const EdgeInsets.symmetric(
          horizontal: HelmSpacing.md,
          vertical: HelmSpacing.sm,
        ),
        labelPadding: const EdgeInsets.symmetric(horizontal: HelmSpacing.sm),
        shape: RoundedRectangleBorder(
          borderRadius: radiusMd,
          side: const BorderSide(color: border),
        ),
        side: const BorderSide(color: border),
        elevation: 0,
        pressElevation: 0,
        showCheckmark: true,
        checkmarkColor: midnight,
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: deepTeal,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        indicatorColor: champagne,
        indicatorShape: const StadiumBorder(),
        labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
        labelTextStyle: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return textTheme.labelSmall?.copyWith(
            color: selected ? ivory : sage,
            fontWeight: selected ? FontWeight.w500 : FontWeight.w400,
          );
        }),
        iconTheme: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return IconThemeData(
            size: 24,
            color: selected ? midnight : sage,
          );
        }),
      ),
      listTileTheme: ListTileThemeData(
        iconColor: ivory,
        textColor: ivory,
        subtitleTextStyle: textTheme.bodyMedium?.copyWith(color: sage),
        minVerticalPadding: HelmSpacing.md,
      ),
      expansionTileTheme: const ExpansionTileThemeData(
        iconColor: champagne,
        collapsedIconColor: sage,
        textColor: ivory,
        collapsedTextColor: ivory,
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: deepTeal,
        labelStyle: textTheme.bodyMedium?.copyWith(color: sage),
        hintStyle: textTheme.bodyLarge?.copyWith(color: sage),
        enabledBorder: OutlineInputBorder(
          borderRadius: radiusMd,
          borderSide: const BorderSide(color: border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: radiusMd,
          borderSide: const BorderSide(color: champagne, width: 2),
        ),
      ),
      progressIndicatorTheme: const ProgressIndicatorThemeData(color: champagne),
      dividerTheme: const DividerThemeData(color: border),
    );
  }

  static ButtonStyle _buttonStyle({
    required OutlinedBorder shape,
    required Color foreground,
    required Color background,
    required Color overlay,
    BorderSide? side,
  }) {
    return ButtonStyle(
      minimumSize: const WidgetStatePropertyAll(minTapTarget),
      tapTargetSize: MaterialTapTargetSize.padded,
      padding: const WidgetStatePropertyAll(
        EdgeInsets.symmetric(
          horizontal: HelmSpacing.lg,
          vertical: HelmSpacing.md,
        ),
      ),
      shape: WidgetStatePropertyAll(shape),
      side: side == null
          ? null
          : WidgetStateProperty.resolveWith((states) {
              if (states.contains(WidgetState.disabled)) {
                return const BorderSide(color: border);
              }
              if (states.contains(WidgetState.focused)) {
                return const BorderSide(color: champagne, width: 2);
              }
              return side;
            }),
      foregroundColor: WidgetStateProperty.resolveWith((states) {
        if (states.contains(WidgetState.disabled)) return disabled;
        return foreground;
      }),
      backgroundColor: WidgetStateProperty.resolveWith((states) {
        if (states.contains(WidgetState.disabled)) {
          return background == Colors.transparent
              ? Colors.transparent
              : ivory.withValues(alpha: 0.12);
        }
        return background;
      }),
      overlayColor: WidgetStateProperty.resolveWith((states) {
        if (states.contains(WidgetState.pressed)) {
          return overlay.withValues(alpha: 0.16);
        }
        if (states.contains(WidgetState.hovered) ||
            states.contains(WidgetState.focused)) {
          return overlay.withValues(alpha: 0.08);
        }
        return null;
      }),
      elevation: const WidgetStatePropertyAll(0),
      shadowColor: const WidgetStatePropertyAll(Colors.transparent),
      surfaceTintColor: const WidgetStatePropertyAll(Colors.transparent),
      textStyle: const WidgetStatePropertyAll(
        TextStyle(
          fontFamily: HelmFonts.outfit,
          fontFamilyFallback: HelmFonts.arabicFallback,
          fontSize: HelmTypeSize.action,
        ),
      ),
    );
  }
}
