import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../support/support_conversation_page.dart';
import 'arrival_moments.dart';
import 'breathtaking_services.dart';
import 'breathtaking_trip.dart';
import 'departure_mode.dart';
import 'driver_destination.dart';
import 'night_edit.dart';
import 'trip_detour.dart';
import 'trip_postcard.dart';
import 'trip_wayfinding.dart';

class BreathtakingScreen extends StatefulWidget {
  const BreathtakingScreen(
      {super.key,
      required this.trip,
      required this.services,
      required this.account,
      this.launchDirections = openTripDirections,
      this.now});

  final BreathtakingTrip trip;
  final BreathtakingServices services;
  final String account;
  final DirectionsLauncher launchDirections;
  final DateTime Function()? now;

  @override
  State<BreathtakingScreen> createState() => _BreathtakingScreenState();
}

class _BreathtakingScreenState extends State<BreathtakingScreen>
    with WidgetsBindingObserver {
  late BreathtakingTrip _trip;
  late int _dayIndex;
  int _tab = 0;
  final _moods = <String, TripMood>{};
  final _forecasts = <String, Future<Map<String, dynamic>>>{};
  final _question = TextEditingController();
  final _chat =
      <({String question, String answer, String date, bool ollama})>[];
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
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _refreshBooking(quiet: true);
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
    final prompt = _moments.any((moment) => moment.city == day.city)
        ? null
        : ArrivalMoments.prompts[day.city];
    final moment = ArrivalMoment(
        id: ArrivalMoment.stopId(day, stop),
        city: day.city,
        date: day.date,
        place: stop['label'] as String);
    try {
      await _saveMoments([..._moments, moment]);
      if (!mounted || prompt == null) return;
      final open = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          icon: const Icon(Icons.camera_alt_outlined),
          title: Text(moment.place),
          content: Text(prompt),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(context, false),
                child: const Text('Skip')),
            FilledButton(
                onPressed: () => Navigator.pop(context, true),
                child: const Text('Open camera')),
          ],
        ),
      );
      if (!mounted || open != true) return;
      final Uint8List? photo;
      try {
        photo = await _arrivalStore.capture();
      } on PlatformException catch (error) {
        if (error.code != 'arrival_camera_permission') rethrow;
        _message('Arrival saved. To take photos, allow Camera in Settings.');
        return;
      }
      if (!mounted || photo == null) return;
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
    } catch (_) {
      _message(_visited(day, stop)
          ? 'Arrival saved. The camera or photo was unavailable on this device.'
          : 'The arrival couldn’t be saved. Please try again.');
    } finally {
      if (mounted) setState(() => _arrivalBusy = false);
    }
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

  Future<void> _showStopVoucher(DemoBookingService service) async {
    if (_voucherBusy != null) return;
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
                  'I need help with ${stop.title} on ${thailandLabel(stop.time)} (Thailand time).'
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
      final choices = tripRows(response['choices']);
      final reply = [
        for (final item in choices)
          '${item['name']} · ${item['area'].toString().replaceAll('-', ' ')}',
        if (response['note'] is String) response['note'] as String,
      ].join('\n');
      if (mounted) {
        setState(() => _chat.add((
              question: question,
              answer: reply,
              date: date,
              ollama: response['source'] == 'ollama'
            )));
      }
    } catch (_) {
      if (mounted) {
        setState(() => _chat.add((
              question: question,
              answer:
                  'Chat is unavailable. Check your connection and try again.',
              date: date,
              ollama: false
            )));
      }
    } finally {
      if (mounted) setState(() => _asking = false);
    }
  }

  Widget _hero() {
    final image = switch (day.city) {
      'bangkok' => 'culture',
      'krabi' => 'nature',
      _ => 'adventure'
    };
    return SizedBox(
      height: 225,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(24),
        child: Stack(fit: StackFit.expand, children: [
          Image.asset('assets/build/interests/interest_$image.jpg',
              fit: BoxFit.cover, excludeFromSemantics: true),
          const DecoratedBox(
              decoration: BoxDecoration(
                  gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [Color(0x55172A2B), Color(0xF2192929)],
            stops: [0.05, 1],
          ))),
          Positioned(
              left: 22,
              right: 22,
              bottom: 19,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                      'DAY ${_dayIndex + 1} OF ${trip.days.length}  ·  ${day.date}',
                      style: const TextStyle(
                          color: Color(0xFFF3DAB1),
                          letterSpacing: 1.6,
                          fontSize: 11)),
                  Text(day.cityLabel,
                      key: const Key('breathtaking-city'),
                      style: const TextStyle(
                          color: Colors.white,
                          fontFamily: 'Fraunces',
                          fontSize: 42,
                          height: 1.16)),
                  const Text('Thailand local time',
                      style: TextStyle(color: Colors.white70)),
                ],
              )),
        ]),
      ),
    );
  }

  Widget _weather() => FutureBuilder<Map<String, dynamic>>(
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
          return Card(
              child: ListTile(
            leading: Icon((rain ?? 0) >= 45
                ? Icons.umbrella_outlined
                : Icons.wb_sunny_outlined),
            title: Text(loading
                ? 'Checking the forecast…'
                : forecast
                    ? '${(data?['low'] as num?)?.round()}–${high?.round()}°C · $rain% chance of rain'
                    : data?['status'] == 'outside_forecast_window'
                        ? 'Forecast opens closer to this date'
                        : 'Forecast unavailable'),
            subtitle: clothing == null ? null : Text(clothing),
            trailing: loading
                ? null
                : IconButton(
                    tooltip: 'Refresh weather',
                    icon: const Icon(Icons.refresh),
                    onPressed: () =>
                        setState(() => _forecasts.remove(day.date))),
          ));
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
          '${day.date}T${item['startLocal']}:00+07:00');
      return !_visited(day, item) && time != null && time.isAfter(now);
    }).firstOrNull;
    return ListView(
        key: const PageStorageKey('breathtaking-today'),
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
        children: [
          _hero(),
          Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
            TextButton.icon(
                icon: const Icon(Icons.chevron_left),
                label: const Text('Previous day'),
                onPressed:
                    _dayIndex > 0 ? () => setState(() => _dayIndex--) : null),
            TextButton(
                onPressed: _dayIndex + 1 < trip.days.length
                    ? () => setState(() => _dayIndex++)
                    : null,
                child: const Text('Next day')),
          ]),
          _weather(),
          if (!_bookingNeedsAttention)
            DepartureBoard(
                date: day.date,
                booking: trip.booking,
                onVoucher: _showStopVoucher),
          if (!_bookingNeedsAttention)
            Wrap(spacing: 8, children: [
              OutlinedButton.icon(
                  icon: const Icon(Icons.umbrella_outlined),
                  label: const Text('Save My Day'),
                  onPressed: _detourBusy || revised != null
                      ? null
                      : () => _suggestDetour(true)),
              OutlinedButton.icon(
                  icon: const Icon(Icons.explore_outlined),
                  label: const Text('One Good Detour'),
                  onPressed: _detourBusy || revised != null
                      ? null
                      : () => _suggestDetour(false)),
              OutlinedButton.icon(
                icon: const Icon(Icons.nights_stay_outlined),
                label: const Text('The Night Edit'),
                onPressed: () => openNightEdit(context,
                    options:
                        widget.services.nightEdit(trip.booking.id, day.date),
                    booking: trip.booking,
                    launch: widget.launchDirections),
              ),
            ]),
          if (revised != null)
            Card(
                child: ListTile(
              leading: const Icon(Icons.timer_outlined),
              title: Text('Leave by ${savedDetour!.leaveBy}'),
              subtitle: Text('${savedDetour.fixedLabel} · Thailand time'),
              trailing: TextButton(
                  onPressed: _removeDetour, child: const Text('Remove detour')),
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
          if (_bookingNeedsAttention)
            const ListTile(
                leading: Icon(Icons.info_outline),
                title: Text('Booking confirmation needs attention'),
                subtitle: Text(
                    'Refresh the booking before relying on pickup times.')),
          if (!_bookingNeedsAttention && (guided != null || upcoming != null))
            Card(
                child: Column(children: [
              ListTile(
                  leading: const Icon(Icons.schedule),
                  title: Text(
                      'Up next · ${guided != null ? thailandLabel(guided.time).substring(11) : upcoming!['confirmedLocal'] ?? upcoming['startLocal']}'),
                  subtitle: Text([
                    guided?.title ?? upcoming!['label'] as String,
                    ...?PickupDriver.fromService(guided?.service)?.lines,
                  ].join('\n'))),
              if (guided != null)
                Padding(
                  padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
                  child: FilledButton.icon(
                      icon: const Icon(Icons.directions_outlined),
                      label: const Text('Get me to my next stop'),
                      onPressed: () => showNextStop(
                          context, guided, widget.launchDirections,
                          onSupport: guided.service == null
                              ? null
                              : () => _contactHelm(guided),
                          onVoucher: guided.service?.document.available == true
                              ? () => _showStopVoucher(guided.service!)
                              : null)),
                ),
              if (driver != null)
                TextButton.icon(
                    icon: const Icon(Icons.local_taxi_outlined),
                    label: const Text('Show My Driver'),
                    onPressed: () => showDriverCard(context, driver)),
            ])),
          OutlinedButton.icon(
            icon: const Icon(Icons.badge_outlined),
            label: const Text('Open trip card'),
            onPressed: _bookingNeedsAttention
                ? null
                : () => Navigator.of(context).push(MaterialPageRoute<void>(
                      builder: (_) => TripCardPage(
                          card: OfflineTripCard.fromTrip(trip),
                          account: widget.account),
                    )),
          ),
          Card(
              child: ExpansionTile(
            title: Text('THB $low–$high for ${trip.adults}',
                key: const Key('breathtaking-spend')),
            subtitle:
                const Text('Estimated spending today · prepaid items excluded'),
            children: [
              for (final row in spending)
                ListTile(
                    title: Text(row.label),
                    trailing: Text(row.low == row.high
                        ? 'THB ${row.low}'
                        : 'THB ${row.low}–${row.high}'))
            ],
          )),
          Padding(
              padding: const EdgeInsets.fromLTRB(0, 16, 0, 8),
              child: Text('Today’s mood',
                  style: Theme.of(context).textTheme.titleLarge)),
          Wrap(spacing: 8, runSpacing: 4, children: [
            for (final (option, name) in [
              (TripMood.original, 'As planned'),
              (TripMood.slow, 'Take it slow'),
              (TripMood.explore, 'Explore more'),
              (TripMood.rainy, 'Rainy day')
            ])
              ChoiceChip(
                  label: Text(name),
                  selected: mood == option,
                  onSelected: (_) => _changeMood(option)),
          ]),
          if (stops.isEmpty)
            const ListTile(title: Text('Free time near the hotel')),
          for (final item in stops)
            ListTile(
              key: ValueKey('trip-stop-${item['startLocal']}-${item['label']}'),
              leading: Icon(BreathtakingDay.locked(item)
                  ? Icons.lock_outline
                  : item['role'] == 'meal'
                      ? Icons.local_cafe_outlined
                      : Icons.place_outlined),
              title: Text(item['label'] as String),
              subtitle: Text(
                  '${item['confirmedLocal'] ?? "${item['startLocal']}–${item['endLocal']}"}'
                  '${item['prepaid'] == true ? ' · Prepaid · fixed time' : item['gateAdmissionMinor'] != null ? ' · Pay at the gate' : ''}'
                  '${item['meetingPoint'] == null ? '' : "\n${item['meetingPoint']}"}'),
              trailing: !ArrivalMoment.supports(item)
                  ? null
                  : _visited(day, item)
                      ? const Icon(Icons.check_circle_outline,
                          semanticLabel: 'Visited')
                      : TextButton(
                          onPressed: _arrivalsReady && !_arrivalBusy
                              ? () => _arrive(day, item)
                              : null,
                          child: const Text('I’m here'),
                        ),
            ),
          if (trip.days.any((day) =>
                  day.original.any((item) => item['prepaid'] == true)) ||
              trip.booking.services
                  .any((service) => GuidedStop.fromTransfer(service) != null))
            OutlinedButton.icon(
                onPressed:
                    _alertBusy || _refreshingBooking || _bookingNeedsAttention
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
        ]);
  }

  Widget _vouchers() => ListView(padding: const EdgeInsets.all(16), children: [
        Text('Trip vouchers', style: Theme.of(context).textTheme.headlineSmall),
        if (!trip.booking.services.any((service) => service.document.available))
          const ListTile(
              title: Text('No vouchers have been uploaded for this trip.')),
        for (final service in trip.booking.services
            .where((service) => service.document.available))
          ListTile(
            leading: const Icon(Icons.confirmation_number_outlined),
            title: Text(service.document.fileName ?? service.kind),
            subtitle: Text(_cached.contains(service.id)
                ? 'Saved on this device'
                : 'Download while connected'),
            trailing: IconButton(
              tooltip: _cached.contains(service.id)
                  ? 'Open offline voucher'
                  : 'Save voucher offline',
              icon: Icon(_cached.contains(service.id)
                  ? Icons.open_in_new
                  : Icons.download_outlined),
              onPressed: _voucherBusy != null
                  ? null
                  : () async {
                      final key = _voucherKey(service.id);
                      setState(() => _voucherBusy = service.id);
                      try {
                        if (_cached.contains(service.id)) {
                          await widget.services
                              .openVoucher(key, service.document.contentType);
                        } else {
                          await widget.services.saveVoucher(
                              key, widget.account, trip.booking.id, service);
                          if (mounted) setState(() => _cached.add(service.id));
                          _message('Voucher saved for offline access.');
                        }
                      } catch (_) {
                        _message(
                            'The voucher could not be opened or saved on this device.');
                      } finally {
                        if (mounted) setState(() => _voucherBusy = null);
                      }
                    },
            ),
          ),
      ]);

  Widget _chatView() => ListView(padding: const EdgeInsets.all(16), children: [
        Text('Ask HELM in ${day.cityLabel}',
            style: Theme.of(context).textTheme.headlineSmall),
        const SizedBox(height: 12),
        Wrap(spacing: 8, children: [
          for (final prompt in [
            'Coffee nearby',
            'Dinner nearby',
            'Nightlife tonight',
            'Local markets'
          ])
            ActionChip(
                label: Text(prompt),
                onPressed: _asking ? null : () => _ask(prompt)),
        ]),
        for (final turn in _chat.where((turn) => turn.date == day.date)) ...[
          ListTile(
              title: Text(turn.question),
              leading: const Icon(Icons.person_outline)),
          Card(
              child: ListTile(
                  title: Text(turn.answer),
                  subtitle:
                      Text(turn.ollama ? 'Ollama · HELM catalog' : 'HELM'))),
        ],
        if (_asking) const LinearProgressIndicator(),
        TextField(
            controller: _question,
            maxLength: 500,
            textInputAction: TextInputAction.send,
            decoration: const InputDecoration(labelText: 'Ask about this city'),
            onSubmitted: (_) => _ask()),
        FilledButton(
            onPressed: _asking ? null : _ask, child: const Text('Send')),
      ]);

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Breathtaking'), actions: [
          IconButton(
              icon: const Icon(Icons.refresh),
              tooltip: 'Refresh booking details',
              onPressed: _refreshingBooking || _alertBusy
                  ? null
                  : () => _refreshBooking()),
        ]),
        body: SafeArea(
            child: switch (_tab) {
          1 => _vouchers(),
          2 => _chatView(),
          3 => _postcardOpen
              ? TripPostcard(
                  moments: _moments,
                  store: _arrivalStore,
                  onClose: () => setState(() => _postcardOpen = false))
              : ArrivalRecap(
                  moments: _moments,
                  store: _arrivalStore,
                  onPostcard: () => setState(() => _postcardOpen = true),
                  onRemovePhoto: _removeArrivalPhoto),
          _ => _today()
        }),
        bottomNavigationBar: NavigationBar(
          selectedIndex: _tab,
          onDestinationSelected: (tab) => setState(() {
            if (tab != 3) _postcardOpen = false;
            _tab = tab;
          }),
          destinations: const [
            NavigationDestination(
                icon: Icon(Icons.route_outlined), label: 'Today'),
            NavigationDestination(
                icon: Icon(Icons.confirmation_number_outlined),
                label: 'Vouchers'),
            NavigationDestination(
                icon: Icon(Icons.chat_bubble_outline), label: 'Ask HELM'),
            NavigationDestination(
                icon: Icon(Icons.photo_album_outlined), label: 'Recap'),
          ],
        ),
      );
}
