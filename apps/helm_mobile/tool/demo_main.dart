import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_demo_pricing.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_draft.dart';
import 'package:helm_mobile/build/trip_gen/ubud_demo_catalog.dart';
import 'package:helm_mobile/main.dart' show HelmShell;
import 'package:helm_mobile/packages/ubud_package_fixture.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:helm_mobile/theme/helm_theme_controller.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final themeController = await HelmThemeController.load();
  final auth = FakeTravelerAuth();
  final api = HelmApiClient(
    baseUrl: 'https://helm-demo.invalid',
    httpClient: MockClient(_DemoApi(auth).handle),
  );
  final shellKey = GlobalKey();
  runApp(
    ListenableBuilder(
      listenable: themeController,
      builder: (context, _) => MaterialApp(
        title: 'HELM local demo',
        debugShowCheckedModeBanner: false,
        theme: HelmTheme.light(),
        darkTheme: HelmTheme.dark(),
        themeMode: themeController.mode,
        builder: kIsWeb
            ? (context, child) => ColoredBox(
                  color: Theme.of(context).colorScheme.surfaceContainerHighest,
                  child: Center(child: SizedBox(width: 440, child: child)),
                )
            : null,
        home: HelmShell(
          key: shellKey,
          auth: auth,
          themeController: themeController,
          apiClient: api,
        ),
      ),
    ),
  );
}

class _DemoApi {
  _DemoApi(this.auth) : _destinations = _loadDestinations();

  static const _destination = {
    'id': 'd1f3cc7e-7aea-403a-b27f-0eb8648737b1',
    'slug': 'ubud',
    'nameEn': 'Ubud',
    'nameAr': 'أوبود',
    'countryCode': 'ID',
    'status': 'published',
    'summaryEn':
        'Bali’s cultural heart, with rice terraces, temples, and cafes.',
    'descriptionEn':
        'Explore central Bali from Ubud, with day trips and time to unwind.',
    'tags': ['culture', 'nature', 'wellness'],
    'latitude': -8.5069,
    'longitude': 115.2625,
  };
  static const _draftPath = '/v1/trips/drafts';
  static const _requestPath = '/v1/trips/requests';

  final FakeTravelerAuth auth;
  final List<Map<String, dynamic>> _destinations;
  final _draftsByOwner = <String, Map<String, Map<String, dynamic>>>{};
  final _requestsByOwner = <String, Map<String, Map<String, dynamic>>>{};
  final _bookingsByOwner = <String, Map<String, Map<String, dynamic>>>{};
  final _supportByOwner = <String, Map<String, Map<String, dynamic>>>{};

  static List<Map<String, dynamic>> _loadDestinations() {
    const catalog = String.fromEnvironment('HELM_DEMO_DESTINATIONS');
    if (catalog.isEmpty) return [_destination];
    return (jsonDecode(catalog) as List).cast<Map<String, dynamic>>();
  }

