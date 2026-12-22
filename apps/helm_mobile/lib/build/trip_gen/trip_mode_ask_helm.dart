import 'package:flutter/material.dart';

import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'trip_mode_theme.dart';

/// One published place from the existing Trip Mode chat response.
class TripModeAskPlace {
  const TripModeAskPlace({required this.name, required this.area});

  final String name;
  final String area;
}

/// Local conversation turn. Request handling stays on [BreathtakingScreen].
class TripModeAskTurn {
  const TripModeAskTurn({
    required this.question,
    required this.date,
    required this.places,
    required this.source,
    this.note,
    this.error,
  });

  final String question;
  final String date;
  final List<TripModeAskPlace> places;
  final String source;
  final String? note;
  final String? error;

  bool get ollama => source == 'ollama';
  bool get failed => error != null;
}

/// Presentation-only Ask HELM pane. Callbacks and request logic stay on the screen.
class TripModeAskHelm extends StatefulWidget {
  const TripModeAskHelm({
    super.key,
    required this.cityLabel,
    required this.turns,
    required this.asking,
    required this.controller,
    required this.onAsk,
  });

  static const headingPrefix = 'Ask HELM in ';
  static const composerLabel = 'Ask about this city';
  static const sendLabel = 'Send';
  static const helmLabel = 'HELM';
  static const emptyLabel = 'Ask about this city, or choose a suggestion.';
  static const prompts = [
    'Coffee nearby',
    'Dinner nearby',
    'Nightlife tonight',
    'Local markets',
  ];

  final String cityLabel;
  final List<TripModeAskTurn> turns;
  final bool asking;
  final TextEditingController controller;
  final void Function([String? prompt]) onAsk;

  @override
  State<TripModeAskHelm> createState() => _TripModeAskHelmState();
}

class _TripModeAskHelmState extends State<TripModeAskHelm> {
  final _scroll = ScrollController();

