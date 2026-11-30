import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../auth/traveler_session.dart';
import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import '../trip_gen/published_catalog.dart';
import '../trip_gen/thailand_trip_preview.dart';
import 'thailand_budget_options.dart';
import '../trip_gen/trip_answers.dart';
import '../trip_gen/trip_demo_pricing.dart';
import '../trip_gen/trip_egp_input.dart';
import '../trip_gen/trip_flow_routes.dart';
import '../trip_gen/trip_preview_screen.dart';
import 'money_takes_you_option.dart';
import 'money_takes_you_planner.dart';

/// Compare Money Takes You options, then open Trip Preview for a choice.
class MoneyTakesYouOptionsScreen extends StatefulWidget {
  const MoneyTakesYouOptionsScreen({
    super.key,
    required this.auth,
    required this.apiClient,
    required this.answers,
    required this.onAnswersChanged,
    this.draftId,
    this.onDraftIdChanged,
    this.onExitToExplore,
    this.onViewBookingInTrips,
    this.allowDemoStaffConfirmation = false,
    this.onEditBudget,
    this.onEditTripDetails,
  });

  final TravelerAuth auth;
  final HelmApiClient apiClient;
  final TripAnswers answers;
  final ValueChanged<TripAnswers> onAnswersChanged;
  final String? draftId;
  final ValueChanged<String>? onDraftIdChanged;
  final VoidCallback? onExitToExplore;
  final ValueChanged<DemoTripBooking>? onViewBookingInTrips;
  final bool allowDemoStaffConfirmation;
  final VoidCallback? onEditBudget;
  final VoidCallback? onEditTripDetails;

  static const Key loadingKey = Key('money-takes-you-loading');
  static const Key emptyKey = Key('money-takes-you-empty');
  static const Key errorKey = Key('money-takes-you-error');
  static const Key listKey = Key('money-takes-you-options');

  @override
  State<MoneyTakesYouOptionsScreen> createState() =>
      _MoneyTakesYouOptionsScreenState();
}

