import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';

import 'arrival_moments.dart';

const postcardCities = {
  'bangkok': 'Bangkok',
  'krabi': 'Krabi',
  'phuket': 'Phuket',
};

class TripPostcard extends StatefulWidget {
  const TripPostcard(
      {super.key,
      required this.moments,
      required this.store,
      required this.onClose});

  final List<ArrivalMoment> moments;
  final ArrivalMoments store;
  final VoidCallback onClose;

  @override
  State<TripPostcard> createState() => _TripPostcardState();
}

class _TripPostcardState extends State<TripPostcard> {
  final _boundary = GlobalKey();
  final _selected = <String, String>{};
  final _files = <String, Future<Uint8List?>>{};
  Map<String, ui.Image> _preview = {};
  bool _loading = false;
  bool _sharing = false;

  Future<Uint8List?> _photo(String key) =>
      _files.putIfAbsent(key, () => widget.store.loadPhoto(key));

  void _message(String text) {
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
    }
  }

  void _clearPreview() {
    final old = _preview;
    setState(() => _preview = {});
    WidgetsBinding.instance.addPostFrameCallback((_) {
      for (final image in old.values) {
        image.dispose();
      }
    });
  }

  Future<void> _buildPreview() async {
    setState(() => _loading = true);
    final images = <String, ui.Image>{};
    try {
      for (final city in postcardCities.keys) {
        final key = _selected[city];
        if (key == null) continue;
        final bytes = await _photo(key);
        if (bytes == null) throw StateError('Photo unavailable');
        final codec = await ui.instantiateImageCodec(bytes);
        try {
          images[city] = (await codec.getNextFrame()).image;
        } finally {
          codec.dispose();
        }
      }
      if (!mounted) return;
      setState(() {
        _preview = Map.of(images);
        images.clear();
      });
    } catch (_) {
      _message(
          'A selected photo is unavailable. Pick another photo and try again.');
    } finally {
      for (final image in images.values) {
        image.dispose();
      }
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _share() async {
    if (_sharing || _preview.isEmpty) return;
    setState(() => _sharing = true);
    try {
      await WidgetsBinding.instance.endOfFrame;
      final render = _boundary.currentContext?.findRenderObject();
      if (render is! RenderRepaintBoundary) {
        throw StateError('Postcard unavailable');
      }
      final image = await render.toImage(
          pixelRatio: (1200 / render.size.width).clamp(1.0, 4.0).toDouble());
      Uint8List? png;
      try {
        png = (await image.toByteData(format: ui.ImageByteFormat.png))
            ?.buffer
            .asUint8List();
      } finally {
        image.dispose();
      }
      if (!mounted) return;
      if (png == null) throw StateError('Postcard could not be rendered');
      await widget.store.platform.invokeMethod<void>('shareTripPostcard', png);
    } catch (_) {
      _message(
          'Sharing is unavailable on this device. Your postcard is still private.');
    } finally {
      if (mounted) setState(() => _sharing = false);
    }
  }

  @override
  void dispose() {
    for (final image in _preview.values) {
      image.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_preview.isNotEmpty) {
      return ListView(
          key: const Key('postcard-preview'),
          padding: const EdgeInsets.all(16),
          children: [
            Text('Preview postcard',
                style: Theme.of(context).textTheme.headlineSmall),
            const Text(
                'Only the photos you picked and their city names appear on the card.'),
            const SizedBox(height: 16),
            Center(
                child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 420),
                    child: RepaintBoundary(
                        key: _boundary,
                        child: _PostcardArtwork(photos: _preview)))),
            const SizedBox(height: 16),
            FilledButton.icon(
                icon: const Icon(Icons.ios_share),
                label: const Text('Share postcard'),
                onPressed: _sharing ? null : _share),
            OutlinedButton(
                onPressed: _sharing ? null : _clearPreview,
                child: const Text('Edit photos')),
            TextButton(
                onPressed: _sharing ? null : widget.onClose,
                child: const Text('Keep private')),
          ]);
    }
    return ListView(
        key: const Key('postcard-picker'),
        padding: const EdgeInsets.all(16),
        children: [
          Text('The Trip Postcard',
              style: Theme.of(context).textTheme.headlineSmall),
          const Text('Choose up to one photo per city. Leave any city blank.'),
          const SizedBox(height: 12),
          for (final entry in postcardCities.entries)
            Card(
                child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                  ListTile(
                      title: Text(entry.value,
                          style: Theme.of(context).textTheme.titleLarge),
                      trailing: _selected.containsKey(entry.key)
                          ? TextButton(
                              onPressed: _loading
                                  ? null
                                  : () => setState(
                                      () => _selected.remove(entry.key)),
                              child: const Text('Clear'),
                            )
                          : null),
                  if (!widget.moments.any((moment) =>
                      moment.city == entry.key && moment.photoKey != null))
                    const ListTile(title: Text('No recap photos yet')),
                  for (final moment in widget.moments.where((item) =>
                      item.city == entry.key && item.photoKey != null))
                    FutureBuilder<Uint8List?>(
                        future: _photo(moment.photoKey!),
                        builder: (context, snapshot) {
                          final bytes = snapshot.data;
                          final chosen =
                              _selected[entry.key] == moment.photoKey;
                          return ListTile(
                            key: ValueKey('postcard-photo-${moment.id}'),
                            title: Text(moment.place),
                            selected: chosen,
                            leading: bytes == null
                                ? const Icon(Icons.photo_outlined)
                                : SizedBox(
                                    width: 52,
                                    height: 52,
                                    child: Image.memory(bytes,
                                        fit: BoxFit.cover,
                                        excludeFromSemantics: true,
                                        errorBuilder: (_, __, ___) =>
                                            const Icon(
                                                Icons.broken_image_outlined))),
                            trailing: Icon(chosen
                                ? Icons.check_circle
                                : Icons.circle_outlined),
                            enabled: bytes != null && !_loading,
                            onTap: bytes == null || _loading
                                ? null
                                : () => setState(() =>
                                    _selected[entry.key] = moment.photoKey!),
                          );
                        }),
                ])),
          if (_loading) const LinearProgressIndicator(),
          FilledButton(
              onPressed: _selected.isEmpty || _loading ? null : _buildPreview,
              child: const Text('Preview postcard')),
          TextButton(
              onPressed: _loading ? null : widget.onClose,
              child: const Text('Back to recap')),
        ]);
  }
}