  Future<http.Response> handle(http.Request request) async {
    final path = request.url.path;
    final query = request.url.queryParameters;
    if (request.method == 'GET') {
      if (request.url.pathSegments.length == 3 &&
          path.startsWith('/v1/destinations/')) {
        for (final destination in _destinations) {
          if (destination['slug'] == request.url.pathSegments.last) {
            return _json(destination);
          }
        }
      }
      switch (path) {
        case '/v1/destinations':
          final search = query['q']?.trim().toLowerCase() ?? '';
          final country = query['country'];
          return _page(query, [
            for (final destination in _destinations)
              if ((country == null || country == destination['countryCode']) &&
                  [destination['nameEn'], destination['nameAr']].any(
                    (name) =>
                        name is String && name.toLowerCase().contains(search),
                  ))
                destination,
          ]);
        case '/v1/catalog/places':
          return _page(query, [
            if (query['destinationSlug'] == 'ubud')
              for (final place in ubudDemoPlaces)
                {
                  'id': place.slug,
                  'slug': place.slug,
                  'nameEn': place.nameEn,
                  'category': place.category,
                  'shortDescriptionEn': place.shortDescriptionEn,
                },
          ]);
        case '/v1/packages':
          final fixture = ubudCulturePackageFixture;
          return _page(query, [
            {
              'id': fixture.id,
              'slug': fixture.id,
              'titleEn': fixture.title,
              'titleAr': fixture.title,
              'summaryEn': fixture.summary,
              'summaryAr': fixture.summary,
              'durationDays': fixture.snapshot.answers.nights,
              'destinationSlug': 'ubud',
              'content': fixture.snapshot.toConstraints(),
            },
          ]);
      }
    }

    final session = auth.session;
    if (session == null ||
        request.headers['authorization'] != 'Bearer ${session.accessToken}') {
      return _json({'title': 'Unauthorized'}, statusCode: 401);
    }
    if (path == '/v1/customer/profile/bootstrap' && request.method == 'POST') {
      return _json({
        'userId': session.userId,
        'accountStatus': 'active',
        'preferredLocale': 'en',
        'preferredCurrency': 'EGP',
        'accountCreated': false,
        'profileCreated': false,
      });
    }

    final drafts = _draftsByOwner.putIfAbsent(session.userId, () => {});
    final segments = request.url.pathSegments;
    if (path.startsWith('/v1/support/threads')) {
      final threads = _supportByOwner.putIfAbsent(session.userId, () => {});
      if (request.method == 'GET' && segments.length == 3) {
        return _json({'items': threads.values.toList().reversed.toList()});
      }
      if (request.method == 'GET' && segments.length == 4) {
        for (final thread in threads.values) {
          if (thread['id'] == segments.last) return _json(thread);
        }
      }
      if (segments.length >= 5 && segments[3] == 'by-booking') {
        final bookingId = segments[4];
        final bookings = _bookingsByOwner[session.userId]?.values ??
            const <Map<String, dynamic>>[];
        for (final booking in bookings) {
          if (booking['id'] != bookingId) continue;
          final existing = threads[bookingId];
          if (request.method == 'GET' && segments.length == 5) {
            if (existing != null) return _json(existing);
            break;
          }
          if (request.method != 'POST' ||
              segments.length != 6 ||
              segments.last != 'messages') {
            break;
          }
          final input = jsonDecode(request.body) as Map<String, dynamic>;
          final body = (input['body'] as String?)?.trim();
          final key = input['clientRequestKey'] as String?;
          if (body == null || body.isEmpty || key == null || key.isEmpty) {
            return _json({'title': 'A message is required'}, statusCode: 400);
          }
          final now = DateTime.now().toUtc().toIso8601String();
          final thread = existing ??
              {
                'id': 'demo-support-$bookingId',
                'bookingId': bookingId,
                'bookingTitle': booking['title'],
                'bookingReference': bookingId,
                'travelerUserId': session.userId,
                'travelerLabel': session.email ?? 'Traveler',
                'createdAt': now,
                'travelerHasUnread': false,
                'messages': <Map<String, dynamic>>[],
              };
          final messages = thread['messages'] as List<Map<String, dynamic>>;
          if (messages.any((message) => message['id'] == key)) {
            return _json(thread);
          }
          messages.add({
            'id': key,
            'threadId': thread['id'],
            'senderUserId': session.userId,
            'senderRole': 'traveler',
            'senderLabel': thread['travelerLabel'],
            'body': body,
            'createdAt': now,
          });
          thread.addAll({
            'updatedAt': now,
            'lastMessageAt': now,
            'lastMessagePreview': body,
            'staffHasUnread': true,
            'messageCount': messages.length,
          });
          threads[bookingId] = thread;
          return _json(thread);
        }
      }
      return _json({'title': 'Support thread not found'}, statusCode: 404);
    }
    if (path == _requestPath) {
      final requests = _requestsByOwner.putIfAbsent(session.userId, () => {});
      if (request.method == 'GET') {
        return _json({'items': requests.values.toList().reversed.toList()});
      }
      if (request.method == 'POST') {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        final draftId = body['draftId'];
        final draft = drafts[draftId];
        if (draftId is! String || draft == null) {
          return _json({'title': 'Draft not found'}, statusCode: 404);
        }
        final existing = requests[draftId];
        if (existing != null) return _json(existing, statusCode: 201);

        final constraints = draft['constraints'] as Map<String, dynamic>;
        final snapshot = tryParseTripPreviewDraft(constraints);
        if (snapshot == null) {
          return _json({'title': 'Save a supported itinerary first'},
              statusCode: 422);
        }
        final now = DateTime.now().toUtc().toIso8601String();
        final submitted = {
          'id': 'demo-request-${requests.length + 1}',
          'draftId': draftId,
          'title': draft['title'],
          'destinationSlug':
              snapshot.answers.destination == TripDestinationChoice.istanbul
                  ? 'istanbul'
                  : 'ubud',
          'status': 'submitted',
          'constraints': constraints,
          'createdAt': now,
          'updatedAt': now,
        };
        requests[draftId] = submitted;
        return _json(submitted, statusCode: 201);
      }
    }
    if (request.method == 'GET' &&
        segments.length == 4 &&
        path.startsWith('$_requestPath/')) {
      final requests = _requestsByOwner[session.userId]?.values ??
          const <Map<String, dynamic>>[];
      for (final submitted in requests) {
        if (submitted['id'] == segments.last) return _json(submitted);
      }
    }
    if (request.method == 'PATCH' &&
        segments.length == 7 &&
        path.startsWith('/v1/admin/trips/demo-bookings/') &&
        segments[5] == 'services') {
      final bookings = _bookingsByOwner[session.userId]?.values ??
          const <Map<String, dynamic>>[];
      for (final booking in bookings) {
        if (booking['id'] != segments[4]) continue;
        final services = booking['services'] as List<Map<String, dynamic>>;
        for (final service in services) {
          if (service['kind'] != segments[6]) continue;
          service['status'] = 'confirmed';
          service['confirmedAt'] ??= DateTime.now().toUtc().toIso8601String();
          if (services.every((item) => item['confirmedAt'] != null)) {
            booking['status'] = 'confirmed';
          }
          return _json(booking);
        }
      }
      return _json({'title': 'Demo booking service not found'},
          statusCode: 404);
    }
    if (path == '/v1/trips/demo-bookings') {
      final bookings = _bookingsByOwner.putIfAbsent(session.userId, () => {});
      if (request.method == 'GET') {
        return _json({'items': bookings.values.toList().reversed.toList()});
      }
      if (request.method == 'POST') {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        final draft = drafts[body['draftId']];
        if (draft == null) {
          return _json({'title': 'Draft not found'}, statusCode: 404);
        }
        final quoteId = body['quoteId'] as String;
        final existing = bookings[quoteId];
        if (existing != null && existing['draftId'] == draft['id']) {
          return _json(existing, statusCode: 201);
        }
        final quote = draft['demoQuote'] as Map<String, dynamic>?;
        if (quote == null ||
            quote['id'] != quoteId ||
            !DateTime.parse(quote['expiresAt'] as String)
                .isAfter(DateTime.now())) {
          return _json({'title': 'Request a current quote'}, statusCode: 409);
        }
        final booking = {
          'id': 'demo-booking-${bookings.length + 1}',
          'draftId': draft['id'],
          'title': draft['title'],
          'status': 'pending_confirmation',
          'services': <Map<String, dynamic>>[
            for (final kind in [
              'flights',
              'stay',
              if ((quote['activitiesTotalEgp'] as int) > 0) 'activities'
            ])
              {
                'id': 'demo-booking-${bookings.length + 1}-$kind',
                'kind': kind,
                'status': 'pending_confirmation',
                'document': {'available': false},
                'confirmedAt': null,
              },
          ],
          'quote': quote,
          'constraints': draft['constraints'],
          'createdAt': DateTime.now().toUtc().toIso8601String(),
        };
        bookings[quoteId] = booking;
        return _json(booking, statusCode: 201);
      }
    }
    if (path == _draftPath) {
      if (request.method == 'GET') {
        return _json({'items': drafts.values.toList()});
      }
      if (request.method == 'POST') {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        final requestKey = body['clientRequestKey'];
        for (final draft in drafts.values) {
          if (requestKey != null && draft['clientRequestKey'] == requestKey) {
            return _json(draft, statusCode: 201);
          }
        }
        final id = 'demo-draft-${drafts.length + 1}';
        final now = DateTime.now().toUtc().toIso8601String();
        final draft = {
          ...body,
          'id': id,
          'status': 'draft',
          'createdAt': now,
          'updatedAt': now,
        };
        drafts[id] = draft;
        return _json(draft, statusCode: 201);
      }
    }
    if (path.startsWith('$_draftPath/')) {
      final segments = request.url.pathSegments;
      final draft = drafts[segments[3]];
      if (draft != null) {
        if (segments.length == 5 && segments.last == 'quote') {
          if (request.method == 'POST') {
            final body = request.body.isEmpty
                ? const <String, dynamic>{}
                : jsonDecode(request.body) as Map<String, dynamic>;
            final expected = body['expectedConstraints'];
            if (expected != null &&
                jsonEncode(expected) != jsonEncode(draft['constraints'])) {
              return _json({'title': 'The saved draft changed'},
                  statusCode: 409);
            }
            return _createQuote(draft);
          }
          final quote = draft['demoQuote'] as Map<String, dynamic>?;
          if (request.method == 'GET' &&
              quote != null &&
              DateTime.parse(quote['expiresAt'] as String)
                  .isAfter(DateTime.now())) {
            return _json(quote);
          }
          return _json({'title': 'Current quote not found'}, statusCode: 404);
        }
        if (request.method == 'GET') return _json(draft);
        if (request.method == 'PATCH') {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          draft.addAll(body);
          draft.remove('demoQuote');
          draft['updatedAt'] = DateTime.now().toUtc().toIso8601String();
          return _json(draft);
        }
      }
    }
    return _json({'title': 'Not found'}, statusCode: 404);
  }

