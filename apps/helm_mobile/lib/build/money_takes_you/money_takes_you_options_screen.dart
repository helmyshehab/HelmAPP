import 'dart:async';

import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../auth/traveler_session.dart';
import '../../config/traveler_error_copy.dart';
import '../../discover/destination_list_item.dart';
import '../../theme/helm_colors.dart';
import '../../theme/helm_theme.dart';
import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import '../../theme/helm_wordmark.dart';
import '../../widgets/helm_editorial_row.dart';
import '../../widgets/helm_globe_canvas.dart';
import '../trip_gen/published_catalog.dart';
import '../trip_gen/trip_answers.dart';
import '../trip_gen/trip_demo_pricing.dart';
import '../trip_gen/phuket_planner_eligibility.dart';
import '../trip_gen/phuket_trip_preview.dart';
import '../trip_gen/trip_flow_routes.dart';
import '../trip_gen/trip_preview_editorial.dart';
import '../trip_gen/trip_preview_screen.dart';
import 'money_takes_you_option.dart';
import 'money_takes_you_planner.dart';
import 'surprise_recommendation_presentation.dart';

/// Compare Money Takes You options on an interactive globe, then open preview.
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
    this.onOpenTrips,
    this.onViewBookingInTrips,
    this.onDraftsChanged,
    this.allowDemoStaffConfirmation = false,
    this.onEditBudget,
    this.onEditTripDetails,
  });

  final TravelerAuth auth;
  final HelmApiClient apiClient;
  final TripAnswers answers;
  final ValueChanged<TripAnswers> onAnswersChanged;
  final String? draftId;
  final ValueChanged<String?>? onDraftIdChanged;
  final VoidCallback? onExitToExplore;
  final VoidCallback? onOpenTrips;
  final ValueChanged<DemoTripBooking>? onViewBookingInTrips;
  final VoidCallback? onDraftsChanged;
  final bool allowDemoStaffConfirmation;
  final VoidCallback? onEditBudget;
  final VoidCallback? onEditTripDetails;

  static const Key loadingKey = Key('money-takes-you-loading');
  static const Key emptyKey = Key('money-takes-you-empty');
  static const Key errorKey = Key('money-takes-you-error');
  static const Key listKey = Key('money-takes-you-options');
  static const Key budgetCardKey = Key('money-takes-you-budget-card');
  static const Key disclosureKey = Key('money-takes-you-demo-disclosure');
  static const Key globeKey = Key('money-takes-you-globe');
  static const Key carouselKey = Key('money-takes-you-carousel');
  static const Key alternativesKey = Key('money-takes-you-alternatives');
  static const Key skipRevealKey = Key('money-takes-you-skip-reveal');

  /// Pause between cinematic pin reveals (not a loading delay).
  static const Duration revealStepPause = Duration(milliseconds: 900);

  @override
  State<MoneyTakesYouOptionsScreen> createState() =>
      _MoneyTakesYouOptionsScreenState();
}

