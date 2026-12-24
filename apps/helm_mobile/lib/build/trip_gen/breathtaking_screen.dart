import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../discover/destination_list_item.dart';
import '../../support/support_conversation_page.dart';
import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import '../../widgets/helm_editorial_row.dart';
import 'arrival_moments.dart';
import 'breathtaking_services.dart';
import 'breathtaking_trip.dart';
import 'departure_mode.dart';
import 'driver_destination.dart';
import 'night_edit.dart';
import 'trip_detour.dart';
import 'trip_mode_arrival.dart';
import 'trip_mode_ask_helm.dart';
import 'trip_mode_assistance.dart';
import 'trip_mode_header.dart';
import 'trip_mode_access.dart';
import 'trip_mode_hero.dart';
import 'trip_mode_next_moment.dart';
import 'trip_mode_recap.dart';
import 'trip_mode_theme.dart';
import 'trip_mode_trip_card.dart';
import 'trip_mode_vouchers.dart';
import 'trip_mode_timeline.dart';
import 'trip_mode_weather_briefing.dart';
import 'trip_postcard.dart';
import 'trip_wayfinding.dart';

class BreathtakingScreen extends StatefulWidget {
  const BreathtakingScreen(
      {super.key,
      required this.trip,
      required this.services,
      required this.account,
      this.launchDirections = openTripDirections,
      this.openDocument,
      this.now});

  final BreathtakingTrip trip;
  final BreathtakingServices services;
  final String account;
  final DirectionsLauncher launchDirections;

  /// Opens a voucher in the booking document dialog instead of saving it
  /// offline, for platforms without the native voucher store.
  final Future<void> Function(DemoBookingService)? openDocument;
  final DateTime Function()? now;

  @override
  State<BreathtakingScreen> createState() => _BreathtakingScreenState();
}

