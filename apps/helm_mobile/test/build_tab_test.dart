import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/draft_editor_screen.dart';
import 'package:helm_mobile/build/trip_gen/trip_questionnaire_screen.dart';
import 'package:helm_mobile/tabs/build_tab.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

http.Response _json(Object body, {int status = 200}) => http.Response(
      jsonEncode(body),
      status,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

Map<String, dynamic> _draftJson({
  required String id,
  String? title,
  String updatedAt = '2026-01-02T00:00:00.000Z',
}) =>
    {
      'id': id,
      'destinationId': null,
      'title': title,
      'constraints': <String, dynamic>{},
      'status': 'draft',
      'createdAt': '2026-01-01T00:00:00.000Z',
      'updatedAt': updatedAt,
    };

MockClient _emptyDraftsClient() {
  return MockClient((request) async {
    if (request.url.path.endsWith('/bootstrap')) {
      return _json({
        'userId': 'user-a',
        'accountStatus': 'active',
        'preferredLocale': 'en',
        'preferredCurrency': 'USD',
        'accountCreated': false,
        'profileCreated': false,
      });
    }
    if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
      return _json({'items': <Map<String, dynamic>>[]});
    }
    if (request.url.path.endsWith('/drafts') && request.method == 'POST') {
      return _json(
        _draftJson(id: '11111111-1111-1111-1111-111111111111'),
        status: 201,
      );
    }
    return http.Response('unexpected ${request.method} ${request.url}', 500);
  });
}

Future<void> _pumpBuild(
  WidgetTester tester, {
  required TravelerAuth auth,
  required HelmApiClient client,
  ThemeData? theme,
  Size size = const Size(390, 844),
}) async {
  await tester.binding.setSurfaceSize(size);
  addTearDown(() => tester.binding.setSurfaceSize(null));
  await tester.pumpWidget(
    MaterialApp(
      theme: theme ?? HelmTheme.light(),
      home: Scaffold(
        body: BuildTab(auth: auth, apiClient: client),
      ),
    ),
  );
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 50));
}

