import 'package:helm_api_client/helm_api_client.dart';

/// Loads mobile-resolved country cover URLs from `listGeoCountries`.
///
/// Fail-soft: network or parse problems yield an empty map so Explore keeps
/// using member destination covers.
Future<Map<String, String>> loadCountryCoverCache(HelmApiClient client) async {
  try {
    final collected = <String, String>{};
    var offset = 0;
    var total = 1 << 30;

    while (offset < total) {
      final response = await client.listGeoCountries(
        limit: 100,
        offset: offset,
        includeMedia: true,
        platform: 'mobile',
      );
      collected.addAll(parseCountryCoverUrls(response));

      final rawTotal = response['total'];
      if (rawTotal is int) {
        total = rawTotal;
      } else if (rawTotal is num) {
        total = rawTotal.toInt();
      } else {
        total = collected.length;
      }

      final raw = response['items'];
      final pageCount = raw is List ? raw.length : 0;
      offset += pageCount;
      if (pageCount == 0) break;
    }

    return Map<String, String>.unmodifiable(collected);
  } catch (_) {
    return const {};
  }
}

/// Parses `GeoCountryListResponse` media.cover.url into uppercased code → URL.
Map<String, String> parseCountryCoverUrls(Map<String, dynamic> response) {
  final raw = response['items'];
  if (raw is! List) return const {};

  final out = <String, String>{};
  for (final entry in raw) {
    if (entry is! Map) continue;
    final map = Map<String, dynamic>.from(entry);
    final code = (map['code'] as String?)?.trim().toUpperCase();
    if (code == null || code.isEmpty) continue;
    final media = map['media'];
    if (media is! Map) continue;
    final cover = media['cover'];
    if (cover is! Map) continue;
    final url = (cover['url'] as String?)?.trim();
    if (url == null || url.isEmpty) continue;
    out[code] = url;
  }
  return out;
}
