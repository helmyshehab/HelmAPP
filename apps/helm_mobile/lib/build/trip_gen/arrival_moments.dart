import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'breathtaking_trip.dart';
import 'trip_mode_recap.dart';

class ArrivalMoment {
  const ArrivalMoment({
    required this.id,
    required this.city,
    required this.date,
    required this.place,
    this.photoKey,
  });

  final String id;
  final String city;
  final String date;
  final String place;
  final String? photoKey;

  static bool supports(TripStop stop) =>
      stop['role'] == 'experience' && stop['label'] is String;

  static String stopId(BreathtakingDay day, TripStop stop) =>
      jsonEncode([day.date, day.city, stop['placeId'] ?? stop['label']]);

  Map<String, dynamic> toJson() => {
        'id': id,
        'city': city,
        'date': date,
        'place': place,
        'photo': photoKey,
      };

  ArrivalMoment withPhoto(String? key) => ArrivalMoment(
      id: id, city: city, date: date, place: place, photoKey: key);
}

class ArrivalMoments {
  ArrivalMoments(String account, String booking, this.platform)
      : storageKey = 'arrival-moments.$account.$booking';

  final String storageKey;
  final MethodChannel platform;

  static const prompts = {
    'bangkok': 'Show us your best “I definitely know where I’m going” face.',
    'krabi': 'Give us your best jungle-explorer pose.',
    'phuket': 'Show us your best “I live on island time now” grin.',
  };

  Future<List<ArrivalMoment>> load() async {
    final preferences = await SharedPreferences.getInstance();
    try {
      final stored = jsonDecode(preferences.getString(storageKey) ?? '[]');
      return [
        for (final row in tripRows(stored))
          if (row['id'] is String &&
              prompts.containsKey(row['city']) &&
              row['date'] is String &&
              row['place'] is String)
            ArrivalMoment(
              id: row['id'] as String,
              city: row['city'] as String,
              date: row['date'] as String,
              place: row['place'] as String,
              photoKey: row['photo'] is String ? row['photo'] as String : null,
            ),
      ];
    } on FormatException {
      return [];
    } on TypeError {
      return [];
    }
  }

  Future<void> save(List<ArrivalMoment> moments) async {
    final preferences = await SharedPreferences.getInstance();
    if (!await preferences.setString(storageKey, jsonEncode(moments))) {
      throw StateError('Could not save arrival moments');
    }
  }

  Future<Uint8List?> capture() =>
      platform.invokeMethod<Uint8List>('takeArrivalPhoto');

  Future<void> savePhoto(String key, Uint8List bytes) => platform
      .invokeMethod<void>('saveArrivalPhoto', {'key': key, 'bytes': bytes});

  Future<Uint8List?> loadPhoto(String key) async {
    try {
      return await platform
          .invokeMethod<Uint8List>('loadArrivalPhoto', {'key': key});
    } on MissingPluginException {
      return null;
    } on PlatformException {
      return null;
    }
  }

  Future<void> deletePhoto(String key) =>
      platform.invokeMethod<void>('deleteArrivalPhoto', {'key': key});
}

class ArrivalRecap extends StatelessWidget {
  const ArrivalRecap(
      {super.key,
      required this.moments,
      required this.store,
      required this.onRemovePhoto,
      required this.onPostcard});

  final List<ArrivalMoment> moments;
  final ArrivalMoments store;
  final ValueChanged<ArrivalMoment> onRemovePhoto;
  final VoidCallback onPostcard;

  @override
  Widget build(BuildContext context) => TripModeRecap(
        moments: moments,
        store: store,
        onRemovePhoto: onRemovePhoto,
        onPostcard: onPostcard,
      );
}
