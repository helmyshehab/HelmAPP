import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/geo/country_media.dart';

void main() {
  test('parseCountryCoverUrls reads cover.url by country code', () {
    final parsed = parseCountryCoverUrls({
      'items': [
        {
          'code': 'id',
          'nameEn': 'Indonesia',
          'media': {
            'cover': {'url': 'https://cdn.example.com/id-cover.jpg'},
            'portrait': {'url': 'https://cdn.example.com/id-portrait.jpg'},
          },
        },
        {
          'code': 'TH',
          'nameEn': 'Thailand',
          'media': {
            'hero': {'url': 'https://cdn.example.com/th-hero.jpg'},
          },
        },
        {'code': 'TR', 'nameEn': 'Türkiye'},
      ],
      'total': 3,
    });

    expect(parsed, {
      'ID': 'https://cdn.example.com/id-cover.jpg',
    });
  });
}
