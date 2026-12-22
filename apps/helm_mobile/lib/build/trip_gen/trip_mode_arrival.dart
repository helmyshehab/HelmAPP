import 'dart:typed_data';

import 'package:flutter/material.dart';

import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'trip_mode_theme.dart';

/// Presentation-only cinematic arrival and captured-memory experience.
class TripModeArrivalExperience extends StatefulWidget {
  const TripModeArrivalExperience({
    super.key,
    required this.stopName,
    required this.destinationName,
    required this.dateLabel,
    required this.onCapture,
    required this.onMaybeLater,
    required this.onContinue,
    this.imageUrl,
    this.onCaptureFailed,
  });

  static const heading = 'You were here.';
  static const arabicLine = 'هُنا عِشنا الحُلم';
  static const subtitle = 'Some moments deserve to stay.';
  static const captureLabel = 'Capture a moment';
  static const maybeLaterLabel = 'Maybe later';
  static const capturedHeading = 'A little piece of forever.';
  static const continueLabel = 'Continue the dream';

  final String stopName;
  final String destinationName;
  final String dateLabel;
  final String? imageUrl;
  final Future<Uint8List?> Function() onCapture;
  final VoidCallback onMaybeLater;
  final VoidCallback onContinue;
  final VoidCallback? onCaptureFailed;

  @override
  State<TripModeArrivalExperience> createState() =>
      _TripModeArrivalExperienceState();
}

class _TripModeArrivalExperienceState extends State<TripModeArrivalExperience> {
  bool _imageFailed = false;
  bool _capturing = false;
  Uint8List? _photo;

  @override
  void didUpdateWidget(covariant TripModeArrivalExperience oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.imageUrl != widget.imageUrl) _imageFailed = false;
  }

  Future<void> _capture() async {
    if (_capturing) return;
    setState(() => _capturing = true);
    try {
      final photo = await widget.onCapture();
      if (!mounted) return;
      if (photo == null || photo.isEmpty) {
        widget.onMaybeLater();
        return;
      }
      setState(() {
        _photo = photo;
        _capturing = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _capturing = false);
      widget.onCaptureFailed?.call();
    }
  }

  @override
  Widget build(BuildContext context) {
    final photo = _photo;
    return Scaffold(
      backgroundColor: TripModeTheme.midnight,
      body: photo == null ? _arrivalBody() : _capturedBody(photo),
    );
  }

  Widget _arrivalBody() {
    final photo = widget.imageUrl?.trim();
    final hasPhoto = !_imageFailed && photo != null && photo.isNotEmpty;

    return Stack(
      fit: StackFit.expand,
      children: [
        if (hasPhoto)
          Image.network(
            photo,
            fit: BoxFit.cover,
            alignment: Alignment.center,
            excludeFromSemantics: true,
            errorBuilder: (_, __, ___) {
              WidgetsBinding.instance.addPostFrameCallback((_) {
                if (mounted && !_imageFailed) {
                  setState(() => _imageFailed = true);
                }
              });
              return const ColoredBox(color: TripModeTheme.midnight);
            },
          )
        else
          const _MidnightFallback(),
        const DecoratedBox(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [
                Color(0x990B151C),
                Color(0x660B151C),
                Color(0xE60B151C),
                TripModeTheme.midnight,
              ],
              stops: [0, 0.28, 0.62, 1],
            ),
          ),
        ),
        SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(
              HelmSpacing.screen,
              HelmSpacing.xl,
              HelmSpacing.screen,
              HelmSpacing.lg,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  widget.destinationName,
                  style: const TextStyle(
                    color: TripModeTheme.champagne,
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.meta,
                    letterSpacing: 1.6,
                    height: 1.3,
                  ),
                ),
                const SizedBox(height: HelmSpacing.sm),
                Text(
                  widget.stopName,
                  style: const TextStyle(
                    color: TripModeTheme.ivory,
                    fontFamily: HelmFonts.fraunces,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: 28,
                    height: 1.12,
                  ),
                ),
                const Spacer(),
                const Text(
                  TripModeArrivalExperience.heading,
                  style: TextStyle(
                    color: TripModeTheme.ivory,
                    fontFamily: HelmFonts.fraunces,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.page,
                    height: 1.12,
                  ),
                ),
                const SizedBox(height: HelmSpacing.md),
                const Directionality(
                  textDirection: TextDirection.rtl,
                  child: Text(
                    TripModeArrivalExperience.arabicLine,
                    textAlign: TextAlign.right,
                    style: TextStyle(
                      color: TripModeTheme.champagne,
                      fontFamily: HelmFonts.editorialArabic,
                      fontSize: HelmTypeSize.arabicQuote,
                      height: HelmArabicType.quoteLineHeight,
                    ),
                  ),
                ),
                const SizedBox(height: HelmSpacing.sm),
                const Text(
                  TripModeArrivalExperience.subtitle,
                  style: TextStyle(
                    color: TripModeTheme.sage,
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.body,
                    height: 1.4,
                  ),
                ),
                const SizedBox(height: HelmSpacing.xl),
                FilledButton(
                  onPressed: _capturing ? null : _capture,
                  child: Text(_capturing
                      ? 'Opening camera…'
                      : TripModeArrivalExperience.captureLabel),
                ),
                const SizedBox(height: HelmSpacing.sm),
                OutlinedButton(
                  onPressed: _capturing ? null : widget.onMaybeLater,
                  child: const Text(TripModeArrivalExperience.maybeLaterLabel),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _capturedBody(Uint8List photo) {
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(
          HelmSpacing.screen,
          HelmSpacing.xl,
          HelmSpacing.screen,
          HelmSpacing.lg,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              TripModeArrivalExperience.capturedHeading,
              style: TextStyle(
                color: TripModeTheme.ivory,
                fontFamily: HelmFonts.fraunces,
                fontFamilyFallback: HelmFonts.arabicFallback,
                fontSize: HelmTypeSize.page,
                height: 1.12,
              ),
            ),
            const SizedBox(height: HelmSpacing.xl),
            Expanded(
              child: Center(
                child: _PolaroidFrame(
                  photo: photo,
                  stopName: widget.stopName,
                  destinationName: widget.destinationName,
                  dateLabel: widget.dateLabel,
                ),
              ),
            ),
            const SizedBox(height: HelmSpacing.lg),
            FilledButton(
              onPressed: widget.onContinue,
              child: const Text(TripModeArrivalExperience.continueLabel),
            ),
          ],
        ),
      ),
    );
  }
}