class _BreathtakingScreenState extends State<BreathtakingScreen>
    with WidgetsBindingObserver {
  late BreathtakingTrip _trip;
  late int _dayIndex;
  _TripPane _pane = _TripPane.today;
  final _moods = <String, TripMood>{};
  final _forecasts = <String, Future<Map<String, dynamic>>>{};
  final _question = TextEditingController();
  final _chat = <TripModeAskTurn>[];
  bool _asking = false;
  bool _alertBusy = false;
  String? _voucherBusy;
  final _cached = <String>{};
  late final ArrivalMoments _arrivalStore;
  List<ArrivalMoment> _moments = [];
  bool _arrivalsReady = false;
  bool _arrivalBusy = false;
  bool _postcardOpen = false;
  bool _refreshingBooking = false;
  bool _bookingNeedsAttention = false;
  List<String> _pickupChanges = [];
  List<String> _driverChanges = [];
  final _detours = <String, TripDetour>{};
  bool _detourBusy = false;
  final _covers = <String, _DestinationCover>{};
  final _coverLoads = <String, Future<void>>{};
  final _coverEpoch = <String, int>{};

  BreathtakingTrip get trip => _trip;
  BreathtakingDay get day => trip.days[_dayIndex];
  TripMood get mood => _moods[day.date] ?? TripMood.original;
  DateTime get now => widget.now?.call() ?? DateTime.now();
  String get _preferenceScope =>
      'trip-mood.${widget.account}.${trip.booking.id}.';
  String _voucherKey(String id) => '${widget.account}.${trip.booking.id}.$id';
  String get _alertPrefix => '${widget.account}|${trip.booking.id}|';
  String get _alertsOptIn => 'trip-alert-opt-in.$_alertPrefix';
  String get _alertsNeedSync => 'trip-alert-needs-sync.$_alertPrefix';
  String get _pickupBaseline => 'pickup-summary.$_alertPrefix';
  String get _driverBaseline => 'driver-summary.$_alertPrefix';
  String _detourKey(String date) => 'trip-detour.$_alertPrefix$date';

  @override
  void initState() {
    super.initState();
    _trip = widget.trip;
    WidgetsBinding.instance.addObserver(this);
    _dayIndex = trip.todayIndex(now);
    _arrivalStore = ArrivalMoments(
        widget.account, trip.booking.id, widget.services.platform);
    _restoreArrivals();
    _restore();
    _refreshBooking(quiet: true);
    _ensureCover(day.city);
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _refreshBooking(quiet: true);
      _ensureCover(day.city);
    }
  }

  Map<String, String> _savedSummary(
      SharedPreferences preferences, String key, Map<String, String> fallback) {
    final stored = preferences.getString(key);
    if (stored != null) {
      try {
        final decoded = jsonDecode(stored);
        if (decoded is Map) return Map<String, String>.from(decoded);
      } on FormatException {
        return fallback;
      } on TypeError {
        return fallback;
      }
    }
    return fallback;
  }

  Future<void> _refreshBooking({bool quiet = false}) async {
    if (_refreshingBooking || _alertBusy) return;
    setState(() => _refreshingBooking = true);
    try {
      final fresh = await widget.services.refreshBooking(trip.booking.id);
      if (!mounted) return;
      final preferences = await SharedPreferences.getInstance();
      if (!mounted) return;
      final updated = BreathtakingTrip.fromBooking(fresh);
      final optedIn = preferences.getBool(_alertsOptIn) == true;
      if (updated == null) {
        setState(() => _bookingNeedsAttention = true);
        if (optedIn) {
          await preferences.setBool(_alertsNeedSync, true);
          await widget.services
              .alerts(widget.account, [], replacePrefix: _alertPrefix);
        }
        return;
      }
      final previous = _savedSummary(
          preferences, _pickupBaseline, confirmedPickupSummary(trip));
      final previousDrivers = _savedSummary(
          preferences, _driverBaseline, confirmedDriverSummary(trip));
      final latestDrivers = confirmedDriverSummary(updated);
      final changedDrivers = {...previousDrivers.keys, ...latestDrivers.keys}
          .where((id) => previousDrivers[id] != latestDrivers[id])
          .toList();
      final latest = confirmedPickupSummary(updated);
      final changed = {...previous.keys, ...latest.keys}
          .where((id) => previous[id] != latest[id])
          .toList();
      final activeDate = day.date;
      final confirmationRestored = _bookingNeedsAttention;
      final needsAlertSync = optedIn &&
          (changed.isNotEmpty ||
              confirmationRestored ||
              preferences.getBool(_alertsNeedSync) == true);
      if (needsAlertSync) await preferences.setBool(_alertsNeedSync, true);
      if (!mounted) return;
      setState(() {
        _trip = updated;
        final sameDay = trip.days.indexWhere((item) => item.date == activeDate);
        _dayIndex = sameDay >= 0 ? sameDay : trip.todayIndex(now);
        _bookingNeedsAttention = false;
        if (changedDrivers.isNotEmpty) {
          _driverChanges = [
            for (final id in changedDrivers)
              latestDrivers[id] ?? 'Driver assignment awaiting confirmation',
          ];
        }
        if (changed.isNotEmpty) {
          _pickupChanges = [
            for (final id in changed)
              '${previous[id] == null ? '' : 'Before · ${previous[id]}\n'}'
                  '${latest[id] == null ? 'Pickup or meeting point awaiting confirmation' : 'Now · ${latest[id]}'}',
          ];
        }
      });
      await preferences.setString(_pickupBaseline, jsonEncode(latest));
      await preferences.setString(_driverBaseline, jsonEncode(latestDrivers));

      try {
        final cards = await OfflineTripCard.load(widget.account);
        if (cards.any((card) => card.id == updated.booking.id)) {
          await OfflineTripCard.fromTrip(updated).save(widget.account);
        }
      } catch (_) {
        _message('Booking refreshed. Please save the Trip Card again.');
      }
      if (needsAlertSync && mounted) {
        try {
          final scheduled = await widget.services.alerts(
              widget.account, bookedStopReminders(updated, now, widget.account),
              replacePrefix: _alertPrefix);
          if (scheduled) {
            await preferences.remove(_alertsNeedSync);
          } else {
            _message(
                'Pickup updated. HELM will retry reminders after you refresh.');
          }
        } catch (_) {
          _message(
              'Pickup updated. HELM will retry reminders after you refresh.');
        }
      } else if (!quiet && changed.isEmpty && changedDrivers.isEmpty) {
        _message('Booking details are up to date.');
      }
    } catch (_) {
      if (!quiet) {
        _message(
            'Booking refresh unavailable. Showing your last saved details.');
      }
    } finally {
      if (mounted) setState(() => _refreshingBooking = false);
    }
  }

  Future<void> _restoreArrivals() async {
    final saved = await _arrivalStore.load();
    if (!mounted) return;
    setState(() {
      _moments = saved;
      _arrivalsReady = true;
    });
  }

  bool _visited(BreathtakingDay day, TripStop stop) =>
      _moments.any((moment) => moment.id == ArrivalMoment.stopId(day, stop));

  Future<void> _saveMoments(List<ArrivalMoment> moments) async {
    await _arrivalStore.save(moments);
    if (mounted) setState(() => _moments = moments);
  }

  Future<void> _arrive(BreathtakingDay day, TripStop stop) async {
    if (!_arrivalsReady || _arrivalBusy || _visited(day, stop)) return;
    setState(() => _arrivalBusy = true);
    final moment = ArrivalMoment(
        id: ArrivalMoment.stopId(day, stop),
        city: day.city,
        date: day.date,
        place: stop['label'] as String);
    try {
      await _saveMoments([..._moments, moment]);
      if (!mounted) return;
      _ensureCover(day.city);
      await Navigator.of(context).push<void>(
        PageRouteBuilder<void>(
          opaque: true,
          fullscreenDialog: true,
          pageBuilder: (routeContext, _, __) => Theme(
            data: TripModeTheme.data(),
            child: TripModeArrivalExperience(
              stopName: moment.place,
              destinationName: day.cityLabel,
              dateLabel: _readableDate(day.date),
              imageUrl: _visibleCoverUrl(),
              onMaybeLater: () => Navigator.of(routeContext).pop(),
              onContinue: () => Navigator.of(routeContext).pop(),
              onCaptureFailed: () {
                if (routeContext.mounted) Navigator.of(routeContext).pop();
              },
              onCapture: () async {
                try {
                  return await _captureArrivalPhoto(moment);
                } catch (_) {
                  _message(
                      'Arrival saved. The camera or photo was unavailable on this device.');
                  rethrow;
                }
              },
            ),
          ),
        ),
      );
    } catch (_) {
      _message(_visited(day, stop)
          ? 'Arrival saved. The camera or photo was unavailable on this device.'
          : 'The arrival couldn’t be saved. Please try again.');
    } finally {
      if (mounted) setState(() => _arrivalBusy = false);
    }
  }

  Future<Uint8List?> _captureArrivalPhoto(ArrivalMoment moment) async {
    final Uint8List? photo;
    try {
      photo = await _arrivalStore.capture();
    } on PlatformException catch (error) {
      if (error.code != 'arrival_camera_permission') rethrow;
      _message('Arrival saved. To take photos, allow Camera in Settings.');
      return null;
    }
    if (!mounted || photo == null) return photo;
    final key =
        '${widget.account}.${trip.booking.id}.${moment.date}.${DateTime.now().microsecondsSinceEpoch}';
    await _arrivalStore.savePhoto(key, photo);
    try {
      if (mounted) {
        await _saveMoments([
          for (final item in _moments)
            item.id == moment.id ? item.withPhoto(key) : item,
        ]);
      } else {
        await _arrivalStore.deletePhoto(key);
      }
    } catch (_) {
      await _arrivalStore.deletePhoto(key);
      rethrow;
    }
    return photo;
  }

  Future<void> _removeArrivalPhoto(ArrivalMoment moment) async {
    final key = moment.photoKey;
    if (_arrivalBusy || key == null) return;
    final remove = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Remove this photo?'),
        content: const Text(
            'Your visit stays in the recap. The photo is deleted from HELM on this device.'),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('Keep photo')),
          FilledButton(
              onPressed: () => Navigator.pop(context, true),
              child: const Text('Remove photo')),
        ],
      ),
    );
    if (!mounted || remove != true || _arrivalBusy) return;
    setState(() => _arrivalBusy = true);
    try {
      await _arrivalStore.deletePhoto(key);
      await _saveMoments([
        for (final item in _moments)
          item.id == moment.id ? item.withPhoto(null) : item,
      ]);
    } catch (_) {
      _message('The photo couldn’t be removed. Please try again.');
    } finally {
      if (mounted) setState(() => _arrivalBusy = false);
    }
  }

  Future<void> _restore() async {
    final preferences = await SharedPreferences.getInstance();
    final stored = <String, TripMood>{};
    final detours = <String, TripDetour>{};
    for (final day in trip.days) {
      final value = preferences.getString('$_preferenceScope${day.date}');
      for (final mood in TripMood.values.where((mood) => mood.name == value)) {
        stored[day.date] = mood;
      }
      try {
        final detour = TripDetour.read(
            jsonDecode(preferences.getString(_detourKey(day.date)) ?? 'null'));
        if (detour != null && detour.matchesBooking(trip.booking)) {
          detours[day.date] = detour;
        }
      } on FormatException {
        // Ignore an unreadable local edit and keep the saved itinerary.
      }
    }
    final saved = <String>{};
    for (final service in trip.booking.services
        .where((service) => service.document.available)) {
      if (await widget.services.hasVoucher(_voucherKey(service.id))) {
        saved.add(service.id);
      }
    }
    if (!mounted) return;
    setState(() {
      _moods.addAll(stored);
      _detours.addAll(detours);
      _cached.addAll(saved);
    });
  }

  Future<void> _changeMood(TripMood selected) async {
    final date = day.date;
    setState(() => _moods[date] = selected);
    final preferences = await SharedPreferences.getInstance();
    await preferences.setString('$_preferenceScope$date', selected.name);
  }

  Future<void> _suggestDetour(bool rescue) async {
    if (_detourBusy || _bookingNeedsAttention) return;
    final activeDay = day;
    final base = day.stops(mood);
    final feature = rescue ? 'Save My Day' : 'One Good Detour';
    setState(() => _detourBusy = true);
    try {
      final result = await widget.services.dayDetour(
          trip.booking.id, activeDay.date, rescue,
          mockNow:
              trip.booking.mockPayment == true ? widget.now?.call() : null);
      if (!mounted || activeDay.date != day.date) return;
      final detour = TripDetour.read(result['proposal']);
      final proposed = detour?.apply(base, activeDay.date,
          visited: (stop) => _visited(activeDay, stop));
      if (detour == null ||
          proposed == null ||
          !detour.matchesBooking(trip.booking)) {
        _message(result['reason'] as String? ??
            'There is no safe indoor stop before this booking.');
        return;
      }
      final checked = detour.forBooking(trip.booking);

      (int, int) spending(List<TripStop> stops) =>
          activeDay.spendingFor(stops, trip.adults).fold((0, 0),
              (total, line) => (total.$1 + line.low, total.$2 + line.high));
      final before = spending(base);
      final after = spending(proposed);
      final removed = base
          .where((stop) => !proposed.contains(stop))
          .map((stop) => stop['label'])
          .join(', ');
      final accepted = await showDialog<bool>(
          context: context,
          builder: (context) => AlertDialog(
                title: Text(feature),
                content: SingleChildScrollView(
                    child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                      Text(detour.name,
                          style: Theme.of(context).textTheme.titleMedium),
                      Text(
                          'Indoor stop · ${detour.stop['startLocal']}–${detour.stop['endLocal']}'),
                      Text(
                          'Start from ${detour.anchorName}. Allow about ${detour.walkMinutes} minutes each way.'),
                      Text('Leave by ${detour.leaveBy} (Thailand time)'),
                      Text(
                          '${detour.fixedLabel} stays fixed. Includes ${detour.bufferMinutes} minutes at the meeting point.'),
                      if (removed.isNotEmpty) Text('Set aside · $removed'),
                      const SizedBox(height: 12),
                      Text('Estimated spending for ${trip.adults}'),
                      Text('Before · THB ${before.$1}–${before.$2}'),
                      Text('With this change · THB ${after.$1}–${after.$2}'),
                    ])),
                actions: [
                  TextButton(
                      onPressed: () => Navigator.pop(context, false),
                      child: const Text('Keep my plan')),
                  FilledButton(
                      onPressed: () => Navigator.pop(context, true),
                      child: const Text('Use this plan')),
                ],
              ));
      if (!mounted || accepted != true) return;
      final fresh = await widget.services.refreshBooking(trip.booking.id);
      if (!mounted) return;
      final leaveForVenue = DateTime.parse(
              '${activeDay.date}T${detour.stop['startLocal']}:00+07:00')
          .subtract(Duration(minutes: detour.walkMinutes));
      if (!checked.matchesBooking(fresh) ||
          now.isAfter(leaveForVenue) ||
          day.date != activeDay.date) {
        _message(
            'The timing or pickup changed. Check your booking and try a new detour.');
        return;
      }
      final preferences = await SharedPreferences.getInstance();
      if (!await preferences.setString(
          _detourKey(activeDay.date), jsonEncode(checked.data))) {
        throw StateError('Could not save the detour');
      }
      if (mounted) setState(() => _detours[activeDay.date] = checked);
    } catch (_) {
      _message('The detour could not be checked. Your itinerary is unchanged.');
    } finally {
      if (mounted) setState(() => _detourBusy = false);
    }
  }

  Future<void> _removeDetour() async {
    final date = day.date;
    final preferences = await SharedPreferences.getInstance();
    if (await preferences.remove(_detourKey(date)) && mounted) {
      setState(() => _detours.remove(date));
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _question.dispose();
    super.dispose();
  }

  void _message(String text) {
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
    }
  }

  Future<void> _enableAlerts() async {
    final alerts = bookedStopReminders(trip, now, widget.account);
    if (alerts.isEmpty) {
      _message('There are no upcoming reminder times for this trip.');
      return;
    }
    setState(() => _alertBusy = true);
    try {
      final allowed = await widget.services
          .alerts(widget.account, alerts, replacePrefix: _alertPrefix);
      if (allowed) {
        final preferences = await SharedPreferences.getInstance();
        await preferences.setBool(_alertsOptIn, true);
        await preferences.remove(_alertsNeedSync);
      }
      _message(allowed
          ? '${alerts.length} reminders scheduled on this device.'
          : 'Allow HELM notifications in device settings.');
    } catch (_) {
      _message(
          'Device reminders are unavailable here. Your paid activities are listed in Today.');
    } finally {
      if (mounted) setState(() => _alertBusy = false);
    }
  }

  Future<void> _testReminder() async {
    if (_alertBusy) return;
    setState(() => _alertBusy = true);
    try {
      final allowed = await widget.services.alerts(widget.account, [
        {
          'id': '${widget.account}|test|${trip.booking.id}',
          'at': now.add(const Duration(minutes: 2)).millisecondsSinceEpoch,
          'title': 'HELM test reminder',
          'body': 'This is a test. Your booking times are unchanged.',
        }
      ]);
      _message(allowed
          ? 'Test reminder scheduled for about two minutes from now.'
          : 'Allow HELM notifications in device settings.');
    } catch (_) {
      _message('Device reminders are unavailable here.');
    } finally {
      if (mounted) setState(() => _alertBusy = false);
    }
  }

  Future<void> _openDocument(DemoBookingService service) async {
    setState(() => _voucherBusy = service.id);
    try {
      await widget.openDocument!(service);
    } catch (_) {
      _message('This voucher could not be opened. Check your connection.');
    } finally {
      if (mounted) setState(() => _voucherBusy = null);
    }
  }

  Future<void> _showStopVoucher(DemoBookingService service) async {
    if (_voucherBusy != null) return;
    if (widget.openDocument != null) return _openDocument(service);
    setState(() => _voucherBusy = service.id);
    try {
      final key = _voucherKey(service.id);
      if (!await widget.services.hasVoucher(key)) {
        await widget.services
            .saveVoucher(key, widget.account, trip.booking.id, service);
      }
      if (!mounted) return;
      setState(() => _cached.add(service.id));
      await widget.services.openVoucher(key, service.document.contentType);
    } catch (_) {
      _message(
          'This voucher could not be opened. Connect to the internet to download it.');
    } finally {
      if (mounted) setState(() => _voucherBusy = null);
    }
  }

  void _contactHelm(GuidedStop stop) {
    Navigator.of(context).push(MaterialPageRoute<void>(
        builder: (_) => SupportConversationPage(
              api: widget.services.api,
              accessToken: widget.services.token,
              bookingId: trip.booking.id,
              bookingTitle: trip.booking.title,
              initialDraft:
                  'I need help with ${stop.title} on ${trip.clock.local(stop.time)} (${trip.clock.label}).'
                  '${stop.meetingPoint == null ? '' : ' Meeting point: ${stop.meetingPoint}.'}',
            )));
  }

  Future<void> _ask([String? prompt]) async {
    final question = (prompt ?? _question.text).trim();
    if (_asking || question.isEmpty) return;
    final date = day.date;
    _question.clear();
    setState(() => _asking = true);
    try {
      final response =
          await widget.services.ask(trip.booking.id, date, question);
      final places = [
        for (final item in tripRows(response['choices']))
          if (item['name'] is String &&
              (item['name'] as String).trim().isNotEmpty)
            TripModeAskPlace(
              name: (item['name'] as String).trim(),
              area: item['area'] is String
                  ? (item['area'] as String).replaceAll('-', ' ').trim()
                  : '',
            ),
      ];
      if (mounted) {
        setState(() => _chat.add(TripModeAskTurn(
              question: question,
              date: date,
              places: places,
              source: response['source'] is String
                  ? response['source'] as String
                  : 'catalog',
              note: response['note'] is String
                  ? response['note'] as String
                  : null,
            )));
      }
    } catch (_) {
      if (mounted) {
        setState(() => _chat.add(TripModeAskTurn(
              question: question,
              date: date,
              places: const [],
              source: 'catalog',
              error:
                  'Chat is unavailable. Check your connection and try again.',
            )));
      }
    } finally {
      if (mounted) setState(() => _asking = false);
    }
  }

  static const _coverFreshFor = Duration(seconds: 240);

  String? _visibleCoverUrl() {
    final slug = day.city;
    final cached = _covers[slug];
    if (cached == null || !cached.isFresh) {
      _ensureCover(slug);
      return null;
    }
    return cached.url;
  }

  String? _cachedCoverUrl(String slug) {
    final cached = _covers[slug];
    if (cached == null || !cached.isFresh) return null;
    return cached.url;
  }

  void _ensureCover(String slug) {
    final cached = _covers[slug];
    if (cached != null && cached.isFresh) return;
    _coverLoads.putIfAbsent(slug, () => _loadCover(slug));
  }

  Future<void> _loadCover(String slug) async {
    final epoch = (_coverEpoch[slug] ?? 0) + 1;
    _coverEpoch[slug] = epoch;
    String? url;
    try {
      final item = DestinationListItem.fromJson(
          await widget.services.api.getDestination(slug));
      final cover = item.coverImageUrl;
      url = helmResolvableMediaUrl(cover) ? cover!.trim() : null;
    } catch (_) {
      url = null;
    }
    if (!mounted || _coverEpoch[slug] != epoch) {
      if (_coverEpoch[slug] == epoch) _coverLoads.remove(slug);
      return;
    }
    setState(() {
      _covers[slug] = _DestinationCover(url, DateTime.now());
    });
    _coverLoads.remove(slug);
  }

  String _timelineTime(TripStop item) {
    final confirmed = item['confirmedLocal'];
    if (confirmed is String && confirmed.trim().isNotEmpty) {
      final parts = confirmed.trim().split(RegExp(r'\s+'));
      return parts.length > 1 ? parts.last : confirmed.trim();
    }
    final start = item['startLocal'];
    final end = item['endLocal'];
    if (start is String && end is String && end.trim().isNotEmpty) {
      return '$start–$end';
    }
    return start is String ? start : '';
  }

  String _readableDate(String isoDate) {
    final parsed = DateTime.tryParse(isoDate);
    if (parsed == null) return isoDate;
    const weekdays = [
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday'
    ];
    const months = [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December'
    ];
    return '${weekdays[parsed.weekday - 1]} ${parsed.day} ${months[parsed.month - 1]}';
  }

  Widget _hero() => trip.isBali
      ? TripModeHero(
          cityLabel: day.cityLabel,
          countryLabel: trip.clock.country,
          chapterLabel: 'Day ${_dayIndex + 1} of ${trip.days.length}',
          dateLabel: _readableDate(day.date),
          progressLabel: trip.clock.label,
          dayIndex: _dayIndex,
          dayCount: trip.days.length,
          imageUrl: _visibleCoverUrl(),
          weather: const SizedBox.shrink(),
        )
      : FutureBuilder<Map<String, dynamic>>(
        future: _forecasts.putIfAbsent(
            day.date, () => widget.services.weather(trip.booking.id, day.date)),
        builder: (context, snap) {
          final data = snap.data;
          final loading = snap.connectionState == ConnectionState.waiting;
          final rain = (data?['rain'] as num?)?.toInt();
          final forecast = data?['status'] == 'forecast' && rain != null;
          final high = data?['high'] as num?;
          final clothing = !forecast
              ? null
              : rain >= 45
                  ? 'Pack a light rain layer and shoes with good grip.'
                  : (high ?? 0) >= 30
                      ? 'Wear light layers and bring a hat.'
                      : 'Bring a light layer for the evening.';
          final summary = loading
              ? 'Checking the forecast…'
              : forecast
                  ? '${(data?['low'] as num?)?.round()}–${high?.round()}°C · $rain% chance of rain'
                  : data?['status'] == 'outside_forecast_window'
                      ? 'Forecast opens closer to this date'
                      : 'Forecast unavailable';
          return TripModeHero(
            cityLabel: day.cityLabel,
            countryLabel: 'Thailand',
            chapterLabel: 'Day ${_dayIndex + 1} of ${trip.days.length}',
            dateLabel: _readableDate(day.date),
            progressLabel: 'Thailand local time',
            dayIndex: _dayIndex,
            dayCount: trip.days.length,
            imageUrl: _visibleCoverUrl(),
            weather: TripModeWeatherBriefing(
              summary: summary,
              advice: clothing,
              raining: (rain ?? 0) >= 45,
              onRefresh: loading
                  ? null
                  : () => setState(() => _forecasts.remove(day.date)),
            ),
          );
        },
      );

  Widget _today() {
    final planned = day.stops(mood);
    final savedDetour = _detours[day.date];
    final revised = !_bookingNeedsAttention &&
            savedDetour?.matchesBooking(trip.booking) == true
        ? savedDetour!
            .apply(planned, day.date, visited: (stop) => _visited(day, stop))
        : null;
    final stops = revised ?? planned;
    final guided = nextGuidedStop(
        trip: trip,
        day: day,
        stops: stops,
        now: now,
        visited: (stop) => _visited(day, stop));
    final driver = guided?.service == null
        ? null
        : DriverDestination.fromService(guided!.service!);
    final spending = day.spendingFor(stops, trip.adults);
    final low = spending.fold(0, (total, line) => total + line.low);
    final high = spending.fold(0, (total, line) => total + line.high);
    final upcoming = stops.where((item) {
      final time = DateTime.tryParse(item['confirmedStart'] as String? ??
          '${day.date}T${item['startLocal']}:00${trip.clock.zone}');
      return !_visited(day, item) && time != null && time.isAfter(now);
    }).firstOrNull;
    final momentStop = guided == null
        ? upcoming
        : stops.where((item) => item['label'] == guided.title).firstOrNull;
    final momentTitle = guided?.title ?? upcoming?['label'] as String?;
    final momentTime = guided != null
        ? trip.clock.local(guided.time).substring(11)
        : upcoming?['confirmedLocal'] as String? ??
            upcoming?['startLocal'] as String?;
    final momentMeeting = guided?.meetingPoint ??
        (upcoming?['meetingPoint'] is String
            ? upcoming!['meetingPoint'] as String
            : null);
    final momentPayment = momentStop == null
        ? null
        : momentStop['prepaid'] == true
            ? 'Prepaid · fixed time'
            : momentStop['gateAdmissionMinor'] != null
                ? 'Pay at the gate'
                : null;
    return ListView(
        key: const PageStorageKey('breathtaking-today'),
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.only(bottom: 32),
        children: [
          _hero(),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(children: [
                  Flexible(
                    child: Align(
                      alignment: Alignment.centerLeft,
                      child: TextButton.icon(
                          icon: const Icon(Icons.chevron_left),
                          label: const Text('Previous day'),
                          onPressed: _dayIndex > 0
                              ? () => setState(() {
                                    _dayIndex--;
                                    _ensureCover(day.city);
                                  })
                              : null),
                    ),
                  ),
                  TextButton(
                      onPressed: _dayIndex + 1 < trip.days.length
                          ? () => setState(() {
                                _dayIndex++;
                                _ensureCover(day.city);
                              })
                          : null,
                      child: const Text('Next day')),
                  IconButton(
                    tooltip: 'Refresh booking details',
                    onPressed: _refreshingBooking || _alertBusy
                        ? null
                        : () => _refreshBooking(),
                    icon: const Icon(Icons.refresh),
                  ),
                ]),
                TripModeNextMoment(
                  key: const Key('trip-mode-next-moment'),
                  title: _bookingNeedsAttention ? null : momentTitle,
                  timeLabel: _bookingNeedsAttention ? null : momentTime,
                  meetingPoint: _bookingNeedsAttention ? null : momentMeeting,
                  paymentStatus: _bookingNeedsAttention ? null : momentPayment,
                  detailLines: _bookingNeedsAttention
                      ? const []
                      : PickupDriver.fromService(guided?.service)?.lines ??
                          const [],
                  loading: _refreshingBooking,
                  unavailable: _bookingNeedsAttention,
                  onTakeMeThere: !_bookingNeedsAttention && guided != null
                      ? () => showNextStop(
                          context, guided, widget.launchDirections,
                          onSupport: guided.service == null
                              ? null
                              : () => _contactHelm(guided),
                          onVoucher: guided.service?.document.available == true
                              ? () => _showStopVoucher(guided.service!)
                              : null)
                      : null,
                  onShowDriver: !_bookingNeedsAttention && driver != null
                      ? () => showDriverCard(context, driver)
                      : null,
                ),
                if (!_bookingNeedsAttention)
                  DepartureBoard(
                      date: day.date,
                      booking: trip.booking,
                      clock: trip.clock,
                      onVoucher: _showStopVoucher),
                if (revised != null)
                  Card(
                      child: ListTile(
                    leading: const Icon(Icons.timer_outlined),
                    title: Text('Leave by ${savedDetour!.leaveBy}'),
                    subtitle: Text('${savedDetour.fixedLabel} · Thailand time'),
                    trailing: TextButton(
                        onPressed: _removeDetour,
                        child: const Text('Remove detour')),
                  )),
                if (_pickupChanges.isNotEmpty)
                  Card(
                      child: ExpansionTile(
                    initiallyExpanded: true,
                    leading: const Icon(Icons.update),
                    title: const Text('Pickup updated'),
                    children: [
                      for (final change in _pickupChanges)
                        ListTile(subtitle: Text(change)),
                      TextButton(
                          onPressed: () => setState(_pickupChanges.clear),
                          child: const Text('Got it')),
                    ],
                  )),
                if (!_bookingNeedsAttention && _driverChanges.isNotEmpty)
                  Card(
                      child: ExpansionTile(
                    initiallyExpanded: true,
                    leading: const Icon(Icons.directions_car_outlined),
                    title: const Text('Driver updated'),
                    children: [
                      for (final change in _driverChanges)
                        ListTile(subtitle: Text(change)),
                      TextButton(
                          onPressed: () => setState(_driverChanges.clear),
                          child: const Text('Got it')),
                    ],
                  )),
                if (!trip.isBali)
                  Card(
                      child: ExpansionTile(
                  title: Text('THB $low–$high for ${trip.adults}',
                      key: const Key('breathtaking-spend')),
                  subtitle: const Text(
                      'Estimated spending today · prepaid items excluded'),
                  children: [
                    for (final row in spending)
                      ListTile(
                          title: Text(row.label),
                          trailing: Text(row.low == row.high
                              ? 'THB ${row.low}'
                              : 'THB ${row.low}–${row.high}'))
                  ],
                )),
                TripModeTimeline(
                  stops: [
                    for (final item in stops)
                      TripModeTimelineStop(
                        id: 'trip-stop-${item['startLocal']}-${item['label']}',
                        title: item['label'] as String? ?? '',
                        timeLabel: _timelineTime(item),
                        paymentLabel: item['prepaid'] == true
                            ? 'Prepaid · fixed time'
                            : item['gateAdmissionMinor'] != null
                                ? 'Pay at the gate'
                                : null,
                        meetingPoint: item['meetingPoint'] as String?,
                        locked: BreathtakingDay.locked(item),
                        upcoming: upcoming != null && identical(item, upcoming),
                        visited: _visited(day, item),
                        canArrive: ArrivalMoment.supports(item),
                        arriveEnabled: _arrivalsReady && !_arrivalBusy,
                        onArrive: () => _arrive(day, item),
                        onVoucher: _stopVoucherAction(item),
                        onShowDriver: _stopDriverAction(item),
                      ),
                  ],
                ),
                const SizedBox(height: HelmSpacing.lg),
                _BookingEssentials(
                  cancellationNotes: tripModeCancellationNotes(trip.booking),
                  tripCardEnabled: !_bookingNeedsAttention,
                  onOpenTripCard: () =>
                      setState(() => _pane = _TripPane.tripCard),
                  onOpenVouchers: () =>
                      setState(() => _pane = _TripPane.vouchers),
                ),
                const SizedBox(height: HelmSpacing.md),
                const Divider(height: 1, color: TripModeTheme.border),
                if (!trip.isBali)
                  TripModeAssistance(
                  mood: mood,
                  onMood: _changeMood,
                  showActions: !_bookingNeedsAttention,
                  detoursEnabled: !_detourBusy && revised == null,
                  detourBusy: _detourBusy,
                  onSaveMyDay: () => _suggestDetour(true),
                  onDetour: () => _suggestDetour(false),
                  onNightEdit: () => openNightEdit(context,
                      options:
                          widget.services.nightEdit(trip.booking.id, day.date),
                      booking: trip.booking,
                      launch: widget.launchDirections),
                ),
                if (trip.days.any((day) =>
                        day.original.any((item) => item['prepaid'] == true)) ||
                    trip.booking.services.any(
                        (service) => GuidedStop.fromTransfer(service) != null))
                  OutlinedButton.icon(
                      onPressed: _alertBusy ||
                              _refreshingBooking ||
                              _bookingNeedsAttention
                          ? null
                          : _enableAlerts,
                      icon: const Icon(Icons.notifications_outlined),
                      label: const Text('Enable paid activity reminders')),
                if (trip.booking.mockPayment == true)
                  TextButton.icon(
                    onPressed: _alertBusy ? null : _testReminder,
                    icon: const Icon(Icons.notification_add_outlined),
                    label: const Text('Send test reminder'),
                  ),
                const SizedBox(height: HelmSpacing.xl),
                _JourneyEntry(
                  title: 'Your living journey',
                  description:
                      'Revisit the places you marked and the private recap on this device.',
                  onTap: () {
                    for (final moment in _moments) {
                      _ensureCover(moment.city);
                    }
                    setState(() {
                      _postcardOpen = false;
                      _pane = _TripPane.recap;
                    });
                  },
                ),
              ],
            ),
          ),
        ]);
  }

  VoidCallback? _stopVoucherAction(TripStop item) {
    final service =
        GuidedStop.fromStop(day, item, trip.booking.services)?.service;
    if (service == null || !service.document.available) return null;
    return () => _showStopVoucher(service);
  }

  VoidCallback? _stopDriverAction(TripStop item) {
    final service =
        GuidedStop.fromStop(day, item, trip.booking.services)?.service;
    final destination =
        service == null ? null : DriverDestination.fromService(service);
    if (destination == null) return null;
    return () => showDriverCard(context, destination);
  }

  Future<void> _openOrSaveVoucher(DemoBookingService service) async {
    if (_voucherBusy != null) return;
    if (widget.openDocument != null) return _openDocument(service);
    final key = _voucherKey(service.id);
    setState(() => _voucherBusy = service.id);
    try {
      if (_cached.contains(service.id)) {
        await widget.services.openVoucher(key, service.document.contentType);
      } else {
        await widget.services
            .saveVoucher(key, widget.account, trip.booking.id, service);
        if (mounted) setState(() => _cached.add(service.id));
        _message('Voucher saved for offline access.');
      }
    } catch (_) {
      _message('The voucher could not be opened or saved on this device.');
    } finally {
      if (mounted) setState(() => _voucherBusy = null);
    }
  }

  Widget _vouchers() => TripModeVouchers(
        services: trip.booking.services,
        savedIds: _cached,
        busyId: _voucherBusy,
        onOpenOrSave: _openOrSaveVoucher,
        opensDocument: widget.openDocument != null,
      );

  Widget _chatView() => TripModeAskHelm(
        cityLabel: day.cityLabel,
        turns: [
          for (final turn in _chat)
            if (turn.date == day.date) turn,
        ],
        asking: _asking,
        controller: _question,
        onAsk: _ask,
      );

  void _returnToToday() => setState(() {
        _postcardOpen = false;
        _pane = _TripPane.today;
      });

  Widget _paneBody() => switch (_pane) {
        _TripPane.vouchers => _vouchers(),
        _TripPane.tripCard => TripModeTripCard(
            card: OfflineTripCard.fromTrip(trip),
            account: widget.account,
          ),
        _TripPane.chat => _chatView(),
        _TripPane.recap => _postcardOpen
            ? TripPostcard(
                moments: _moments,
                store: _arrivalStore,
                onClose: () => setState(() => _postcardOpen = false))
            : TripModeRecap(
                moments: _moments,
                store: _arrivalStore,
                dateLabel: _readableDate,
                coverUrl: _cachedCoverUrl,
                onPostcard: () => setState(() => _postcardOpen = true),
                onRemovePhoto: _removeArrivalPhoto),
        _TripPane.today => const SizedBox.shrink(),
      };

  @override
  Widget build(BuildContext context) => Theme(
        data: TripModeTheme.data(),
        child: Scaffold(
          appBar: TripModeHeader(
            onBack: _pane == _TripPane.today ? null : _returnToToday,
            onAskHelm: _pane == _TripPane.today && !trip.isBali
                ? () => setState(() => _pane = _TripPane.chat)
                : null,
          ),
          body: SafeArea(
            child: IndexedStack(
              index: _pane == _TripPane.today ? 0 : 1,
              children: [
                RefreshIndicator(
                  color: TripModeTheme.champagne,
                  backgroundColor: TripModeTheme.deepTeal,
                  onRefresh: () => _refreshBooking(),
                  child: _today(),
                ),
                _paneBody(),
              ],
            ),
          ),
        ),
      );
}