void main() {
  testWidgets('Build shows signed-out panel before authentication',
      (tester) async {
    final auth = FakeTravelerAuth();
    final mock = MockClient((_) async => http.Response('unused', 500));
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await _pumpBuild(tester, auth: auth, client: client);

    expect(find.byKey(const Key('build-signed-out')), findsOneWidget);
    expect(find.byKey(const Key('build-landing-eyebrow')), findsOneWidget);
    expect(find.text('THE ART OF TRAVEL'), findsOneWidget);
    expect(find.byKey(const Key('build-landing-headline')), findsOneWidget);
    expect(find.text('Somewhere in your dreams.'), findsOneWidget);
    expect(find.byKey(const Key('build-my-trip')), findsOneWidget);
    expect(find.text('Create my journey'), findsOneWidget);
    expect(find.byKey(const Key('build-guest-handoff-hint')), findsOneWidget);
    expect(find.byKey(const Key('build-create')), findsNothing);
    auth.dispose();
  });

  testWidgets('empty landing keeps distinct Create and New draft actions',
      (tester) async {
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    final client =
        HelmApiClient(baseUrl: 'https://api.test', httpClient: _emptyDraftsClient());

    await _pumpBuild(tester, auth: auth, client: client);

    expect(find.text('THE ART OF TRAVEL'), findsOneWidget);
    expect(find.text('Somewhere in your dreams.'), findsOneWidget);
    expect(find.text("Let's make it a journey."), findsOneWidget);
    expect(find.text('Create my journey'), findsOneWidget);
    expect(find.text('Where does your money take you?'), findsOneWidget);
    expect(find.byKey(const Key('build-money-takes-you')), findsOneWidget);
    expect(find.byIcon(Icons.arrow_forward), findsNWidgets(2));
    expect(find.byKey(const Key('build-demo-disclosure')), findsOneWidget);
    expect(
      find.text('Local planning estimates — demo pricing in EGP, no paid AI.'),
      findsOneWidget,
    );
    expect(find.byKey(const Key('build-journeys-divider')), findsOneWidget);
    expect(find.byKey(const Key('build-journeys-heading')), findsOneWidget);
    expect(find.text('Your journeys'), findsOneWidget);
    expect(find.byKey(const Key('build-empty')), findsOneWidget);
    expect(find.text('No saved journeys yet'), findsOneWidget);
    expect(find.byKey(const Key('build-my-trip')), findsOneWidget);
    expect(find.byKey(const Key('build-create')), findsOneWidget);
    expect(find.byIcon(Icons.add), findsOneWidget);
    expect(find.text('New draft'), findsOneWidget);

    await tester.tap(find.byKey(const Key('build-my-trip')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    expect(find.byType(TripQuestionnaireScreen), findsOneWidget);

    auth.dispose();
  });

  testWidgets('draft cards show human-readable dates, not raw ISO',
      (tester) async {
    final mock = MockClient((request) async {
      if (request.url.path.endsWith('/bootstrap')) {
        return _json({
          'userId': 'user-a',
          'accountStatus': 'active',
          'preferredLocale': 'en',
          'preferredCurrency': 'USD',
          'accountCreated': false,
          'profileCreated': false,
        });
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        return _json({
          'items': [
            _draftJson(
              id: '11111111-1111-1111-1111-111111111111',
              title: 'Ubud trip · 5 nights',
            ),
          ],
        });
      }
      return http.Response('unexpected', 500);
    });
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await _pumpBuild(tester, auth: auth, client: client);

    expect(find.text('Ubud trip · 5 nights'), findsOneWidget);
    expect(find.text('Updated 2 Jan 2026'), findsOneWidget);
    expect(find.textContaining('2026-01-02T00:00:00'), findsNothing);
    expect(
      find.byKey(const Key('build-draft-11111111-1111-1111-1111-111111111111')),
      findsOneWidget,
    );
    expect(find.byIcon(Icons.edit_note_outlined), findsOneWidget);
    expect(find.byKey(const Key('build-create')), findsOneWidget);

    auth.dispose();
  });

  testWidgets('landing fits narrow and wide surfaces in light and dark',
      (tester) async {
    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    final client =
        HelmApiClient(baseUrl: 'https://api.test', httpClient: _emptyDraftsClient());

    for (final theme in [HelmTheme.light(), HelmTheme.dark()]) {
      for (final size in [const Size(320, 640), const Size(1024, 900)]) {
        await _pumpBuild(
          tester,
          auth: auth,
          client: client,
          theme: theme,
          size: size,
        );
        expect(find.text('Create my journey'), findsOneWidget);
        expect(find.byKey(const Key('build-create')), findsOneWidget);
        expect(find.byIcon(Icons.add), findsOneWidget);
        expect(find.byKey(const Key('build-demo-disclosure')), findsOneWidget);
        expect(find.byKey(const Key('build-landing-hero')), findsOneWidget);
        expect(tester.takeException(), isNull);
      }
    }

    auth.dispose();
  });

  testWidgets('Build clears draft list when the account changes', (tester) async {
    var listCalls = 0;
    final mock = MockClient((request) async {
      if (request.url.path.endsWith('/bootstrap')) {
        return _json({
          'userId': 'user-a',
          'accountStatus': 'active',
          'preferredLocale': 'en',
          'preferredCurrency': 'USD',
          'accountCreated': false,
          'profileCreated': false,
        });
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        listCalls += 1;
        final title = listCalls == 1 ? 'Account A draft' : 'Account B draft';
        return _json({
          'items': [
            _draftJson(
              id: '11111111-1111-1111-1111-111111111111',
              title: title,
            ),
          ],
        });
      }
      return http.Response('unexpected ${request.method} ${request.url}', 500);
    });

    final auth = FakeTravelerAuth(
      initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
    );
    final client = HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

    await _pumpBuild(tester, auth: auth, client: client);

    expect(find.text('Account A draft'), findsOneWidget);

    auth.setSession(
      const TravelerSession(userId: 'user-b', accessToken: 'token-b'),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));

    expect(find.text('Account A draft'), findsNothing);
    expect(find.text('Account B draft'), findsOneWidget);
    expect(listCalls, 2);

    auth.dispose();
  });

  testWidgets(
    'stale create after sign-out and same-user sign-in does not open editor',
    (tester) async {
      final createGate = Completer<void>();
      var createCalls = 0;
      final mock = MockClient((request) async {
        if (request.url.path.endsWith('/bootstrap')) {
          return _json({
            'userId': 'user-a',
            'accountStatus': 'active',
            'preferredLocale': 'en',
            'preferredCurrency': 'USD',
            'accountCreated': false,
            'profileCreated': false,
          });
        }
        if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
          return _json({'items': <Map<String, dynamic>>[]});
        }
        if (request.url.path.endsWith('/drafts') && request.method == 'POST') {
          createCalls += 1;
          await createGate.future;
          return _json(
            _draftJson(
              id: '11111111-1111-1111-1111-111111111111',
              title: 'Stale create',
            ),
            status: 201,
          );
        }
        return http.Response(
          'unexpected ${request.method} ${request.url}',
          500,
        );
      });

      final auth = FakeTravelerAuth(
        initial: const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
      );
      final client =
          HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

      await _pumpBuild(tester, auth: auth, client: client);
      expect(find.byKey(const Key('build-empty')), findsOneWidget);

      await tester.tap(find.byKey(const Key('build-create')));
      await tester.pump();

      await auth.signOut();
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      expect(find.byKey(const Key('build-signed-out')), findsOneWidget);

      auth.setSession(
        const TravelerSession(userId: 'user-a', accessToken: 'token-a-again'),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      expect(find.byKey(const Key('build-empty')), findsOneWidget);

      createGate.complete();
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));

      expect(createCalls, 1);
      expect(find.byType(DraftEditorScreen), findsNothing);
      expect(find.byKey(const Key('build-empty')), findsOneWidget);

      auth.dispose();
    },
  );
}
