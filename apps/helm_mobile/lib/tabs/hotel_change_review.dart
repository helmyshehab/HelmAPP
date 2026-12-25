import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../theme/helm_tokens.dart';
import 'trip_brief.dart';

const hotelChangeAcceptedLabel = 'Accepted · Awaiting hotel confirmation';

/// The hotel's terms would raise the traveler's price, which HELM reviews.
bool hotelChangeRaisesPrice(HotelChange change) => change.newTotalMinor != null;

/// Whether the traveler can accept [change] from the app.
bool hotelChangeAcceptable(HotelChange change) =>
    change.status == 'awaiting_acceptance' &&
    change.version != null &&
    !hotelChangeRaisesPrice(change);

/// One-line stay status for booking detail, or null when nothing changed.
String? hotelChangeStatusLine(HotelChange change) {
  if (change.status == 'none') return null;
  if (hotelChangeRaisesPrice(change)) {
    return 'The hotel’s new terms would raise your price. HELM needs to '
        'review this change.';
  }
  if (change.status == 'accepted') return hotelChangeAcceptedLabel;
  return 'The hotel changed some terms. Review them before HELM confirms '
      'your stay.';
}

class HotelChangeTermRow {
  const HotelChangeTermRow({
    required this.label,
    required this.accepted,
    required this.proposed,
    required this.changed,
  });

  final String label;
  final String accepted;
  final String proposed;
  final bool changed;
}

const _notConfirmed = 'Not confirmed at checkout';
const _notSpecified = 'Not specified by the hotel';
const _notAvailable = 'Not available';

/// Accepted versus proposed terms for one stay.
///
/// Changed terms carry the accepted value the server compared against; the
/// rest read the same checkout snapshot.
List<HotelChangeTermRow> hotelChangeTermRows(
  DemoTripBooking booking,
  DemoBookingService service,
  HotelChange change,
) {
  HotelMaterialChange? changed(String term) {
    for (final item in change.changes) {
      if (item.term == term) return item;
    }
    return null;
  }

  final itinerary = booking.constraints['itinerary'];
  final snapshot = itinerary is Map ? itinerary : const {};
  final answers = snapshot['answers'] is Map ? snapshot['answers'] as Map : const {};
  final adults = answers['adults'];
  final children = answers['childrenAges'] is List
      ? (answers['childrenAges'] as List).length
      : 0;

  String date(String? raw) =>
      formatTripBriefDateOnly(DateTime.tryParse(raw ?? '')) ?? raw ?? _notAvailable;

  HotelChangeTermRow term(String label, String key, String? accepted,
      {String Function(String?)? format}) {
    final show = format ?? (String? value) => value ?? _notAvailable;
    final change = changed(key);
    if (change == null) {
      final value = show(accepted);
      return HotelChangeTermRow(
          label: label, accepted: value, proposed: value, changed: false);
    }
    return HotelChangeTermRow(
      label: label,
      accepted: show(change.accepted ?? accepted),
      proposed: show(change.booked),
      changed: true,
    );
  }

  HotelChangeTermRow unconfirmed(String label, String accepted, String? booked) =>
      HotelChangeTermRow(
        label: label,
        accepted: accepted,
        proposed: booked ?? _notSpecified,
        changed: booked != null,
      );

  final booked = change.bookedTerms;
  final total = booking.totalMinor;
  final other = changed('other');
  return [
    term('Hotel', 'property', tripBriefAcceptedStayName(booking, service)),
    term('Check-in', 'checkIn', snapshot['selectedCheckIn']?.toString(),
        format: date),
    term('Check-out', 'checkOut', snapshot['selectedCheckOut']?.toString(),
        format: date),
    term(
      'Guests',
      'guests',
      adults is num ? _guests(adults.toInt(), children) : null,
    ),
    unconfirmed('Room or villa', 'No specific room or villa was promised',
        booked?.room),
    unconfirmed('Meals', _notConfirmed, booked?.meals),
    unconfirmed('Cancellation terms', _notConfirmed, booked?.cancellationTerms),
    term(
      'Trip price',
      'travelerPrice',
      total == null
          ? null
          : '${booking.currency ?? 'EGP'} ${(total / 100).toStringAsFixed(2)}',
    ),
    if (other != null)
      HotelChangeTermRow(
        label: 'Other change',
        accepted: 'Not part of your accepted stay',
        proposed: other.booked,
        changed: true,
      ),
  ];
}

String _guests(int adults, int children) =>
    '$adults adult${adults == 1 ? '' : 's'}'
    '${children == 0 ? '' : ', $children child${children == 1 ? '' : 'ren'}'}';

/// Lets the traveler compare a stay's changed hotel terms and accept exactly
/// the version shown. Leaving without accepting keeps the stay pending.
class HotelChangeReviewScreen extends StatefulWidget {
  const HotelChangeReviewScreen({
    super.key,
    required this.api,
    required this.accessToken,
    required this.booking,
    required this.service,
    required this.change,
    this.onContactHelm,
  });

  final HelmApiClient api;
  final String accessToken;
  final DemoTripBooking booking;
  final DemoBookingService service;
  final HotelChange change;
  final VoidCallback? onContactHelm;

  @override
  State<HotelChangeReviewScreen> createState() =>
      _HotelChangeReviewScreenState();
}

class _HotelChangeReviewScreenState extends State<HotelChangeReviewScreen> {
  late HotelChange _change = widget.change;
  bool _accepting = false;
  String? _notice;
  String? _error;

  Future<HotelChange> _load() => widget.api.getHotelChange(
        accessToken: widget.accessToken,
        bookingId: widget.booking.id,
        serviceId: widget.service.id,
      );