class _PostcardArtwork extends StatelessWidget {
  const _PostcardArtwork({required this.photos});
  final Map<String, ui.Image> photos;

  @override
  Widget build(BuildContext context) => AspectRatio(
        aspectRatio: 4 / 5,
        child: ColoredBox(
            color: const Color(0xfff3ebd8),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(17, 12, 17, 14),
              child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text('A POSTCARD FROM',
                        style: TextStyle(
                            color: Color(0xff3e5750),
                            fontFamily: 'Outfit',
                            letterSpacing: 2,
                            fontSize: 10)),
                    const Text('Thailand',
                        style: TextStyle(
                            color: Color(0xff163c37),
                            fontFamily: 'Fraunces',
                            height: 1.15,
                            fontSize: 32)),
                    const SizedBox(height: 8),
                    for (final entry in postcardCities.entries)
                      if (photos[entry.key] case final image?)
                        Expanded(
                            child: Padding(
                                padding: const EdgeInsets.only(bottom: 4),
                                child: Stack(
                                  fit: StackFit.expand,
                                  children: [
                                    RawImage(
                                        image: image,
                                        fit: BoxFit.cover,
                                        alignment: Alignment.center),
                                    const Align(
                                        alignment: Alignment.bottomCenter,
                                        child: SizedBox(
                                            height: 38,
                                            child: DecoratedBox(
                                                decoration: BoxDecoration(
                                                    gradient: LinearGradient(
                                              begin: Alignment.topCenter,
                                              end: Alignment.bottomCenter,
                                              colors: [
                                                Colors.transparent,
                                                Color(0xba132e2a)
                                              ],
                                            ))))),
                                    Positioned(
                                        left: 9,
                                        bottom: 7,
                                        child: Text(entry.value,
                                            style: const TextStyle(
                                                color: Colors.white,
                                                fontFamily: 'Fraunces',
                                                fontSize: 17))),
                                  ],
                                ))),
                  ]),
            )),
      );
}
