import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:http/http.dart' as http;

import '../auth/traveler_session.dart';
import '../build/trip_gen/breathtaking_services.dart';
import '../build/trip_gen/phuket_planner_request.dart';
import '../build/trip_gen/planner_strings.dart';
import '../build/trip_gen/trip_demo_pricing.dart';
import '../build/trip_gen/trip_preview_draft.dart';
import '../build/trip_gen/trip_wayfinding.dart';
import '../config/api_config.dart';
import '../support/support_conversation_page.dart';
import '../theme/helm_tokens.dart';
import 'booking_document.dart';
import 'booking_timeline.dart';
import 'hotel_change_review.dart';
import 'stay_quote.dart';
import 'trip_brief.dart';
import 'trip_mode_companion_card.dart';

/// Opens Trip Mode for a paid booking that already passed Trip Brief eligibility.
typedef OpenTripModeCallback = void Function(
  DemoTripBooking booking,
  TripPreviewDraftSnapshot? snapshot,
);

class TripsTab extends StatefulWidget {
  const TripsTab(
      {super.key, required this.auth, this.apiClient, this.onOpenTrip});

  final TravelerAuth auth;
  final HelmApiClient? apiClient;
  final OpenTripModeCallback? onOpenTrip;

  @override
  State<TripsTab> createState() => _TripsTabState();
}

class _TripsTabState extends State<TripsTab> {
  http.Client? _ownedClient;
  late final HelmApiClient _api;
  List<DemoTripBooking> _bookings = const [];
  List<TravelerStayQuote> _quotes = const [];
  Future<List<Map<String, dynamic>>>? _offlineVouchers;
  Future<List<OfflineTripCard>>? _offlineCards;
  bool _loading = false;
  bool _failed = false;
  late int _generation;

  @override
  void initState() {
    super.initState();
    _generation = widget.auth.authGeneration;
    _api = widget.apiClient ??
        HelmApiClient(
          baseUrl: ApiConfig.apiBaseUrl,
          httpClient: _ownedClient = http.Client(),
        );
    widget.auth.sessionListenable.addListener(_onSessionChanged);
    _load();
  }

  void _onSessionChanged() {
    if (_generation == widget.auth.authGeneration) return;
    _generation = widget.auth.authGeneration;
    _load();
  }

  Future<void> _load() async {
    final session = widget.auth.session;
    final generation = _generation;
    setState(() {
      _bookings = const [];
      _quotes = const [];
      _loading = session != null;
      _failed = false;
      _offlineVouchers = session == null
          ? null
          : BreathtakingServices.savedVouchers(session.userId);
      _offlineCards =
          session == null ? null : OfflineTripCard.load(session.userId);
    });
    if (session == null) return;
    try {
      final bookings = await _api
          .listDemoTripBookings(accessToken: session.accessToken)
          .timeout(ApiConfig.tripListTimeout(_api.baseUrl));
      if (!mounted || generation != _generation) return;
      setState(() {
        _bookings = bookings;
        _loading = false;
      });
      await _loadQuotes(session.accessToken, generation);
      await _forgetWithdrawnVouchers(session.userId, bookings, generation);
    } catch (_) {
      if (!mounted || generation != _generation) return;
      setState(() {
        _failed = true;
        _loading = false;
      });
    }
  }

  /// Feature-off and other quote-list failures leave the existing Trips list.
  Future<void> _loadQuotes(String accessToken, int generation) async {
    try {
      final body = await _api
          .listTravelerStayQuotes(accessToken: accessToken)
          .timeout(const Duration(seconds: 10));
      if (!mounted || generation != _generation) return;
      setState(() => _quotes = parseTravelerStayQuotes(body));
    } catch (_) {
      if (!mounted || generation != _generation) return;
      setState(() => _quotes = const []);
    }
  }

  Future<void> _forgetWithdrawnVouchers(
    String account,
    List<DemoTripBooking> bookings,
    int generation,
  ) async {
    try {
      final saved = await BreathtakingServices.savedVouchers(account);
      final withdrawn =
          BreathtakingServices.withdrawnVoucherKeys(saved, bookings).toList();
      if (withdrawn.isEmpty) return;
      await BreathtakingServices.forgetVouchers(account, withdrawn);
    } catch (_) {
      return;
    }
    if (!mounted || generation != _generation) return;
    setState(() {
      _offlineVouchers = BreathtakingServices.savedVouchers(account);
    });
  }

