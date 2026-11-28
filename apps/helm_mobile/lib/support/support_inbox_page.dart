import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../theme/helm_tokens.dart';
import 'support_conversation_page.dart';

/// Traveler Support Inbox — reopen booking-linked conversations.
class SupportInboxPage extends StatefulWidget {
  const SupportInboxPage({
    super.key,
    required this.api,
    required this.accessToken,
  });

  final HelmApiClient api;
  final String accessToken;

  @override
  State<SupportInboxPage> createState() => _SupportInboxPageState();
}

class _SupportInboxPageState extends State<SupportInboxPage> {
  List<SupportThreadSummary> _items = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final items = await widget.api.listSupportThreads(
        accessToken: widget.accessToken,
      );
      if (!mounted) return;
      setState(() {
        _items = items;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Could not load your support inbox. Try again.';
      });
    }
  }

  Future<void> _openThread(SupportThreadSummary thread) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => SupportConversationPage(
          api: widget.api,
          accessToken: widget.accessToken,
          bookingId: thread.bookingId,
          bookingTitle: thread.bookingTitle,
          threadId: thread.id,
        ),
      ),
    );
    if (!mounted) return;
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Support Inbox'),
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: _loading
            ? ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                children: const [
                  SizedBox(height: 120),
                  Center(child: CircularProgressIndicator()),
                ],
              )
            : ListView(
                key: const Key('support-inbox-list'),
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.all(HelmSpacing.screen),
                children: [
                  Text(
                    'Conversations linked to your bookings.',
                    style: theme.textTheme.bodyMedium,
                  ),
                  const SizedBox(height: HelmSpacing.lg),
                  if (_error != null)
                    Text(
                      _error!,
                      key: const Key('support-inbox-error'),
                      style: TextStyle(color: theme.colorScheme.error),
                    )
                  else if (_items.isEmpty)
                    Text(
                      'No support conversations yet. Use Get help on a booking to start one.',
                      key: const Key('support-inbox-empty'),
                      style: theme.textTheme.bodyMedium,
                    )
                  else
                    for (final thread in _items)
                      ListTile(
                        key: Key('support-inbox-thread-${thread.id}'),
                        contentPadding: EdgeInsets.zero,
                        title: Text(
                          thread.bookingTitle?.trim().isNotEmpty == true
                              ? thread.bookingTitle!.trim()
                              : 'Booking support',
                        ),
                        subtitle: Text(
                          [
                            if (thread.travelerHasUnread) 'Unread reply',
                            'Ref ${thread.bookingReference}',
                            if (thread.lastMessagePreview != null &&
                                thread.lastMessagePreview!.trim().isNotEmpty)
                              thread.lastMessagePreview!.trim(),
                          ].join(' · '),
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                        ),
                        trailing: thread.travelerHasUnread
                            ? Text(
                                'Unread',
                                key: Key('support-inbox-unread-${thread.id}'),
                                style: theme.textTheme.labelLarge?.copyWith(
                                  color: theme.colorScheme.primary,
                                ),
                              )
                            : const Icon(Icons.chevron_right),
                        onTap: () => _openThread(thread),
                      ),
                ],
              ),
      ),
    );
  }
}
