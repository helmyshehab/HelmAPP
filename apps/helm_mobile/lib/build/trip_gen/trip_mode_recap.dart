import 'dart:typed_data';

import 'package:flutter/material.dart';

import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'arrival_moments.dart';
import 'trip_mode_theme.dart';

/// Presentation-only living-journey recap. Storage and callbacks stay outside.
class TripModeRecap extends StatelessWidget {
  const TripModeRecap({
    super.key,
    required this.moments,
    required this.store,
    required this.onRemovePhoto,
    required this.onPostcard,
    this.dateLabel = tripModeRecapDateLabel,
    this.cityLabel = tripModeRecapCityLabel,
    this.coverUrl,
  });

  static const heading = 'Your living journey';
  static const privacyLabel = 'Private · saved on this device';
  static const emptyLabel =
      'Tap “I’m here” at an activity or attraction to start your recap.';
  static const postcardLabel = 'Create a Trip Postcard';

  final List<ArrivalMoment> moments;
  final ArrivalMoments store;
  final ValueChanged<ArrivalMoment> onRemovePhoto;
  final VoidCallback onPostcard;
  final String Function(String isoDate) dateLabel;
  final String Function(String city) cityLabel;
  final String? Function(String city)? coverUrl;

  @override
  Widget build(BuildContext context) {
    final visited = [...moments]..sort((a, b) => a.date.compareTo(b.date));
    final cities = [
      for (final city in ArrivalMoments.prompts.keys)
        if (visited.any((moment) => moment.city == city)) city,
    ];
    final hasPhotos = visited.any((moment) => moment.photoKey != null);

    return ListView(
      padding: const EdgeInsets.fromLTRB(
        HelmSpacing.screen,
        HelmSpacing.lg,
        HelmSpacing.screen,
        HelmSpacing.xl,
      ),
      children: [
        const Text(
          heading,
          style: TextStyle(
            color: TripModeTheme.ivory,
            fontFamily: HelmFonts.fraunces,
            fontFamilyFallback: HelmFonts.arabicFallback,
            fontSize: HelmTypeSize.section,
            height: 1.15,
          ),
        ),
        const SizedBox(height: HelmSpacing.xs),
        const Text(
          privacyLabel,
          style: TextStyle(
            color: TripModeTheme.sage,
            fontFamily: HelmFonts.outfit,
            fontFamilyFallback: HelmFonts.arabicFallback,
            fontSize: HelmTypeSize.meta,
            height: 1.35,
          ),
        ),
        const SizedBox(height: HelmSpacing.lg),
        if (visited.isEmpty)
          const Text(
            emptyLabel,
            style: TextStyle(
              color: TripModeTheme.sage,
              fontFamily: HelmFonts.outfit,
              fontFamilyFallback: HelmFonts.arabicFallback,
              fontSize: HelmTypeSize.bodySmall,
              height: 1.4,
            ),
          ),
        for (var i = 0; i < cities.length; i++) ...[
          if (i > 0) const SizedBox(height: HelmSpacing.xl),
          _CityChapter(
            cityName: cityLabel(cities[i]),
            imageUrl: coverUrl?.call(cities[i]),
            moments: [
              for (final moment in visited)
                if (moment.city == cities[i]) moment,
            ],
            store: store,
            dateLabel: dateLabel,
            cityLabel: cityLabel,
            onRemovePhoto: onRemovePhoto,
          ),
        ],
        if (hasPhotos) ...[
          const SizedBox(height: HelmSpacing.xl),
          const Divider(height: 1, color: TripModeTheme.border),
          const SizedBox(height: HelmSpacing.lg),
          OutlinedButton(
            onPressed: onPostcard,
            child: const Text(postcardLabel),
          ),
        ],
      ],
    );
  }
}

String tripModeRecapCityLabel(String city) =>
    city.isEmpty ? city : city[0].toUpperCase() + city.substring(1);

String tripModeRecapDateLabel(String isoDate) {
  final parsed = DateTime.tryParse(isoDate);
  if (parsed == null) return isoDate;
  const weekdays = [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday',
  ];
  const months = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  return '${weekdays[parsed.weekday - 1]} ${parsed.day} ${months[parsed.month - 1]}';
}

class _CityChapter extends StatelessWidget {
  const _CityChapter({
    required this.cityName,
    required this.moments,
    required this.store,
    required this.dateLabel,
    required this.cityLabel,
    required this.onRemovePhoto,
    this.imageUrl,
  });

  final String cityName;
  final String? imageUrl;
  final List<ArrivalMoment> moments;
  final ArrivalMoments store;
  final String Function(String isoDate) dateLabel;
  final String Function(String city) cityLabel;
  final ValueChanged<ArrivalMoment> onRemovePhoto;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _ChapterHeader(cityName: cityName, imageUrl: imageUrl),
        const SizedBox(height: HelmSpacing.md),
        for (var i = 0; i < moments.length; i++) ...[
          if (i > 0) const SizedBox(height: HelmSpacing.lg),
          if (moments[i].photoKey != null)
            _CapturedMoment(
              moment: moments[i],
              store: store,
              dateLabel: dateLabel(moments[i].date),
              cityName: cityLabel(moments[i].city),
              onRemovePhoto: onRemovePhoto,
            )
          else
            _VisitRow(
              place: moments[i].place,
              dateLabel: dateLabel(moments[i].date),
            ),
        ],
      ],
    );
  }
}

class _ChapterHeader extends StatefulWidget {
  const _ChapterHeader({required this.cityName, this.imageUrl});