  @override
  void dispose() {
    widget.auth.sessionListenable.removeListener(_onSessionChanged);
    _ownedClient?.close();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final session = widget.auth.session;
    if (session == null) {
      return const Center(
          child: Text('Sign in from Profile to see your trips.'));
    }
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        if (_loading)
          const LinearProgressIndicator(semanticsLabel: 'Loading trips')
        else if (_failed)
          OutlinedButton(
              onPressed: _load, child: const Text('Retry loading trips'))
        else if (_bookings.isEmpty)
          Text(PlannerStrings.bilingual(
            'No paid trips yet. Saved drafts stay under Build → Your journeys.',
            'لا رحلات مدفوعة بعد. المسودات المحفوظة في الإنشاء ← رحلاتك.',
          ))
        else
          Align(
            alignment: Alignment.centerRight,
            child: TextButton.icon(
                onPressed: _load,
                icon: const Icon(Icons.refresh),
                label: const Text('Refresh trips')),
          ),
        if (_quotes.isNotEmpty) ...[
          const ListTile(
            key: Key('trips-stay-quotes'),
            title: Text('Stay quotes'),
          ),
          for (final quote in _quotes) _quoteCard(quote, session.accessToken),
        ],
        for (final booking in _bookings) _bookingCard(booking),
        FutureBuilder<List<OfflineTripCard>>(
          key: ValueKey('trip-cards.${session.userId}'),
          future: _offlineCards,
          builder: (context, snapshot) {
            final cards = snapshot.data ?? const <OfflineTripCard>[];
            if (cards.isEmpty) return const SizedBox.shrink();
            return Column(children: [
              for (final card in cards)
                ListTile(
                  leading: const Icon(Icons.badge_outlined),
                  title: Text(card.title),
                  subtitle: const Text('Offline trip card'),
                  onTap: () =>
                      Navigator.of(context).push(MaterialPageRoute<void>(
                    builder: (_) => TripCardPage(
                        card: card, account: session.userId, saved: true),
                  )),
                ),
            ]);
          },
        ),
        FutureBuilder<List<Map<String, dynamic>>>(
          key: ValueKey(session.userId),
          future: _offlineVouchers,
          builder: (context, snapshot) {
            final vouchers = snapshot.data ?? const [];
            if (vouchers.isEmpty) return const SizedBox.shrink();
            return Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const ListTile(title: Text('Saved vouchers')),
                  for (final voucher in vouchers)
                    ListTile(
                      leading: const Icon(Icons.offline_pin_outlined),
                      title: Text(voucher['name'] as String),
                      subtitle: const Text('Available offline'),
                      onTap: () async {
                        try {
                          await BreathtakingServices(_api, session.accessToken)
                              .openVoucher(voucher['key'] as String,
                                  voucher['type'] as String?);
                        } catch (_) {
                          if (context.mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(
                                    content: Text(
                                        'This offline voucher could not be opened.')));
                          }
                        }
                      },
                    ),
                ]);
          },
        ),
      ],
    );
  }

  Widget _quoteCard(TravelerStayQuote quote, String accessToken) {
    return Card(
      key: Key('trips-stay-quote-${quote.id}'),
      child: ListTile(
        leading: const Icon(Icons.request_quote_outlined),
        title: Text(quote.propertyName),
        subtitle: Text(
          '${stayQuoteDates(quote)} · ${stayQuoteMoney(quote)}'
          '${quote.expired ? ' · expired' : ''}',
        ),
        trailing: const Icon(Icons.chevron_right),
        onTap: () => _openQuote(quote.id, accessToken),
      ),
    );
  }

  Future<void> _openQuote(String quoteId, String accessToken) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => StayQuoteScreen(
          api: _api,
          auth: widget.auth,
          accessToken: accessToken,
          quoteId: quoteId,
          onOpenTrip: widget.onOpenTrip,
        ),
      ),
    );
    final session = widget.auth.session;
    if (mounted && session != null) {
      await _reloadBookings(session.userId, session.accessToken);
    }
  }

  Widget _bookingCard(DemoTripBooking booking) {
    final tripReady = booking.status == 'confirmed';
    final confirmedCount = booking.services
        .where((service) => service.status == 'confirmed')
        .length;
    final paymentLines = tripBookingPaymentLines(booking);
    return Card(
      key: Key('trips-demo-booking-${booking.id}'),
      child: ListTile(
        key: tripReady ? const Key('trips-confirmed-demo') : null,
        leading: const Icon(Icons.map_outlined),
        title: Text(booking.title ?? 'Ubud demo trip'),
        subtitle: Text(
          '${bookingPhaseLabel(booking)} · '
          '$confirmedCount of ${booking.services.length} services confirmed\n'
          '${paymentLines.isEmpty ? formatDemoEgp(booking.quote.totalEgp) : paymentLines.join('\n')}',
        ),
        trailing: const Icon(Icons.chevron_right),
        onTap: () => _openBookingDetail(context, booking),
      ),
    );
  }

  Future<void> _openBookingDetail(
    BuildContext context,
    DemoTripBooking booking,
  ) async {
    final session = widget.auth.session;
    if (session == null) return;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => BookingDetailScreen(
          booking: booking,
          api: _api,
          auth: widget.auth,
          accessToken: session.accessToken,
          onOpenTrip: widget.onOpenTrip,
        ),
      ),
    );
    final current = widget.auth.session;
    if (mounted && current?.userId == session.userId) {
      setState(() {
        _offlineCards = OfflineTripCard.load(session.userId);
      });
      await _reloadBookings(current!.userId, current.accessToken);
    }
  }

  Future<void> _reloadBookings(String account, String accessToken) async {
    final generation = _generation;
    try {
      final bookings = await _api
          .listDemoTripBookings(accessToken: accessToken)
          .timeout(const Duration(seconds: 10));
      if (!mounted || generation != _generation) return;
      setState(() => _bookings = bookings);
      await _loadQuotes(accessToken, generation);
      await _forgetWithdrawnVouchers(account, bookings, generation);
    } catch (_) {
      // Keep the current list; Refresh trips reloads it.
    }
  }
}

