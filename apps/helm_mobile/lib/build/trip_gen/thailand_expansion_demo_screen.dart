import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../auth/traveler_session.dart';
import 'phuket_checkout_screen.dart';
import 'planner_rollout.dart';
import 'trip_answers.dart';
import 'trip_egp_input.dart';

const thailandExpansionDemoDraftKind = 'thailand_expansion_demo_v1';
const _cityDefaults = {
  'bangkok': ('Bangkok', 'asok-nana', 'BKK', 'DMK'),
  'krabi': ('Krabi', 'ao-nang', 'KBV', 'KBV'),
  'phuket': ('Phuket', 'patong', 'HKT', 'HKT'),
};

List<String> thailandDemoCities(TripAnswers answers) {
  final selected = answers.selectedAreaSlugs.isEmpty
      ? [answers.originatingAreaSlug]
      : answers.selectedAreaSlugs;
  return _cityDefaults.keys.where(selected.contains).toList();
}

Map<String, dynamic> thailandDemoRequest(
  TripAnswers answers, List<String> cities, DateTime date, int nights,
) => {
  'checkIn': DateTime.utc(date.year, date.month, date.day)
      .toIso8601String().substring(0, 10),
  'adults': answers.resolvedAdultCount,
  'segments': [
    for (var i = 0; i < cities.length; i++)
      {
        'city': cities[i],
        'nights': nights ~/ cities.length + (i < nights % cities.length ? 1 : 0),
        'zone': _cityDefaults[cities[i]]!.$2,
        'arrivalAirport': _cityDefaults[cities[i]]!.$3,
        'departureAirport': _cityDefaults[cities[i]]!.$4,
      },
  ],
  'mockPricing': {
    'upgrade': false,
    'includeActivity': true,
    if (answers.budgetEgp case final budget? when budget > 0)
      'budgetEgp': budget,
  },
};

List<Map<String, dynamic>> _rows(Object? value) => [
  if (value is List)
    for (final row in value)
      if (row is Map) Map<String, dynamic>.from(row),
];

class ThailandExpansionDemoScreen extends StatefulWidget {
  const ThailandExpansionDemoScreen({
    super.key, required this.apiClient, required this.auth, required this.request,
    this.draftId, this.onDraftsChanged, this.onOpenTrips,
  });

  final HelmApiClient apiClient;
  final TravelerAuth auth;
  final Map<String, dynamic> request;
  final String? draftId;
  final VoidCallback? onDraftsChanged;
  final VoidCallback? onOpenTrips;

  @override
  State<ThailandExpansionDemoScreen> createState() => _ThailandExpansionDemoScreenState();
}