  final String cityName;
  final String? imageUrl;

  @override
  State<_ChapterHeader> createState() => _ChapterHeaderState();
}

class _ChapterHeaderState extends State<_ChapterHeader> {
  bool _imageFailed = false;

  @override
  void didUpdateWidget(covariant _ChapterHeader oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.imageUrl != widget.imageUrl) _imageFailed = false;
  }

  @override
  Widget build(BuildContext context) {
    final photo = widget.imageUrl?.trim();
    final hasPhoto = !_imageFailed && photo != null && photo.isNotEmpty;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(2),
          child: SizedBox(
            height: 72,
            child: Stack(
              fit: StackFit.expand,
              children: [
                const ColoredBox(color: TripModeTheme.midnight),
                if (hasPhoto)
                  Image.network(
                    photo,
                    fit: BoxFit.cover,
                    excludeFromSemantics: true,
                    errorBuilder: (_, __, ___) {
                      WidgetsBinding.instance.addPostFrameCallback((_) {
                        if (mounted && !_imageFailed) {
                          setState(() => _imageFailed = true);
                        }
                      });
                      return const ColoredBox(color: TripModeTheme.midnight);
                    },
                  ),
                const DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.centerLeft,
                      end: Alignment.centerRight,
                      colors: [
                        Color(0xE60B151C),
                        Color(0x660B151C),
                      ],
                    ),
                  ),
                ),
                Align(
                  alignment: Alignment.centerLeft,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    child: Text(
                      widget.cityName,
                      style: const TextStyle(
                        color: TripModeTheme.ivory,
                        fontFamily: HelmFonts.fraunces,
                        fontFamilyFallback: HelmFonts.arabicFallback,
                        fontSize: HelmTypeSize.card,
                        height: 1.15,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: HelmSpacing.sm),
        const Divider(height: 1, color: TripModeTheme.border),
      ],
    );
  }
}

class _VisitRow extends StatelessWidget {
  const _VisitRow({required this.place, required this.dateLabel});

  final String place;
  final String dateLabel;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: HelmSpacing.xs),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            place,
            style: const TextStyle(
              color: TripModeTheme.ivory,
              fontFamily: HelmFonts.fraunces,
              fontFamilyFallback: HelmFonts.arabicFallback,
              fontSize: HelmTypeSize.body,
              height: 1.25,
            ),
          ),
          const SizedBox(height: HelmSpacing.xxs),
          Text(
            dateLabel,
            style: const TextStyle(
              color: TripModeTheme.sage,
              fontFamily: HelmFonts.outfit,
              fontFamilyFallback: HelmFonts.arabicFallback,
              fontSize: HelmTypeSize.bodySmall,
              height: 1.35,
            ),
          ),
        ],
      ),
    );
  }
}

class _CapturedMoment extends StatefulWidget {
  const _CapturedMoment({
    required this.moment,
    required this.store,
    required this.dateLabel,
    required this.cityName,
    required this.onRemovePhoto,
  });

  final ArrivalMoment moment;
  final ArrivalMoments store;
  final String dateLabel;
  final String cityName;
  final ValueChanged<ArrivalMoment> onRemovePhoto;

  @override
  State<_CapturedMoment> createState() => _CapturedMomentState();
}

class _CapturedMomentState extends State<_CapturedMoment> {
  bool _imageFailed = false;

  @override
  void didUpdateWidget(covariant _CapturedMoment oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.moment.photoKey != widget.moment.photoKey) {
      _imageFailed = false;
    }
  }

  @override
  Widget build(BuildContext context) {
    final key = widget.moment.photoKey;
    if (key == null || _imageFailed) {
      return _VisitRow(
        place: widget.moment.place,
        dateLabel: widget.dateLabel,
      );
    }
    return FutureBuilder<Uint8List?>(
      key: ValueKey(key),
      future: widget.store.loadPhoto(key),
      builder: (context, snapshot) {
        final bytes = snapshot.data;
        if (bytes == null || bytes.isEmpty) {
          return _VisitRow(
            place: widget.moment.place,
            dateLabel: widget.dateLabel,
          );
        }
        return Column(
          children: [
            _JournalPolaroid(
              photo: bytes,
              stopName: widget.moment.place,
              destinationName: widget.cityName,
              dateLabel: widget.dateLabel,
              onImageFailed: () {
                if (mounted && !_imageFailed) {
                  setState(() => _imageFailed = true);
                }
              },
            ),
            Align(
              alignment: Alignment.centerRight,
              child: IconButton(
                tooltip: 'Remove photo from recap',
                onPressed: () => widget.onRemovePhoto(widget.moment),
                icon: const Icon(
                  Icons.delete_outline,
                  color: TripModeTheme.sage,
                ),
              ),
            ),
          ],
        );
      },
    );
  }
}

class _JournalPolaroid extends StatelessWidget {
  const _JournalPolaroid({
    required this.photo,
    required this.stopName,
    required this.destinationName,
    required this.dateLabel,
    required this.onImageFailed,
  });

  final Uint8List photo;
  final String stopName;
  final String destinationName;
  final String dateLabel;
  final VoidCallback onImageFailed;

  @override
  Widget build(BuildContext context) {
    return ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 280),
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
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 18),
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
                    errorBuilder: (_, __, ___) {
                      WidgetsBinding.instance.addPostFrameCallback((_) {
                        onImageFailed();
                      });
                      return const ColoredBox(color: TripModeTheme.midnight);
                    },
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