/// Trip Brief for a paid demo booking — shared by Trips and Explore resume.
class BookingDetailScreen extends StatefulWidget {
  const BookingDetailScreen({
    super.key,
    required this.booking,
    required this.api,
    required this.auth,
    required this.accessToken,
    this.onOpenTrip,
  });

  final DemoTripBooking booking;
  final HelmApiClient api;
  final TravelerAuth auth;
  final String accessToken;
  final OpenTripModeCallback? onOpenTrip;

  @override
  State<BookingDetailScreen> createState() => _BookingDetailScreenState();
}

class _BookingDetailScreenState extends State<BookingDetailScreen> {
  late DemoTripBooking _booking;
  String? _docError;
  bool _openingDoc = false;
  bool _payingBalance = false;
  String? _balanceClientRequestKey;
  late int _generation;
  DialogRoute<void>? _documentRoute;
  Map<String, HotelChange> _hotelChanges = const {};

  @override
  void initState() {
    super.initState();
    _booking = widget.booking;
    _generation = widget.auth.authGeneration;
    widget.auth.sessionListenable.addListener(_onAuthChanged);
    _loadHotelChanges();
  }

  /// Hotel changes exist for stays HELM books by hand that are not confirmed.
  Future<void> _loadHotelChanges() async {
    final booking = _booking;
    final generation = _generation;
    if (booking.bookingKind != 'bali_stay_mock') return;
    final changes = <String, HotelChange>{};
    for (final service in booking.services) {
      if (service.kind != 'stay' ||
          (service.status != 'pending' &&
              service.status != 'needs_attention')) {
        continue;
      }
      try {
        final change = await widget.api.getHotelChange(
          accessToken: widget.accessToken,
          bookingId: booking.id,
          serviceId: service.id,
        );
        if (change.status != 'none') changes[service.id] = change;
      } catch (_) {
        // The stay still shows as pending; Refresh tries again.
      }
    }
    if (!mounted || generation != _generation || booking.id != _booking.id) {
      return;
    }
    setState(() => _hotelChanges = changes);
  }

