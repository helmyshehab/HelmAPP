import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/support/support_conversation_page.dart';
import 'package:helm_mobile/support/support_inbox_page.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  testWidgets('Support Inbox lists unread conversations', (tester) async {
    final client = HelmApiClient(
      baseUrl: 'http://support.test',
      httpClient: MockClient((request) async {
        if (request.url.path != '/v1/support/threads') {
          return http.Response('{"title":"not found"}', 404);
        }
        return http.Response(
          '{"items":[{"id":"11111111-1111-4111-8111-111111111111","bookingId":"22222222-2222-4222-8222-222222222222","bookingTitle":"Ubud trip","bookingReference":"22222222-2222-4222-8222-222222222222","travelerUserId":"33333333-3333-4333-8333-333333333333","travelerLabel":"traveler@example.com","createdAt":"2026-11-28T10:00:00.000Z","updatedAt":"2026-11-28T11:00:00.000Z","lastMessageAt":"2026-11-28T11:00:00.000Z","lastMessagePreview":"Thanks","travelerHasUnread":true,"staffHasUnread":false,"messageCount":2}]}',
          200,
          headers: {'content-type': 'application/json'},
        );
      }),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: SupportInboxPage(
          api: client,
          accessToken: 'token',
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('support-inbox-list')), findsOneWidget);
    expect(find.text('Ubud trip'), findsOneWidget);
    expect(
      find.byKey(const Key('support-inbox-unread-11111111-1111-4111-8111-111111111111')),
      findsOneWidget,
    );
  });

  testWidgets('conversation composer shows booking reference before first send',
      (tester) async {
    final bookingId = '22222222-2222-4222-8222-222222222222';
    final client = HelmApiClient(
      baseUrl: 'http://support.test',
      httpClient: MockClient((request) async {
        expect(request.method, 'GET');
        expect(request.url.path, '/v1/support/threads/by-booking/$bookingId');
        return http.Response('{"title":"Not found"}', 404);
      }),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: SupportConversationPage(
          api: client,
          accessToken: 'token',
          bookingId: bookingId,
          bookingTitle: 'Ubud trip',
          initialDraft: 'I need help with my airport transfer.',
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('support-conversation-booking-ref')), findsOneWidget);
    expect(find.textContaining(bookingId), findsOneWidget);
    expect(find.byKey(const Key('support-conversation-empty')), findsOneWidget);
    expect(
      find.text('I need help with my airport transfer.'),
      findsOneWidget,
    );
  });
}
