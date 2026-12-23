import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/services.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class BreathtakingServices {
  BreathtakingServices(this.api, this._initialToken,
      {this.client,
      this.currentToken,
      this.platform = const MethodChannel('helm/breathtaking')});

  final HelmApiClient api;
  final String _initialToken;
  final String? Function()? currentToken;
  String get token => currentToken != null
      ? currentToken!() ?? (throw StateError('Traveler session is unavailable'))
      : _initialToken;
  final http.Client? client;
  final MethodChannel platform;

  Future<Map<String, dynamic>> _request(String id, String path,
      {Map<String, String>? body}) async {
    final base = api.baseUrl.replaceFirst(RegExp(r'/$'), '');
    final uri =
        Uri.parse('$base/v1/trips/demo-bookings/$id/breathtaking/$path');
    const timeout = Duration(seconds: 16);
    final headers = {
      'Authorization': 'Bearer $token',
      'Content-Type': 'application/json'
    };
    final network = client ?? http.Client();
    try {
      final res = await (body == null
              ? network.get(uri, headers: headers)
              : network.post(uri, headers: headers, body: jsonEncode(body)))
          .timeout(timeout);
      if (res.statusCode < 200 || res.statusCode >= 300) {
        throw StateError('Trip Mode data is unavailable');
      }
      return Map<String, dynamic>.from(jsonDecode(res.body) as Map);
    } finally {
      if (client == null) network.close();
    }
  }

  Future<Map<String, dynamic>> weather(String id, String date) =>
      _request(id, 'weather/$date');
  Future<Map<String, dynamic>> nightEdit(String id, String date) =>
      _request(id, 'night-edit/$date');
  Future<Map<String, dynamic>> ask(String id, String date, String message) =>
      _request(id, 'chat', body: {'date': date, 'question': message});

  Future<Map<String, dynamic>> dayDetour(String id, String date, bool rescue,
          {DateTime? mockNow}) =>
      _request(id, 'day-detour', body: {
        'date': date,
        'mode': rescue ? 'rescue' : 'detour',
        if (mockNow != null) 'mockNow': mockNow.toUtc().toIso8601String()
      });

  Future<DemoTripBooking> refreshBooking(String id) => api
      .getDemoTripBooking(accessToken: token, bookingId: id)
      .timeout(const Duration(seconds: 10));

  Future<bool> alerts(String scope, List<Map<String, Object>> alerts,
          {String? replacePrefix}) async =>
      await platform.invokeMethod<bool>('scheduleAlerts', {
        'scope': scope,
        'alerts': alerts,
        if (replacePrefix != null) 'replacePrefix': replacePrefix
      }) ??
      false;

  Future<void> clearAlerts(String scope) async {
    try {
      await platform.invokeMethod<void>('clearAlerts', {'scope': scope});
    } on MissingPluginException {
      // Desktop and web have no native reminder scheduler.
    } on PlatformException {
      // Account switching remains available if local cleanup fails.
    }
  }

  Future<bool> hasVoucher(String key) async {
    try {
      return await platform.invokeMethod<bool>('hasVoucher', {'key': key}) ??
          false;
    } on MissingPluginException {
      return false;
    }
  }

  Future<void> saveVoucher(String key, String account, String bookingId,
      DemoBookingService service) async {
    final doc = await api.getDemoBookingServiceDocument(
        accessToken: token, bookingId: bookingId, serviceId: service.id);
    final uri = Uri.parse(doc.url);
    if (uri.scheme != 'https' &&
        !(uri.scheme == 'http' &&
            const {'localhost', '127.0.0.1', '10.0.2.2'}.contains(uri.host))) {
      throw StateError('Voucher download requires a secure link');
    }
    final network = client ?? http.Client();
    try {
      final response = await network
          .send(http.Request('GET', uri)..followRedirects = false)
          .timeout(const Duration(seconds: 15));
      const maxBytes = 10 * 1024 * 1024;
      if (response.statusCode != 200 ||
          (response.contentLength ?? 0) > maxBytes) {
        throw StateError('Voucher download is unavailable');
      }
      final bytes = BytesBuilder(copy: false);
      await for (final part
          in response.stream.timeout(const Duration(seconds: 15))) {
        if (bytes.length + part.length > maxBytes) {
          throw StateError('Voucher exceeds the offline size limit');
        }
        bytes.add(part);
      }
      if (bytes.isEmpty) throw StateError('Voucher is empty');
      await platform.invokeMethod<void>('saveVoucher', {
        'key': key,
        'contentType': doc.contentType,
        'bytes': bytes.takeBytes(),
      });
      final preferences = await SharedPreferences.getInstance();
      await preferences.setString(
          'trip-voucher.$account.$key',
          jsonEncode({
            'key': key,
            'name': doc.fileName,
            'type': doc.contentType,
          }));
    } finally {
      if (client == null) network.close();
    }
  }

  Future<void> openVoucher(String key, String? type) => platform
      .invokeMethod<void>('openVoucher', {'key': key, 'contentType': type});

  /// Saved vouchers whose booking service no longer offers its document.
  ///
  /// Keys are `account.bookingId.serviceId`. Vouchers for bookings missing from
  /// [bookings] stay listed, since their current state is unknown.
  static Iterable<String> withdrawnVoucherKeys(
      List<Map<String, dynamic>> saved, List<DemoTripBooking> bookings) sync* {
    final byId = {for (final booking in bookings) booking.id: booking};
    for (final voucher in saved) {
      final parts = (voucher['key'] as String).split('.');
      if (parts.length != 3) continue;
      final booking = byId[parts[1]];
      if (booking == null) continue;
      final offered = booking.services.any((service) =>
          service.id == parts[2] &&
          service.status == 'confirmed' &&
          service.document.available);
      if (!offered) yield voucher['key'] as String;
    }
  }

  static Future<void> forgetVouchers(
      String account, Iterable<String> keys) async {
    final preferences = await SharedPreferences.getInstance();
    for (final key in keys) {
      await preferences.remove('trip-voucher.$account.$key');
    }
  }

  static Future<List<Map<String, dynamic>>> savedVouchers(
      String account) async {
    final preferences = await SharedPreferences.getInstance();
    final vouchers = <Map<String, dynamic>>[];
    for (final key in preferences
        .getKeys()
        .where((key) => key.startsWith('trip-voucher.$account.'))) {
      try {
        final saved = jsonDecode(preferences.getString(key) ?? '');
        if (saved is Map &&
            saved['key'] is String &&
            saved['name'] is String &&
            saved['type'] is String) {
          vouchers.add(Map<String, dynamic>.from(saved));
        }
      } on FormatException {
        continue;
      } on TypeError {
        continue;
      }
    }
    return vouchers;
  }
}