  Future<void> _reviewHotelChange(
      DemoBookingService service, HotelChange change) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => HotelChangeReviewScreen(
          api: widget.api,
          accessToken: widget.accessToken,
          booking: _booking,
          service: service,
          change: change,
          onContactHelm: () => _contactHelm(service: service),
        ),
      ),
    );
    if (!mounted) return;
    try {
      await _refresh();
    } catch (_) {
      await _loadHotelChanges();
    }
  }

  void _onAuthChanged() {
    if (!mounted || _generation == widget.auth.authGeneration) return;
    _generation = widget.auth.authGeneration;
    final navigator = Navigator.of(context);
    final document = _documentRoute;
    if (document != null && document.isActive) {
      document.navigator?.removeRoute(document);
    }
    final booking = ModalRoute.of(context);
    if (booking != null && booking.isActive) navigator.removeRoute(booking);
  }

  @override
  void dispose() {
    widget.auth.sessionListenable.removeListener(_onAuthChanged);
    super.dispose();
  }

  Future<void> _refresh() async {
    final booking = await widget.api.getDemoTripBooking(
      accessToken: widget.accessToken,
      bookingId: _booking.id,
    );
    if (!mounted) return;
    setState(() => _booking = booking);
    await _loadHotelChanges();
  }

  Future<void> _payBalance() async {
    if (_payingBalance) return;
    setState(() {
      _payingBalance = true;
      _docError = null;
    });
    try {
      _balanceClientRequestKey ??=
          checkoutBalanceClientRequestKey(_booking.id);
      final paid = await widget.api.payPhuketBookingBalance(
        accessToken: widget.accessToken,
        bookingId: _booking.id,
        clientRequestKey: _balanceClientRequestKey!,
      );
      if (!mounted) return;
      final attempt = paid['paymentAttempt'] as Map?;
      if (attempt?['status'] == 'failed') {
        setState(() {
          _payingBalance = false;
          _docError = PlannerStrings.bilingual(
            'Mock payment failed. Your amount due is unchanged — try again.',
            'فشل الدفع التجريبي. المبلغ المستحق لم يتغيّر — حاول مرة أخرى.',
          );
        });
        return;
      }
      await _refresh();
      if (!mounted) return;
      setState(() => _payingBalance = false);
      ScaffoldMessenger.maybeOf(context)?.showSnackBar(
        SnackBar(
          content: Text(
            PlannerStrings.bilingual(
              'Paid in full. Mock payment — no real charge.',
              'تم الدفع بالكامل. دفع تجريبي — بلا خصم حقيقي.',
            ),
          ),
        ),
      );
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _payingBalance = false;
        _docError = PlannerStrings.bilingual(
          'Could not pay the balance. Refresh and try again.',
          'تعذّر دفع الباقي. حدّث الصفحة وحاول مرة أخرى.',
        );
      });
      try {
        await _refresh();
      } catch (_) {
        // Keep the message; the traveler can refresh manually.
      }
    }
  }

  Future<void> _contactHelm({DemoBookingService? service}) async {
    if (!mounted) return;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => SupportConversationPage(
          api: widget.api,
          accessToken: widget.accessToken,
          bookingId: _booking.id,
          bookingTitle: _booking.title,
          initialDraft: service == null ? '' : tripBriefSupportStarter(service),
        ),
      ),
    );
  }

  Future<void> _openDocument(DemoBookingService service) async {
    if (_openingDoc || !bookingDocumentOpenable(service)) return;
    final generation = _generation;
    setState(() {
      _openingDoc = true;
      _docError = null;
    });
    try {
      final download = await widget.api.getDemoBookingServiceDocument(
        accessToken: widget.accessToken,
        bookingId: _booking.id,
        serviceId: service.id,
      );
      if (!mounted || generation != _generation) return;
      final image = download.contentType.startsWith('image/')
          ? NetworkImage(download.url)
          : null;
      final navigator = Navigator.of(context, rootNavigator: true);
      final route = bookingDocumentDialogRoute(
        context: context,
        download: download,
        serviceId: service.id,
        image: image,
      );
      _documentRoute = route;
      try {
        await navigator.push(route);
      } finally {
        _documentRoute = null;
        if (image != null) await image.evict();
      }
    } catch (_) {
      if (mounted) {
        setState(() => _docError = 'Could not open this document.');
      }
    } finally {
      if (mounted) setState(() => _openingDoc = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final snapshot = tryParseTripPreviewDraft(_booking.constraints);
    final brief = buildTripBrief(_booking, snapshot: snapshot);
    final paymentLines = tripBookingPaymentLines(_booking);
    final theme = Theme.of(context);
    final textTheme = theme.textTheme;

    return Scaffold(
      appBar: AppBar(
        title: Text(_booking.title ?? 'Trip booking'),
        actions: [
          IconButton(
            onPressed: _refresh,
            icon: const Icon(Icons.refresh),
            tooltip: 'Refresh booking',
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(HelmSpacing.screen),
        children: [
          if (brief.destinationLabel != null) ...[
            Text(
              brief.destinationLabel!,
              key: const Key('trips-brief-destination'),
              style: textTheme.headlineSmall,
            ),
            const SizedBox(height: HelmSpacing.xs),
          ],
          if (brief.datesLabel != null) ...[
            Text(
              brief.datesLabel!,
              key: const Key('trips-brief-dates'),
              style: textTheme.bodyLarge?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
            const SizedBox(height: HelmSpacing.sm),
          ],
          Text(
            brief.statusLabel,
            key: const Key('trips-booking-status'),
            style: textTheme.titleLarge,
          ),
          const SizedBox(height: HelmSpacing.xs),
          Text(
            paymentLines.isEmpty
                ? formatDemoEgp(_booking.quote.totalEgp)
                : paymentLines.join('\n'),
            style: textTheme.bodyMedium?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
          if (brief.pendingExplanation != null) ...[
            const SizedBox(height: HelmSpacing.md),
            Text(
              brief.pendingExplanation!,
              key: const Key('trips-brief-pending'),
              style: textTheme.bodyMedium,
            ),
          ],
          if (brief.primaryAction == TripBriefPrimaryAction.payBalance) ...[
            const SizedBox(height: HelmSpacing.md),
            FilledButton(
              key: const Key('trips-pay-balance'),
              onPressed: _payingBalance ? null : _payBalance,
              child: Text(
                _payingBalance
                    ? PlannerStrings.bilingual('Paying…', 'جارٍ الدفع…')
                    : tripBriefPrimaryActionLabel(
                        TripBriefPrimaryAction.payBalance,
                        booking: _booking,
                      ),
              ),
            ),
            Text(
              PlannerStrings.bilingual(
                'Mock payment — no real charge.',
                'دفع تجريبي — بلا خصم حقيقي.',
              ),
              style: textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ],
          const SizedBox(height: HelmSpacing.xl),
          BookingTimeline(booking: _booking),
          const SizedBox(height: HelmSpacing.xl),
          TripModeCompanionCard(
            state: brief.tripModeState,
            onOpenTripMode:
                brief.tripModeState == TripBriefTripModeState.open &&
                        widget.onOpenTrip != null
                    ? () => widget.onOpenTrip!(_booking, snapshot)
                    : null,
          ),
          if (brief.nextUpcoming != null) ...[
            const SizedBox(height: HelmSpacing.xl),
            Text('Up next', style: textTheme.titleMedium),
            const SizedBox(height: HelmSpacing.sm),
            _UpcomingCard(item: brief.nextUpcoming!),
          ],
          if (brief.itineraryDays.isNotEmpty) ...[
            const SizedBox(height: HelmSpacing.lg),
            ExpansionTile(
              key: const Key('trips-brief-full-itinerary'),
              tilePadding: EdgeInsets.zero,
              childrenPadding: const EdgeInsets.only(bottom: HelmSpacing.md),
              title: Text('Full itinerary', style: textTheme.titleMedium),
              children: [
                for (final day in brief.itineraryDays) ...[
                  Align(
                    alignment: Alignment.centerLeft,
                    child: Text(
                      day.title,
                      style: textTheme.titleSmall,
                    ),
                  ),
                  if (day.stops.isEmpty)
                    const Align(
                      alignment: Alignment.centerLeft,
                      child: Text('Open time'),
                    ),
                  for (final stop in day.stops)
                    Align(
                      alignment: Alignment.centerLeft,
                      child: Text(stop.place.nameEn),
                    ),
                  const SizedBox(height: HelmSpacing.md),
                ],
              ],
            ),
          ],
          const SizedBox(height: HelmSpacing.xl),
          Text('Services', style: textTheme.titleMedium),
          const SizedBox(height: HelmSpacing.sm),
          for (final item in brief.services) ...[
            _ServiceBriefTile(
              item: item,
              hotelChange: _hotelChanges[item.service.id],
              onReviewHotelChange: () => _reviewHotelChange(
                  item.service, _hotelChanges[item.service.id]!),
              openingDoc: _openingDoc,
              onOpenDocument: () => _openDocument(item.service),
              onContactHelm: () => _contactHelm(service: item.service),
            ),
            const SizedBox(height: HelmSpacing.md),
          ],
          if (_docError != null) Text(_docError!),
          const SizedBox(height: HelmSpacing.lg),
          OutlinedButton(
            key: const Key('trips-get-help'),
            onPressed: () => _contactHelm(),
            child: const Text('Contact Helm'),
          ),
        ],
      ),
    );
  }
}

class _UpcomingCard extends StatelessWidget {
  const _UpcomingCard({required this.item});

  final TripBriefUpcomingItem item;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Semantics(
      container: true,
      label: [
        item.title,
        if (item.whenLabel != null) item.whenLabel!,
        if (item.locationLabel != null) item.locationLabel!,
      ].join(', '),
      child: Container(
        key: const Key('trips-brief-up-next'),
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
            Text(item.title, style: theme.textTheme.titleSmall),
            if (item.whenLabel != null) ...[
              const SizedBox(height: HelmSpacing.xs),
              Text(
                item.whenLabel!,
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ],
            if (item.locationLabel != null &&
                item.locationLabel != item.title) ...[
              const SizedBox(height: HelmSpacing.xs),
              Text(
                item.locationLabel!,
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _ServiceBriefTile extends StatelessWidget {
  const _ServiceBriefTile({
    required this.item,
    required this.hotelChange,
    required this.onReviewHotelChange,
    required this.openingDoc,
    required this.onOpenDocument,
    required this.onContactHelm,
  });

  final TripBriefService item;
  final HotelChange? hotelChange;
  final VoidCallback onReviewHotelChange;
  final bool openingDoc;
  final VoidCallback onOpenDocument;
  final VoidCallback onContactHelm;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final service = item.service;
    final change = hotelChange;
    final changeLine = change == null ? null : hotelChangeStatusLine(change);
    final statusStyle = theme.textTheme.labelLarge?.copyWith(
      color: theme.colorScheme.onSurface,
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        LayoutBuilder(
          builder: (context, constraints) {
            final stacked = constraints.maxWidth < 360 ||
                MediaQuery.textScalerOf(context).scale(14) > 18;
            final status = Text(
              item.statusLabel,
              key: Key('trips-service-status-${service.id}'),
              textAlign: stacked ? TextAlign.start : TextAlign.end,
              style: statusStyle,
            );
            final label = Text(
              item.label,
              style: theme.textTheme.titleSmall,
            );
            if (stacked) {
              return Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  label,
                  const SizedBox(height: HelmSpacing.xs),
                  status,
                ],
              );
            }
            return Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(child: label),
                const SizedBox(width: HelmSpacing.sm),
                Flexible(child: status),
              ],
            );
          },
        ),
        if (item.attentionAction != null) ...[
          const SizedBox(height: HelmSpacing.xs),
          Text(
            item.attentionAction!,
            key: Key('trips-attention-action-${service.id}'),
            style: theme.textTheme.bodyMedium,
          ),
        ],
        if (changeLine != null) ...[
          const SizedBox(height: HelmSpacing.xs),
          Text(
            changeLine,
            key: Key('trips-hotel-change-status-${service.id}'),
            style: theme.textTheme.bodyMedium,
          ),
          const SizedBox(height: HelmSpacing.sm),
          OutlinedButton(
            key: Key('trips-review-hotel-changes-${service.id}'),
            onPressed: onReviewHotelChange,
            child: const Text('Review hotel changes'),
          ),
        ],
        if (item.detailLines.isNotEmpty) ...[
          const SizedBox(height: HelmSpacing.sm),
          Text(
            item.detailLines.join('\n'),
            key: Key('trips-service-details-${service.id}'),
            style: theme.textTheme.bodyMedium?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
        if (item.lastUpdatedLabel != null) ...[
          const SizedBox(height: HelmSpacing.xs),
          Text(
            item.lastUpdatedLabel!,
            key: Key('trips-service-updated-${service.id}'),
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
        if (bookingDocumentOpenable(service)) ...[
          const SizedBox(height: HelmSpacing.sm),
          TextButton(
            key: Key('trips-open-doc-${service.id}'),
            onPressed: openingDoc ? null : onOpenDocument,
            child: Text(bookingDocumentActionLabel(service)),
          ),
        ],
        if (item.showContactHelm) ...[
          const SizedBox(height: HelmSpacing.sm),
          OutlinedButton(
            key: Key('trips-service-get-help-${service.id}'),
            onPressed: onContactHelm,
            child: const Text('Contact Helm'),
          ),
        ],
      ],
    );
  }
}
