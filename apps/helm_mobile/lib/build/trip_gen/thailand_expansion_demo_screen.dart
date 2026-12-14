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
    'activitySelections': <String, String?>{},
    'rankedActivities': true,
    if (cities.contains('phuket')) 'phuketHotel': 'peranakan-boutique',
    if (answers.budgetEgp case final budget? when budget > 0)
      'budgetEgp': budget,
  },
  'itinerary': {
    'interests': answers.resolvedInterests.map((interest) => interest.name).toList(),
    'pace': answers.pace.name,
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
  late Map<String, dynamic> _request = {
    'itinerary': {'interests': <String>[], 'pace': 'balanced'},
    ...widget.request,
  };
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
      final itinerary = plan['itinerary'] as Map?;
      final preferences = request['itinerary'] as Map?;
      final total = (plan['packageTotal'] as Map?)?['totalMinor'];
      final liveQuoteId = plan['liveQuoteId'];
      setState(() {
        _plan = plan;
        _request = {
          ...(Map<String, dynamic>.from(request)..remove('liveQuoteId')),
          if (liveQuoteId is String) 'liveQuoteId': liveQuoteId,
          if (total is int) 'reviewedTotalMinor': total,
          if (preferences != null && itinerary?['selection'] is Map)
            'itinerary': {...preferences, 'selection': itinerary!['selection']},
        };
      });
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
    _update({..._request, 'segments': segments});
  }

  void _update(Map<String, dynamic> request) {
    final preferences = request['itinerary'];
    if (preferences is Map) {
      request = {
        ...request,
        'itinerary': Map<String, dynamic>.from(preferences)..remove('selection'),
      };
    }
    _refresh(request);
  }

  void _setPricing(String field, Object value) {
    final pricing = Map<String, dynamic>.from(_request['mockPricing'] as Map);
    _update({..._request, 'mockPricing': {...pricing, field: value}});
  }

  void _setCityActivity(String city, String? activity) {
    final pricing = _request['mockPricing'] as Map;
    final selections = pricing['activitySelections'] as Map? ?? {};
    _setPricing('activitySelections', {...selections, city: activity});
  }

  void _setRankedActivity(String activity, bool enabled) {
    final selected = _rows(_plan?['activities']).map((item) => item['key'] as String).toSet();
    if (enabled) {
      selected.add(activity);
    } else {
      selected.remove(activity);
    }
    _setPricing('selectedActivityIds', selected.toList());
  }

  void _setGateAttraction(String id, bool enabled) {
    final itinerary = _plan?['itinerary'] as Map?;
    final selected = _rows(itinerary?['gateAttractions'])
        .where((item) => item['selected'] == true)
        .map((item) => item['id'] as String)
        .toSet();
    if (enabled) {
      selected.add(id);
    } else {
      selected.remove(id);
    }
    _update({..._request, 'itinerary': {
      ...(_request['itinerary'] as Map),
      'gateAttractionIds': selected.toList(),
    }});
  }

  void _switchHotel(Map<String, dynamic> hotel, bool ranked) {
    final pricing = Map<String, dynamic>.from(_request['mockPricing'] as Map);
    _update({..._request, 'mockPricing': {
      ...pricing, 'phuketHotel': hotel['id'],
      if (ranked) 'acceptHotelUpgrade': hotel['upgrade'] == true,
    }});
  }

  String _amount(Object? minor, [String currency = 'EGP']) {
    if (minor is! int) return 'Pending';
    final fraction = minor % 100;
    return '$currency ${TripEgpInput.format(minor ~/ 100)}'
        '${fraction == 0 ? '' : '.${fraction.toString().padLeft(2, '0')}'}';
  }

  @override
  Widget build(BuildContext context) {
    final plan = _plan;
    final stays = _rows(plan?['stays']);
    final total = plan?['packageTotal'] as Map?;
    final activity = plan?['activity'] as Map?;
    final itinerary = plan?['itinerary'] as Map?;
    final personal = itinerary?['estimatedSpendingAbroad'] as Map?;
    final multiCityActivities = plan?['multiCityActivities'] == true;
    final ranked = plan?['rankedActivities'] == true;
    final live = plan?['livePricing'] == true;
    final pricing = _request['mockPricing'] as Map?;
    final useRoad = (_request['boat'] as Map?)?['status'] == 'unavailable';
    final totalNights = stays.fold<int>(0, (sum, stay) => sum + (stay['nights'] as int));
    return Scaffold(
      appBar: AppBar(title: const Text('Thailand trip preview')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Text(live ? 'Supplier prices can change. Payments are simulated in this preview.'
          : 'Sample prices for testing only. No hotels or transport are reserved.'),
        if (live && total == null)
          const Text('The full trip price is pending supplier confirmation. Checkout is unavailable.'),
        if (live && total == null && plan?['missing'] is List) ...{
          for (final item in (plan!['missing'] as List).whereType<String>())
            if (item.startsWith('flight:')) 'Flight fare with checked baggage'
            else if (item.startsWith('stay:') || item.startsWith('room-terms:')) 'Room price and terms'
            else if (item.startsWith('airport:')) 'Airport ride'
            else if (item == 'krabi-phuket-ferry') 'Krabi–Phuket ferry and pier rides'
            else if (item == 'top-tier-activity' || item == 'selected-activity') 'Paid activity',
        }.map((item) => Text('Pending · $item')),
        if (live && !_busy)
          OutlinedButton(onPressed: () => _refresh(_request), child: const Text('Refresh supplier quotes')),
        if (_busy) const LinearProgressIndicator(),
        if (_message case final message?) Text(message),
        if (!_busy && plan == null)
          OutlinedButton(onPressed: () => _refresh(_request), child: const Text('Retry preview')),
        if (total != null) ...[
          Text('Trip total for ${_request['adults']} travelers · ${_amount(total['totalMinor'])}',
            key: const Key('thailand-demo-total'),
            style: Theme.of(context).textTheme.titleLarge),
          if (!live) Text('Indicative test range · ${_amount(total['rangeLowMinor'])}–${_amount(total['rangeHighMinor'])}'),
          if (total['withinBudget'] == false)
            Text(total['hotelUpgradeAccepted'] == true
              ? 'Hotel upgrade · ${_amount(total['overBudgetMinor'])} above budget'
              : live ? '${_amount(total['overBudgetMinor'])} above your budget'
                : 'This option is above your budget.'),
          if (ranked && plan?['hasTopTierActivity'] == false)
            const Text('Select a top-tier activity that fits these dates and budget before checkout.'),
          if (ranked && plan?['selectionComplete'] == false)
            OutlinedButton(
              onPressed: _busy ? null : () => _setPricing(
                'selectedActivityIds', _rows(plan?['activities']).map((item) => item['key']).toList(),
              ),
              child: const Text('Keep the activities that fit these dates and budget'),
            ),
        ],
        for (final stay in stays) ...[
          ListTile(
            title: Text((stay['hotelName'] as String?) ?? _cityDefaults[stay['city']]!.$1),
            subtitle: Text('${stay['checkIn']} → ${stay['checkOut']} · '
              '${stay['hotelName'] != null ? "${(stay['zone'] as String).replaceAll('-', ' ')} · " : ''}'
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
        if (!live && stays.any((stay) => stay['city'] == 'krabi') &&
            stays.any((stay) => stay['city'] == 'phuket'))
          SwitchListTile(
            key: const Key('thailand-demo-road'),
            title: const Text('Use a private road transfer'),
            subtitle: const Text('Alternative to the Krabi–Phuket boat'),
            value: useRoad,
            onChanged: _busy ? null : (value) => _update({
              ..._request,
              'boat': {'status': value ? 'unavailable' : 'unknown'},
            }),
          ),
        if (plan != null && !live)
          Text('Airport transfers included · ${_rows(plan['airportTransfers']).length}'),
        if (total != null && !ranked)
          SwitchListTile(
            key: const Key('thailand-demo-upgrade'),
            title: const Text('Upgrade test rooms'),
            subtitle: Text('+${_amount(total['upgradeDifferenceMinor'])} on the trip total'),
            value: pricing?['upgrade'] == true,
            onChanged: _busy ? null : (value) => _setPricing('upgrade', value),
          ),
        for (final hotel in _rows(plan?['phuketHotelOptions']))
          if (hotel['id'] != (pricing?['phuketHotel'] ?? 'marina-phuket') && hotel['selectable'] != false)
            OutlinedButton(
              key: Key('thailand-demo-hotel-${hotel['id']}'),
              onPressed: _busy ? null : () => _switchHotel(hotel, ranked),
              child: Text('${ranked && hotel['upgrade'] == true ? 'Upgrade to' : 'Switch to'} ${hotel['name']} · '
                '${hotel['differenceMinor'] is int
                  ? "${(hotel['differenceMinor'] as int) < 0 ? '−' : '+'}${_amount((hotel['differenceMinor'] as int).abs())}"
                  : 'price difference pending'}'
                '${(hotel['overBudgetMinor'] as int? ?? 0) > 0 ? ' · ${_amount(hotel['overBudgetMinor'])} above budget' : ''}'),
            ),
        if (!multiCityActivities && activity != null)
          SwitchListTile(
            key: const Key('thailand-demo-activity'),
            title: Text(activity['name'] as String),
            subtitle: Text(activity.containsKey('date') && activity['date'] == null
                ? 'Needs a full day in the city'
                : '${_amount(activity['priceMinor'])}${activity['date'] == null ? '' : ' · ${activity['date']}'}'),
            value: activity['selected'] == true,
            onChanged: _busy || (activity.containsKey('date') && activity['date'] == null)
                ? null : (value) => _setPricing('includeActivity', value),
          ),
        for (final option in _rows(plan?['activityOptions']))
          if (!multiCityActivities && option['key'] != activity?['key'] && option['date'] != null)
            OutlinedButton(
              key: Key('thailand-demo-activity-${option['key']}'),
              onPressed: _busy ? null : () {
                final current = Map<String, dynamic>.from(_request['mockPricing'] as Map);
                _update({..._request, 'mockPricing': {
                  ...current, 'activityId': option['key'], 'includeActivity': true,
                }});
              },
              child: Text('${option['name']} · ${_amount(option['priceMinor'])}'),
            ),
        if (multiCityActivities)
          for (final stay in stays) ...[
            ListTile(title: Text('Paid activity · ${_cityDefaults[stay['city']]!.$1}')),
            for (final option in _rows(plan?['activityOptions']).where((row) => row['city'] == stay['city']))
              SwitchListTile(
                key: Key('thailand-demo-city-activity-${option['key']}'),
                title: Text('${option['name']}${ranked && option['tier'] == 'top_tier' ? ' · Top tier' : ''}'),
                subtitle: Text(option['date'] == null
                  ? switch (option['availability']) {
                      'pickup_unavailable' => 'Pickup is unavailable for this hotel area',
                      'price_unavailable' => 'Price unavailable for these dates',
                      _ => 'Needs an open, full day',
                    }
                  : '${_amount(option['priceMinor'])} · ${option['date']}'
                    '${(option['extraBudgetMinor'] as int) > 0 ? ' · ${_amount(option['extraBudgetMinor'])} above budget' : ''}'),
                value: option['selected'] == true,
                onChanged: _busy || option['date'] == null ||
                    (option['selected'] != true && (option['extraBudgetMinor'] as int) > 0)
                  ? null : (value) {
                    if (ranked) {
                      _setRankedActivity(option['key'] as String, value);
                    } else {
                      _setCityActivity(stay['city'] as String, value ? option['key'] as String : null);
                    }
                  },
              ),
          ],
        if (personal != null) ...[
          const ListTile(title: Text('Estimated spending abroad'),
            subtitle: Text('Your group pays these costs locally, outside the package total.')),
          Text('${_amount(personal['totalLowMinor'], 'THB')}–${_amount(personal['totalHighMinor'], 'THB')} for the group',
            key: const Key('thailand-abroad-total')),
          for (final line in _rows(personal['lines']))
            Text('${line['label']} · ${_amount(line['lowMinor'], 'THB')}'
              '${line['lowMinor'] == line['highMinor'] ? '' : '–${_amount(line['highMinor'], 'THB')}'}'),
          for (final visit in _rows(itinerary?['gateAttractions']))
            SwitchListTile(
              key: Key('thailand-gate-${visit['id']}'),
              title: Text(visit['name'] as String),
              subtitle: Text(visit['date'] == null ? 'Needs a free day' :
                'Pay at the gate · ${_amount(visit['groupMinor'], 'THB')} for the group · ${visit['date']}'),
              value: visit['selected'] == true,
              onChanged: _busy || visit['date'] == null ? null : (value) => _setGateAttraction(visit['id'] as String, value),
            ),
        ],
        for (final day in _rows(itinerary?['days'])) ...[
          ListTile(
            title: Text('${day['date']} · ${_cityDefaults[day['city']]!.$1}'),
            subtitle: Text(_rows(day['stops']).map((stop) => stop['role'] == 'transfer'
              ? stop['label'] : '${stop['startLocal']}  ${stop['label']}'
                '${stop['gateAdmissionMinor'] == null ? '' : ' · Pay at the gate'}').join('\n')),
          ),
        ],
        if (plan != null)
          FilledButton(onPressed: _busy ? null : _save, child: const Text('Save sample trip')),
        if (total != null && PlannerRollout.isPhuketBookingCheckoutEnabled)
          OutlinedButton(
            key: const Key('thailand-demo-checkout'),
            onPressed: _busy || (total['checkoutAllowed'] ?? total['withinBudget']) == false ? null : _checkout,
            child: const Text('Review mock deposit'),
          ),
      ]),
    );
  }
}
