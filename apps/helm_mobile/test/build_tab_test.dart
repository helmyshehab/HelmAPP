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

Map<String, dynamic> _quoteJson(String draftId) => {
      'id': '55555555-5555-4555-8555-555555555555',
      'draftId': draftId,
      'currency': 'EGP',
      'source': 'demo',
      'rateVersion': 'ubud-demo-v2',
      'travelerCount': 1,
      'nights': 2,
      'flightTotalEgp': 0,
      'lodgingTotalEgp': 0,
      'activitiesTotalEgp': 0,
      'transferTotalEgp': 0,
      'totalEgp': 0,
      'createdAt': '2026-01-01T00:00:00.000Z',
      'expiresAt': '2026-01-01T01:00:00.000Z',
    };

Map<String, dynamic> _bookingJson({
  required String id,
  required String draftId,
  required String status,
}) =>
    {
      'id': id,
      'draftId': draftId,
      'title': 'Paid journey',
      'status': status,
      'services': <Map<String, dynamic>>[],
      'quote': _quoteJson(draftId),
      'constraints': <String, dynamic>{},
      'createdAt': '2026-01-03T00:00:00.000Z',
    };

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
    if (request.url.path.endsWith('/demo-bookings') &&
        request.method == 'GET') {
      return _json({'items': <Map<String, dynamic>>[]});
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
    final client = HelmApiClient(
        baseUrl: 'https://api.test', httpClient: _emptyDraftsClient());

    await _pumpBuild(tester, auth: auth, client: client);

    expect(find.text('THE ART OF TRAVEL'), findsOneWidget);
    expect(find.text('Somewhere in your dreams.'), findsOneWidget);
    expect(find.text("Let's make it a journey."), findsOneWidget);
    expect(find.text('Create my journey'), findsOneWidget);
    expect(find.text('Where does your money take you?'), findsNothing);
    expect(find.byKey(const Key('build-money-takes-you')), findsNothing);
    expect(find.byIcon(Icons.arrow_forward), findsOneWidget);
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
      if (request.url.path.endsWith('/demo-bookings') &&
          request.method == 'GET') {
        return _json({'items': <Map<String, dynamic>>[]});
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
    final client = HelmApiClient(
        baseUrl: 'https://api.test', httpClient: _emptyDraftsClient());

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

  testWidgets('Build clears draft list when the account changes',
      (tester) async {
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
      if (request.url.path.endsWith('/demo-bookings') &&
          request.method == 'GET') {
        final token = request.headers['authorization'];
        if (token == 'Bearer token-a') {
          return _json({
            'items': [
              {
                'id': 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                'draftId': '22222222-2222-4222-8222-222222222222',
                'title': 'Paid A',
                'status': 'confirmed',
                'services': <Map<String, dynamic>>[],
                'quote': _quoteJson('22222222-2222-4222-8222-222222222222'),
                'constraints': <String, dynamic>{},
                'createdAt': '2026-01-03T00:00:00.000Z',
              },
            ],
          });
        }
        return _json({'items': <Map<String, dynamic>>[]});
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        listCalls += 1;
        final token = request.headers['authorization'];
        if (token == 'Bearer token-a') {
          return _json({
            'items': [
              _draftJson(
                id: '22222222-2222-4222-8222-222222222222',
                title: 'Paid A journey',
              ),
              _draftJson(
                id: '11111111-1111-4111-8111-111111111111',
                title: 'Account A draft',
              ),
            ],
          });
        }
        return _json({
          'items': [
            _draftJson(
              id: '33333333-3333-4333-8333-333333333333',
              title: 'Account B draft',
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
    expect(find.text('Paid A journey'), findsNothing);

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
        if (request.url.path.endsWith('/demo-bookings') &&
            request.method == 'GET') {
          return _json({'items': <Map<String, dynamic>>[]});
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
        initial:
            const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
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

  testWidgets('Your journeys hides paid drafts and reopens an unpaid one',
      (tester) async {
    const unpaidId = '11111111-1111-4111-8111-111111111111';
    const pendingId = '22222222-2222-4222-8222-222222222222';
    const confirmedId = '33333333-3333-4333-8333-333333333333';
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
      if (request.url.path.endsWith('/demo-bookings') &&
          request.method == 'GET') {
        return _json({
          'items': [
            _bookingJson(
              id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
              draftId: pendingId,
              status: 'pending_confirmation',
            ),
            _bookingJson(
              id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
              draftId: confirmedId,
              status: 'confirmed',
            ),
          ],
        });
      }
      if (request.method == 'GET' &&
          request.url.path.endsWith('/drafts/$unpaidId')) {
        return _json(_draftJson(id: unpaidId, title: 'Unpaid journey'));
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        return _json({
          'items': [
            _draftJson(id: unpaidId, title: 'Unpaid journey'),
            _draftJson(id: pendingId, title: 'Pending payment journey'),
            _draftJson(id: confirmedId, title: 'Confirmed journey'),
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

    expect(find.text('Unpaid journey'), findsOneWidget);
    expect(find.text('Pending payment journey'), findsNothing);
    expect(find.text('Confirmed journey'), findsNothing);
    expect(find.byKey(Key('build-draft-$unpaidId')), findsOneWidget);

    await tester.tap(find.byKey(Key('build-draft-$unpaidId')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    expect(find.byType(DraftEditorScreen), findsOneWidget);

    auth.dispose();
  });

  testWidgets('all paid drafts use the empty journeys state', (tester) async {
    const paidId = '22222222-2222-4222-8222-222222222222';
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
      if (request.url.path.endsWith('/demo-bookings') &&
          request.method == 'GET') {
        return _json({
          'items': [
            _bookingJson(
              id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
              draftId: paidId,
              status: 'confirmed',
            ),
          ],
        });
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        return _json({
          'items': [
            _draftJson(id: paidId, title: 'Paid only'),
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

    expect(find.text('Paid only'), findsNothing);
    expect(find.byKey(const Key('build-empty')), findsOneWidget);
    expect(find.text('No saved journeys yet'), findsOneWidget);
    expect(find.text('Your journeys'), findsOneWidget);

    auth.dispose();
  });

  testWidgets('booking lookup failure retries instead of listing drafts',
      (tester) async {
    var bookingAttempts = 0;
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
      if (request.url.path.endsWith('/demo-bookings') &&
          request.method == 'GET') {
        bookingAttempts += 1;
        if (bookingAttempts == 1) return http.Response('boom', 500);
        return _json({'items': <Map<String, dynamic>>[]});
      }
      if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
        return _json({
          'items': [
            _draftJson(
              id: '11111111-1111-4111-8111-111111111111',
              title: 'Hidden until bookings load',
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

    expect(find.text('Hidden until bookings load'), findsNothing);
    expect(find.byKey(const Key('build-failure')), findsOneWidget);
    expect(find.byKey(const Key('build-retry')), findsOneWidget);

    await tester.ensureVisible(find.byKey(const Key('build-retry')));
    await tester.tap(find.byKey(const Key('build-retry')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));

    expect(find.text('Hidden until bookings load'), findsOneWidget);
    expect(find.byKey(const Key('build-draft-list')), findsOneWidget);
    expect(bookingAttempts, 2);

    auth.dispose();
  });

  group('Your journeys swipe-to-delete', () {
    const draftId = '11111111-1111-4111-8111-111111111111';

    MockClient draftsClient({
      Future<http.Response> Function(http.Request request)? onDelete,
    }) {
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
        if (request.url.path.endsWith('/demo-bookings') &&
            request.method == 'GET') {
          return _json({'items': <Map<String, dynamic>>[]});
        }
        if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
          return _json({
            'items': [
              _draftJson(id: draftId, title: 'Swipe draft'),
            ],
          });
        }
        if (request.method == 'DELETE' &&
            request.url.path.endsWith('/drafts/$draftId')) {
          if (onDelete != null) return onDelete(request);
          return http.Response('', 204);
        }
        return http.Response(
          'unexpected ${request.method} ${request.url}',
          500,
        );
      });
    }

    Future<void> revealDelete(
      WidgetTester tester, {
      Offset delta = const Offset(-96, 0),
    }) async {
      final row = find.byKey(Key('build-draft-$draftId'));
      await tester.ensureVisible(row);
      await tester.drag(row, delta);
      await tester.pumpAndSettle();
    }

    Future<void> tapRevealedDelete(WidgetTester tester) async {
      final delete = find.byKey(Key('build-draft-delete-$draftId'));
      await tester.ensureVisible(delete);
      await tester.tap(delete);
      await tester.pumpAndSettle();
    }

    testWidgets('hides permanent trash and reveals Delete on partial swipe',
        (tester) async {
      final auth = FakeTravelerAuth(
        initial:
            const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
      );
      final client = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: draftsClient(),
      );

      await _pumpBuild(tester, auth: auth, client: client);

      expect(find.byIcon(Icons.delete_outline), findsNothing);
      expect(find.byKey(const Key('build-delete-confirm')), findsNothing);

      await revealDelete(tester);

      expect(find.byKey(Key('build-draft-delete-$draftId')), findsOneWidget);
      expect(find.text('Delete'), findsOneWidget);
      // Revealed Delete is hittable.
      await tapRevealedDelete(tester);
      expect(find.byKey(const Key('build-delete-confirm')), findsOneWidget);
      expect(find.byKey(Key('build-draft-$draftId')), findsOneWidget);

      auth.dispose();
    });

    testWidgets('Delete action opens HELM confirmation copy', (tester) async {
      final auth = FakeTravelerAuth(
        initial:
            const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
      );
      final client = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: draftsClient(),
      );

      await _pumpBuild(tester, auth: auth, client: client);
      await revealDelete(tester);
      await tapRevealedDelete(tester);

      expect(find.byKey(const Key('build-delete-confirm')), findsOneWidget);
      expect(find.text('Delete this draft?'), findsOneWidget);
      expect(
        find.text(
          'Are you sure you want to delete this draft? '
          'This action cannot be undone.',
        ),
        findsOneWidget,
      );
      expect(find.byKey(const Key('build-delete-cancel')), findsOneWidget);
      expect(find.text('Cancel'), findsOneWidget);
      expect(
        find.byKey(const Key('build-delete-confirm-button')),
        findsOneWidget,
      );
      expect(find.text('Delete draft'), findsOneWidget);

      auth.dispose();
    });

    testWidgets('Cancel restores the row without calling delete',
        (tester) async {
      var deleteCalls = 0;
      final auth = FakeTravelerAuth(
        initial:
            const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
      );
      final client = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: draftsClient(
          onDelete: (_) async {
            deleteCalls += 1;
            return http.Response('', 204);
          },
        ),
      );

      await _pumpBuild(tester, auth: auth, client: client);
      await revealDelete(tester);
      await tapRevealedDelete(tester);
      await tester.tap(find.byKey(const Key('build-delete-cancel')));
      await tester.pumpAndSettle();

      expect(deleteCalls, 0);
      expect(find.byKey(const Key('build-delete-confirm')), findsNothing);
      expect(find.text('Swipe draft'), findsOneWidget);
      expect(find.byKey(Key('build-draft-$draftId')), findsOneWidget);

      auth.dispose();
    });

    testWidgets('Confirm deletes via API and removes the row', (tester) async {
      var deleteCalls = 0;
      final auth = FakeTravelerAuth(
        initial:
            const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
      );
      final client = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: draftsClient(
          onDelete: (_) async {
            deleteCalls += 1;
            return http.Response('', 204);
          },
        ),
      );

      await _pumpBuild(tester, auth: auth, client: client);
      await revealDelete(tester);
      await tapRevealedDelete(tester);
      await tester.tap(find.byKey(const Key('build-delete-confirm-button')));
      await tester.pumpAndSettle();

      expect(deleteCalls, 1);
      expect(find.text('Swipe draft'), findsNothing);
      expect(find.byKey(Key('build-delete-success-$draftId')), findsOneWidget);
      expect(find.byKey(const Key('build-empty')), findsOneWidget);

      auth.dispose();
    });

    testWidgets('Failed delete restores the row and shows the error',
        (tester) async {
      final auth = FakeTravelerAuth(
        initial:
            const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
      );
      final client = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: draftsClient(
          onDelete: (_) async => http.Response('boom', 500),
        ),
      );

      await _pumpBuild(tester, auth: auth, client: client);
      await revealDelete(tester);
      await tapRevealedDelete(tester);
      await tester.tap(find.byKey(const Key('build-delete-confirm-button')));
      await tester.pumpAndSettle();

      expect(find.text('Swipe draft'), findsOneWidget);
      expect(find.byKey(Key('build-delete-error-$draftId')), findsOneWidget);
      expect(
        find.text('Could not delete this journey. Tap Delete to retry.'),
        findsOneWidget,
      );

      auth.dispose();
    });

    testWidgets('full swipe opens confirmation without deleting yet',
        (tester) async {
      var deleteCalls = 0;
      final auth = FakeTravelerAuth(
        initial:
            const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
      );
      final client = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: draftsClient(
          onDelete: (_) async {
            deleteCalls += 1;
            return http.Response('', 204);
          },
        ),
      );

      await _pumpBuild(tester, auth: auth, client: client);
      await tester.drag(
        find.byKey(Key('build-draft-$draftId')),
        const Offset(-280, 0),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('build-delete-confirm')), findsOneWidget);
      expect(deleteCalls, 0);
      expect(find.text('Swipe draft'), findsOneWidget);

      auth.dispose();
    });

    testWidgets('row tap still opens the draft when closed', (tester) async {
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
        if (request.url.path.endsWith('/demo-bookings') &&
            request.method == 'GET') {
          return _json({'items': <Map<String, dynamic>>[]});
        }
        if (request.method == 'GET' &&
            request.url.path.endsWith('/drafts/$draftId')) {
          return _json(_draftJson(id: draftId, title: 'Swipe draft'));
        }
        if (request.url.path.endsWith('/drafts') && request.method == 'GET') {
          return _json({
            'items': [
              _draftJson(id: draftId, title: 'Swipe draft'),
            ],
          });
        }
        return http.Response('unexpected', 500);
      });
      final auth = FakeTravelerAuth(
        initial:
            const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
      );
      final client =
          HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);

      await _pumpBuild(tester, auth: auth, client: client);
      await tester.tap(find.byKey(Key('build-draft-$draftId')));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));

      expect(find.byType(DraftEditorScreen), findsOneWidget);

      auth.dispose();
    });

    testWidgets('works in dark theme and RTL', (tester) async {
      final auth = FakeTravelerAuth(
        initial:
            const TravelerSession(userId: 'user-a', accessToken: 'token-a'),
      );
      final client = HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: draftsClient(),
      );

      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        MaterialApp(
          theme: HelmTheme.dark(),
          home: Directionality(
            textDirection: TextDirection.rtl,
            child: Scaffold(
              body: BuildTab(auth: auth, apiClient: client),
            ),
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));

      expect(find.byIcon(Icons.delete_outline), findsNothing);

      await revealDelete(tester, delta: const Offset(96, 0));
      await tapRevealedDelete(tester);

      expect(find.text('Delete this draft?'), findsOneWidget);
      expect(find.text('Delete draft'), findsOneWidget);

      auth.dispose();
    });
  });
}
