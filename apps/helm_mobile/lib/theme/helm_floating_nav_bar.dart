import 'package:flutter/material.dart';

import 'helm_tokens.dart';

/// Floating traveler shell navigation bar metrics (Phase 2A).
abstract final class HelmFloatingNav {
  /// Base bar height before large-text growth.
  static const double height = 72;

  /// Centered max width on wide viewports.
  static const double maxWidth = 560;

  /// Horizontal inset from the screen edge.
  static const double sideMargin = HelmSpacing.lg;

  /// Extra gap above the home-indicator / safe-area inset.
  static const double bottomMargin = 10;

  /// Small gap between content and the floating surface inside reserved space.
  static const double topGap = HelmSpacing.sm;

  static const Duration animationDuration = Duration(milliseconds: 200);

  /// Grows from [height] with the ambient text scaler; never shrinks below it.
  static double heightFor(TextScaler scaler) {
    final scaled = scaler.scale(height);
    if (!scaled.isFinite || scaled < height) return height;
    return scaled;
  }
}

/// Reserves bottom scaffold space and paints a floating solid [NavigationBar].
///
/// The bar stays in [Scaffold.bottomNavigationBar] (no [Scaffold.extendBody])
/// so scrollables keep their last item clear of the chrome.
class HelmFloatingNavBar extends StatelessWidget {
  const HelmFloatingNavBar({super.key, required this.child});

  static const Key surfaceKey = Key('helm-floating-nav-surface');

  /// The themed [NavigationBar] (index, destinations, callbacks unchanged).
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final bottomInset = MediaQuery.paddingOf(context).bottom;
    final scaler = MediaQuery.textScalerOf(context);
    final barHeight = HelmFloatingNav.heightFor(scaler);

    // heightFactor keeps this slot shrink-wrapped. A plain Align expands to the
    // Scaffold's bounded bottom maxHeight and starves the body (Phase 2A bug).
    return Padding(
      padding: EdgeInsets.fromLTRB(
        HelmFloatingNav.sideMargin,
        HelmFloatingNav.topGap,
        HelmFloatingNav.sideMargin,
        bottomInset + HelmFloatingNav.bottomMargin,
      ),
      child: Align(
        alignment: Alignment.bottomCenter,
        heightFactor: 1,
        child: ConstrainedBox(
          constraints: const BoxConstraints(
            maxWidth: HelmFloatingNav.maxWidth,
          ),
          child: Material(
            key: surfaceKey,
            color: scheme.surfaceContainerLow,
            elevation: 1,
            shadowColor: scheme.onSurface.withValues(alpha: 0.12),
            surfaceTintColor: Colors.transparent,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(HelmRadius.navBar),
              side: BorderSide(color: scheme.outlineVariant),
            ),
            clipBehavior: Clip.antiAlias,
            child: SizedBox(
              height: barHeight,
              // The outer padding already clears the home indicator.
              // NavigationBar's own SafeArea must not consume it again.
              child: MediaQuery.removePadding(
                context: context,
                removeBottom: true,
                child: child,
              ),
            ),
          ),
        ),
      ),
    );
  }
}