  Future<void> _accept() async {
    final version = _change.version;
    if (_accepting || version == null || !hotelChangeAcceptable(_change)) {
      return;
    }
    setState(() {
      _accepting = true;
      _notice = null;
      _error = null;
    });
    try {
      final accepted = await widget.api.acceptHotelChange(
        accessToken: widget.accessToken,
        bookingId: widget.booking.id,
        serviceId: widget.service.id,
        version: version,
      );
      if (!mounted) return;
      if (accepted != null) {
        setState(() {
          _change = accepted;
          _accepting = false;
        });
        return;
      }
      await _reload(version);
    } catch (_) {
      // The acceptance may have been saved before the response was lost.
      await _reload(version, failed: true);
    }
  }

  Future<void> _reload(String shownVersion, {bool failed = false}) async {
    try {
      final latest = await _load();
      if (!mounted) return;
      setState(() {
        _change = latest;
        _accepting = false;
        if (latest.status == 'none') {
          _notice = 'These hotel changes are no longer waiting for you.';
        } else if (latest.version != shownVersion) {
          _notice = 'The hotel changes were updated. Review the new version '
              'below before accepting.';
        } else if (failed && latest.status != 'accepted') {
          _error = 'Could not save your acceptance. Check your connection '
              'and try again.';
        }
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _accepting = false;
        _error = 'Could not save your acceptance. Check your connection and '
            'try again.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final textTheme = theme.textTheme;
    final change = _change;
    final raisesPrice = hotelChangeRaisesPrice(change);
    final rows = change.status == 'none'
        ? const <HotelChangeTermRow>[]
        : hotelChangeTermRows(widget.booking, widget.service, change);

    final String title;
    final String explanation;
    if (change.status == 'none') {
      title = 'No hotel changes to review';
      explanation = 'Your stay keeps the terms you accepted at checkout.';
    } else if (raisesPrice) {
      title = 'HELM needs to review this change';
      explanation = 'The hotel’s new terms would raise your trip price. HELM '
          'needs to review this change before anything else happens. You '
          'have not been charged, and your stay stays pending.';
    } else if (change.status == 'accepted') {
      title = hotelChangeAcceptedLabel;
      explanation = 'HELM will confirm your stay with the hotel. Your '
          'voucher appears here once the stay is confirmed. Accepting did not '
          'charge you.';
    } else {
      title = 'The hotel’s terms changed';
      explanation = 'Compare what you accepted with what the hotel can '
          'offer. Your stay stays pending until you accept these changes.';
    }

    return Scaffold(
      appBar: AppBar(title: const Text('Review hotel changes')),
      body: ListView(
        padding: const EdgeInsets.all(HelmSpacing.screen),
        children: [
          Text(
            tripBriefServiceLabel(widget.service, booking: widget.booking),
            style: textTheme.bodyLarge?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
          const SizedBox(height: HelmSpacing.xs),
          Text(
            title,
            key: const Key('hotel-change-title'),
            style: textTheme.titleLarge,
          ),
          const SizedBox(height: HelmSpacing.sm),
          Text(explanation, style: textTheme.bodyMedium),
          if (_notice != null) ...[
            const SizedBox(height: HelmSpacing.md),
            Text(
              _notice!,
              key: const Key('hotel-change-notice'),
              style: textTheme.titleSmall,
            ),
          ],
          for (final row in rows) ...[
            const SizedBox(height: HelmSpacing.md),
            _TermCard(row: row),
          ],
          if (hotelChangeAcceptable(change)) ...[
            const SizedBox(height: HelmSpacing.xl),
            Text(
              'Accepting saves your agreement to these exact terms. It does '
              'not confirm your stay or charge you.',
              style: textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
            const SizedBox(height: HelmSpacing.sm),
            FilledButton(
              key: const Key('hotel-change-accept'),
              onPressed: _accepting ? null : _accept,
              child: Text(_accepting ? 'Accepting…' : 'Accept these changes'),
            ),
          ],
          if (_error != null) ...[
            const SizedBox(height: HelmSpacing.sm),
            Text(_error!, key: const Key('hotel-change-error')),
          ],
          if (widget.onContactHelm != null) ...[
            const SizedBox(height: HelmSpacing.lg),
            OutlinedButton(
              key: const Key('hotel-change-contact'),
              onPressed: widget.onContactHelm,
              child: const Text('Contact Helm'),
            ),
          ],
        ],
      ),
    );
  }
}

class _TermCard extends StatelessWidget {
  const _TermCard({required this.row});

  final HotelChangeTermRow row;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = theme.textTheme.bodySmall?.copyWith(
      color: theme.colorScheme.onSurfaceVariant,
    );
    return Semantics(
      container: true,
      label: [
        row.label,
        if (row.changed) 'Changed',
        'You accepted: ${row.accepted}',
        'Proposed: ${row.proposed}',
      ].join(', '),
      child: ExcludeSemantics(
        child: Container(
          key: Key('hotel-change-term-${row.label}'),
          width: double.infinity,
          padding: const EdgeInsets.all(HelmSpacing.lg),
          decoration: BoxDecoration(
            color: theme.colorScheme.surface,
            borderRadius: BorderRadius.circular(HelmRadius.md),
            border: Border.all(color: theme.colorScheme.outlineVariant),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(row.label, style: theme.textTheme.titleSmall),
                  ),
                  if (row.changed)
                    Text('Changed', style: theme.textTheme.labelLarge),
                ],
              ),
              const SizedBox(height: HelmSpacing.sm),
              Text('You accepted', style: muted),
              Text(row.accepted, style: theme.textTheme.bodyMedium),
              const SizedBox(height: HelmSpacing.xs),
              Text('Proposed', style: muted),
              Text(
                row.proposed,
                style: row.changed
                    ? theme.textTheme.titleSmall
                    : theme.textTheme.bodyMedium,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