class _MoneyTakesYouOptionsScreenState
    extends State<MoneyTakesYouOptionsScreen> {
  final GlobalKey<HelmGlobeCanvasState> _globeKey =
      GlobalKey<HelmGlobeCanvasState>();
  final PageController _pageController = PageController(viewportFraction: 0.88);

  bool _loading = true;
  String? _error;
  Map<String, DestinationListItem> _destinationsBySlug = const {};
  List<SurpriseRecommendationPresentation> _matches = const [];
  List<SurpriseRecommendationPresentation> _alternatives = const [];
  int _selectedIndex = 0;
  bool _revealComplete = false;
  bool _revealSkipped = false;
  int _revealGeneration = 0;

  List<SurpriseRecommendationPresentation> get _activePresentations =>
      _matches.isNotEmpty ? _matches : _alternatives;

  bool get _showingAlternativesOnly =>
      _matches.isEmpty && _alternatives.isNotEmpty;

  bool get _alternativesAreIncompletePricing =>
      _showingAlternativesOnly &&
      _alternatives.every((a) => a.isIncompletePricing);

  bool get _alternativesAreOverBudget =>
      _showingAlternativesOnly &&
      _alternatives.any((a) => a.isOverBudget);

  @override
  void initState() {
    super.initState();
    _generate();
  }

  @override
  void dispose() {
    _revealGeneration++;
    _pageController.dispose();
    super.dispose();
  }

  Future<void> _generate() async {
    setState(() {
      _loading = true;
      _error = null;
      _revealComplete = false;
      _revealSkipped = false;
      _selectedIndex = 0;
      _matches = const [];
      _alternatives = const [];
    });
    try {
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
      final destinations = await _loadDestinations([
        ...result.options,
        ...result.alternatives,
      ]);
      if (!mounted) return;
      final matches = adaptSurpriseRecommendations(
        options: result.options,
        destinationsBySlug: destinations,
        isBudgetMatch: true,
      );
      final alternatives = adaptSurpriseRecommendations(
        options: result.alternatives,
        destinationsBySlug: destinations,
        isBudgetMatch: false,
      );
      setState(() {
        _loading = false;
        _error = result.errorMessage;
        _destinationsBySlug = destinations;
        _matches = matches;
        _alternatives = alternatives;
        _selectedIndex = 0;
      });
      if (matches.isNotEmpty) {
        _startReveal();
      } else {
        setState(() => _revealComplete = true);
        if (alternatives.isNotEmpty) {
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (!mounted) return;
            _focusPresentation(alternatives.first, animate: false);
          });
        }
      }
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = travelerTripOptionsFailureDetail;
        _destinationsBySlug = const {};
        _matches = const [];
        _alternatives = const [];
        _revealComplete = true;
      });
    }
  }

  Future<Map<String, DestinationListItem>> _loadDestinations(
    List<MoneyTakesYouOption> options,
  ) async {
    final slugs = <String>{};
    for (final option in options) {
      slugs.addAll(destinationSlugsForMoneyTakesYouOption(option));
    }
    if (slugs.isEmpty) return const {};
    final bySlug = <String, DestinationListItem>{};
    await Future.wait([
      for (final slug in slugs)
        () async {
          try {
            final json = await widget.apiClient.getDestination(slug);
            bySlug[slug] = DestinationListItem.fromJson(
              Map<String, dynamic>.from(json),
            );
          } catch (_) {
            // Catalog join is best-effort; cards stay usable without media/coords.
          }
        }(),
    ]);
    // Merge list-catalog coords/covers when detail payload omits them.
    await _mergeListCatalogFields(bySlug, slugs);
    return Map.unmodifiable(bySlug);
  }

  Future<void> _mergeListCatalogFields(
    Map<String, DestinationListItem> bySlug,
    Set<String> slugs,
  ) async {
    final needsEnrichment = slugs.any((slug) {
      final item = bySlug[slug];
      return item == null || !item.hasPlottableCoordinates;
    });
    if (!needsEnrichment) return;
    try {
      final response = await widget.apiClient.listDestinations(limit: 100);
      final items = DestinationListItem.parseItems(
        Map<String, dynamic>.from(response),
      );
      for (final item in items) {
        if (!slugs.contains(item.slug)) continue;
        final existing = bySlug[item.slug];
        if (existing == null) {
          bySlug[item.slug] = item;
          continue;
        }
        final preferIncomingCoords =
            !existing.hasPlottableCoordinates && item.hasPlottableCoordinates;
        final preferIncomingCover =
            (existing.coverImageUrl == null ||
                existing.coverImageUrl!.trim().isEmpty) &&
            item.coverImageUrl != null &&
            item.coverImageUrl!.trim().isNotEmpty;
        if (!preferIncomingCoords && !preferIncomingCover) continue;
        bySlug[item.slug] = DestinationListItem(
          id: existing.id,
          slug: existing.slug,
          nameEn: existing.nameEn,
          nameAr: existing.nameAr,
          summaryEn: existing.summaryEn ?? item.summaryEn,
          summaryAr: existing.summaryAr ?? item.summaryAr,
          countryCode: existing.countryCode ?? item.countryCode,
          latitude: preferIncomingCoords ? item.latitude : existing.latitude,
          longitude:
              preferIncomingCoords ? item.longitude : existing.longitude,
          isFeatured: existing.isFeatured || item.isFeatured,
          tags: existing.tags.isNotEmpty ? existing.tags : item.tags,
          coverImageUrl: preferIncomingCover
              ? item.coverImageUrl
              : existing.coverImageUrl,
          coverAltEn: existing.coverAltEn ?? item.coverAltEn,
          coverAltAr: existing.coverAltAr ?? item.coverAltAr,
        );
      }
    } catch (_) {
      // List enrichment is best-effort.
    }
  }

  void _focusPresentation(
    SurpriseRecommendationPresentation presentation, {
    required bool animate,
  }) {
    final ids = presentation.markerSlugs;
    if (ids.isEmpty) return;
    _globeKey.currentState?.focusIds(ids, animate: animate);
  }

  void _startReveal() {
    final generation = ++_revealGeneration;
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      if (!mounted || generation != _revealGeneration) return;
      final reduceMotion = MediaQuery.disableAnimationsOf(context);
      if (reduceMotion || _matches.isEmpty) {
        _finishReveal(focusIndex: 0, animate: false);
        return;
      }

      final sequence = <String>[];
      for (final presentation in _matches) {
        for (final slug in presentation.markerSlugs) {
          if (!sequence.contains(slug) &&
              _destinationsBySlug[slug]?.hasPlottableCoordinates == true) {
            sequence.add(slug);
          }
        }
      }

      for (final slug in sequence) {
        if (!mounted ||
            generation != _revealGeneration ||
            _revealSkipped) {
          break;
        }
        _globeKey.currentState?.focusId(slug, animate: true);
        await Future<void>.delayed(MoneyTakesYouOptionsScreen.revealStepPause);
      }

      if (!mounted || generation != _revealGeneration) return;
      if (_revealSkipped) return;
      _finishReveal(focusIndex: 0, animate: true);
    });
  }

  void _skipReveal() {
    _revealSkipped = true;
    _revealGeneration++;
    _finishReveal(focusIndex: _selectedIndex, animate: false);
  }

  void _finishReveal({required int focusIndex, required bool animate}) {
    if (!mounted) return;
    final active = _activePresentations;
    final index = focusIndex.clamp(0, (active.length - 1).clamp(0, 999));
    setState(() {
      _revealComplete = true;
      _selectedIndex = index;
    });
    final presentation = active.isEmpty ? null : active[index];
    if (presentation != null) {
      _focusPresentation(presentation, animate: animate);
    }
    if (_pageController.hasClients &&
        active.isNotEmpty &&
        _pageController.page?.round() != index) {
      _pageController.jumpToPage(index);
    }
  }

  void _onPageChanged(int index) {
    final active = _activePresentations;
    if (index < 0 || index >= active.length) return;
    setState(() => _selectedIndex = index);
    _focusPresentation(active[index], animate: true);
  }

  void _onMarkerTap(HelmGlobeMarkerData marker) {
    final active = _activePresentations;
    final presentation = presentationForMarkerSlug(
      presentations: active,
      slug: marker.id,
    );
    if (presentation == null) return;
    final index =
        active.indexWhere((p) => p.optionId == presentation.optionId);
    if (index < 0) return;
    setState(() {
      _selectedIndex = index;
      _revealComplete = true;
      _revealSkipped = true;
      _revealGeneration++;
    });
    if (_pageController.hasClients) {
      final reduceMotion = MediaQuery.disableAnimationsOf(context);
      if (reduceMotion) {
        _pageController.jumpToPage(index);
      } else {
        _pageController.animateToPage(
          index,
          duration: const Duration(milliseconds: 280),
          curve: Curves.easeOutCubic,
        );
      }
    }
    _focusPresentation(presentation, animate: true);
  }

  Future<void> _openPhuketPlannerSurprise() async {
    final session = widget.auth.session;
    if (session == null) return;
    await Navigator.of(context).push<void>(
      MaterialPageRoute<void>(
        settings: const RouteSettings(name: tripPreviewRouteName),
        builder: (context) => PhuketTripPreview(
          answers: widget.answers,
          auth: widget.auth,
          apiClient: widget.apiClient,
          draftId: widget.draftId,
          surpriseHandoff: true,
          onDraftIdChanged: widget.onDraftIdChanged,
          onExitToExplore: widget.onExitToExplore,
          onOpenTrips: widget.onOpenTrips,
          onDraftsChanged: widget.onDraftsChanged,
        ),
      ),
    );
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
          onOpenTrips: widget.onOpenTrips,
          onViewBookingInTrips: widget.onViewBookingInTrips,
          onDraftsChanged: widget.onDraftsChanged,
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
    // Cinematic discovery surface — local dark theme, app appearance unchanged.
    return Theme(
      data: HelmTheme.dark(),
      child: Builder(builder: _buildThemed),
    );
  }

  Widget _buildThemed(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final scaler = MediaQuery.textScalerOf(context);
    final fontSize = theme.textTheme.titleLarge?.fontSize ?? 22;
    final sideSlot = HelmTheme.minTapTarget.width;
    final titleSlot =
        HelmWordmark.titleSlotWidth(MediaQuery.sizeOf(context).width) -
            2 * sideSlot;
    final budget = widget.answers.budgetEgp;
    final showSkip = !_loading &&
        _matches.isNotEmpty &&
        !_revealComplete;

    return Scaffold(
      backgroundColor: HelmColors.darkBackground,
      appBar: AppBar(
        backgroundColor: HelmColors.darkSurface,
        foregroundColor: HelmColors.darkText,
        centerTitle: true,
        leadingWidth: sideSlot,
        leading: SizedBox(
          width: sideSlot,
          height: sideSlot,
          child: IconButton(
            key: const Key('money-takes-you-back'),
            icon: const Icon(Icons.arrow_back),
            tooltip: 'Back',
            onPressed: () => Navigator.of(context).maybePop(),
          ),
        ),
        toolbarHeight: HelmWordmark.toolbarHeight(
          maxWidth: titleSlot,
          fontSize: fontSize,
          textScaler: scaler,
        ),
        title: MediaQuery(
          data: MediaQuery.of(context).copyWith(textScaler: scaler),
          child: const HelmWordmark(),
        ),
        actions: [
          if (showSkip)
            TextButton(
              key: MoneyTakesYouOptionsScreen.skipRevealKey,
              onPressed: _skipReveal,
              child: const Text('Skip animation'),
            )
          else
            SizedBox(width: sideSlot, height: sideSlot),
        ],
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(1),
          child: Divider(height: 1, thickness: 1, color: scheme.outlineVariant),
        ),
      ),
      body: SafeArea(
        child: _loading
            ? const Center(
                key: MoneyTakesYouOptionsScreen.loadingKey,
                child: CircularProgressIndicator(),
              )
            : _buildBody(context, budget),
      ),
    );
  }

  Widget _buildBody(BuildContext context, int? budget) {
    final scheme = Theme.of(context).colorScheme;
    final active = _activePresentations;

    if (active.isEmpty) {
      return ListView(
        key: MoneyTakesYouOptionsScreen.listKey,
        padding: const EdgeInsets.fromLTRB(
          HelmSpacing.screen,
          HelmSpacing.lg,
          HelmSpacing.screen,
          HelmSpacing.xxl,
        ),
        children: [
          _chromeHeader(scheme),
          const SizedBox(height: HelmSpacing.lg),
          _BudgetCard(budgetEgp: budget, onEdit: widget.onEditBudget),
          const SizedBox(height: HelmSpacing.lg),
          Text(
            'Planning estimates use demo pricing in EGP.',
            key: MoneyTakesYouOptionsScreen.disclosureKey,
            style: TextStyle(
              color: scheme.onSurfaceVariant,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.meta,
              height: 1.35,
            ),
          ),
          const SizedBox(height: HelmSpacing.lg),
          if (_error != null) ...[
            Text(
              _error!,
              key: MoneyTakesYouOptionsScreen.errorKey,
              style: TextStyle(
                color: scheme.error,
                fontFamily: HelmFonts.outfit,
                height: 1.4,
              ),
            ),
            const SizedBox(height: HelmSpacing.md),
          ],
          Text(
            key: MoneyTakesYouOptionsScreen.emptyKey,
            'No trips fit these details with current demo pricing.',
            style: TextStyle(
              color: scheme.onSurface,
              fontFamily: HelmFonts.fraunces,
              fontSize: HelmTypeSize.card,
              fontWeight: FontWeight.w600,
              height: 1.25,
            ),
          ),
          const SizedBox(height: HelmSpacing.sm),
          Text(
            'Try a higher budget or change nights, party size, or '
            'what the budget should cover.',
            style: TextStyle(
              color: scheme.onSurfaceVariant,
              fontFamily: HelmFonts.outfit,
              height: 1.4,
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
      );
    }

    final selected = active[_selectedIndex.clamp(0, active.length - 1)];
    final markers = surpriseGlobeMarkers(
      presentations: active,
      destinationsBySlug: _destinationsBySlug,
    );
    final highlighted = selected.markerSlugs.toSet();

    return Column(
      key: MoneyTakesYouOptionsScreen.listKey,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(
            HelmSpacing.screen,
            HelmSpacing.md,
            HelmSpacing.screen,
            0,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              _chromeHeader(
                scheme,
                compact: _showingAlternativesOnly,
              ),
              const SizedBox(height: HelmSpacing.sm),
              _BudgetCard(budgetEgp: budget, onEdit: widget.onEditBudget),
              if (!_showingAlternativesOnly) ...[
                const SizedBox(height: HelmSpacing.sm),
                Text(
                  'Planning estimates use demo pricing in EGP.',
                  key: MoneyTakesYouOptionsScreen.disclosureKey,
                  style: TextStyle(
                    color: scheme.onSurfaceVariant,
                    fontFamily: HelmFonts.outfit,
                    fontSize: HelmTypeSize.meta,
                    height: 1.35,
                  ),
                ),
              ] else
                const SizedBox.shrink(
                  key: MoneyTakesYouOptionsScreen.disclosureKey,
                ),
              if (isSurprisePhuketPlannerHandoff(widget.answers) &&
                  widget.auth.session != null) ...[
                const SizedBox(height: HelmSpacing.sm),
                Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: FilledButton.tonal(
                    key: const Key('money-takes-you-phuket-planner'),
                    onPressed: _openPhuketPlannerSurprise,
                    child: const Text('Personalized Phuket plan'),
                  ),
                ),
              ],
              if (_error != null) ...[
                const SizedBox(height: HelmSpacing.sm),
                Text(
                  _error!,
                  key: MoneyTakesYouOptionsScreen.errorKey,
                  style: TextStyle(
                    color: scheme.error,
                    fontFamily: HelmFonts.outfit,
                    height: 1.4,
                  ),
                ),
              ],
              if (_showingAlternativesOnly) ...[
                const SizedBox(height: HelmSpacing.sm),
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        key: MoneyTakesYouOptionsScreen.emptyKey,
                        _alternativesAreIncompletePricing
                            ? 'Pricing is incomplete for these journeys.'
                            : _alternativesAreOverBudget
                                ? 'Nothing fits this budget yet.'
                                : 'No verified budget matches yet.',
                        style: TextStyle(
                          color: scheme.onSurface,
                          fontFamily: HelmFonts.fraunces,
                          fontSize: HelmTypeSize.bodySmall,
                          fontWeight: FontWeight.w600,
                          height: 1.25,
                        ),
                      ),
                    ),
                    if (widget.onEditBudget != null)
                      TextButton(
                        key: const Key('money-takes-you-edit-budget'),
                        onPressed: widget.onEditBudget,
                        child: const Text('Edit budget'),
                      ),
                  ],
                ),
                if (_alternativesAreIncompletePricing)
                  Padding(
                    padding: const EdgeInsets.only(top: HelmSpacing.xs),
                    child: Text(
                      key: const Key('money-takes-you-incomplete-pricing'),
                      'Demo meal prices are missing, so we cannot confirm a '
                      'budget match. Journeys below are still available to explore.',
                      style: TextStyle(
                        color: scheme.onSurfaceVariant,
                        fontFamily: HelmFonts.outfit,
                        fontSize: HelmTypeSize.meta,
                        height: 1.35,
                      ),
                    ),
                  ),
              ],
            ],
          ),
        ),
        const SizedBox(height: HelmSpacing.sm),
        // Globe owns its viewport — carousel sits below, never overlays.
        Expanded(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: HelmSpacing.screen),
            child: markers.isEmpty
                ? Center(
                    child: Text(
                      'Destination map pins are unavailable for these '
                      'options right now. Browse the journeys below.',
                      key: const Key('money-takes-you-globe-unavailable'),
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: scheme.onSurfaceVariant,
                        fontFamily: HelmFonts.outfit,
                        height: 1.4,
                      ),
                    ),
                  )
                : HelmGlobeCanvas(
                    key: _globeKey,
                    canvasKey: MoneyTakesYouOptionsScreen.globeKey,
                    markers: markers,
                    focusedId: selected.focusSlug,
                    highlightedIds: highlighted,
                    connectionArcs:
                        surpriseConnectionArcsForPresentation(selected),
                    expand: true,
                    autoRotateWhenIdle:
                        _matches.isNotEmpty && !_revealComplete,
                    idleResumeDelay: const Duration(seconds: 10),
                    semanticLabel:
                        'Interactive globe revealing trip recommendations',
                    onMarkerTap: _onMarkerTap,
                  ),
          ),
        ),
        const SizedBox(height: HelmSpacing.sm),
        if (_showingAlternativesOnly)
          Padding(
            padding: const EdgeInsets.fromLTRB(
              HelmSpacing.screen,
              0,
              HelmSpacing.screen,
              HelmSpacing.xs,
            ),
            child: Text(
              key: MoneyTakesYouOptionsScreen.alternativesKey,
              _alternativesAreIncompletePricing
                  ? (_alternatives.length == 1
                      ? '1 journey with incomplete pricing'
                      : '${_alternatives.length} journeys with incomplete pricing')
                  : (_alternatives.length == 1
                      ? '1 alternative found'
                      : '${_alternatives.length} alternatives found'),
              style: TextStyle(
                color: scheme.onSurfaceVariant,
                fontFamily: HelmFonts.outfit,
                fontSize: HelmTypeSize.meta,
                fontWeight: FontWeight.w600,
                letterSpacing: 0.4,
                height: 1.3,
              ),
            ),
          ),
        SizedBox(
          height: _showingAlternativesOnly ? 200 : 216,
          child: PageView.builder(
            key: MoneyTakesYouOptionsScreen.carouselKey,
            controller: _pageController,
            itemCount: active.length,
            onPageChanged: _onPageChanged,
            itemBuilder: (context, index) {
              final presentation = active[index];
              return Padding(
                padding: const EdgeInsets.fromLTRB(
                  HelmSpacing.sm,
                  0,
                  HelmSpacing.sm,
                  HelmSpacing.md,
                ),
                child: _JourneyOptionCard(
                  presentation: presentation,
                  destinationsBySlug: _destinationsBySlug,
                  onExplore: () => _openPreview(presentation.option),
                ),
              );
            },
          ),
        ),
      ],
    );
  }

  Widget _chromeHeader(ColorScheme scheme, {bool compact = false}) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'CURATED FOR YOU',
          key: const Key('money-takes-you-eyebrow'),
          style: TextStyle(
            color: HelmColors.champagne,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.meta,
            fontWeight: FontWeight.w600,
            letterSpacing: 1.2,
            height: 1.3,
          ),
        ),
        SizedBox(height: compact ? HelmSpacing.xs : HelmSpacing.sm),
        Text(
          'Your next adventure awaits.',
          key: const Key('money-takes-you-heading'),
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.fraunces,
            fontSize: compact ? HelmTypeSize.card : HelmTypeSize.page,
            fontWeight: FontWeight.w600,
            height: 1.2,
            letterSpacing: -0.3,
          ),
        ),
        if (!compact) ...[
          const SizedBox(height: HelmSpacing.sm),
          Text(
            'Discover where your budget could take you.',
            key: const Key('money-takes-you-subtitle'),
            style: TextStyle(
              color: scheme.onSurfaceVariant,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.body,
              height: 1.45,
            ),
          ),
        ],
      ],
    );
  }
}

