import 'dart:async';

import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'bali_demo_catalog.dart';
import 'overnight_stops.dart';
import 'published_catalog.dart';
import 'route_intent.dart';
import 'suggested_route.dart';
import 'trip_answers.dart';

/// Early route decision between questionnaire and Trip Preview.
class SuggestedRouteScreen extends StatefulWidget {
  const SuggestedRouteScreen({
    super.key,
    required this.answers,
    required this.apiClient,
    this.primaryLodgingSlug,
    this.initialProposal,
  });

  final TripAnswers answers;
  final HelmApiClient apiClient;

  /// Lodging slug already chosen by the planner / preview primary hotel.
  final String? primaryLodgingSlug;
  final SuggestedRouteProposal? initialProposal;

  @override
  State<SuggestedRouteScreen> createState() => _SuggestedRouteScreenState();
}

class _SuggestedRouteScreenState extends State<SuggestedRouteScreen> {
  Set<String>? _publishedSlugs;
  bool _loading = true;
  bool _failed = false;
  late bool _preferSplit;
  late int _firstNightCount;
  String? _secondArea;
  String? _secondLodging;
  SuggestedRouteProposal? _proposal;

  bool _defaultPreferSplit(int nights) {
    final intent = widget.answers.routeIntent;
    if (intent == TripRouteIntent.stayOne) return false;
    if (intent == TripRouteIntent.chooseAreas) {
      final selected = widget.answers.selectedAreaSlugs
          .map((s) => s.trim().toLowerCase())
          .toSet();
      return selected.contains('uluwatu') &&
          (selected.contains('ubud') || selected.isEmpty) &&
          nights >= 2;
    }
    return recommendsSplitByDefault(nights);
  }

