import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:http/http.dart' as http;

import '../auth/traveler_session.dart';
import '../build/build_draft_card_meta.dart';
import '../build/build_landing_hero.dart';
import '../build/draft_title_patch.dart';
import '../build/open_trip_draft.dart';
import '../build/paid_drafts.dart';
import '../build/trip_gen/route_intent.dart';
import '../build/trip_gen/route_intent_screen.dart';
import '../build/trip_gen/trip_answers.dart';
import '../build/trip_gen/trip_flow_routes.dart';
import '../build/trip_gen/trip_preview_draft.dart';
import '../build/trip_gen/trip_preview_screen.dart';
import '../build/money_takes_you/money_takes_you_entry_screen.dart';
import '../build/trip_gen/trip_questionnaire_screen.dart';
import '../config/api_config.dart';
import '../discover/destination_group.dart';
import '../theme/helm_tokens.dart';
import '../theme/helm_typography.dart';
import '../widgets/helm_loading_experience.dart';

/// Build tab — private trip drafts for the signed-in traveler.
class BuildTab extends StatefulWidget {
  const BuildTab({
    super.key,
    required this.auth,
    this.apiClient,
    this.initialDestination,
    this.initialInterests = const {},
    this.initialOriginatingAreaSlug,
    this.initialDestinationGroupId,
    this.initialPackageSnapshot,
    this.initialOpenQuestionnaire = false,
    this.initialOpenMoneyTakesYou = false,
    this.onInitialPackageConsumed,
    this.onInitialOpenQuestionnaireConsumed,
    this.onInitialDestinationConsumed,
    this.onInitialOpenMoneyTakesYouConsumed,
    this.onRequestSignIn,
    this.onExitToExplore,
    this.onOpenTrips,
    this.onViewBookingInTrips,
    this.onDraftsChanged,
    this.allowDemoStaffConfirmation = false,
  });

  final TravelerAuth auth;
  final TripDestinationChoice? initialDestination;

  /// Explore interest chips restored after Profile sign-in.
  final Set<TripInterest> initialInterests;

  /// Area the traveler opened Build from (e.g. ubud).
  final String? initialOriginatingAreaSlug;

  /// Explore group id when entering from a grouped destination.
  final String? initialDestinationGroupId;

  /// Packages → Customize handoff; opens the Ubud preview as a new draft.
  final TripPreviewDraftSnapshot? initialPackageSnapshot;

  /// Guest Create my journey / shell new-journey handoff after Profile auth.
  final bool initialOpenQuestionnaire;

  /// Guest Money Takes You handoff after Profile auth.
  final bool initialOpenMoneyTakesYou;

  /// Cleared in the parent so shell rebuilds do not reopen the same package.
  final VoidCallback? onInitialPackageConsumed;

  /// Cleared in the parent after the questionnaire is opened once.
  final VoidCallback? onInitialOpenQuestionnaireConsumed;

  /// Cleared in the parent after destination handoff opens the questionnaire.
  final VoidCallback? onInitialDestinationConsumed;

  /// Cleared in the parent after Money Takes You opens once.
  final VoidCallback? onInitialOpenMoneyTakesYouConsumed;

  /// Opens Profile with a new-journey handoff (or starts Build when signed in).
  final VoidCallback? onRequestSignIn;

  /// Shell: leave Build overlays and select Explore.
  final VoidCallback? onExitToExplore;

  /// Shell: leave Build overlays and select Trips.
  final VoidCallback? onOpenTrips;

  /// Shell: leave Build overlays, select Trips, open Trip Brief.
  final ValueChanged<DemoTripBooking>? onViewBookingInTrips;

  /// Optional notify after a draft delete or a paid booking.
  final VoidCallback? onDraftsChanged;

  final bool allowDemoStaffConfirmation;

  /// Injectable for tests; production uses [ApiConfig.apiBaseUrl].
  final HelmApiClient? apiClient;

  @override
  State<BuildTab> createState() => _BuildTabState();
}

enum _BuildLoadState { signedOut, loading, empty, failure, success }

class _BuildTabState extends State<BuildTab> {
  late final bool _ownsHttpClient;
  http.Client? _ownedHttp;
  late final HelmApiClient _client;

  _BuildLoadState _state = _BuildLoadState.signedOut;
  List<TripDraft> _drafts = const [];
  Object? _error;
  bool _creating = false;
  String? _boundUserId;
  TripAnswers _tripAnswers = const TripAnswers();
  TripDestinationChoice? _pendingDestination;
  Set<TripInterest> _pendingInterests = const {};
  String? _pendingOriginatingAreaSlug;
  String? _pendingDestinationGroupId;
  TripPreviewDraftSnapshot? _pendingPackageSnapshot;
  bool _pendingOpenQuestionnaire = false;
  bool _pendingOpenMoneyTakesYou = false;

