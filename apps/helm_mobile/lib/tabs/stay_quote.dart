import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:url_launcher/url_launcher.dart';

import '../auth/traveler_session.dart';
import '../theme/helm_tokens.dart';
import 'trip_brief.dart';
import 'trips_tab.dart';

/// Traveler view of a staff-issued stay quote. Staff cost, notes, and
/// supplier identifiers stay off this screen even if a fixture includes them.
class TravelerStayQuote {
  const TravelerStayQuote({
    required this.id,
    required this.draftId,
    required this.revision,
    required this.status,
    required this.acceptedRevision,
    required this.expired,
    required this.propertyName,
    required this.checkIn,
    required this.checkOut,
    required this.adults,
    required this.children,
    required this.currency,
    required this.totalMinor,
    required this.includedStatus,
    required this.includedNote,
    required this.cancellationStatus,
    required this.cancellationNote,
    required this.roomNote,
    required this.expiresAt,
    this.livePayment = false,
  });

  final String id;
  final String draftId;
  final int revision;
  final String status;
  final int? acceptedRevision;
  final bool expired;
  final String propertyName;
  final String checkIn;
  final String checkOut;
  final int adults;
  final int children;
  final String currency;
  final int totalMinor;
  final String includedStatus;
  final String? includedNote;
  final String cancellationStatus;
  final String? cancellationNote;
  final String roomNote;
  final String expiresAt;
  final bool livePayment;

  bool get acceptedCurrent =>
      status == 'accepted' && acceptedRevision == revision;

  bool get paid => status == 'paid';

  factory TravelerStayQuote.fromJson(Map<String, dynamic> json) {
    final guests = json['guests'] as Map? ?? const {};
    final total = json['travelerTotal'] as Map? ?? const {};
    final included = json['includedTerms'] as Map? ?? const {};
    final cancellation = json['cancellationTerms'] as Map? ?? const {};
    final room = json['room'] as Map? ?? const {};
    return TravelerStayQuote(
      id: json['id'] as String,
      draftId: json['draftId'] as String,
      revision: (json['revision'] as num).toInt(),
      status: json['status'] as String? ?? '',
      acceptedRevision: (json['acceptedRevision'] as num?)?.toInt(),
      expired: json['expired'] == true,
      propertyName: json['propertyName'] as String? ?? 'Stay',
      checkIn: json['checkIn'] as String? ?? '',
      checkOut: json['checkOut'] as String? ?? '',
      adults: (guests['adults'] as num?)?.toInt() ?? 0,
      children: (guests['children'] as num?)?.toInt() ?? 0,
      currency: total['currency'] as String? ?? 'EGP',
      totalMinor: (total['totalMinor'] as num?)?.toInt() ?? 0,
      includedStatus: included['status'] as String? ?? 'unknown',
      includedNote: included['note'] as String?,
      cancellationStatus: cancellation['status'] as String? ?? 'unknown',
      cancellationNote: cancellation['note'] as String?,
      roomNote: room['note'] as String? ??
          'Property-level stay: no specific room or villa was promised.',
      expiresAt: json['expiresAt'] as String? ?? '',
      livePayment: json['livePayment'] == true,
    );
  }
}

List<TravelerStayQuote> parseTravelerStayQuotes(Map<String, dynamic> body) {
  final items = body['items'] as List<dynamic>? ?? const [];
  return [
    for (final item in items)
      if (item is Map)
        TravelerStayQuote.fromJson(Map<String, dynamic>.from(item)),
  ];
}

String stayQuoteMoney(TravelerStayQuote quote) =>
    '${quote.currency} ${(quote.totalMinor / 100).toStringAsFixed(2)}';

String stayQuoteGuests(TravelerStayQuote quote) {
  final adults = quote.adults == 1 ? '1 adult' : '${quote.adults} adults';
  if (quote.children <= 0) return adults;
  final children =
      quote.children == 1 ? '1 child' : '${quote.children} children';
  return '$adults, $children';
}

String stayQuoteDates(TravelerStayQuote quote) {
  final start =
      formatTripBriefDateOnly(_stayDate(quote.checkIn)) ?? quote.checkIn;
  final end =
      formatTripBriefDateOnly(_stayDate(quote.checkOut)) ?? quote.checkOut;
  return '$start – $end';
}

String stayQuoteTerm(String status, String? note, String unknownLabel) {
  final text =
      (note == null || note.trim().isEmpty) ? unknownLabel : note.trim();
  if (status == 'unknown') return 'Unknown. $text';
  return text;
}

