import 'package:flutter/material.dart';

import '../../theme/helm_wordmark.dart';
import 'trip_mode_theme.dart';

/// Presentation-only Trip Mode app bar. Identity is the existing HELM wordmark.
class TripModeHeader extends StatelessWidget implements PreferredSizeWidget {
  const TripModeHeader({
    super.key,
    this.onAskHelm,
    this.onBack,
  });

  final VoidCallback? onAskHelm;
  final VoidCallback? onBack;

  @override
  Size get preferredSize =>
      const Size.fromHeight(HelmWordmark.materialToolbarHeight);

  @override
  Widget build(BuildContext context) {
    final canPop = ModalRoute.of(context)?.canPop ?? false;
    return AppBar(
      automaticallyImplyLeading: onBack == null && canPop,
      leading: onBack == null
          ? null
          : IconButton(
              tooltip: MaterialLocalizations.of(context).backButtonTooltip,
              onPressed: onBack,
              icon: const Icon(Icons.arrow_back),
            ),
      centerTitle: true,
      title: const HelmWordmark(),
      actions: [
        if (onAskHelm != null)
          IconButton(
            tooltip: 'Ask HELM',
            onPressed: onAskHelm,
            icon: const Icon(
              Icons.support_agent_outlined,
              color: TripModeTheme.champagne,
            ),
          ),
      ],
      backgroundColor: TripModeTheme.midnight,
      foregroundColor: TripModeTheme.ivory,
    );
  }
}