class _MoneyTakesYouOptionsScreenState
    extends State<MoneyTakesYouOptionsScreen> {
  bool _loading = true;
  String? _error;
  List<MoneyTakesYouOption> _options = const [];
  List<ThailandBudgetOption> _thailandOptions = const [];
  String? _expandedId;

  @override
  void initState() {
    super.initState();
    _generate();
  }

  Future<void> _generate() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final token = widget.auth.session?.accessToken;
      final thailand = token == null
          ? Future.value(<ThailandBudgetOption>[])
          : loadThailandBudgetOptions(widget.apiClient, widget.answers, token)
              .catchError((Object _) => <ThailandBudgetOption>[]);
      final coverage = await loadPublishedCatalogCoverage(
        widget.apiClient,
        primaryDestinationSlug: 'ubud',
        companionDestinationSlugs: const ['uluwatu', 'canggu', 'seminyak'],
      );
      if (!mounted) return;
      final result = generateMoneyTakesYouOptions(
        widget.answers,
        publishedSlugs: coverage.slugs,
      );
      final thailandOptions = await thailand;
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = result.errorMessage;
        _thailandOptions = thailandOptions;
        _options = result.options.take(3 - thailandOptions.length).toList();
        _expandedId = _options.isEmpty ? null : _options.first.id.name;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Could not load trip options. $error';
        _options = const [];
        _thailandOptions = const [];
      });
    }
  }

  Future<void> _openThailand(ThailandBudgetOption option) async {
    await Navigator.of(context).push<void>(MaterialPageRoute(
      settings: const RouteSettings(name: tripPreviewRouteName),
      builder: (_) => ThailandTripPreview(
        answers: option.snapshot.answers,
        apiClient: widget.apiClient,
        auth: widget.auth,
        snapshot: option.snapshot,
        onExitToExplore: widget.onExitToExplore,
        onViewBookingInTrips: widget.onViewBookingInTrips,
      ),
    ));
  }

  Future<void> _openPreview(MoneyTakesYouOption option) async {
    widget.onAnswersChanged(option.answers);
    await Navigator.of(context).push<void>(
      MaterialPageRoute<void>(
        settings: const RouteSettings(name: tripPreviewRouteName),
        builder: (context) => TripPreviewScreen(
          auth: widget.auth,
          apiClient: widget.apiClient,
          plan: option.plan,
          draftId: widget.draftId,
          onDraftIdChanged: widget.onDraftIdChanged,
          onAnswersChanged: widget.onAnswersChanged,
          onExitToExplore: widget.onExitToExplore,
          onViewBookingInTrips: widget.onViewBookingInTrips,
          allowDemoStaffConfirmation: widget.allowDemoStaffConfirmation,
          initialOvernightStops: option.overnightStops,
          initialFlightId: option.flightId,
          initialHotelSlug: option.hotelSlug,
          initialIncludedActivitySlugs: option.includedActivitySlugs,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final budget = widget.answers.budgetEgp;
    return Scaffold(
      backgroundColor: scheme.surface,
      appBar: AppBar(
        title: const Text('Trips for your budget'),
      ),
      body: SafeArea(
        child: _loading
            ? const Center(
                key: MoneyTakesYouOptionsScreen.loadingKey,
                child: CircularProgressIndicator(),
              )
            : ListView(
                key: MoneyTakesYouOptionsScreen.listKey,
                padding: const EdgeInsets.all(HelmSpacing.screen),
                children: [
                  Text(
                    budget == null
                        ? 'Planning estimates · demo pricing'
                        : 'Group budget ${TripEgpInput.format(budget)} EGP · '
                            'planning estimates · demo pricing',
                    style: TextStyle(
                      color: scheme.onSurfaceVariant,
                      fontFamily: HelmFonts.outfit,
                      fontSize: HelmTypeSize.meta,
                    ),
                  ),
                  const SizedBox(height: HelmSpacing.md),
                  if (_error != null) ...[
                    Text(
                      _error!,
                      key: MoneyTakesYouOptionsScreen.errorKey,
                      style: TextStyle(color: scheme.error),
                    ),
                    const SizedBox(height: HelmSpacing.md),
                  ],
                  if (_options.isEmpty && _thailandOptions.isEmpty) ...[
                    Text(
                      key: MoneyTakesYouOptionsScreen.emptyKey,
                      'No trips fit these details with current demo pricing.',
                      style: TextStyle(
                        color: scheme.onSurface,
                        fontFamily: HelmFonts.fraunces,
                        fontSize: HelmTypeSize.card,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: HelmSpacing.sm),
                    Text(
                      'Try a higher budget or change nights, party size, or '
                      'what the budget should cover.',
                      style: TextStyle(
                        color: scheme.onSurfaceVariant,
                        fontFamily: HelmFonts.outfit,
                      ),
                    ),
                    const SizedBox(height: HelmSpacing.lg),
                    if (widget.onEditBudget != null)
                      FilledButton(
                        key: const Key('money-takes-you-edit-budget'),
                        onPressed: widget.onEditBudget,
                        child: const Text('Edit budget'),
                      ),
                    if (widget.onEditTripDetails != null) ...[
                      const SizedBox(height: HelmSpacing.sm),
                      OutlinedButton(
                        key: const Key('money-takes-you-edit-details'),
                        onPressed: widget.onEditTripDetails,
                        child: const Text('Change trip details'),
                      ),
                    ],
                  ],
                  for (final option in _options) ...[
                      _OptionCard(
                        option: option,
                        expanded: _expandedId == option.id.name,
                        onToggle: () {
                          setState(() {
                            _expandedId = _expandedId == option.id.name
                                ? null
                                : option.id.name;
                          });
                        },
                        onCustomize: () => _openPreview(option),
                      ),
                      const SizedBox(height: HelmSpacing.md),
                    ],
                  for (final option in _thailandOptions) ...[
                    Card(
                      child: ExpansionTile(
                        title: Text(option.snapshot.overnightStops
                            .map((stop) => stop.areaLabel).join(' → ')),
                        subtitle: Text(
                          'Thailand · Group demo total EGP ${TripEgpInput.format(option.totalEgp)}\n'
                          'Flights and stays included. Activities are optional.',
                        ),
                        children: [
                          for (final stay in option.snapshot.overnightStops)
                            ListTile(
                              title: Text(option.snapshot.placeNames[stay.lodgingSlug] ?? stay.lodgingSlug),
                              subtitle: Text('${stay.areaLabel} · ${stay.nightCount} nights'),
                            ),
                          for (var day = 0; day < option.snapshot.dayStopSlugs.length; day++)
                            if (option.snapshot.dayStopSlugs[day].isNotEmpty)
                              ListTile(
                                title: Text('Day ${day + 1}'),
                                subtitle: Text(option.snapshot.dayStopSlugs[day]
                                    .map((slug) => option.snapshot.placeNames[slug] ?? slug)
                                    .join(' · ')),
                              ),
                          TextButton(
                            onPressed: () => _openThailand(option),
                            child: const Text('Customize'),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: HelmSpacing.md),
                  ],
                ],
              ),
      ),
    );
  }
}

class _OptionCard extends StatelessWidget {
  const _OptionCard({
    required this.option,
    required this.expanded,
    required this.onToggle,
    required this.onCustomize,
  });

  final MoneyTakesYouOption option;
  final bool expanded;
  final VoidCallback onToggle;
  final VoidCallback onCustomize;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final statusLabel = switch (option.pricingStatus) {
      MoneyTakesYouPricingStatus.verifiedWithinBudget =>
        'Verified within budget',
      MoneyTakesYouPricingStatus.verifiedOverBudget =>
        'Priced · over budget',
      MoneyTakesYouPricingStatus.unverifiedMissingPrice =>
        'Budget fit unverified',
    };
    return Material(
      key: Key('money-takes-you-option-${option.id.name}'),
      color: scheme.surfaceContainerHighest.withValues(alpha: 0.35),
      borderRadius: BorderRadius.circular(HelmRadius.md),
      child: Padding(
        padding: const EdgeInsets.all(HelmSpacing.md),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              option.routeLabel,
              style: TextStyle(
                color: scheme.onSurface,
                fontFamily: HelmFonts.fraunces,
                fontSize: HelmTypeSize.card,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: HelmSpacing.xs),
            Text(
              option.destinationLabel,
              style: TextStyle(
                color: scheme.onSurfaceVariant,
                fontFamily: HelmFonts.outfit,
                fontSize: HelmTypeSize.meta,
              ),
            ),
            const SizedBox(height: HelmSpacing.sm),
            Text(
              option.fitReason,
              style: TextStyle(
                color: scheme.onSurface,
                fontFamily: HelmFonts.outfit,
                height: 1.35,
              ),
            ),
            const SizedBox(height: HelmSpacing.sm),
            Text(
              statusLabel,
              style: TextStyle(
                color: scheme.primary,
                fontFamily: HelmFonts.outfit,
                fontWeight: FontWeight.w600,
                fontSize: HelmTypeSize.meta,
              ),
            ),
            Text(
              option.pricingStatus ==
                      MoneyTakesYouPricingStatus.unverifiedMissingPrice
                  ? 'Known priced total ${TripEgpInput.format(option.displayTotalEgp)} EGP'
                      '${option.unpricedComponentLabel == null ? '' : ' · missing ${option.unpricedComponentLabel}'}'
                  : '${TripEgpInput.format(option.displayTotalEgp)} EGP demo estimate',
              style: TextStyle(
                color: scheme.onSurface,
                fontFamily: HelmFonts.outfit,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: HelmSpacing.sm),
            TextButton(
              key: Key('money-takes-you-inspect-${option.id.name}'),
              onPressed: onToggle,
              child: Text(expanded ? 'Hide itinerary' : 'Inspect itinerary'),
            ),
            if (expanded) ...[
              const SizedBox(height: HelmSpacing.sm),
              _Breakdown(estimate: option.estimate),
              const SizedBox(height: HelmSpacing.sm),
              for (final day in option.plan.days)
                Padding(
                  padding: const EdgeInsets.only(bottom: HelmSpacing.sm),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        day.title,
                        style: TextStyle(
                          fontFamily: HelmFonts.outfit,
                          fontWeight: FontWeight.w600,
                          color: scheme.onSurface,
                        ),
                      ),
                      if (day.note != null)
                        Text(
                          day.note!,
                          style: TextStyle(
                            color: scheme.onSurfaceVariant,
                            fontSize: HelmTypeSize.meta,
                          ),
                        ),
                      for (final stop in day.stops)
                        Text(
                          '· ${stop.place.nameEn}',
                          style: TextStyle(color: scheme.onSurface),
                        ),
                      if (day.stops.isEmpty)
                        Text(
                          '· Open time',
                          style: TextStyle(color: scheme.onSurfaceVariant),
                        ),
                    ],
                  ),
                ),
            ],
            const SizedBox(height: HelmSpacing.sm),
            FilledButton(
              key: Key('money-takes-you-customize-${option.id.name}'),
              onPressed: onCustomize,
              child: const Text('Customize this trip'),
            ),
          ],
        ),
      ),
    );
  }
}

class _Breakdown extends StatelessWidget {
  const _Breakdown({required this.estimate});

  final TripDemoEstimate estimate;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    Widget line(String label, int amount) => Text(
          '$label · ${TripEgpInput.format(amount)} EGP',
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.meta,
          ),
        );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'EGP breakdown (demo pricing)',
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.outfit,
            fontWeight: FontWeight.w600,
          ),
        ),
        line('Flights', estimate.flightTotalEgp),
        line('Stays', estimate.lodgingTotalEgp),
        line('Activities', estimate.activitiesTotalEgp),
        if (estimate.airportTransfersTotalEgp != null)
          line('Airport transfers', estimate.airportTransfersTotalEgp!),
      ],
    );
  }
}