class _BudgetCard extends StatelessWidget {
  const _BudgetCard({
    required this.budgetEgp,
    required this.onEdit,
  });

  final int? budgetEgp;
  final VoidCallback? onEdit;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final label = budgetEgp == null
        ? 'Group budget'
        : 'Group budget · ${formatGroupedDemoEgp(budgetEgp!)}';
    return Material(
      key: MoneyTakesYouOptionsScreen.budgetCardKey,
      color: scheme.surfaceContainer,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HelmRadius.md),
        side: BorderSide(color: scheme.outlineVariant),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(
          horizontal: HelmSpacing.md,
          vertical: HelmSpacing.sm,
        ),
        child: Row(
          children: [
            Icon(Icons.account_balance_wallet_outlined,
                size: 20, color: scheme.primary),
            const SizedBox(width: HelmSpacing.sm),
            Expanded(
              child: Text(
                label,
                style: TextStyle(
                  color: scheme.onSurface,
                  fontFamily: HelmFonts.outfit,
                  fontSize: HelmTypeSize.bodySmall,
                  fontWeight: FontWeight.w600,
                  height: 1.35,
                ),
              ),
            ),
            if (onEdit != null)
              TextButton(
                key: const Key('money-takes-you-edit-budget'),
                onPressed: onEdit,
                child: const Text('Edit'),
              ),
          ],
        ),
      ),
    );
  }
}

