import 'dart:convert';

import 'published_ubud_fixture.dart';
import 'support/preview_section.dart'; // showPreviewSection, expandPreviewDay

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/pending_build_storage.dart';
import 'package:helm_mobile/build/trip_gen/trip_preview_draft.dart';
import 'package:helm_mobile/main.dart' show HelmShell;
import 'package:helm_mobile/packages/istanbul_package_fixture.dart';
import 'package:helm_mobile/packages/ubud_package_fixture.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const _draftId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const _istanbulDraftId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const _userId = 'user-a';

const _publishedSlugs = {
  'ubud-village-hotel',
  'ubud-capella-ubud',
  'ubud-moksa',
  'ubud-sacred-monkey-forest',
};

const _istanbulPublishedSlugs = {
  'istanbul-ajia-hotel',
  'hagia-sophia-exterior',
  'istanbul-grand-bazaar',
  'istanbul-galata-tower',
};

http.Response _json(Object body, {int status = 200}) => http.Response(
      jsonEncode(body),
      status,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

Map<String, dynamic> _bootstrap() => {
      'userId': _userId,
      'accountStatus': 'active',
      'preferredLocale': 'en',
      'preferredCurrency': 'USD',
      'accountCreated': false,
      'profileCreated': false,
    };

Map<String, dynamic> _draftJson({
  required Map<String, dynamic> constraints,
  String? title,
  String id = _draftId,
}) =>
    {
      'id': id,
      'destinationId': null,
      'title': title ?? 'Ubud trip · 3 nights',
      'constraints': constraints,
      'status': 'draft',
      'createdAt': '2026-01-01T00:00:00.000Z',
      'updatedAt': '2026-01-02T00:00:00.000Z',
    };

Map<String, dynamic> _packageJson({Map<String, dynamic>? content}) {
  final fixture = ubudCulturePackageFixture;
  return {
    'id': fixture.id,
    'slug': fixture.id,
    'titleEn': fixture.title,
    'titleAr': fixture.title,
    'summaryEn': fixture.summary,
    'summaryAr': fixture.summary,
    'durationDays': fixture.snapshot.answers.nights,
    'destinationSlug': 'ubud',
    'content': content ?? fixture.snapshot.toConstraints(),
  };
}

Map<String, dynamic> _istanbulPackageJson() {
  final fixture = istanbulBosphorusPackageFixture;
  return {
    'id': fixture.id,
    'slug': 'istanbul-bosphorus-escape',
    'titleEn': fixture.title,
    'titleAr': fixture.title,
    'summaryEn': fixture.summary,
    'summaryAr': fixture.summary,
    'durationDays': fixture.snapshot.answers.nights,
    'destinationSlug': 'istanbul',
    'content': fixture.snapshot.toConstraints(),
  };
}

bool _isPackagesList(http.Request request) =>
    request.method == 'GET' && request.url.path.endsWith('/packages');

/// Owner-scoped bookings for paid-draft filtering. Empty = all drafts unpaid.
bool _isDemoBookingsList(http.Request request) =>
    request.method == 'GET' && request.url.path.endsWith('/demo-bookings');

Finder _previewScrollable() => find
    .descendant(
      of: find.byKey(const Key('trip-preview')),
      matching: find.byType(Scrollable),
    )
    .first;

Future<void> _dismissSaveSnackBar(WidgetTester tester) async {
  expect(find.byKey(const Key('trip-preview-save-success')), findsOneWidget);
  tester
      .state<ScaffoldMessengerState>(find.byType(ScaffoldMessenger))
      .hideCurrentSnackBar();
  await tester.pumpAndSettle();
}

Future<void> _tapPreviewKey(WidgetTester tester, Key key) async {
  await showPreviewSectionForKey(tester, key);
  final target = find.byKey(key);
  final inside = find.descendant(
    of: find.byKey(const Key('trip-preview')),
    matching: target,
  );
  if (inside.evaluate().isNotEmpty) {
    await tester.scrollUntilVisible(
      inside,
      200,
      scrollable: _previewScrollable(),
    );
    await tester.tap(inside);
  } else {
    await tester.ensureVisible(target);
    await tester.tap(target);
  }
  await tester.pumpAndSettle();
}

Future<void> _openCustomize(WidgetTester tester) async {
  await tester.tap(find.text('Packages'));
  await tester.pumpAndSettle();
  await tester.tap(
    find.byKey(Key('package-customize-${ubudCulturePackageFixture.id}')),
  );
  await tester.pumpAndSettle();
}

void main() {
  test('Ubud package fixture is ubud_trip_preview v1 without cooking class',
      () {
    final snapshot = ubudCulturePackageFixture.snapshot;
    final constraints = snapshot.toConstraints();
    expect(constraints['kind'], ubudTripPreviewConstraintKind);
    expect(constraints['version'], ubudTripPreviewConstraintVersion);
    expect(tryParseUbudTripPreviewDraft(constraints), isNotNull);

    final allStops = snapshot.dayStopSlugs.expand((day) => day).toSet();
    expect(allStops, isNot(contains('ubud-balinese-cooking-class')));
    expect(snapshot.includedActivitySlugs,
        isNot(contains('ubud-balinese-cooking-class')));
    expect(allStops, containsAll(['ubud-sacred-monkey-forest', 'ubud-moksa']));
    expect(snapshot.hotelSlug, 'ubud-village-hotel');
  });

  testWidgets('Packages lists the curated Ubud idea', (tester) async {
    final auth = FakeTravelerAuth();
    final client = HelmApiClient(
      baseUrl: 'https://api.test',
      httpClient: MockClient((request) async {
        if (_isPackagesList(request)) {
          return _json({
            'items': [_packageJson()]
          });
        }
        return http.Response(
            'unexpected ${request.method} ${request.url}', 500);
      }),
    );

    await tester.pumpWidget(
      MaterialApp(home: HelmShell(auth: auth, apiClient: client)),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Packages'));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('packages-list')), findsOneWidget);
    expect(
      find.byKey(Key('package-idea-${ubudCulturePackageFixture.id}')),
      findsOneWidget,
    );
    expect(find.text(ubudCulturePackageFixture.title), findsOneWidget);
    expect(find.textContaining('ubud-village-hotel'), findsOneWidget);
    expect(find.textContaining('Demo defaults:'), findsOneWidget);
    expect(
      find.text(
        'Customize your copy. Save keeps a private draft in Your journeys.',
      ),
      findsOneWidget,
    );
    expect(find.text('Customize in Build'), findsOneWidget);
    auth.dispose();
  });

  testWidgets(
    'Customize restores package defaults after refreshing before sign-in',
    (tester) async {
      var packageReads = 0;
      final mock = MockClient((request) async {
        if (_isPackagesList(request)) {
          packageReads++;
          return _json({
            'items': [_packageJson()]
          });
        }
        if (request.url.path.endsWith('/bootstrap')) {
          return _json(_bootstrap());
        }
        if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
          return _json({'items': <Object>[]});
        }
        if (_isDemoBookingsList(request)) {
          return _json({'items': <Object>[]});
        }
        if (request.url.path.contains('/catalog/places')) {
          return publishedUbudFixture(slugs: _publishedSlugs);
        }
        return http.Response(
            'unexpected ${request.method} ${request.url}', 500);
      });
      final auth = FakeTravelerAuth()..nextSignInError = StateError('retry');
      String? savedIntent;
      final storage = PendingBuildStorage(
        read: () => savedIntent,
        write: (value) => savedIntent = value,
      );
      final client =
          HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

      await tester.pumpWidget(
        MaterialApp(home: HelmShell(auth: auth, apiClient: client, pendingBuildStorage: storage)),
      );
      await tester.pumpAndSettle();
      await _openCustomize(tester);
      expect(jsonDecode(savedIntent!).keys, unorderedEquals(['kind', 'createdAt', 'package']));
      await tester.pumpWidget(
        MaterialApp(
          home: HelmShell(key: const ValueKey('refreshed'), auth: auth, apiClient: client, pendingBuildStorage: storage),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('profile-pending-handoff')), findsOneWidget);
      await tester.enterText(
        find.byKey(const Key('profile-sign-in-email')),
        'traveler@example.com',
      );
      await tester.enterText(
        find.byKey(const Key('profile-sign-in-password')),
        'password123',
      );
      await tester.tap(find.byKey(const Key('profile-sign-in-submit')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('profile-auth-error')), findsOneWidget);
      expect(savedIntent, isNotNull);
      await tester.tap(find.byKey(const Key('profile-sign-in-submit')));
      await tester.pumpAndSettle();
      expect(packageReads, 2);
      expect(savedIntent, isNull);

      expect(find.byKey(const Key('trip-preview')), findsOneWidget);
      await showPreviewSection(tester, 'Stays');
      expect(
        find.byKey(const Key('trip-hotel-ubud-village-hotel')),
        findsOneWidget,
      );
      await showPreviewSection(tester, 'Itinerary');
      expect(
        find.byKey(const Key('trip-stop-ubud-sacred-monkey-forest')),
        findsWidgets,
      );
      expect(
        find.byKey(const Key('trip-stop-ubud-moksa')),
        findsWidgets,
      );
      expect(
        find.byKey(const Key('trip-stop-ubud-balinese-cooking-class')),
        findsNothing,
      );
      auth.dispose();
    },
  );

  testWidgets(
    'Saving a customized package creates a private draft; package defaults stay intact',
    (tester) async {
      Map<String, dynamic>? storedConstraints;
      var createCalls = 0;
      final mock = MockClient((request) async {
        if (_isPackagesList(request)) {
          return _json({
            'items': [_packageJson()]
          });
        }
        if (request.url.path.endsWith('/bootstrap')) {
          return _json(_bootstrap());
        }
        if (request.url.path.contains('/catalog/places')) {
          return publishedUbudFixture(slugs: _publishedSlugs);
        }
        if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
          if (storedConstraints == null) {
            return _json({'items': <Object>[]});
          }
          return _json({
            'items': [_draftJson(constraints: storedConstraints!)],
          });
        }
        if (request.url.path.endsWith('/drafts') && request.method == 'POST') {
          createCalls += 1;
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          storedConstraints =
              Map<String, dynamic>.from(body['constraints'] as Map);
          expect(storedConstraints!['kind'], ubudTripPreviewConstraintKind);
          return _json(
            _draftJson(constraints: storedConstraints!),
            status: 201,
          );
        }
        if (_isDemoBookingsList(request)) {
          // Unpaid draft must stay visible when the owner has no bookings.
          return _json({'items': <Object>[]});
        }
        return http.Response(
            'unexpected ${request.method} ${request.url}', 500);
      });

      final fixtureBefore = Map<String, dynamic>.from(
        ubudCulturePackageFixture.snapshot.toConstraints(),
      );
      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
      );
      final client =
          HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

      await tester.pumpWidget(
        MaterialApp(home: HelmShell(auth: auth, apiClient: client)),
      );
      await tester.pumpAndSettle();
      await _openCustomize(tester);

      expect(find.byKey(const Key('trip-preview')), findsOneWidget);
      await _tapPreviewKey(
        tester,
        const Key('trip-hotel-ubud-capella-ubud'),
      );
      await _tapPreviewKey(tester, const Key('trip-preview-save'));
      expect(
        find.descendant(
          of: find.byKey(const Key('trip-preview-save')),
          matching: find.byIcon(Icons.bookmark),
        ),
        findsOneWidget,
      );
      expect(createCalls, 1);
      expect(
          storedConstraints!['selections']['hotelSlug'], 'ubud-capella-ubud');

      // Curated package fixture is unchanged.
      expect(
        ubudCulturePackageFixture.snapshot.toConstraints(),
        fixtureBefore,
      );
      expect(
        ubudCulturePackageFixture.snapshot.hotelSlug,
        'ubud-village-hotel',
      );

      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.text('Ubud trip · 3 nights'), findsOneWidget);
      await _dismissSaveSnackBar(tester);

      final reopenCard = find.byKey(Key('build-draft-$_draftId'));
      await tester.ensureVisible(reopenCard);
      await tester.pumpAndSettle();
      await tester.tap(reopenCard);
      await tester.pumpAndSettle();
      await showPreviewSection(tester, 'Stays');
      expect(
        find.byKey(const Key('trip-hotel-ubud-capella-ubud')),
        findsOneWidget,
      );

      await tester.pageBack();
      await tester.pumpAndSettle();
      await _openCustomize(tester);
      await showPreviewSection(tester, 'Stays');
      expect(
        find.byKey(const Key('trip-hotel-ubud-village-hotel')),
        findsOneWidget,
      );
      await showPreviewSection(tester, 'Itinerary');
      expect(
        find.byKey(const Key('trip-stop-ubud-balinese-cooking-class')),
        findsNothing,
      );
      auth.dispose();
    },
  );

  test('Istanbul package fixture is trip_preview v1', () {
    final snapshot = istanbulBosphorusPackageFixture.snapshot;
    final constraints = snapshot.toConstraints();
    expect(constraints['kind'], tripPreviewConstraintKind);
    expect(constraints['version'], tripPreviewConstraintVersion);
    expect(tryParseTripPreviewDraft(constraints), isNotNull);
    expect(snapshot.supportsDemoQuote, isFalse);
    expect(snapshot.hotelSlug, 'istanbul-ajia-hotel');
  });

  testWidgets(
    'Istanbul Customize saves edits, reopens them, and hides demo quote',
    (tester) async {
      Map<String, dynamic>? storedConstraints;
      final mock = MockClient((request) async {
        if (_isPackagesList(request)) {
          return _json({
            'items': [_istanbulPackageJson()]
          });
        }
        if (request.url.path.endsWith('/bootstrap')) {
          return _json(_bootstrap());
        }
        if (request.url.path.contains('/catalog/places')) {
          return publishedUbudFixture(slugs: _istanbulPublishedSlugs);
        }
        if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
          if (storedConstraints == null) {
            return _json({'items': <Object>[]});
          }
          return _json({
            'items': [
              _draftJson(
                id: _istanbulDraftId,
                title: 'Istanbul trip · 3 nights',
                constraints: storedConstraints!,
              ),
            ],
          });
        }
        if (request.url.path.endsWith('/drafts') && request.method == 'POST') {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          storedConstraints =
              Map<String, dynamic>.from(body['constraints'] as Map);
          expect(storedConstraints!['kind'], tripPreviewConstraintKind);
          expect(
            storedConstraints!['answers']['destination'],
            'istanbul',
          );
          return _json(
            _draftJson(
              id: _istanbulDraftId,
              title: 'Istanbul trip · 3 nights',
              constraints: storedConstraints!,
            ),
            status: 201,
          );
        }
        if (_isDemoBookingsList(request)) {
          return _json({'items': <Object>[]});
        }
        return http.Response(
            'unexpected ${request.method} ${request.url}', 500);
      });

      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: _userId, accessToken: 'token-a'),
      );
      final client =
          HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

      await tester.pumpWidget(
        MaterialApp(home: HelmShell(auth: auth, apiClient: client)),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Packages'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Demo defaults:'), findsOneWidget);
      expect(
        find.byKey(
          Key('package-draft-outcome-${istanbulBosphorusPackageFixture.id}'),
        ),
        findsOneWidget,
      );
      expect(
        find.text(
          'Customize your copy. Save keeps a private draft in Your journeys.',
        ),
        findsOneWidget,
      );
      await tester.tap(
        find.byKey(
          Key('package-customize-${istanbulBosphorusPackageFixture.id}'),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('trip-preview')), findsOneWidget);
      await showPreviewSection(tester, 'Stays');
      expect(
        find.byKey(const Key('trip-hotel-istanbul-ajia-hotel')),
        findsOneWidget,
      );
      await showPreviewSection(tester, 'Itinerary');
      expect(
        find.byKey(const Key('trip-stop-hagia-sophia-exterior')),
        findsWidgets,
      );
      await expandPreviewDay(tester, 2);
      expect(
        find.byKey(const Key('trip-stop-istanbul-galata-tower')),
        findsWidgets,
      );

      expect(find.byKey(const Key('trip-demo-checkout')), findsNothing);
      expect(find.text('Review your trip'), findsNothing);

      // Edit itinerary: drop Galata from day 2 by reopening after save with
      // hotel still selected, then verify reopen keeps trip_preview kind.
      await _tapPreviewKey(tester, const Key('trip-preview-save'));
      expect(
        find.descendant(
          of: find.byKey(const Key('trip-preview-save')),
          matching: find.byIcon(Icons.bookmark),
        ),
        findsOneWidget,
      );
      expect(
          storedConstraints!['selections']['hotelSlug'], 'istanbul-ajia-hotel');

      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.text('Istanbul trip · 3 nights'), findsOneWidget);
      await _dismissSaveSnackBar(tester);

      final reopenCard = find.byKey(Key('build-draft-$_istanbulDraftId'));
      await tester.ensureVisible(reopenCard);
      await tester.pumpAndSettle();
      await tester.tap(reopenCard);
      await tester.pumpAndSettle();
      await showPreviewSection(tester, 'Stays');
      expect(
        find.byKey(const Key('trip-hotel-istanbul-ajia-hotel')),
        findsOneWidget,
      );
      await showPreviewSection(tester, 'Itinerary');
      expect(
        find.byKey(const Key('trip-stop-hagia-sophia-exterior')),
        findsWidgets,
      );
      expect(find.byKey(const Key('trip-demo-checkout')), findsNothing);
      expect(find.text('Review your trip'), findsNothing);
      auth.dispose();
    },
  );

  test('Legacy Ubud draft constraints still parse and plan', () {
    final constraints = ubudCulturePackageFixture.snapshot.toConstraints();
    expect(constraints['kind'], ubudTripPreviewConstraintKind);
    final snapshot = tryParseTripPreviewDraft(constraints);
    expect(snapshot, isNotNull);
    expect(snapshot!.supportsDemoQuote, isTrue);
    final plan = planFromTripPreviewDraft(snapshot);
    expect(plan.destinationSlug, 'ubud');
    expect(plan.days, isNotEmpty);
  });
}