List<String> stayQuoteChanges(
    TravelerStayQuote previous, TravelerStayQuote next) {
  final changes = <String>[];
  void add(String label, String before, String after) {
    if (before != after) changes.add('$label: $before → $after');
  }

  add('Property', previous.propertyName, next.propertyName);
  add('Dates', stayQuoteDates(previous), stayQuoteDates(next));
  add('Guests', stayQuoteGuests(previous), stayQuoteGuests(next));
  add('Total', stayQuoteMoney(previous), stayQuoteMoney(next));
  add(
    'Included terms',
    stayQuoteTerm(previous.includedStatus, previous.includedNote,
        'Included meals and extras were not confirmed on this quote.'),
    stayQuoteTerm(next.includedStatus, next.includedNote,
        'Included meals and extras were not confirmed on this quote.'),
  );
  add(
    'Cancellation',
    stayQuoteTerm(previous.cancellationStatus, previous.cancellationNote,
        'Cancellation terms were not confirmed on this quote.'),
    stayQuoteTerm(next.cancellationStatus, next.cancellationNote,
        'Cancellation terms were not confirmed on this quote.'),
  );
  add('Expiry', previous.expiresAt, next.expiresAt);
  return changes;
}

DateTime? _stayDate(String raw) {
  final parts = raw.split('-');
  if (parts.length != 3) return DateTime.tryParse(raw);
  final year = int.tryParse(parts[0]);
  final month = int.tryParse(parts[1]);
  final day = int.tryParse(parts[2]);
  if (year == null || month == null || day == null) {
    return DateTime.tryParse(raw);
  }
  return DateTime(year, month, day);
}

class _CheckoutLaunchFailed implements Exception {}

/// Review and accept one staff-issued quote, then pay through checkout.
class StayQuoteScreen extends StatefulWidget {
  const StayQuoteScreen({
    super.key,
    required this.api,
    required this.auth,
    required this.accessToken,
    required this.quoteId,
    this.onOpenTrip,
    this.openHostedCheckout,
  });

  final HelmApiClient api;
  final TravelerAuth auth;
  final String accessToken;
  final String quoteId;
  final OpenTripModeCallback? onOpenTrip;
  final Future<bool> Function(Uri)? openHostedCheckout;

  @override
  State<StayQuoteScreen> createState() => _StayQuoteScreenState();
}