class _JourneyOptionCard extends StatelessWidget {
  const _JourneyOptionCard({
    required this.presentation,
    required this.destinationsBySlug,
    required this.onExplore,
  });

  final SurpriseRecommendationPresentation presentation;
  final Map<String, DestinationListItem> destinationsBySlug;
  final VoidCallback onExplore;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final coverUrl = presentation.coverUrl;
    final withinBudget = presentation.withinBudget;
    final overDetail = presentation.overBudgetDetailLabel;
    final missingPins = presentation.missingCoordinateLabels(destinationsBySlug);

    return Material(
      key: Key('money-takes-you-option-${presentation.optionId}'),
      color: scheme.surfaceContainer,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HelmRadius.lg),
        side: BorderSide(color: scheme.outlineVariant),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          HelmPreviewMediaFrame(
            imageUrl:
                helmResolvableMediaUrl(coverUrl) ? coverUrl!.trim() : null,
            semanticLabel: presentation.coverAlt,
            borderRadius: BorderRadius.zero,
            height: 64,
          ),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(
                HelmSpacing.md,
                HelmSpacing.xs,
                HelmSpacing.md,
                HelmSpacing.xs,
              ),
              child: LayoutBuilder(
                builder: (context, constraints) {
                  return FittedBox(
                    fit: BoxFit.scaleDown,
                    alignment: Alignment.topLeft,
                    child: SizedBox(
                      width: constraints.maxWidth,
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          if (!presentation.isBudgetMatch)
                            Text(
                              presentation.budgetStatusLabel.toUpperCase(),
                              key: Key(
                                'money-takes-you-budget-status-${presentation.optionId}',
                              ),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: HelmColors.champagne,
                                fontFamily: HelmFonts.outfit,
                                fontSize: HelmTypeSize.meta,
                                fontWeight: FontWeight.w600,
                                letterSpacing: 0.8,
                                height: 1.15,
                              ),
                            ),
                          Text(
                            presentation.title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: scheme.onSurface,
                              fontFamily: HelmFonts.fraunces,
                              fontSize: HelmTypeSize.bodySmall,
                              fontWeight: FontWeight.w600,
                              height: 1.2,
                            ),
                          ),
                          Text(
                            presentation.metaLabel,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: scheme.onSurfaceVariant,
                              fontFamily: HelmFonts.outfit,
                              fontSize: HelmTypeSize.meta,
                              height: 1.25,
                            ),
                          ),
                          if (missingPins.isNotEmpty)
                            Text(
                              key: Key(
                                'money-takes-you-missing-pin-${presentation.optionId}',
                              ),
                              missingPins.length == 1
                                  ? '${missingPins.single} map pin unavailable'
                                  : '${missingPins.join(' · ')} map pins unavailable',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: scheme.onSurfaceVariant,
                                fontFamily: HelmFonts.outfit,
                                fontSize: HelmTypeSize.meta,
                                height: 1.25,
                              ),
                            ),
                          const SizedBox(height: HelmSpacing.xs),
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  presentation.priceLabel,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    color: scheme.onSurface,
                                    fontFamily: HelmFonts.fraunces,
                                    fontSize: HelmTypeSize.card,
                                    fontWeight: FontWeight.w600,
                                    height: 1.1,
                                  ),
                                ),
                              ),
                              if (withinBudget)
                                Container(
                                  key: Key(
                                    'money-takes-you-within-budget-${presentation.optionId}',
                                  ),
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: HelmSpacing.sm,
                                    vertical: 2,
                                  ),
                                  decoration: BoxDecoration(
                                    color: scheme.primaryContainer,
                                    borderRadius:
                                        BorderRadius.circular(HelmRadius.sm),
                                  ),
                                  child: Text(
                                    'Within budget',
                                    style: TextStyle(
                                      color: scheme.onPrimaryContainer,
                                      fontFamily: HelmFonts.outfit,
                                      fontSize: HelmTypeSize.meta,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                ),
                            ],
                          ),
                          if (overDetail != null)
                            Text(
                              overDetail,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: HelmColors.champagne,
                                fontFamily: HelmFonts.outfit,
                                fontSize: HelmTypeSize.meta,
                                height: 1.2,
                              ),
                            ),
                          const SizedBox(height: 4),
                          OutlinedButton(
                            key: Key(
                              'money-takes-you-customize-${presentation.optionId}',
                            ),
                            style: OutlinedButton.styleFrom(
                              minimumSize: const Size(64, 40),
                              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                              visualDensity: VisualDensity.compact,
                            ),
                            onPressed: onExplore,
                            child: const Text('Explore this journey'),
                          ),
                        ],
                      ),
                    ),
                  );
                },
              ),
            ),
          ),
        ],
      ),
    );
  }
}