  @override
  void initState() {
    super.initState();
    final nights = widget.answers.nights ?? 0;
    _preferSplit = widget.initialProposal?.splitStay ??
        _defaultPreferSplit(nights);
    _firstNightCount = widget.initialProposal?.overnightStops.isNotEmpty == true
        ? widget.initialProposal!.overnightStops.first.nightCount
        : defaultFirstStayNightCount(nights);
    final initialStops = widget.initialProposal?.overnightStops ?? const [];
    if (initialStops.length > 1) {
      _secondArea = initialStops[1].areaLabel;
      _secondLodging = initialStops[1].lodgingSlug;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) unawaited(_load());
    });
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _failed = false;
    });
    try {
      final coverage = await loadPublishedCatalogCoverage(
        widget.apiClient,
        primaryDestinationSlug: 'ubud',
        companionDestinationSlugs: baliCompanionDestinationSlugs,
      );
      if (!mounted) return;
      setState(() {
        _publishedSlugs = coverage.slugs;
        _loading = false;
        _rebuildProposal();
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _failed = true;
        _publishedSlugs = const {};
        _rebuildProposal();
      });
    }
  }

  void _rebuildProposal() {
    final published = _publishedSlugs ?? const <String>{};
    _proposal = buildSuggestedRoute(
      answers: widget.answers,
      publishedSlugs: published,
      primaryLodgingSlug: widget.primaryLodgingSlug,
      preferSplit: _preferSplit,
      firstNightCount: _firstNightCount,
      secondAreaLabel: _secondArea,
      secondLodgingSlug: _secondLodging,
    );
    if (_proposal!.canSplit && _preferSplit) {
      final stops = _proposal!.overnightStops;
      if (stops.length > 1) {
        _firstNightCount = stops.first.nightCount;
        _secondArea = stops[1].areaLabel;
        _secondLodging = stops[1].lodgingSlug;
      }
    }
  }

  void _accept() {
    final proposal = _proposal;
    if (proposal == null) return;
    Navigator.of(context).pop<SuggestedRouteProposal>(proposal);
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final proposal = _proposal;
    final nights = widget.answers.nights ?? 0;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Suggested route'),
      ),
      bottomNavigationBar: _loading
          ? null
          : SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(
                  HelmSpacing.screen,
                  HelmSpacing.sm,
                  HelmSpacing.screen,
                  HelmSpacing.sm,
                ),
                child: FilledButton(
                  key: const Key('suggested-route-accept'),
                  onPressed: proposal == null ? null : _accept,
                  child: const Text('Continue to trip preview'),
                ),
              ),
            ),
      body: _loading
          ? const Center(
              child: CircularProgressIndicator(
                key: Key('suggested-route-loading'),
              ),
            )
          : ListView(
              key: const Key('suggested-route-screen'),
              padding: const EdgeInsets.fromLTRB(
                HelmSpacing.screen,
                HelmSpacing.md,
                HelmSpacing.screen,
                HelmSpacing.xl,
              ),
              children: [
                Text(
                  'Where you’ll stay',
                  style: TextStyle(
                    color: scheme.onSurface,
                    fontFamily: HelmFonts.fraunces,
                    fontSize: HelmTypeSize.section,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: HelmSpacing.sm),
                if (proposal != null) ...[
                  Text(
                    proposal.explanation,
                    key: const Key('suggested-route-explanation'),
                    style: TextStyle(
                      color: scheme.onSurfaceVariant,
                      fontFamily: HelmFonts.outfit,
                      fontSize: HelmTypeSize.bodySmall,
                      height: 1.4,
                    ),
                  ),
                  if (proposal.sparseCoverageNote != null) ...[
                    const SizedBox(height: HelmSpacing.sm),
                    Text(
                      proposal.sparseCoverageNote!,
                      key: const Key('suggested-route-sparse'),
                      style: TextStyle(
                        color: scheme.onSurfaceVariant,
                        fontFamily: HelmFonts.outfit,
                        fontSize: HelmTypeSize.bodySmall,
                        height: 1.4,
                      ),
                    ),
                  ],
                  if (proposal.adjustmentNote != null) ...[
                    const SizedBox(height: HelmSpacing.sm),
                    Text(
                      proposal.adjustmentNote!,
                      key: const Key('suggested-route-adjustment'),
                      style: TextStyle(
                        color: scheme.onSurfaceVariant,
                        fontFamily: HelmFonts.outfit,
                        fontSize: HelmTypeSize.bodySmall,
                        height: 1.4,
                      ),
                    ),
                  ],
                ],
                if (_failed) ...[
                  const SizedBox(height: HelmSpacing.sm),
                  Text(
                    'Could not refresh published lodging. Showing a conservative route.',
                    style: TextStyle(
                      color: scheme.error,
                      fontFamily: HelmFonts.outfit,
                      fontSize: HelmTypeSize.bodySmall,
                    ),
                  ),
                  TextButton(
                    key: const Key('suggested-route-retry'),
                    onPressed: _load,
                    child: const Text('Retry'),
                  ),
                ],
                const SizedBox(height: HelmSpacing.lg),
                Text(
                  'Stay shape',
                  style: TextStyle(
                    color: scheme.onSurface,
                    fontFamily: HelmFonts.outfit,
                    fontSize: HelmTypeSize.bodySmall,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: HelmSpacing.sm),
                RadioListTile<bool>(
                  key: const Key('suggested-route-single'),
                  value: false,
                  groupValue: _preferSplit,
                  title: const Text('Stay in one area'),
                  onChanged: (_) {
                    setState(() {
                      _preferSplit = false;
                      _rebuildProposal();
                    });
                  },
                ),
                RadioListTile<bool>(
                  key: const Key('suggested-route-split'),
                  value: true,
                  groupValue: _preferSplit,
                  title: Text(
                    proposal?.canSplit == true
                        ? 'Split your stay'
                        : 'Split your stay (needs published second lodging)',
                  ),
                  onChanged: proposal?.canSplit == true
                      ? (_) {
                          setState(() {
                            _preferSplit = true;
                            _rebuildProposal();
                          });
                        }
                      : null,
                ),
                if (_preferSplit && proposal?.canSplit == true) ...[
                  const SizedBox(height: HelmSpacing.md),
                  Text(
                    'Nights in $baliPrimaryOvernightAreaLabel',
                    style: TextStyle(
                      color: scheme.onSurface,
                      fontFamily: HelmFonts.outfit,
                      fontSize: HelmTypeSize.bodySmall,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  Row(
                    children: [
                      IconButton(
                        key: const Key('suggested-route-nights-dec'),
                        onPressed: _firstNightCount <= 1
                            ? null
                            : () {
                                setState(() {
                                  _firstNightCount -= 1;
                                  _rebuildProposal();
                                });
                              },
                        icon: const Icon(Icons.remove),
                      ),
                      Text(
                        '$_firstNightCount of $nights',
                        key: const Key('suggested-route-nights'),
                        style: TextStyle(
                          color: scheme.onSurface,
                          fontFamily: HelmFonts.outfit,
                          fontSize: HelmTypeSize.body,
                        ),
                      ),
                      IconButton(
                        key: const Key('suggested-route-nights-inc'),
                        onPressed: _firstNightCount >= nights - 1
                            ? null
                            : () {
                                setState(() {
                                  _firstNightCount += 1;
                                  _rebuildProposal();
                                });
                              },
                        icon: const Icon(Icons.add),
                      ),
                    ],
                  ),
                  const SizedBox(height: HelmSpacing.sm),
                  Text(
                    'Second overnight area',
                    style: TextStyle(
                      color: scheme.onSurface,
                      fontFamily: HelmFonts.outfit,
                      fontSize: HelmTypeSize.bodySmall,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  for (final option in baliSecondaryOvernightStayOptions().where(
                    (o) => (_publishedSlugs ?? const {}).contains(o.lodgingSlug),
                  ))
                    RadioListTile<String>(
                      key: Key('suggested-route-area-${option.areaLabel}'),
                      value: option.lodgingSlug,
                      groupValue: _secondLodging,
                      title: Text(option.areaLabel),
                      subtitle: Text(option.hotelNameEn),
                      onChanged: (value) {
                        if (value == null) return;
                        setState(() {
                          _secondLodging = value;
                          _secondArea = option.areaLabel;
                          _rebuildProposal();
                        });
                      },
                    ),
                  TextButton(
                    key: const Key('suggested-route-remove-second'),
                    onPressed: () {
                      setState(() {
                        _preferSplit = false;
                        _rebuildProposal();
                      });
                    },
                    child: const Text('Remove second stay'),
                  ),
                ],
                const SizedBox(height: HelmSpacing.lg),
                Text(
                  'Route overview',
                  style: TextStyle(
                    color: scheme.onSurface,
                    fontFamily: HelmFonts.outfit,
                    fontSize: HelmTypeSize.bodySmall,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: HelmSpacing.sm),
                if (proposal != null)
                  for (final stop in proposal.overnightStops) ...[
                    ListTile(
                      key: Key('suggested-route-stay-${stop.id}'),
                      contentPadding: EdgeInsets.zero,
                      title: Text(
                        'Stay in ${stop.areaLabel ?? stop.lodgingSlug}',
                        style: TextStyle(
                          color: scheme.onSurface,
                          fontFamily: HelmFonts.outfit,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      subtitle: Text(
                        '${stop.nightCount} night${stop.nightCount == 1 ? '' : 's'}'
                        ' (nights ${stop.fromNight}–${stop.toNight})'
                        '${isOvernightMoveDay(proposal.overnightStops, stop.fromNight) && stop != proposal.overnightStops.first ? ' · Move day' : ''}',
                      ),
                    ),
                  ],
                if (proposal != null)
                  for (final visit in proposal.dayVisits)
                    if (visit.kind == 'dayVisit')
                      ListTile(
                        key: Key('suggested-route-day-${visit.placeSlug}'),
                        contentPadding: EdgeInsets.zero,
                        title: Text(
                          'Visit for the day · ${visit.areaLabel}',
                          style: TextStyle(
                            color: scheme.onSurface,
                            fontFamily: HelmFonts.outfit,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        subtitle: Text(visit.placeNameEn),
                      ),
                if (proposal != null &&
                    proposal.overnightStops.length > 1 &&
                    isOvernightMoveDay(
                      proposal.overnightStops,
                      proposal.overnightStops[1].fromNight,
                    ))
                  Text(
                    'Move on day ${proposal.overnightStops[1].fromNight}.',
                    key: const Key('suggested-route-move-day'),
                    style: TextStyle(
                      color: scheme.onSurfaceVariant,
                      fontFamily: HelmFonts.outfit,
                      fontSize: HelmTypeSize.bodySmall,
                    ),
                  ),
              ],
            ),
    );
  }
}