class _ThailandExpansionDemoScreenState extends State<ThailandExpansionDemoScreen> {
  late String? _draftId = widget.draftId;
  late Map<String, dynamic> _request = widget.request;
  late final _clientRequestKey = 'thailand-demo-${DateTime.now().microsecondsSinceEpoch}';
  Map<String, dynamic>? _plan;
  String? _message;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _refresh(_request);
  }

  Future<void> _refresh(Map<String, dynamic> request) async {
    final session = widget.auth.session;
    if (session == null || _busy) return;
    final generation = widget.auth.authGeneration;
    setState(() { _busy = true; _message = null; });
    try {
      final plan = await widget.apiClient.previewThailandExpansion(
        accessToken: session.accessToken, body: request,
      );
      if (!mounted || generation != widget.auth.authGeneration) return;
      setState(() { _plan = plan; _request = request; });
    } catch (_) {
      if (mounted) setState(() => _message = 'Could not update the sample trip. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<bool> _save() async {
    final session = widget.auth.session;
    if (_plan == null || _busy || session == null) return false;
    final generation = widget.auth.authGeneration;
    setState(() { _busy = true; _message = null; });
    try {
      final constraints = {'kind': thailandExpansionDemoDraftKind, 'request': _request};
      final existing = _draftId;
      final draft = existing == null
          ? await widget.apiClient.createTripDraft(
              accessToken: session.accessToken,
              title: 'Thailand sample trip',
              constraints: constraints,
              clientRequestKey: _clientRequestKey,
            )
          : await widget.apiClient.updateTripDraft(
              accessToken: session.accessToken, id: existing, constraints: constraints,
            );
      if (!mounted || generation != widget.auth.authGeneration) return false;
      setState(() { _draftId = draft.id; _message = 'Sample trip saved.'; });
      widget.onDraftsChanged?.call();
      return true;
    } catch (_) {
      if (mounted) setState(() => _message = 'Could not save the sample trip. Try again.');
      return false;
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _checkout() async {
    final session = widget.auth.session;
    if (_busy || session == null) return;
    final generation = widget.auth.authGeneration;
    if (!await _save() || !mounted || generation != widget.auth.authGeneration) return;
    setState(() { _busy = true; _message = null; });
    try {
      final offer = await widget.apiClient.preparePhuketCheckoutOffer(
        accessToken: session.accessToken, draftId: _draftId,
        clientRequestKey: 'sample-checkout-${DateTime.now().microsecondsSinceEpoch}',
      );
      if (!mounted || generation != widget.auth.authGeneration) return;
      if ((offer['payment'] as Map?)?['mockPayment'] != true) {
        throw StateError('Unexpected payment provider');
      }
      await Navigator.of(context).push<void>(MaterialPageRoute(
        builder: (_) => PhuketCheckoutScreen(
          apiClient: widget.apiClient, auth: widget.auth, offer: offer,
          onViewBookingInTrips: widget.onOpenTrips == null ? null : (_) {
            Navigator.of(context).popUntil((route) => route.isFirst);
            widget.onOpenTrips!.call();
          },
        ),
      ));
    } catch (_) {
      if (mounted) setState(() => _message = 'Could not prepare the mock deposit. Check the dates and budget.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _changeNights(String city, int delta) {
    final segments = _rows(_request['segments']);
    final segment = segments.firstWhere((row) => row['city'] == city);
    segment['nights'] = (segment['nights'] as int) + delta;
    _refresh({..._request, 'segments': segments});
  }

  void _toggle(String field, bool value) {
    final pricing = Map<String, dynamic>.from(_request['mockPricing'] as Map);
    _refresh({..._request, 'mockPricing': {...pricing, field: value}});
  }

  String _amount(Object? minor) {
    if (minor is! int) return 'Pending';
    final fraction = minor % 100;
    return 'EGP ${TripEgpInput.format(minor ~/ 100)}'
        '${fraction == 0 ? '' : '.${fraction.toString().padLeft(2, '0')}'}';
  }

  @override
  Widget build(BuildContext context) {
    final plan = _plan;
    final stays = _rows(plan?['stays']);
    final total = plan?['packageTotal'] as Map?;
    final activity = plan?['activity'] as Map?;
    final pricing = _request['mockPricing'] as Map?;
    final useRoad = (_request['boat'] as Map?)?['status'] == 'unavailable';
    final totalNights = stays.fold<int>(0, (sum, stay) => sum + (stay['nights'] as int));
    return Scaffold(
      appBar: AppBar(title: const Text('Thailand trip preview')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        const Text('Sample prices for testing only. No hotels or transport are reserved.'),
        if (_busy) const LinearProgressIndicator(),
        if (_message case final message?) Text(message),
        if (!_busy && plan == null)
          OutlinedButton(onPressed: () => _refresh(_request), child: const Text('Retry preview')),
        if (total != null) ...[
          Text('Trip total for ${_request['adults']} travelers · ${_amount(total['totalMinor'])}',
            key: const Key('thailand-demo-total'),
            style: Theme.of(context).textTheme.titleLarge),
          Text('Indicative test range · ${_amount(total['rangeLowMinor'])}–${_amount(total['rangeHighMinor'])}'),
          if (total['withinBudget'] == false) const Text('This option is above your budget.'),
        ],
        for (final stay in stays) ...[
          ListTile(
            title: Text(_cityDefaults[stay['city']]!.$1),
            subtitle: Text('${stay['checkIn']} → ${stay['checkOut']} · '
              '${stay['nights']} nights · ${stay['roomLabel']} · ${stay['rooms']} room(s)'),
          ),
          Row(children: [
            TextButton(
              key: Key('thailand-demo-less-${stay['city']}'),
              onPressed: _busy || (stay['nights'] as int) <= 1
                  ? null : () => _changeNights(stay['city'] as String, -1),
              child: const Text('Remove a night'),
            ),
            TextButton(
              key: Key('thailand-demo-more-${stay['city']}'),
              onPressed: _busy || totalNights >= 14
                  ? null : () => _changeNights(stay['city'] as String, 1),
              child: const Text('Add a night'),
            ),
          ]),
        ],
        for (final leg in _rows(plan?['international']))
          ListTile(title: Text('${_cityDefaults[leg['from']]?.$1 ?? leg['from']} → '
              '${_cityDefaults[leg['to']]?.$1 ?? leg['to']}'),
              subtitle: Text('${leg['airport'] ?? 'Airport pending'} · ${leg['arriveOn'] ?? leg['departOn']}')),
        for (final leg in _rows(plan?['legs']))
          ListTile(title: Text('${_cityDefaults[leg['from']]!.$1} → ${_cityDefaults[leg['to']]!.$1}'),
              subtitle: Text('${leg['date']} · ${(leg['mode'] as String).replaceAll('_', ' ')}')),
        if (stays.any((stay) => stay['city'] == 'krabi') &&
            stays.any((stay) => stay['city'] == 'phuket'))
          SwitchListTile(
            key: const Key('thailand-demo-road'),
            title: const Text('Use a private road transfer'),
            subtitle: const Text('Alternative to the Krabi–Phuket boat'),
            value: useRoad,
            onChanged: _busy ? null : (value) => _refresh({
              ..._request,
              'boat': {'status': value ? 'unavailable' : 'unknown'},
            }),
          ),
        if (plan != null)
          Text('Airport transfers included · ${_rows(plan['airportTransfers']).length}'),
        if (total != null)
          SwitchListTile(
            key: const Key('thailand-demo-upgrade'),
            title: const Text('Upgrade test rooms'),
            subtitle: Text('+${_amount(total['upgradeDifferenceMinor'])} on the trip total'),
            value: pricing?['upgrade'] == true,
            onChanged: _busy ? null : (value) => _toggle('upgrade', value),
          ),
        if (activity != null)
          SwitchListTile(
            key: const Key('thailand-demo-activity'),
            title: Text(activity['name'] as String),
            subtitle: Text(activity.containsKey('date') && activity['date'] == null
                ? 'Needs a full day in the city'
                : '${_amount(activity['priceMinor'])}${activity['date'] == null ? '' : ' · ${activity['date']}'}'),
            value: activity['selected'] == true,
            onChanged: _busy || (activity.containsKey('date') && activity['date'] == null)
                ? null : (value) => _toggle('includeActivity', value),
          ),
        if (plan != null)
          FilledButton(onPressed: _busy ? null : _save, child: const Text('Save sample trip')),
        if (total != null && PlannerRollout.isPhuketBookingCheckoutEnabled)
          OutlinedButton(
            key: const Key('thailand-demo-checkout'),
            onPressed: _busy || total['withinBudget'] == false ? null : _checkout,
            child: const Text('Review mock deposit'),
          ),
      ]),
    );
  }
}
