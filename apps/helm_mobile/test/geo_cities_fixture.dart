import 'dart:convert';

import 'package:helm_mobile/geo/geo_city_fixtures.dart';
import 'package:http/http.dart' as http;

http.Response geoJson(Object body, {int status = 200}) => http.Response(
      jsonEncode(body),
      status,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

/// Seed-shaped geo.cities list used by questionnaire departure picker tests.
http.Response? maybeGeoFixtureResponse(http.Request request) {
  if (request.url.path == '/v1/geo/countries') {
    return geoJson({
      'items': [
        {
          'code': 'EG',
          'nameEn': 'Egypt',
          'nameAr': 'مصر',
          'isActive': true,
        },
        {
          'code': 'TR',
          'nameEn': 'Türkiye',
          'nameAr': 'تركيا',
          'isActive': true,
        },
        {
          'code': 'GE',
          'nameEn': 'Georgia',
          'nameAr': 'جورجيا',
          'isActive': true,
        },
      ],
      'total': 3,
      'limit': 100,
      'offset': 0,
    });
  }
  if (request.url.path == '/v1/geo/cities') {
    return geoJson({
      'items': [
        {
          'id': seedCairoCityId,
          'countryCode': 'EG',
          'slug': 'cairo',
          'nameEn': 'Cairo',
          'nameAr': 'القاهرة',
          'isActive': true,
        },
        {
          'id': seedIstanbulCityId,
          'countryCode': 'TR',
          'slug': 'istanbul',
          'nameEn': 'Istanbul',
          'nameAr': 'إسطنبول',
          'isActive': true,
        },
        {
          'id': seedTbilisiCityId,
          'countryCode': 'GE',
          'slug': 'tbilisi',
          'nameEn': 'Tbilisi',
          'nameAr': 'تبليسي',
          'isActive': true,
        },
        {
          'id': 'c9999999-9999-9999-9999-999999999999',
          'countryCode': 'EG',
          'slug': 'inactive-city',
          'nameEn': 'Inactive City',
          'nameAr': 'مدينة',
          'isActive': false,
        },
      ],
      'total': 4,
      'limit': 20,
      'offset': 0,
    });
  }
  return null;
}
