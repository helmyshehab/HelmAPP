import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../theme/helm_tokens.dart';

/// Booking-linked support conversation. Creates the thread only on first send.
class SupportConversationPage extends StatefulWidget {
  const SupportConversationPage({
    super.key,
    required this.api,
    required this.accessToken,
    required this.bookingId,
    this.bookingTitle,
    this.initialDraft = '',
    this.threadId,
  });

  final HelmApiClient api;
  final String accessToken;
  final String bookingId;
  final String? bookingTitle;
  final String initialDraft;
  final String? threadId;

  @override
  State<SupportConversationPage> createState() =>
      _SupportConversationPageState();
}

class _SupportConversationPageState extends State<SupportConversationPage> {
  final _composer = TextEditingController();
  final _scroll = ScrollController();

  SupportThreadDetail? _thread;
  bool _loading = true;
  bool _sending = false;
  String? _error;
  String? _pendingClientKey;
  String? _pendingBody;

  @override
  void initState() {
    super.initState();
    _composer.text = widget.initialDraft;
    _load();
  }

  @override
  void dispose() {
    _composer.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      SupportThreadDetail? thread;
      if (widget.threadId != null && widget.threadId!.isNotEmpty) {
        thread = await widget.api.getSupportThread(
          accessToken: widget.accessToken,
          threadId: widget.threadId!,
        );
      } else {
        thread = await widget.api.getSupportThreadByBooking(
          accessToken: widget.accessToken,
          bookingId: widget.bookingId,
        );
      }
      if (!mounted) return;
      setState(() {
        _thread = thread;
        _loading = false;
      });
      _scrollToEnd();
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Could not load this conversation. Try again.';
      });
    }
  }

  void _scrollToEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scroll.hasClients) return;
      _scroll.animateTo(
        _scroll.position.maxScrollExtent,
        duration: const Duration(milliseconds: 220),
        curve: Curves.easeOut,
      );
    });
  }

  Future<void> _send({bool retry = false}) async {
    if (_sending) return;
    final body = retry ? (_pendingBody ?? '') : _composer.text.trim();
    if (body.isEmpty) {
      setState(() => _error = 'Enter a message before sending.');
      return;
    }
    final clientKey = retry
        ? (_pendingClientKey ?? _newClientKey())
        : _newClientKey();
    setState(() {
      _sending = true;
      _error = null;
      _pendingBody = body;
      _pendingClientKey = clientKey;
    });
    try {
      final thread = await widget.api.postSupportMessageByBooking(
        accessToken: widget.accessToken,
        bookingId: widget.bookingId,
        body: body,
        clientRequestKey: clientKey,
      );
      if (!mounted) return;
      setState(() {
        _thread = thread;
        _sending = false;
        _pendingBody = null;
        _pendingClientKey = null;
        if (!retry) _composer.clear();
      });
      _scrollToEnd();
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _sending = false;
        _error = 'Message could not be sent. Tap Retry to try again.';
      });
    }
  }

  String _newClientKey() =>
      DateTime.now().toUtc().microsecondsSinceEpoch.toString().padLeft(16, '0');

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final title = widget.bookingTitle?.trim().isNotEmpty == true
        ? widget.bookingTitle!.trim()
        : 'Booking support';
    final reference = _thread?.bookingReference ?? widget.bookingId;

    return Scaffold(
      appBar: AppBar(
        title: Text(title),
      ),
      body: Column(
        children: [
          Material(
            color: theme.colorScheme.surface,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(
                HelmSpacing.screen,
                HelmSpacing.md,
                HelmSpacing.screen,
                HelmSpacing.sm,
              ),
              child: Align(
                alignment: Alignment.centerLeft,
                child: SelectableText(
                  'Booking reference\n$reference',
                  key: const Key('support-conversation-booking-ref'),
                  style: theme.textTheme.bodyMedium,
                ),
              ),
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : RefreshIndicator(
                    onRefresh: _load,
                    child: ListView(
                      controller: _scroll,
                      padding: const EdgeInsets.all(HelmSpacing.screen),
                      children: [
                        if (_thread == null || _thread!.messages.isEmpty)
                          Padding(
                            padding: const EdgeInsets.only(bottom: HelmSpacing.lg),
                            child: Text(
                              'Send a message to start this conversation with Helm.',
                              key: const Key('support-conversation-empty'),
                              style: theme.textTheme.bodyMedium,
                            ),
                          ),
                        for (final message in _thread?.messages ?? const <SupportMessage>[])
                          _MessageBubble(message: message),
                        if (_error != null) ...[
                          const SizedBox(height: HelmSpacing.md),
                          Text(
                            _error!,
                            key: const Key('support-conversation-error'),
                            style: TextStyle(color: theme.colorScheme.error),
                          ),
                          if (_pendingBody != null)
                            Align(
                              alignment: Alignment.centerLeft,
                              child: TextButton(
                                key: const Key('support-conversation-retry'),
                                onPressed: _sending ? null : () => _send(retry: true),
                                child: const Text('Retry'),
                              ),
                            ),
                        ],
                      ],
                    ),
                  ),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(
                HelmSpacing.screen,
                HelmSpacing.sm,
                HelmSpacing.screen,
                HelmSpacing.md,
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Expanded(
                    child: TextField(
                      key: const Key('support-conversation-composer'),
                      controller: _composer,
                      minLines: 1,
                      maxLines: 5,
                      maxLength: 4000,
                      enabled: !_sending,
                      decoration: const InputDecoration(
                        hintText: 'Write a message',
                        counterText: '',
                      ),
                    ),
                  ),
                  const SizedBox(width: HelmSpacing.sm),
                  FilledButton(
                    key: const Key('support-conversation-send'),
                    onPressed: _sending ? null : () => _send(),
                    child: Text(_sending ? 'Sending…' : 'Send'),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _MessageBubble extends StatelessWidget {
  const _MessageBubble({required this.message});

  final SupportMessage message;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isTraveler = message.senderRole == 'traveler';
    final align = isTraveler ? Alignment.centerRight : Alignment.centerLeft;
    final bg = isTraveler
        ? theme.colorScheme.primary.withValues(alpha: 0.12)
        : theme.colorScheme.surfaceContainerHighest;

    return Align(
      alignment: align,
      child: Container(
        key: Key('support-message-${message.id}'),
        margin: const EdgeInsets.only(bottom: HelmSpacing.md),
        padding: const EdgeInsets.all(HelmSpacing.md),
        constraints: BoxConstraints(
          maxWidth: MediaQuery.sizeOf(context).width * 0.86,
        ),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(12),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '${message.senderLabel} · ${_formatWhen(message.createdAt)}',
              style: theme.textTheme.labelMedium,
            ),
            const SizedBox(height: HelmSpacing.xs),
            Text(message.body, style: theme.textTheme.bodyMedium),
          ],
        ),
      ),
    );
  }
}

String _formatWhen(String iso) {
  final parsed = DateTime.tryParse(iso);
  if (parsed == null) return iso;
  final local = parsed.toLocal();
  final y = local.year.toString().padLeft(4, '0');
  final m = local.month.toString().padLeft(2, '0');
  final d = local.day.toString().padLeft(2, '0');
  final hh = local.hour.toString().padLeft(2, '0');
  final mm = local.minute.toString().padLeft(2, '0');
  return '$y-$m-$d $hh:$mm';
}