class _StayQuoteScreenState extends State<StayQuoteScreen> {
  TravelerStayQuote? _quote;
  bool _loading = true;
  bool _unavailable = false;
  bool _accepting = false;
  bool _paying = false;
  String? _notice;
  String? _error;
  List<String> _changes = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<TravelerStayQuote> _fetch() async {
    final body = await widget.api.getTravelerStayQuote(
      accessToken: widget.accessToken,
      id: widget.quoteId,
    );
    return TravelerStayQuote.fromJson(body);
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _unavailable = false;
      _error = null;
    });
    try {
      final quote = await _fetch();
      if (!mounted) return;
      setState(() {
        _quote = quote;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _unavailable = true;
      });
    }
  }

  Future<void> _accept() async {
    final shown = _quote;
    if (_accepting || shown == null || shown.expired || shown.paid) return;
    setState(() {
      _accepting = true;
      _notice = null;
      _error = null;
      _changes = const [];
    });
    try {
      final accepted = await widget.api.acceptTravelerStayQuote(
        accessToken: widget.accessToken,
        id: shown.id,
        revision: shown.revision,
      );
      if (!mounted) return;
      setState(() {
        _quote = TravelerStayQuote.fromJson(accepted);
        _accepting = false;
      });
    } catch (_) {
      await _recoverAccept(shown);
    }
  }

  Future<void> _recoverAccept(TravelerStayQuote shown) async {
    try {
      final latest = await _fetch();
      if (!mounted) return;
      if (latest.revision != shown.revision) {
        setState(() {
          _quote = latest;
          _accepting = false;
          _notice =
              'This quote was updated. Review the new version below before accepting.';
          _changes = stayQuoteChanges(shown, latest);
        });
        return;
      }
      if (latest.acceptedCurrent) {
        setState(() {
          _quote = latest;
          _accepting = false;
        });
        return;
      }
      setState(() {
        _quote = latest;
        _accepting = false;
        _error = latest.expired
            ? 'This quote has expired.'
            : 'Could not save your acceptance. Check your connection and try again.';
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _accepting = false;
        _error =
            'Could not save your acceptance. Check your connection and try again.';
      });
    }
  }

  Future<void> _pay() async {
    final shown = _quote;
    if (_paying || shown == null || shown.expired || !shown.acceptedCurrent) {
      return;
    }
    setState(() {
      _paying = true;
      _error = null;
    });
    try {
      await _finishCheckout(await _payAcceptedQuote(shown));
    } on _CheckoutLaunchFailed {
      if (!mounted) return;
      setState(() {
        _paying = false;
        _error =
            'Could not open Paymob. Try again to reopen the same checkout.';
      });
    } catch (_) {
      try {
        if (shown.livePayment) rethrow;
        await _finishCheckout(await _payAcceptedQuote(shown));
      } catch (_) {
        if (!mounted) return;
        try {
          final latest = await _fetch();
          if (!mounted) return;
          setState(() {
            _quote = latest;
            _paying = false;
            if (latest.revision != shown.revision) {
              _notice =
                  'This quote was updated. Review the new version below before accepting.';
              _changes = stayQuoteChanges(shown, latest);
            } else if (latest.expired) {
              _error = 'This quote has expired.';
            } else {
              _error =
                  'Could not complete checkout. Review your current quote and try again.';
            }
          });
        } catch (_) {
          if (!mounted) return;
          setState(() {
            _paying = false;
            _error =
                'Could not complete checkout. Review your current quote and try again.';
          });
        }
      }
    }
  }

  Future<void> _finishCheckout(String? bookingId) async {
    if (!mounted) return;
    if (bookingId == null) {
      setState(() {
        _paying = false;
        _notice = 'Payment is still pending. Return here to check again.';
      });
      return;
    }
    await _openBooking(bookingId);
  }

  Future<String?> _payAcceptedQuote(TravelerStayQuote quote) async {
    final offer = await widget.api.preparePhuketCheckoutOffer(
      accessToken: widget.accessToken,
      draftId: quote.draftId,
      clientRequestKey: 'staff-quote-${quote.id}-r${quote.revision}',
    );
    if (quote.livePayment) {
      final payment = offer['payment'] as Map?;
      if (payment?['mockPayment'] != false ||
          payment?['syntheticPricing'] != false ||
          payment?['dueNowMinor'] != quote.totalMinor ||
          payment?['currency'] != quote.currency ||
          payment?['balanceMinor'] != 0) {
        throw StateError(
            'The live checkout total differs from the accepted quote.');
      }
    }
    final paid = await widget.api.payPhuketCheckoutOffer(
      accessToken: widget.accessToken,
      offerToken: offer['offerToken'] as String,
      offerFingerprint: offer['offerFingerprint'] as String,
      clientRequestKey: 'staff-quote-pay-${quote.id}-r${quote.revision}',
      acknowledgeLivePayment: quote.livePayment,
    );
    final attempt = paid['paymentAttempt'] as Map?;
    if (attempt?['status'] == 'failed') {
      throw Exception('Payment failed');
    }
    final bookingId = paid['bookingId'] as String?;
    if (bookingId == null || bookingId.isEmpty) {
      throw Exception('Payment did not return a booking');
    }
    if (attempt?['status'] == 'pending') {
      final checkoutUrl = attempt?['checkoutUrl'] as String?;
      if (checkoutUrl != null && checkoutUrl.isNotEmpty) {
        final url = Uri.parse(checkoutUrl);
        if (quote.livePayment &&
            url.origin != 'https://eg.checkout.paymob.com') {
          throw StateError('Unexpected Paymob checkout URL.');
        }
        final bool opened;
        try {
          opened = await (widget.openHostedCheckout?.call(url) ??
              launchUrl(url, mode: LaunchMode.externalApplication));
        } catch (_) {
          throw _CheckoutLaunchFailed();
        }
        if (!opened) throw _CheckoutLaunchFailed();
      }
      for (var i = 0; i < 6; i++) {
        await Future<void>.delayed(const Duration(seconds: 2));
        final view = await widget.api.getPhuketBookingPayment(
          accessToken: widget.accessToken,
          bookingId: bookingId,
        );
        if (view['paymentStatus'] == 'paid_in_full') return bookingId;
      }
      return null;
    }
    return bookingId;
  }

  Future<void> _openBooking(String bookingId) async {
    final booking = await widget.api.getDemoTripBooking(
      accessToken: widget.accessToken,
      bookingId: bookingId,
    );
    if (!mounted) return;
    setState(() => _paying = false);
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => BookingDetailScreen(
          booking: booking,
          api: widget.api,
          auth: widget.auth,
          accessToken: widget.accessToken,
          onOpenTrip: widget.onOpenTrip,
        ),
      ),
    );
    if (mounted) await _load();
  }

  Future<void> _openPaidBooking() async {
    final quote = _quote;
    if (quote == null) return;
    try {
      final bookings = await widget.api
          .listDemoTripBookings(accessToken: widget.accessToken);
      DemoTripBooking? match;
      for (final booking in bookings) {
        if (booking.draftId == quote.draftId) match = booking;
      }
      if (match == null) {
        if (!mounted) return;
        setState(() => _error = 'This quote is already paid.');
        return;
      }
      await _openBooking(match.id);
    } catch (_) {
      if (!mounted) return;
      setState(() => _error = 'Could not open this booking.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final textTheme = theme.textTheme;
    final quote = _quote;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Stay quote'),
        actions: [
          IconButton(
            onPressed: _loading ? null : _load,
            icon: const Icon(Icons.refresh),
            tooltip: 'Refresh quote',
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _unavailable || quote == null
              ? const Padding(
                  padding: EdgeInsets.all(HelmSpacing.screen),
                  child: Text(
                    'This quote is not available.',
                    key: Key('stay-quote-unavailable'),
                  ),
                )
              : ListView(
                  padding: const EdgeInsets.all(HelmSpacing.screen),
                  children: [
                    Text(
                      quote.propertyName,
                      key: const Key('stay-quote-property'),
                      style: textTheme.headlineSmall,
                    ),
                    const SizedBox(height: HelmSpacing.xs),
                    Text(
                      stayQuoteDates(quote),
                      key: const Key('stay-quote-dates'),
                      style: textTheme.bodyLarge?.copyWith(
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(height: HelmSpacing.sm),
                    Text(
                      stayQuoteGuests(quote),
                      key: const Key('stay-quote-guests'),
                    ),
                    const SizedBox(height: HelmSpacing.md),
                    Text(
                      stayQuoteMoney(quote),
                      key: const Key('stay-quote-total'),
                      style: textTheme.titleLarge,
                    ),
                    const SizedBox(height: HelmSpacing.md),
                    Text(quote.roomNote, key: const Key('stay-quote-room')),
                    const SizedBox(height: HelmSpacing.md),
                    Text(
                      stayQuoteTerm(
                        quote.includedStatus,
                        quote.includedNote,
                        'Included meals and extras were not confirmed on this quote.',
                      ),
                      key: const Key('stay-quote-included'),
                    ),
                    const SizedBox(height: HelmSpacing.sm),
                    Text(
                      stayQuoteTerm(
                        quote.cancellationStatus,
                        quote.cancellationNote,
                        'Cancellation terms were not confirmed on this quote.',
                      ),
                      key: const Key('stay-quote-cancellation'),
                    ),
                    const SizedBox(height: HelmSpacing.md),
                    Text(
                      'Expires ${formatTripBriefDateTime(quote.expiresAt) ?? quote.expiresAt}',
                      key: const Key('stay-quote-expiry'),
                    ),
                    const SizedBox(height: HelmSpacing.xs),
                    Text(
                      'Revision ${quote.revision}',
                      key: const Key('stay-quote-revision'),
                      style: textTheme.bodySmall?.copyWith(
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                    if (_notice != null) ...[
                      const SizedBox(height: HelmSpacing.md),
                      Text(
                        _notice!,
                        key: const Key('stay-quote-notice'),
                        style: textTheme.titleSmall,
                      ),
                      for (final change in _changes) ...[
                        const SizedBox(height: HelmSpacing.xs),
                        Text(change, key: Key('stay-quote-change-$change')),
                      ],
                    ],
                    const SizedBox(height: HelmSpacing.xl),
                    if (quote.paid) ...[
                      const Text(
                        'This quote is already paid.',
                        key: Key('stay-quote-paid'),
                      ),
                      const SizedBox(height: HelmSpacing.sm),
                      OutlinedButton(
                        key: const Key('stay-quote-open-booking'),
                        onPressed: _openPaidBooking,
                        child: const Text('Open booking'),
                      ),
                    ] else if (quote.expired) ...[
                      Text(
                        'This quote has expired.',
                        key: const Key('stay-quote-expired'),
                        style: textTheme.bodyLarge,
                      ),
                    ] else if (quote.acceptedCurrent) ...[
                      Text(
                        'You accepted revision ${quote.revision}. Accepting did not charge you or confirm the stay.',
                        key: const Key('stay-quote-accepted'),
                      ),
                      const SizedBox(height: HelmSpacing.sm),
                      FilledButton(
                        key: const Key('stay-quote-pay'),
                        onPressed: _paying ? null : _pay,
                        child: Text(_paying
                            ? 'Opening checkout…'
                            : quote.livePayment
                                ? 'Continue to Paymob'
                                : 'Pay mock total'),
                      ),
                      Text(
                        quote.livePayment
                            ? 'Paymob will show the full amount for you to approve. Your stay is pending until HELM confirms it.'
                            : 'Mock payment — no real charge.',
                        style: textTheme.bodySmall?.copyWith(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ] else ...[
                      Text(
                        'Accepting saves your agreement to revision ${quote.revision}. It does not charge you or confirm a booking.',
                        style: textTheme.bodySmall?.copyWith(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                      const SizedBox(height: HelmSpacing.sm),
                      FilledButton(
                        key: const Key('stay-quote-accept'),
                        onPressed: _accepting ? null : _accept,
                        child: Text(
                          _accepting ? 'Accepting…' : 'Accept current quote',
                        ),
                      ),
                    ],
                    if (_error != null) ...[
                      const SizedBox(height: HelmSpacing.sm),
                      Text(_error!, key: const Key('stay-quote-error')),
                    ],
                  ],
                ),
    );
  }
}