enum _TripPane { today, chat, vouchers, tripCard, recap }

class _BookingEssentials extends StatelessWidget {
  const _BookingEssentials({
    this.cancellationNotes = const [],
    required this.tripCardEnabled,
    required this.onOpenTripCard,
    required this.onOpenVouchers,
  });

  final List<String> cancellationNotes;
  final bool tripCardEnabled;
  final VoidCallback onOpenTripCard;
  final VoidCallback onOpenVouchers;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Booking documents',
          style: TextStyle(
            color: TripModeTheme.champagne,
            fontFamily: HelmFonts.outfit,
            fontFamilyFallback: HelmFonts.arabicFallback,
            fontSize: HelmTypeSize.meta,
            letterSpacing: 1.4,
            height: 1.3,
          ),
        ),
        const SizedBox(height: HelmSpacing.sm),
        for (final (index, note) in cancellationNotes.indexed)
          Padding(
            key: Key('trip-mode-cancellation-note-$index'),
            padding: const EdgeInsets.only(bottom: HelmSpacing.sm),
            child: Text(
              note,
              style: const TextStyle(
                color: TripModeTheme.sage,
                fontFamily: HelmFonts.outfit,
                fontFamilyFallback: HelmFonts.arabicFallback,
                fontSize: HelmTypeSize.bodySmall,
                height: 1.35,
              ),
            ),
          ),
        OutlinedButton.icon(
          icon: const Icon(Icons.badge_outlined),
          label: const Text('Open trip card'),
          onPressed: tripCardEnabled ? onOpenTripCard : null,
        ),
        InkWell(
          onTap: onOpenVouchers,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: HelmSpacing.md),
            child: Row(
              children: [
                const Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Trip vouchers',
                        style: TextStyle(
                          color: TripModeTheme.ivory,
                          fontFamily: HelmFonts.fraunces,
                          fontFamilyFallback: HelmFonts.arabicFallback,
                          fontSize: HelmTypeSize.body,
                          height: 1.25,
                        ),
                      ),
                      SizedBox(height: HelmSpacing.xxs),
                      Text(
                        'Open every booking document, including copies saved on this device.',
                        style: TextStyle(
                          color: TripModeTheme.sage,
                          fontFamily: HelmFonts.outfit,
                          fontFamilyFallback: HelmFonts.arabicFallback,
                          fontSize: HelmTypeSize.bodySmall,
                          height: 1.35,
                        ),
                      ),
                    ],
                  ),
                ),
                const Icon(
                  Icons.chevron_right,
                  color: TripModeTheme.champagne,
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _JourneyEntry extends StatelessWidget {
  const _JourneyEntry({
    required this.title,
    required this.description,
    required this.onTap,
  });

  final String title;
  final String description;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: HelmSpacing.md),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              title,
              style: const TextStyle(
                color: TripModeTheme.ivory,
                fontFamily: HelmFonts.fraunces,
                fontFamilyFallback: HelmFonts.arabicFallback,
                fontSize: HelmTypeSize.section,
                height: 1.15,
              ),
            ),
            const SizedBox(height: HelmSpacing.xs),
            Text(
              description,
              style: const TextStyle(
                color: TripModeTheme.sage,
                fontFamily: HelmFonts.outfit,
                fontFamilyFallback: HelmFonts.arabicFallback,
                fontSize: HelmTypeSize.bodySmall,
                height: 1.35,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _DestinationCover {
  const _DestinationCover(this.url, this.fetchedAt);

  final String? url;
  final DateTime fetchedAt;

  bool get isFresh =>
      DateTime.now().difference(fetchedAt) <
      _BreathtakingScreenState._coverFreshFor;
}
