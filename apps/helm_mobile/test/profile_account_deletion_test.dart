import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/auth/traveler_session.dart';
import 'package:helm_mobile/tabs/profile_tab.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const traveler = TravelerSession(userId: 'traveler', accessToken: 'token');

void main() {
  testWidgets('canceling deletion sends no request and confirms only once',
      (tester) async {
    final auth = FakeTravelerAuth(initial: traveler);
    final requests = <http.Request>[];
    final client = HelmApiClient(
      baseUrl: 'https://api.example.com',
      httpClient: MockClient((request) async {
        requests.add(request);
        return http.Response('{"status":"pending"}', 202);
      }),
    );
    await tester.pumpWidget(
        MaterialApp(home: ProfileTab(auth: auth, apiClient: client)));
    await tester.tap(find.byKey(const Key('profile-delete-account')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(requests, isEmpty);
    await tester.tap(find.byKey(const Key('profile-delete-account')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('profile-confirm-deletion')));
    await tester.pumpAndSettle();
    expect(requests, hasLength(1));
    expect(requests.single.method, 'POST');
    expect(requests.single.url.path, '/v1/customer/profile/deletion');
    expect(requests.single.headers['authorization'], 'Bearer token');
    expect(requests.single.body, isEmpty);
    expect(find.byKey(const Key('profile-deletion-info')), findsOneWidget);
    expect(auth.session, traveler);
  });

  testWidgets('failed requests show an error and can be retried',
      (tester) async {
    final auth = FakeTravelerAuth(initial: traveler);
    var calls = 0;
    final client = HelmApiClient(
      baseUrl: 'https://api.example.com',
      httpClient:
          MockClient((_) async => http.Response('', ++calls == 1 ? 503 : 202)),
    );
    await tester.pumpWidget(
        MaterialApp(home: ProfileTab(auth: auth, apiClient: client)));
    for (var attempt = 0; attempt < 2; attempt++) {
      await tester.tap(find.byKey(const Key('profile-delete-account')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('profile-confirm-deletion')));
      await tester.pumpAndSettle();
      if (attempt == 0) {
        expect(find.byKey(const Key('profile-auth-error')), findsOneWidget);
        expect(find.byKey(const Key('profile-deletion-info')), findsNothing);
      }
    }
    expect(calls, 2);
    expect(find.byKey(const Key('profile-deletion-info')), findsOneWidget);
  });

  testWidgets('guests can open privacy information before signing up',
      (tester) async {
    final auth = FakeTravelerAuth();
    await tester
        .pumpWidget(MaterialApp(home: Scaffold(body: ProfileTab(auth: auth))));
    expect(find.byKey(const Key('profile-delete-account')), findsNothing);
    await tester.ensureVisible(find.byKey(const Key('profile-privacy')));
    await tester.tap(find.byKey(const Key('profile-privacy')));
    await tester.pumpAndSettle();
    expect(find.text('Privacy information'), findsOneWidget);
    await tester.tap(find.text('Close'));
    await tester.pumpAndSettle();
    expect(find.text('Privacy information'), findsNothing);
  });
}