  @override
  void didUpdateWidget(covariant TripModeAskHelm oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.turns.length != oldWidget.turns.length ||
        widget.asking != oldWidget.asking) {
      _scrollToLatest();
    }
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  void _scrollToLatest() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scroll.hasClients) return;
      _scroll.animateTo(
        _scroll.position.maxScrollExtent,
        duration: const Duration(milliseconds: 220),
        curve: Curves.easeOut,
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Expanded(
          child: ListView(
            controller: _scroll,
            padding: const EdgeInsets.fromLTRB(
              HelmSpacing.screen,
              HelmSpacing.lg,
              HelmSpacing.screen,
              HelmSpacing.lg,
            ),
            children: [
              Text(
                '${TripModeAskHelm.headingPrefix}${widget.cityLabel}',
                style: const TextStyle(
                  color: TripModeTheme.ivory,
                  fontFamily: HelmFonts.fraunces,
                  fontFamilyFallback: HelmFonts.arabicFallback,
                  fontSize: HelmTypeSize.section,
                  height: 1.15,
                ),
              ),
              const SizedBox(height: HelmSpacing.md),
              Wrap(
                spacing: HelmSpacing.sm,
                runSpacing: HelmSpacing.sm,
                children: [
                  for (final prompt in TripModeAskHelm.prompts)
                    ActionChip(
                      label: Text(prompt),
                      onPressed:
                          widget.asking ? null : () => widget.onAsk(prompt),
                    ),
                ],
              ),
              if (widget.turns.isEmpty && !widget.asking) ...[
                const SizedBox(height: HelmSpacing.lg),
                const Text(
                  TripModeAskHelm.emptyLabel,
                  style: TextStyle(
                    color: TripModeTheme.sage,
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.bodySmall,
                    height: 1.4,
                  ),
                ),
              ],
              for (final turn in widget.turns) ...[
                const SizedBox(height: HelmSpacing.lg),
                _UserTurn(question: turn.question),
                const SizedBox(height: HelmSpacing.sm),
                _HelmTurn(turn: turn),
              ],
              if (widget.asking) ...[
                const SizedBox(height: HelmSpacing.lg),
                const LinearProgressIndicator(),
              ],
            ],
          ),
        ),
        const Divider(height: 1, color: TripModeTheme.border),
        Padding(
          padding: const EdgeInsets.fromLTRB(
            HelmSpacing.screen,
            HelmSpacing.md,
            HelmSpacing.screen,
            HelmSpacing.md,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              TextField(
                controller: widget.controller,
                maxLength: 500,
                minLines: 1,
                maxLines: 4,
                textInputAction: TextInputAction.send,
                enabled: !widget.asking,
                style: const TextStyle(
                  color: TripModeTheme.ivory,
                  fontFamily: HelmFonts.outfit,
                  fontFamilyFallback: HelmFonts.arabicFallback,
                  fontSize: HelmTypeSize.body,
                ),
                decoration: const InputDecoration(
                  labelText: TripModeAskHelm.composerLabel,
                ),
                onSubmitted: (_) => widget.onAsk(),
              ),
              const SizedBox(height: HelmSpacing.sm),
              FilledButton(
                onPressed: widget.asking ? null : () => widget.onAsk(),
                child: const Text(TripModeAskHelm.sendLabel),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _UserTurn extends StatelessWidget {
  const _UserTurn({required this.question});

  final String question;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerRight,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 320),
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: TripModeTheme.deepTeal,
            borderRadius: BorderRadius.circular(HelmRadius.md),
            border: Border.all(color: TripModeTheme.border),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: HelmSpacing.md,
              vertical: HelmSpacing.sm,
            ),
            child: Text(
              question,
              style: const TextStyle(
                color: TripModeTheme.ivory,
                fontFamily: HelmFonts.outfit,
                fontFamilyFallback: HelmFonts.arabicFallback,
                fontSize: HelmTypeSize.body,
                height: 1.35,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _HelmTurn extends StatelessWidget {
  const _HelmTurn({required this.turn});

  final TripModeAskTurn turn;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerLeft,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 340),
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: TripModeTheme.midnight,
            borderRadius: BorderRadius.circular(HelmRadius.md),
            border: Border.all(
                color: TripModeTheme.champagne.withValues(alpha: 0.45)),
          ),
          child: Padding(
            padding: const EdgeInsets.all(HelmSpacing.md),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  TripModeAskHelm.helmLabel,
                  style: TextStyle(
                    color: TripModeTheme.champagne,
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.meta,
                    letterSpacing: 1.2,
                    height: 1.3,
                  ),
                ),
                const SizedBox(height: HelmSpacing.sm),
                if (turn.failed)
                  Text(
                    turn.error!,
                    style: const TextStyle(
                      color: TripModeTheme.ivory,
                      fontFamily: HelmFonts.outfit,
                      fontFamilyFallback: HelmFonts.arabicFallback,
                      fontSize: HelmTypeSize.body,
                      height: 1.35,
                    ),
                  )
                else ...[
                  for (var i = 0; i < turn.places.length; i++) ...[
                    if (i > 0)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: HelmSpacing.sm),
                        child: Divider(height: 1, color: TripModeTheme.border),
                      ),
                    Text(
                      turn.places[i].name,
                      style: const TextStyle(
                        color: TripModeTheme.ivory,
                        fontFamily: HelmFonts.outfit,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.body,
                        height: 1.35,
                      ),
                    ),
                    if (turn.places[i].area.isNotEmpty)
                      Text(
                        turn.places[i].area,
                        style: const TextStyle(
                          color: TripModeTheme.sage,
                          fontFamily: HelmFonts.outfit,
                          fontFamilyFallback: HelmFonts.arabicFallback,
                          fontSize: HelmTypeSize.bodySmall,
                          height: 1.35,
                        ),
                      ),
                  ],
                  if (turn.note != null && turn.note!.isNotEmpty) ...[
                    if (turn.places.isNotEmpty)
                      const SizedBox(height: HelmSpacing.sm),
                    Text(
                      turn.note!,
                      style: const TextStyle(
                        color: TripModeTheme.sage,
                        fontFamily: HelmFonts.outfit,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.bodySmall,
                        height: 1.4,
                      ),
                    ),
                  ],
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