  @override
  void initState() {
    super.initState();
    _pendingDestination = widget.initialDestination;
    _pendingInterests = widget.initialInterests;
    _pendingOriginatingAreaSlug = widget.initialOriginatingAreaSlug;
    _pendingDestinationGroupId = widget.initialDestinationGroupId;
    _pendingPackageSnapshot = widget.initialPackageSnapshot;
    _pendingOpenQuestionnaire = widget.initialOpenQuestionnaire;
    _pendingOpenMoneyTakesYou = widget.initialOpenMoneyTakesYou;
    final injected = widget.apiClient;
    if (injected != null) {
      _ownsHttpClient = false;
      _client = injected;
    } else {
      _ownsHttpClient = true;
      _ownedHttp = http.Client();
      _client = HelmApiClient(
        baseUrl: ApiConfig.apiBaseUrl,
        httpClient: _ownedHttp,
      );
    }
    widget.auth.sessionListenable.addListener(_onAuthChanged);
    _onAuthChanged();
  }

  @override
  void didUpdateWidget(BuildTab oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.initialPackageSnapshot != null &&
        !identical(
          widget.initialPackageSnapshot,
          oldWidget.initialPackageSnapshot,
        )) {
      _pendingPackageSnapshot = widget.initialPackageSnapshot;
      _pendingDestination = null;
      if (widget.auth.session != null) {
        final generation = widget.auth.authGeneration;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (!mounted || !_isAuthCurrent(generation)) return;
          final snapshot = _pendingPackageSnapshot;
          if (snapshot == null) return;
          _pendingPackageSnapshot = null;
          widget.onInitialPackageConsumed?.call();
          _openPackagePreview(snapshot);
        });
      }
    }
    if (widget.initialDestination != null &&
        widget.initialDestination != oldWidget.initialDestination &&
        _pendingPackageSnapshot == null) {
      _pendingDestination = widget.initialDestination;
      _pendingInterests = widget.initialInterests;
      _pendingOriginatingAreaSlug = widget.initialOriginatingAreaSlug;
      _pendingDestinationGroupId = widget.initialDestinationGroupId;
      if (widget.auth.session != null) {
        final generation = widget.auth.authGeneration;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (!mounted || !_isAuthCurrent(generation)) return;
          final destination = _pendingDestination;
          if (destination == null) return;
          final interests = _pendingInterests;
          final originating = _pendingOriginatingAreaSlug;
          final groupId = _pendingDestinationGroupId;
          _pendingDestination = null;
          _pendingInterests = const {};
          _pendingOriginatingAreaSlug = null;
          _pendingDestinationGroupId = null;
          widget.onInitialDestinationConsumed?.call();
          _tripAnswers = _tripAnswers.copyWith(
            destination: destination,
            interests: interests.isEmpty ? _tripAnswers.interests : interests,
            lifestyle: interests.isEmpty
                ? _tripAnswers.lifestyle
                : lifestyleFromInterest(interests.first),
            originatingAreaSlug: originating,
            destinationGroupId: groupId,
            clearRouteIntent: true,
            selectedAreaSlugs: const [],
          );
          _openTripBuilder(collectRouteIntentFirst: true);
        });
      }
    }
    if (widget.initialOpenQuestionnaire &&
        !oldWidget.initialOpenQuestionnaire) {
      _pendingOpenQuestionnaire = true;
      if (widget.auth.session != null) {
        final generation = widget.auth.authGeneration;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (!mounted || !_isAuthCurrent(generation)) return;
          if (!_pendingOpenQuestionnaire) return;
          _pendingOpenQuestionnaire = false;
          widget.onInitialOpenQuestionnaireConsumed?.call();
          _openTripBuilder();
        });
      }
    }
    if (widget.initialOpenMoneyTakesYou &&
        !oldWidget.initialOpenMoneyTakesYou) {
      _pendingOpenMoneyTakesYou = true;
      if (widget.auth.session != null) {
        final generation = widget.auth.authGeneration;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (!mounted || !_isAuthCurrent(generation)) return;
          if (!_pendingOpenMoneyTakesYou) return;
          _pendingOpenMoneyTakesYou = false;
          widget.onInitialOpenMoneyTakesYouConsumed?.call();
          _openMoneyTakesYou();
        });
      }
    }
  }

  @override
  void dispose() {
    widget.auth.sessionListenable.removeListener(_onAuthChanged);
    if (_ownsHttpClient) {
      _ownedHttp?.close();
    }
    super.dispose();
  }

  bool _isAuthCurrent(int generation) =>
      widget.auth.authGeneration == generation;

  void _onAuthChanged() {
    final session = widget.auth.session;
    final nextUserId = session?.userId;
    // Same identity (including access-token refresh) keeps in-flight work valid.
    if (nextUserId == _boundUserId) {
      return;
    }
    _clearPrivateDraftState();
    _boundUserId = nextUserId;
    if (session == null) {
      if (!mounted) return;
      setState(() => _state = _BuildLoadState.signedOut);
      return;
    }
    _loadDrafts();
    final generation = widget.auth.authGeneration;
    if (_pendingPackageSnapshot != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted || !_isAuthCurrent(generation)) return;
        final snapshot = _pendingPackageSnapshot;
        if (snapshot == null) return;
        _pendingPackageSnapshot = null;
        _pendingDestination = null;
        widget.onInitialPackageConsumed?.call();
        _openPackagePreview(snapshot);
      });
      return;
    }
    if (_pendingDestination != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted || !_isAuthCurrent(generation)) return;
        final destination = _pendingDestination;
        if (destination == null) return;
        final interests = _pendingInterests;
        final originating = _pendingOriginatingAreaSlug;
        final groupId = _pendingDestinationGroupId;
        _pendingDestination = null;
        _pendingInterests = const {};
        _pendingOriginatingAreaSlug = null;
        _pendingDestinationGroupId = null;
        _pendingOpenQuestionnaire = false;
        widget.onInitialDestinationConsumed?.call();
        widget.onInitialOpenQuestionnaireConsumed?.call();
        _tripAnswers = _tripAnswers.copyWith(
          destination: destination,
          interests: interests.isEmpty ? _tripAnswers.interests : interests,
          lifestyle: interests.isEmpty
              ? _tripAnswers.lifestyle
              : lifestyleFromInterest(interests.first),
          originatingAreaSlug: originating,
          destinationGroupId: groupId,
          clearRouteIntent: true,
          selectedAreaSlugs: const [],
        );
        _openTripBuilder(collectRouteIntentFirst: true);
      });
      return;
    }
    if (_pendingOpenQuestionnaire) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted || !_isAuthCurrent(generation)) return;
        if (!_pendingOpenQuestionnaire) return;
        _pendingOpenQuestionnaire = false;
        widget.onInitialOpenQuestionnaireConsumed?.call();
        _openTripBuilder();
      });
      return;
    }
    if (_pendingOpenMoneyTakesYou) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted || !_isAuthCurrent(generation)) return;
        if (!_pendingOpenMoneyTakesYou) return;
        _pendingOpenMoneyTakesYou = false;
        widget.onInitialOpenMoneyTakesYouConsumed?.call();
        _openMoneyTakesYou();
      });
    }
  }

  Future<void> _openPackagePreview(TripPreviewDraftSnapshot snapshot) async {
    // Fresh editable copy — the curated fixture itself is never mutated.
    _tripAnswers = snapshot.answers;
    final plan = planFromUbudTripPreviewDraft(snapshot);
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        settings: const RouteSettings(name: tripPreviewRouteName),
        builder: (_) => TripPreviewScreen(
          plan: plan,
          auth: widget.auth,
          apiClient: _client,
          initialFlightId: snapshot.flightId,
          initialHotelSlug: snapshot.hotelSlug,
          initialIncludedActivitySlugs: snapshot.includedActivitySlugs,
          initialOvernightStops: snapshot.overnightStops,
          allowDemoStaffConfirmation: widget.allowDemoStaffConfirmation,
          onExitToExplore: widget.onExitToExplore,
          onOpenTrips: widget.onOpenTrips,
          onViewBookingInTrips: widget.onViewBookingInTrips,
          onDraftsChanged: _onJourneyPaid,
          onAnswersChanged: (next) {
            _tripAnswers = next;
          },
        ),
      ),
    );
    if (!mounted) return;
    final session = widget.auth.session;
    if (session != null && session.userId == _boundUserId) {
      await _loadDrafts();
    } else {
      setState(() {});
    }
  }

  void _clearPrivateDraftState() {
    _drafts = const [];
    _error = null;
    _creating = false;
    _tripAnswers = const TripAnswers();
  }

  Future<void> _openMoneyTakesYou() async {
    var answers = const TripAnswers();
    final entryResult = await Navigator.of(context).push<TripAnswers>(
      MaterialPageRoute<TripAnswers>(
        settings: const RouteSettings(name: 'money-takes-you-budget'),
        builder: (_) => MoneyTakesYouEntryScreen(
          initialAnswers: answers,
          onContinue: (next) => Navigator.of(context).pop(next),
        ),
      ),
    );
    if (!mounted || entryResult == null) return;
    answers = entryResult;
    _tripAnswers = answers;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        settings: const RouteSettings(name: tripQuestionnaireRouteName),
        builder: (_) => TripQuestionnaireScreen(
          auth: widget.auth,
          apiClient: _client,
          initialAnswers: answers,
          budgetFirst: true,
          allowDemoStaffConfirmation: widget.allowDemoStaffConfirmation,
          onExitToExplore: widget.onExitToExplore,
          onOpenTrips: widget.onOpenTrips,
          onViewBookingInTrips: widget.onViewBookingInTrips,
          onDraftsChanged: _onJourneyPaid,
          onAnswersChanged: (next) {
            _tripAnswers = next;
          },
        ),
      ),
    );
    if (!mounted) return;
    final session = widget.auth.session;
    if (session != null && session.userId == _boundUserId) {
      await _loadDrafts();
    } else {
      setState(() {});
    }
  }

  Future<void> _openTripBuilder({bool collectRouteIntentFirst = false}) async {
    // CTA always starts a new private draft lifecycle; reopen uses the list.
    var answers = collectRouteIntentFirst
        ? _tripAnswers
        : _tripAnswers.copyWith(
            clearRouteIntent: true,
            selectedAreaSlugs: const [],
          );
    final needsIntent = collectRouteIntentFirst &&
        answers.routeIntent == null &&
        shouldCollectRouteIntent(
          destinationGroupId: answers.destinationGroupId,
          originatingAreaSlug: answers.originatingAreaSlug,
        );
    if (needsIntent) {
      final group = destinationGroupById(answers.destinationGroupId ?? 'bali');
      final eligible = [
        for (final slug in group?.memberSlugs ?? const ['ubud']) slug,
      ];
      final result = await Navigator.of(context).push<TripAnswers>(
        MaterialPageRoute<TripAnswers>(
          settings: const RouteSettings(name: 'route-intent'),
          builder: (_) => RouteIntentScreen(
            initialAnswers: answers.copyWith(
              originatingAreaSlug: answers.originatingAreaSlug ?? 'ubud',
              destinationGroupId: answers.destinationGroupId ?? 'bali',
            ),
            eligibleAreaSlugs: eligible,
            apiClient: _client,
            groupLabel: group?.labelEn ?? 'Bali',
          ),
        ),
      );
      if (!mounted) return;
      if (result == null) return;
      answers = result;
      _tripAnswers = answers;
    }

    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        settings: const RouteSettings(name: tripQuestionnaireRouteName),
        builder: (_) => TripQuestionnaireScreen(
          auth: widget.auth,
          apiClient: _client,
          initialAnswers: answers,
          allowDemoStaffConfirmation: widget.allowDemoStaffConfirmation,
          onExitToExplore: widget.onExitToExplore,
          onOpenTrips: widget.onOpenTrips,
          onViewBookingInTrips: widget.onViewBookingInTrips,
          onDraftsChanged: _onJourneyPaid,
          onAnswersChanged: (next) {
            _tripAnswers = next;
          },
        ),
      ),
    );
    if (!mounted) return;
    final session = widget.auth.session;
    if (session != null && session.userId == _boundUserId) {
      await _loadDrafts();
    } else {
      setState(() {});
    }
  }

  Future<void> _loadDrafts() async {
    final session = widget.auth.session;
    if (session == null) {
      if (!mounted) return;
      setState(() => _state = _BuildLoadState.signedOut);
      return;
    }
    final generation = widget.auth.authGeneration;

    setState(() {
      _state = _BuildLoadState.loading;
      _error = null;
    });

    try {
      await _client.bootstrapCustomerProfile(accessToken: session.accessToken);
      final response =
          await _client.listTripDrafts(accessToken: session.accessToken);
      final bookings = await _client.listDemoTripBookings(
        accessToken: session.accessToken,
      );
      if (!mounted || !_isAuthCurrent(generation)) return;
      final visible = unpaidTripDrafts(
        drafts: response.items,
        bookings: bookings,
      );
      setState(() {
        _drafts = visible;
        _state =
            visible.isEmpty ? _BuildLoadState.empty : _BuildLoadState.success;
      });
    } catch (e) {
      if (!mounted || !_isAuthCurrent(generation)) return;
      setState(() {
        _error = e;
        _state = _BuildLoadState.failure;
      });
    }
  }

  Future<void> _createDraft() async {
    if (!canStartMutation(_creating)) return;
    final session = widget.auth.session;
    if (session == null) return;
    final generation = widget.auth.authGeneration;

    setState(() => _creating = true);
    try {
      await _client.bootstrapCustomerProfile(accessToken: session.accessToken);
      final draft = await _client.createTripDraft(
        accessToken: session.accessToken,
      );
      if (!mounted || !_isAuthCurrent(generation)) return;
      setState(() => _creating = false);
      await _openDraft(draft, session.userId);
      if (mounted && _isAuthCurrent(generation)) {
        await _loadDrafts();
      }
    } catch (e) {
      if (!mounted || !_isAuthCurrent(generation)) return;
      setState(() {
        _creating = false;
        _error = e;
        _state = _BuildLoadState.failure;
      });
    }
  }

  /// Reloads Your journeys after a paid booking.
  void _onJourneyPaid() {
    widget.onDraftsChanged?.call();
    final session = widget.auth.session;
    if (!mounted || session == null || session.userId != _boundUserId) return;
    _loadDrafts();
  }

  Future<void> _openDraft(TripDraft draft, String ownerUserId) async {
    final snapshot = tryParseUbudTripPreviewDraft(draft.constraints);
    if (snapshot != null) {
      _tripAnswers = snapshot.answers;
    }
    await openTripDraft(
      context: context,
      draft: draft,
      auth: widget.auth,
      apiClient: _client,
      ownerUserId: ownerUserId,
      allowDemoStaffConfirmation: widget.allowDemoStaffConfirmation,
      onExitToExplore: widget.onExitToExplore,
      onOpenTrips: widget.onOpenTrips,
      onViewBookingInTrips: widget.onViewBookingInTrips,
      onDraftsChanged: _onJourneyPaid,
      onAnswersChanged: (next) {
        _tripAnswers = next;
      },
    );
    if (!mounted) return;
    final session = widget.auth.session;
    if (session != null && session.userId == _boundUserId) {
      await _loadDrafts();
    }
  }

  @override
  Widget build(BuildContext context) {
    switch (_state) {
      case _BuildLoadState.signedOut:
        return _signedOutPrompt(context);
      case _BuildLoadState.loading:
        return HelmLoadingExperience.globePage(
          key: const Key('build-loading'),
          title: 'Loading your journeys',
        );
      case _BuildLoadState.empty:
        return _landingScroll(
          context,
          children: [
            _createJourneyCta(context),
            _journeysSection(context),
            const SizedBox(height: HelmSpacing.lg),
            Text(
              'No saved journeys yet',
              key: const Key('build-empty'),
              textAlign: TextAlign.start,
              style: Theme.of(context).textTheme.bodyMedium,
            ),
          ],
        );
      case _BuildLoadState.failure:
        return _landingScroll(
          context,
          children: [
            _createJourneyCta(context),
            _journeysSection(context),
            const SizedBox(height: HelmSpacing.md),
            Text(
              'Could not load drafts',
              key: const Key('build-failure'),
              style: Theme.of(context).textTheme.titleMedium,
              textAlign: TextAlign.start,
            ),
            const SizedBox(height: HelmSpacing.sm),
            Text(
              _error?.toString() ?? 'Unknown error',
              textAlign: TextAlign.start,
              style: Theme.of(context).textTheme.bodyMedium,
            ),
            const SizedBox(height: HelmSpacing.md),
            Align(
              alignment: Alignment.centerLeft,
              child: FilledButton(
                key: const Key('build-retry'),
                onPressed: _loadDrafts,
                child: const Text('Retry'),
              ),
            ),
          ],
        );
      case _BuildLoadState.success:
        final session = widget.auth.session;
        return _landingScroll(
          context,
          // Success-only key — empty/failure must not claim a draft list.
          listKey: const Key('build-draft-list'),
          children: [
            _createJourneyCta(context),
            _journeysSection(context),
            const SizedBox(height: HelmSpacing.sm),
            for (final draft in _drafts) ...[
              if (draft.id != _drafts.first.id)
                Divider(
                  height: 1,
                  thickness: 1,
                  color: Theme.of(context).colorScheme.outlineVariant,
                ),
              _DraftJourneyRow(
                key: ValueKey('build-draft-row-${draft.id}'),
                draft: draft,
                onTap: session == null
                    ? null
                    : () => _openDraft(draft, session.userId),
                onDeleteRequested: session == null
                    ? null
                    : () => _requestDeleteDraft(draft),
                onRemoved: () => _removeDraftFromList(draft.id),
              ),
            ],
          ],
        );
    }
  }

  /// Shows the HELM delete confirmation, then calls the delete API.
  ///
  /// Returns `true` only after a successful delete so the row can animate out.
  /// Cancel and API failure leave the list unchanged and return `false`.
  Future<bool> _requestDeleteDraft(TripDraft draft) async {
    final session = widget.auth.session;
    if (session == null) return false;
    final scheme = Theme.of(context).colorScheme;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        key: const Key('build-delete-confirm'),
        title: const Text('Delete this draft?'),
        content: const Text(
          'Are you sure you want to delete this draft? '
          'This action cannot be undone.',
        ),
        actions: [
          TextButton(
            key: const Key('build-delete-cancel'),
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            key: const Key('build-delete-confirm-button'),
            style: FilledButton.styleFrom(
              backgroundColor: scheme.error,
              foregroundColor: scheme.onError,
            ),
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('Delete draft'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return false;
    return _deleteDraft(draft, session.accessToken);
  }

  /// Deletes via API without mutating the list. On success the row animates
  /// out, then [ _removeDraftFromList ] updates state.
  Future<bool> _deleteDraft(TripDraft draft, String accessToken) async {
    final generation = widget.auth.authGeneration;
    try {
      await _client.deleteTripDraft(
        accessToken: accessToken,
        id: draft.id,
      );
      if (!mounted || !_isAuthCurrent(generation)) return false;
      widget.onDraftsChanged?.call();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          key: Key('build-delete-success-${draft.id}'),
          content: const Text('Journey deleted'),
        ),
      );
      return true;
    } catch (e) {
      if (!mounted || !_isAuthCurrent(generation)) return false;
      final conflict =
          e.toString().contains('conflict') || e.toString().contains('409');
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          key: Key('build-delete-error-${draft.id}'),
          content: Text(
            conflict
                ? 'This journey has a paid booking. Open Trips to view it — '
                    'it cannot be deleted from Build.'
                : 'Could not delete this journey. Tap Delete to retry.',
          ),
          action: conflict
              ? null
              : SnackBarAction(
                  key: Key('build-delete-retry-${draft.id}'),
                  label: 'Retry',
                  onPressed: () async {
                    final ok = await _deleteDraft(draft, accessToken);
                    if (ok) _removeDraftFromList(draft.id);
                  },
                ),
        ),
      );
      return false;
    }
  }

  void _removeDraftFromList(String draftId) {
    if (!mounted) return;
    setState(() {
      _drafts =
          _drafts.where((d) => d.id != draftId).toList(growable: false);
      _state =
          _drafts.isEmpty ? _BuildLoadState.empty : _BuildLoadState.success;
      _error = null;
    });
  }

  Widget _landingScroll(
    BuildContext context, {
    required List<Widget> children,
    Key? listKey,
  }) {
    // SingleChildScrollView builds every draft row so reopen/list tests and
    // finders work even when rows sit below the first viewport.
    return SingleChildScrollView(
      key: listKey,
      padding: const EdgeInsets.fromLTRB(
        HelmSpacing.screen,
        HelmSpacing.lg,
        HelmSpacing.screen,
        HelmSpacing.xl,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const BuildLandingHero(),
          const SizedBox(height: HelmSpacing.lg),
          ...children,
        ],
      ),
    );
  }

  Widget _createJourneyCta(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: HelmSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          FilledButton(
            key: const Key('build-my-trip'),
            onPressed: _openTripBuilder,
            child: const Row(
              children: [
                Expanded(
                  child: Text(
                    'Create my journey',
                    textAlign: TextAlign.start,
                  ),
                ),
                Icon(Icons.arrow_forward, size: 18),
              ],
            ),
          ),
          const SizedBox(height: HelmSpacing.sm),
          Text(
            'Local planning estimates — demo pricing in EGP, no paid AI.',
            key: const Key('build-demo-disclosure'),
            textAlign: TextAlign.start,
            style: TextStyle(
              color: scheme.onSurfaceVariant,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.meta,
              fontWeight: FontWeight.w400,
              height: 1.35,
            ),
          ),
        ],
      ),
    );
  }

  Widget _journeysSection(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Divider(
          key: const Key('build-journeys-divider'),
          height: 1,
          thickness: 1,
          color: scheme.outlineVariant,
        ),
        const SizedBox(height: HelmSpacing.md),
        Row(
          children: [
            Expanded(
              child: Text(
                'Your journeys',
                key: const Key('build-journeys-heading'),
                style: TextStyle(
                  color: scheme.onSurface,
                  fontFamily: HelmFonts.fraunces,
                  fontSize: HelmTypeSize.section,
                  fontWeight: FontWeight.w600,
                  height: 1.25,
                ),
              ),
            ),
            TextButton.icon(
              key: const Key('build-create'),
              onPressed: _creating ? null : _createDraft,
              icon: const Icon(Icons.add, size: 18),
              label: Text(_creating ? 'Creating…' : 'New draft'),
            ),
          ],
        ),
      ],
    );
  }

  Widget _signedOutPrompt(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return _landingScroll(
      context,
      listKey: const Key('build-signed-out'),
      children: [
        Padding(
          padding: const EdgeInsets.only(bottom: HelmSpacing.lg),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              FilledButton(
                key: const Key('build-my-trip'),
                onPressed: widget.onRequestSignIn,
                child: const Row(
                  children: [
                    Expanded(
                      child: Text(
                        'Create my journey',
                        textAlign: TextAlign.start,
                      ),
                    ),
                    Icon(Icons.arrow_forward, size: 18),
                  ],
                ),
              ),
              const SizedBox(height: HelmSpacing.sm),
              Text(
                'Sign in on Profile to save this journey to your account.',
                key: const Key('build-guest-handoff-hint'),
                textAlign: TextAlign.start,
                style: TextStyle(
                  color: scheme.onSurfaceVariant,
                  fontFamily: HelmFonts.outfit,
                  fontSize: HelmTypeSize.meta,
                  fontWeight: FontWeight.w400,
                  height: 1.35,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _DraftJourneyRow extends StatefulWidget {
  const _DraftJourneyRow({
    super.key,
    required this.draft,
    required this.onTap,
    this.onDeleteRequested,
    this.onRemoved,
  });

  final TripDraft draft;
  final VoidCallback? onTap;

  /// Shows confirmation and runs the delete API. Returns `true` on success.
  final Future<bool> Function()? onDeleteRequested;

  /// Called after the exit animation so the parent can drop the draft.
  final VoidCallback? onRemoved;

  @override
  State<_DraftJourneyRow> createState() => _DraftJourneyRowState();
}

class _DraftJourneyRowState extends State<_DraftJourneyRow>
    with TickerProviderStateMixin {
  static const double _actionWidth = 88;
  static const double _openThreshold = 40;
  static const double _fullSwipeFraction = 0.45;
  static const Duration _settleDuration = Duration(milliseconds: 200);
  static const Duration _exitDuration = Duration(milliseconds: 240);

  late final AnimationController _slideController;
  late final AnimationController _exitController;
  double _dragOffset = 0;
  bool _dragging = false;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _slideController = AnimationController.unbounded(vsync: this)
      ..addListener(() {
        if (!_dragging) {
          setState(() => _dragOffset = _slideController.value);
        }
      });
    _exitController = AnimationController(
      vsync: this,
      duration: _exitDuration,
    );
  }

  @override
  void dispose() {
    _slideController.dispose();
    _exitController.dispose();
    super.dispose();
  }

  bool get _canDelete => widget.onDeleteRequested != null && !_busy;

  double _endToStartSign(BuildContext context) {
    // Positive dragOffset moves the row toward the start (reveals end action).
    return Directionality.of(context) == TextDirection.rtl ? 1.0 : -1.0;
  }

  Future<void> _animateOffsetTo(double target) async {
    final reduceMotion = MediaQuery.disableAnimationsOf(context);
    if (reduceMotion) {
      _slideController.value = target;
      setState(() => _dragOffset = target);
      return;
    }
    await _slideController.animateTo(
      target,
      duration: _settleDuration,
      curve: Curves.easeOutCubic,
    );
  }

  Future<void> _closeReveal() => _animateOffsetTo(0);

  Future<void> _openReveal() =>
      _animateOffsetTo(_endToStartSign(context) * _actionWidth);

  void _onDragStart(DragStartDetails _) {
    if (!_canDelete) return;
    _dragging = true;
    _slideController.stop();
  }

  void _onDragUpdate(DragUpdateDetails details, double rowWidth) {
    if (!_canDelete || !_dragging) return;
    final sign = _endToStartSign(context);
    // Allow a full-row drag so a complete swipe can confirm delete.
    final next = _dragOffset + details.delta.dx;
    final maxOpen = sign * rowWidth;
    if (sign < 0) {
      _dragOffset = next.clamp(maxOpen, 0);
    } else {
      _dragOffset = next.clamp(0, maxOpen);
    }
    _slideController.value = _dragOffset;
    setState(() {});
  }

  Future<void> _onDragEnd(DragEndDetails details, double rowWidth) async {
    if (!_canDelete || !_dragging) return;
    _dragging = false;
    final sign = _endToStartSign(context);
    final opened = _dragOffset * sign; // positive when revealed
    final velocity = details.primaryVelocity ?? 0;
    final flingOpen = velocity * sign > 600;
    final flingClose = velocity * sign < -600;
    final fullSwipe = opened >= rowWidth * _fullSwipeFraction ||
        (flingOpen && opened > _actionWidth);

    if (flingClose || (!flingOpen && !fullSwipe && opened < _openThreshold)) {
      await _closeReveal();
      return;
    }

    if (fullSwipe) {
      await _openReveal();
      await _runDeleteFlow();
      return;
    }

    await _openReveal();
  }

  Future<void> _runDeleteFlow() async {
    if (!_canDelete) return;
    setState(() => _busy = true);
    final ok = await widget.onDeleteRequested!.call();
    if (!mounted) return;
    if (!ok) {
      await _closeReveal();
      if (mounted) setState(() => _busy = false);
      return;
    }
    await _animateExit();
    if (!mounted) return;
    widget.onRemoved?.call();
  }

  Future<void> _animateExit() async {
    final reduceMotion = MediaQuery.disableAnimationsOf(context);
    if (reduceMotion) {
      _exitController.value = 1;
      return;
    }
    await _exitController.forward();
  }

  void _onRowTap() {
    if (_busy) return;
    if (_dragOffset.abs() > 1) {
      _closeReveal();
      return;
    }
    widget.onTap?.call();
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final title = draftCardTitle(widget.draft);
    final updated = formatDraftUpdatedLabel(widget.draft.updatedAt);
    final travel = formatDraftTravelMeta(widget.draft);
    final meta = [
      if (travel != null) travel,
      if (updated != null) updated,
    ].join(' · ');
    final background = Theme.of(context).scaffoldBackgroundColor;
    final deleteAction = CustomSemanticsAction(label: 'Delete draft');

    final content = Material(
      key: Key('build-draft-${widget.draft.id}'),
      color: background,
      child: InkWell(
        onTap: _onRowTap,
        borderRadius: BorderRadius.circular(HelmRadius.sm),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: HelmSpacing.lg,
            vertical: HelmSpacing.md,
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              Icon(
                Icons.edit_note_outlined,
                size: 22,
                color: scheme.primary,
              ),
              const SizedBox(width: HelmSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: TextStyle(
                        color: scheme.onSurface,
                        fontFamily: HelmFonts.fraunces,
                        fontSize: HelmTypeSize.body,
                        fontWeight: FontWeight.w600,
                        height: 1.25,
                      ),
                    ),
                    if (meta.isNotEmpty) ...[
                      const SizedBox(height: HelmSpacing.xs),
                      Text(
                        meta,
                        style: TextStyle(
                          color: scheme.onSurfaceVariant,
                          fontFamily: HelmFonts.outfit,
                          fontSize: HelmTypeSize.meta,
                          height: 1.35,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              Icon(
                Icons.chevron_right,
                size: 20,
                color: scheme.onSurfaceVariant,
              ),
            ],
          ),
        ),
      ),
    );

    Widget row = content;
    if (widget.onDeleteRequested != null) {
      row = LayoutBuilder(
        builder: (context, constraints) {
          final width = constraints.maxWidth;
          return Semantics(
            customSemanticsActions: {
              deleteAction: () {
                if (_canDelete) _runDeleteFlow();
              },
            },
            child: Stack(
              key: Key('build-draft-swipe-${widget.draft.id}'),
              children: [
                Positioned.fill(
                  child: ColoredBox(
                    color: scheme.error,
                    child: Align(
                      alignment: AlignmentDirectional.centerEnd,
                      child: SizedBox(
                        width: _actionWidth,
                        child: Material(
                          color: Colors.transparent,
                          child: InkWell(
                            key: Key(
                              'build-draft-delete-${widget.draft.id}',
                            ),
                            onTap: _busy ? null : _runDeleteFlow,
                            child: Center(
                              child: Text(
                                'Delete',
                                style: TextStyle(
                                  color: scheme.onError,
                                  fontFamily: HelmFonts.outfit,
                                  fontSize: HelmTypeSize.action,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
                GestureDetector(
                  // deferToChild so the revealed Delete action receives taps.
                  onHorizontalDragStart: _onDragStart,
                  onHorizontalDragUpdate: (details) =>
                      _onDragUpdate(details, width),
                  onHorizontalDragEnd: (details) =>
                      _onDragEnd(details, width),
                  child: Transform.translate(
                    offset: Offset(_dragOffset, 0),
                    child: content,
                  ),
                ),
              ],
            ),
          );
        },
      );
    }

    return SizeTransition(
      sizeFactor: Tween<double>(begin: 1, end: 0).animate(
        CurvedAnimation(
          parent: _exitController,
          curve: Curves.easeInCubic,
        ),
      ),
      // ignore: deprecated_member_use -- Flutter 3.27 CI still uses axisAlignment.
      axisAlignment: -1,
      child: FadeTransition(
        opacity: Tween<double>(begin: 1, end: 0).animate(
          CurvedAnimation(
            parent: _exitController,
            curve: Curves.easeIn,
          ),
        ),
        child: ClipRect(child: row),
      ),
    );
  }
}
