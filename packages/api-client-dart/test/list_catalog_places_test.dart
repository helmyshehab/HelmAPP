import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:test/test.dart';

import 'package:helm_api_client/helm_api_client.dart';

void main() {
  group('listCatalogPlaces destinationSlug', () {
    test('sends destinationSlug=ubud in the query string when provided', () async {
      late Uri captured;
      final mock = MockClient((request) async {
        captured = request.url;
        return http.Response(
          '{"items":[],"total":0}',
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      final client = HelmApiClient(
        baseUrl: 'https://api.example.com',
        httpClient: mock,
      );

      await client.listCatalogPlaces(destinationSlug: 'ubud');

      expect(captured.path, '/v1/catalog/places');
      expect(captured.queryParameters['destinationSlug'], 'ubud');
    });

    test(
        'sends destinationSlug, limit, and offset together (including offset 0)',
        () async {
      late Uri captured;
      final mock = MockClient((request) async {
        captured = request.url;
        return http.Response(
          '{"items":[],"total":0}',
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      final client = HelmApiClient(
        baseUrl: 'https://api.example.com',
        httpClient: mock,
      );

      await client.listCatalogPlaces(
        destinationSlug: 'ubud',
        limit: 10,
        offset: 0,
      );

      expect(captured.path, '/v1/catalog/places');
      expect(captured.queryParameters['destinationSlug'], 'ubud');
      expect(captured.queryParameters['limit'], '10');
      expect(captured.queryParameters['offset'], '0');
    });

    test('omits destinationSlug and pagination from the query when not provided',
        () async {
      late Uri captured;
      final mock = MockClient((request) async {
        captured = request.url;
        return http.Response(
          '{"items":[],"total":0}',
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      final client = HelmApiClient(
        baseUrl: 'https://api.example.com',
        httpClient: mock,
      );

      await client.listCatalogPlaces();

      expect(captured.path, '/v1/catalog/places');
      expect(captured.queryParameters.containsKey('destinationSlug'), isFalse);
      expect(captured.queryParameters.containsKey('limit'), isFalse);
      expect(captured.queryParameters.containsKey('offset'), isFalse);
      expect(captured.query, isEmpty);
    });
  });

  group('listDestinations pagination', () {
    test('sends optional limit and offset when provided', () async {
      late Uri captured;
      final mock = MockClient((request) async {
        captured = request.url;
        return http.Response(
          '{"items":[],"total":0}',
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      final client = HelmApiClient(
        baseUrl: 'https://api.example.com',
        httpClient: mock,
      );

      await client.listDestinations(q: 'ubud', limit: 12, offset: 24);

      expect(captured.path, '/v1/destinations');
      expect(captured.queryParameters['q'], 'ubud');
      expect(captured.queryParameters['limit'], '12');
      expect(captured.queryParameters['offset'], '24');
    });

    test('omits limit and offset when not provided', () async {
      late Uri captured;
      final mock = MockClient((request) async {
        captured = request.url;
        return http.Response(
          '{"items":[],"total":0}',
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      final client = HelmApiClient(
        baseUrl: 'https://api.example.com',
        httpClient: mock,
      );

      await client.listDestinations(q: 'ubud');

      expect(captured.queryParameters['q'], 'ubud');
      expect(captured.queryParameters.containsKey('limit'), isFalse);
      expect(captured.queryParameters.containsKey('offset'), isFalse);
      expect(captured.queryParameters.containsKey('featured'), isFalse);
    });

    test('serializes featured=true as the OpenAPI string enum', () async {
      late Uri captured;
      final mock = MockClient((request) async {
        captured = request.url;
        return http.Response(
          '{"items":[],"total":0}',
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      final client = HelmApiClient(
        baseUrl: 'https://api.example.com',
        httpClient: mock,
      );

      await client.listDestinations(featured: true, limit: 20);

      expect(captured.path, '/v1/destinations');
      expect(captured.queryParameters['featured'], 'true');
      expect(captured.queryParameters['limit'], '20');
    });

    test('serializes featured=false and omits featured when null', () async {
      late Uri captured;
      final mock = MockClient((request) async {
        captured = request.url;
        return http.Response(
          '{"items":[],"total":0}',
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      final client = HelmApiClient(
        baseUrl: 'https://api.example.com',
        httpClient: mock,
      );

      await client.listDestinations(featured: false);
      expect(captured.queryParameters['featured'], 'false');

      await client.listDestinations();
      expect(captured.queryParameters.containsKey('featured'), isFalse);
    });
  });

  group('listCatalogPlaces supported filters', () {
    test('sends category, tag, rating, and sort when provided', () async {
      late Uri captured;
      final mock = MockClient((request) async {
        captured = request.url;
        return http.Response(
          '{"items":[],"total":0}',
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      final client = HelmApiClient(
        baseUrl: 'https://api.example.com',
        httpClient: mock,
      );

      await client.listCatalogPlaces(
        category: 'accommodation',
        subcategory: 'hotel',
        tag: 'wellness',
        featured: true,
        minRating: 4,
        sort: 'rating',
        q: 'ubud',
        limit: 20,
        offset: 0,
      );

      expect(captured.queryParameters['category'], 'accommodation');
      expect(captured.queryParameters['subcategory'], 'hotel');
      expect(captured.queryParameters['tag'], 'wellness');
      expect(captured.queryParameters['featured'], 'true');
      expect(captured.queryParameters['minRating'], '4');
      expect(captured.queryParameters['sort'], 'rating');
      expect(captured.queryParameters['q'], 'ubud');
    });
  });
}