class _MidnightFallback extends StatelessWidget {
  const _MidnightFallback();

  @override
  Widget build(BuildContext context) {
    return const DecoratedBox(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [
            Color(0xFF142831),
            TripModeTheme.midnight,
            Color(0xFF101C24),
          ],
        ),
      ),
      child: Align(
        alignment: Alignment(0, -0.35),
        child: SizedBox(
          width: 72,
          child: Divider(color: TripModeTheme.champagne, thickness: 1),
        ),
      ),
    );
  }
}

class _PolaroidFrame extends StatelessWidget {
  const _PolaroidFrame({
    required this.photo,
    required this.stopName,
    required this.destinationName,
    required this.dateLabel,
  });

  final Uint8List photo;
  final String stopName;
  final String destinationName;
  final String dateLabel;

  @override
  Widget build(BuildContext context) {
    return ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 320),
      child: Transform.rotate(
        angle: -0.03,
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: TripModeTheme.ivory,
            boxShadow: [
              BoxShadow(
                color: TripModeTheme.midnight.withValues(alpha: 0.45),
                blurRadius: 28,
                offset: const Offset(0, 16),
              ),
            ],
          ),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(14, 14, 14, 22),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                AspectRatio(
                  aspectRatio: 1,
                  child: Image.memory(
                    photo,
                    fit: BoxFit.cover,
                    semanticLabel: 'Arrival photo at $stopName',
                    errorBuilder: (_, __, ___) => const ColoredBox(
                      color: TripModeTheme.deepTeal,
                    ),
                  ),
                ),
                const SizedBox(height: HelmSpacing.md),
                Text(
                  stopName,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    color: TripModeTheme.midnight,
                    fontFamily: HelmFonts.fraunces,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.card,
                    height: 1.2,
                  ),
                ),
                const SizedBox(height: HelmSpacing.xs),
                Text(
                  '$destinationName  ·  $dateLabel',
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    color: Color(0xFF3E4C52),
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.bodySmall,
                    height: 1.35,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