  http.Response _createQuote(Map<String, dynamic> draft) {
    final constraints = draft['constraints'] as Map<String, dynamic>?;
    final snapshot =
        constraints == null ? null : tryParseUbudTripPreviewDraft(constraints);
    final flight = snapshot == null ? null : demoFlightById(snapshot.flightId);
    final hotel = snapshot == null ? null : demoHotelBySlug(snapshot.hotelSlug);
    if (snapshot == null || flight == null || hotel == null) {
      return _json({'title': 'Draft has no quoteable selections'},
          statusCode: 400);
    }
    final travelers = snapshot.answers.travelerCount!;
    final nights = snapshot.answers.nights!;
    final estimate = calculateTripDemoEstimate(
      travelerCount: travelers,
      nights: nights,
      budgetEgp: snapshot.answers.budgetEgp!,
      flight: flight,
      hotelTier: hotel.tier,
      selectedActivityRatesPerTraveler: snapshot.includedActivitySlugs.map(
        (slug) => demoActivityRateForSlug(slug) ?? 0,
      ),
    );
    final now = DateTime.now().toUtc();
    final id = draft['id'];
    final quote = {
      'id': '$id-quote-${now.microsecondsSinceEpoch}',
      'draftId': id,
      'currency': 'EGP',
      'source': 'demo',
      'rateVersion': 'ubud-demo-v1',
      'travelerCount': travelers,
      'nights': nights,
      'flightTotalEgp': estimate.flightTotalEgp,
      'lodgingTotalEgp': estimate.lodgingTotalEgp,
      'activitiesTotalEgp': estimate.activitiesTotalEgp,
      'totalEgp': estimate.totalEgp,
      'createdAt': now.toIso8601String(),
      'expiresAt': now.add(const Duration(minutes: 30)).toIso8601String(),
    };
    draft['demoQuote'] = quote;
    return _json(quote, statusCode: 201);
  }
}

http.Response _page(Map<String, String> query, List<Object> items) {
  final offset = int.tryParse(query['offset'] ?? '') ?? 0;
  final limit = int.tryParse(query['limit'] ?? '') ?? 20;
  return _json({
    'items': items.skip(offset).take(limit).toList(),
    'total': items.length,
    'limit': limit,
    'offset': offset,
  });
}

http.Response _json(Object body, {int statusCode = 200}) => http.Response(
      jsonEncode(body),
      statusCode,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );
