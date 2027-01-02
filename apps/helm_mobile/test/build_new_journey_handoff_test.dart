import 'dart:convert';

import 'published_ubud_fixture.dart';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/build/pending_build_storage.dart';
import 'package:helm_mobile/build/trip_gen/trip_questionnaire_screen.dart';
import 'package:helm_mobile/main.dart' show HelmShell;
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

http.Response _json(Object body, {int status = 200}) => http.Response(
      jsonEncode(body),
      status,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

HelmApiClient _client() => HelmApiClient(
      baseUrl: 'https://api.test',
      httpClient: MockClient((request) async {
        if (request.url.path.endsWith('/destinations')) {
          return _json({'items': [], 'total': 0, 'limit': 20, 'offset': 0});
        }
        if (request.url.path.endsWith('/packages')) {
          return _json({'items': []});
        }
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
          return _json({'items': []});
        }
        if (request.url.path.endsWith('/demo-bookings')) {
          return _json([]);
        }
        if (request.url.path.endsWith('/trips/requests') ||
            request.url.path.endsWith('/requests')) {
          return _json({'items': []});
        }
        if (request.url.path.contains('/catalog/places') ||
            request.url.path.contains('/places')) {
          return publishedUbudFixture();
        }
        return http.Response('unexpected ${request.method} ${request.url}', 500);
      }),
    );

void main() {
  testWidgets('guest Create my journey opens Profile with pending handoff',
      (tester) async {
    final auth = FakeTravelerAuth();
    await tester.pumpWidget(
      MaterialApp(home: HelmShell(auth: auth, apiClient: _client())),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Build'));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('build-my-trip')), findsOneWidget);
    await tester.tap(find.byKey(const Key('build-my-trip')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('profile-pending-handoff')), findsOneWidget);
    expect(find.byKey(const Key('profile-sign-in-email')), findsOneWidget);
    auth.dispose();
  });

  testWidgets(
    'guest Create my journey resumes questionnaire after Profile sign-in',
    (tester) async {
      final auth = FakeTravelerAuth();
      await tester.pumpWidget(
        MaterialApp(home: HelmShell(auth: auth, apiClient: _client())),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Build'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('build-my-trip')));
      await tester.pumpAndSettle();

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

      expect(find.byType(TripQuestionnaireScreen), findsOneWidget);
      auth.dispose();
    },
  );

  testWidgets('email confirmation resumes the pending Build questionnaire',
      (tester) async {
    final auth = FakeTravelerAuth()..nextSignUpRequiresConfirmation = true;
    addTearDown(auth.dispose);
    String? pendingIntent;
    final storage = PendingBuildStorage(
      read: () => pendingIntent,
      write: (value) => pendingIntent = value,
    );
    Future<void> mountShell(String launch) => tester.pumpWidget(
          MaterialApp(
            home: HelmShell(
              key: ValueKey(launch),
              auth: auth,
              apiClient: _client(),
              pendingBuildStorage: storage,
            ),
          ),
        );
    await mountShell('guest');
    await tester.pumpAndSettle();
    await tester.tap(find.text('Build'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('build-my-trip')));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const Key('profile-switch-to-create-account')));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const Key('profile-sign-in-email')),
      'confirmation@example.com',
    );
    await tester.enterText(
      find.byKey(const Key('profile-sign-in-password')),
      'password123',
    );
    await tester.tap(find.byKey(const Key('profile-create-account-submit')));
    await tester.pumpAndSettle();

    expect(auth.session, isNull);
    expect(pendingIntent, isNotNull);
    expect(find.textContaining('Confirm your email'), findsOneWidget);
    expect(find.byType(TripQuestionnaireScreen), findsNothing);

    await mountShell('returned');
    await tester.pumpAndSettle();
    auth.setSession(const TravelerSession(
      userId: 'fresh-traveler',
      accessToken: 'confirmed-session',
    ));
    await tester.pumpAndSettle();
    expect(find.byType(TripQuestionnaireScreen), findsOneWidget);
    expect(pendingIntent, isNull);
  });

  testWidgets(
    'cancel new-journey handoff then ordinary Profile sign-in stays on Profile',
    (tester) async {
      final auth = FakeTravelerAuth();
      String? savedIntent;
      final storage = PendingBuildStorage(
        read: () => savedIntent,
        write: (value) => savedIntent = value,
      );
      await tester.pumpWidget(
        MaterialApp(home: HelmShell(auth: auth, apiClient: _client(), pendingBuildStorage: storage)),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Build'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('build-my-trip')));
      await tester.pumpAndSettle();

      expect(savedIntent, isNotNull);
      await tester.tap(find.byKey(const Key('profile-cancel-handoff')));
      expect(savedIntent, isNull);
      await tester.pumpAndSettle();

      await tester.tap(find.text('Profile'));
      await tester.pumpAndSettle();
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

      expect(find.byKey(const Key('profile-signed-in')), findsOneWidget);
      expect(find.byType(TripQuestionnaireScreen), findsNothing);
      auth.dispose();
    },
  );

  testWidgets(
    'guest handoff survives Explore and resumes after Profile sign-in',
    (tester) async {
      final auth = FakeTravelerAuth();
      await tester.pumpWidget(
        MaterialApp(home: HelmShell(auth: auth, apiClient: _client())),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Build'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('build-my-trip')));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Explore'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Profile'));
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

      expect(find.byType(TripQuestionnaireScreen), findsOneWidget);
      auth.dispose();
    },
  );
}
