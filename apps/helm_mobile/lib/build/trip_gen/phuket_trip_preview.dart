import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../auth/traveler_session.dart';
import '../../theme/helm_tokens.dart';
import 'phuket_checkout_screen.dart';
import 'planner_rollout.dart';
import 'planner_strings.dart';
import 'phuket_planner_request.dart';
import 'trip_answers.dart';
import 'trip_egp_input.dart';
import 'trip_flow_routes.dart';
import 'trip_preview_draft.dart';
import 'trip_preview_editorial.dart';
import 'trip_preview_presentation.dart';
import 'trip_preview_shell.dart';
import 'trip_questionnaire_screen.dart';

/// Server-backed Phuket planner preview (Prompt 6).
class PhuketTripPreview extends StatefulWidget {
  const PhuketTripPreview({
    super.key,
    required this.answers,
    required this.apiClient,
    required this.auth,
    this.draftId,
    this.surpriseHandoff = false,
    this.initialView,
    this.onDraftIdChanged,
    this.onExitToExplore,
    this.onOpenTrips,
    this.onDraftsChanged,
  });

  final TripAnswers answers;
  final HelmApiClient apiClient;
  final TravelerAuth auth;
  final String? draftId;
  final bool surpriseHandoff;

  /// When set (reopen path), skips generation and hydrates from draft fetch.
  final PlannerManagedDraftView? initialView;
  final ValueChanged<String?>? onDraftIdChanged;
  final VoidCallback? onExitToExplore;
  final VoidCallback? onOpenTrips;
  final VoidCallback? onDraftsChanged;

  @override
  State<PhuketTripPreview> createState() => _PhuketTripPreviewState();
}

class _PhuketTripPreviewState extends State<PhuketTripPreview> {
  late TripAnswers _answers = widget.answers;
  PlannerGenerateResponse? _plan;
  PlannerGenerateResponse? _liveQuotePlan;
  int? _liveQuoteTotalMinor;
  bool _liveQuoteLoading = false;
  bool _liveQuoteCompleted = false;
  String? _previewToken;
  String? _mode;
  String? _statusBanner;
  bool _refreshNeeded = false;
  late String? _draftId = widget.draftId;
  int _planVersion = 1;
  int _requestGeneration = 0;
  int _boundGeneration = 0;
  String? _saveClientRequestKey;
  bool _saving = false;
  bool _openingCheckout = false;
  bool _hasUnsavedPreview = true;
  bool _mutating = false;
  bool _versionSubmitConflict = false;
  String? _pendingRefreshToken;
  int? _pendingRefreshBaseVersion;
  int _activeSection = 0;
  final Set<int> _expandedDays = <int>{1};
  String? _loadError;

  @override
  void initState() {
    super.initState();
    _boundGeneration = widget.auth.authGeneration;
    widget.auth.sessionListenable.addListener(_onAuthChanged);
    final view = widget.initialView;
    if (view != null) {
      _hydrateFromDraft(view);
    } else if (_draftId != null) {
      _loadDraft(_draftId!);
    } else {
      _generatePlan();
    }
  }

  @override
  void dispose() {
    widget.auth.sessionListenable.removeListener(_onAuthChanged);
    super.dispose();
  }

  void _onAuthChanged() {
    if (widget.auth.authGeneration != _boundGeneration && mounted) {
      final route = ModalRoute.of(context);
      if (route != null && route.isActive) {
        Navigator.of(context).removeRoute(route);
      }
    }
  }

  void _hydrateFromDraft(
    PlannerManagedDraftView view, {
    bool preserveSubmitConflict = false,
  }) {
    _applyManagedView(view, preserveSubmitConflict: preserveSubmitConflict);
  }

  void _applyManagedView(
    PlannerManagedDraftView view, {
    bool preserveSubmitConflict = false,
  }) {
    _draftId = view.draftId;
    _planVersion = view.planVersion;
    _refreshNeeded = view.refreshNeeded;
    _hasUnsavedPreview = false;
    if (!preserveSubmitConflict) {
      _versionSubmitConflict = false;
    }
    _plan = _planFromDraftContent(view.content);
    _mode = view.content['mode'] as String? ?? _mode;
    final answersRaw = view.content['answers'];
    if (answersRaw is Map) {
      final destination = answersRaw['destination']?.toString();
      if (destination == 'phuket') {
        _answers = _answers.copyWith(
          originatingAreaSlug: 'phuket',
          destination: TripDestinationChoice.thailand,
        );
      }
    }
  }

  bool get _savedDraftEditable =>
      _draftId != null &&
      !_hasUnsavedPreview &&
      PlannerRollout.isPhuketPersonalizationEnabled &&
      !_mutating &&
      !_saving;

  bool get _canProceedToPayment =>
      PlannerRollout.isPhuketBookingCheckoutEnabled &&
      (_draftId != null || (_previewToken != null && _previewToken!.length >= 32)) &&
      !_refreshNeeded &&
      !_versionSubmitConflict &&
      _pendingRefreshToken == null &&
      !_openingCheckout &&
      !_mutating &&
      !_saving &&
      _plan != null &&
      _plan!.outcome != 'no_match';

  bool get _canSaveForLater =>
      widget.auth.session != null &&
      ((_draftId == null && _previewToken != null) ||
          (_draftId != null && _hasUnsavedPreview)) &&
      !_saving &&
      !_mutating;

  PlannerGenerateResponse? _planFromDraftContent(Map<String, dynamic> content) {
    final estimateSummary =
        Map<String, dynamic>.from(content['estimateSummary'] as Map? ?? {});
    final schedule = (content['schedule'] as List<dynamic>?)
        ?.map((e) => Map<String, dynamic>.from(e as Map))
        .toList();
    return PlannerGenerateResponse(
      outcome: estimateSummary['isComplete'] == true
          ? 'validated_complete'
          : 'validated_incomplete_estimate',
      destinationScope: 'phuket',
      datesEvaluated: const [],
      hardBudgetFit: estimateSummary['hardBudgetFit'] as bool?,
      supplierConfirmationRequired:
          estimateSummary['supplierConfirmationRequired'] as bool? ?? false,
      limitations: (content['limitations'] as List<dynamic>? ?? const [])
          .map((e) => Map<String, dynamic>.from(e as Map))
          .toList(),
      blockingConstraints: const [],
      versions: Map<String, dynamic>.from(
        content['plannerVersions'] as Map? ?? const {},
      ),
      aiProviderCalls: 0,
      selectedCheckIn: content['selectedCheckIn'] as String?,
      selectedCheckOut: content['selectedCheckOut'] as String?,
      nights: content['nights'] as int?,
      schedule: schedule,
      selected: content['selected'] == null
          ? null
          : Map<String, dynamic>.from(content['selected'] as Map),
      estimate: _estimateFromSummary(estimateSummary),
      syntheticPricing: estimateSummary['syntheticPricing'] as bool?,
      liveBudgetVerified: estimateSummary['liveBudgetVerified'] as bool?,
      allInQuoteVersion: estimateSummary['allInQuoteVersion'] as String?,
    );
  }

  Map<String, dynamic> _estimateFromSummary(Map<String, dynamic> summary) {
    return {
      'totals': {
        'currency': summary['currency'] ?? 'EGP',
        'groupTotalMinor': summary['groupTotalMinor'],
        'groupSubtotalMinor': summary['groupSubtotalMinor'],
      },
      'completeness': {
        'isComplete': summary['isComplete'] ?? false,
        'hardBudgetEligible': summary['hardBudgetEligible'] ?? false,
        'missing': [
          for (final code in (summary['missingCodes'] as List<dynamic>? ?? []))
            {'code': code, 'message': code},
        ],
      },
    };
  }

  Future<void> _loadDraft(
    String id, {
    bool preserveSubmitConflict = false,
  }) async {
    final generation = ++_requestGeneration;
    final session = widget.auth.session;
    if (session == null) return;
    setState(() => _loadError = null);
    try {
      final view = await widget.apiClient.getPlannerDraft(
        accessToken: session.accessToken,
        id: id,
      );
      if (!mounted || generation != _requestGeneration) return;
      setState(() {
        _hydrateFromDraft(
          view,
          preserveSubmitConflict: preserveSubmitConflict,
        );
      });
    } catch (_) {
      if (!mounted || generation != _requestGeneration) return;
      setState(() {
        _loadError = PlannerStrings.bilingual(
          PlannerStrings.loadErrorEn,
          PlannerStrings.loadErrorAr,
        );
      });
    }
  }

  Future<void> _generatePlan() async {
    final generation = ++_requestGeneration;
    final session = widget.auth.session;
    if (session == null) {
      setState(() => _loadError = 'Sign in to plan Phuket.');
      return;
    }
    setState(() {
      _loadError = null;
      _plan = null;
    });
    try {
      await widget.apiClient.bootstrapCustomerProfile(
        accessToken: session.accessToken,
      );
      if (!mounted || generation != _requestGeneration) return;
      final body = buildPhuketPlannerRequestBody(
        _answers,
        surpriseHandoff: widget.surpriseHandoff,
      );
      final PlannerPersonalizeResponse response;
      if (PlannerRollout.isPhuketPersonalizationEnabled) {
        response = await widget.apiClient.personalizePlannerItinerary(
          accessToken: session.accessToken,
          body: body,
        );
      } else {
        final plan = await widget.apiClient.generatePlannerItinerary(
          accessToken: session.accessToken,
          body: body,
        );
        response = PlannerPersonalizeResponse(plan: plan);
      }
      if (!mounted || generation != _requestGeneration) return;
      var banner = _modeBanner(response.mode);
      if (response.mode == 'deterministic_fallback') {
        banner = PlannerStrings.bilingual(
          PlannerStrings.aiFallbackEn,
          PlannerStrings.aiFallbackAr,
        );
      }
      setState(() {
        _plan = response.plan;
        _previewToken = response.previewToken;
        _mode = response.mode;
        _statusBanner = banner;
        _hasUnsavedPreview = true;
      });
      await _checkHotelQuote(response.plan);
    } catch (e) {
      if (!mounted || generation != _requestGeneration) return;
      final message = e.toString().toLowerCase();
      String error;
      if (message.contains('quota')) {
        error = PlannerStrings.bilingual(
          PlannerStrings.quotaExceededEn,
          PlannerStrings.quotaExceededAr,
        );
      } else if (message.contains('expired')) {
        error = PlannerStrings.bilingual(
          PlannerStrings.expiredPreviewEn,
          PlannerStrings.expiredPreviewAr,
        );
      } else {
        error = PlannerStrings.bilingual(
          PlannerStrings.loadErrorEn,
          PlannerStrings.loadErrorAr,
        );
      }
      setState(() => _loadError = error);
    }
  }

  String? _modeBanner(String? mode) {
    if (mode == null || mode == 'personalized') return null;
    if (mode == 'deterministic_fallback') {
      return PlannerStrings.bilingual(
        PlannerStrings.aiFallbackEn,
        PlannerStrings.aiFallbackAr,
      );
    }
    return null;
  }

  Future<void> _proceedToPayment() async {
    final session = widget.auth.session;
    if (session == null || !_canProceedToPayment) return;
    setState(() => _openingCheckout = true);
    try {
      final offer = await widget.apiClient.preparePhuketCheckoutOffer(
        accessToken: session.accessToken,
        clientRequestKey:
            'checkout-${DateTime.now().toUtc().millisecondsSinceEpoch}',
        draftId: _draftId,
        previewToken: _draftId == null ? _previewToken : null,
        expectedPlanVersion: _draftId != null ? _planVersion : null,
        title: tripPreviewDraftTitle(_answers),
      );
      if (!mounted) return;
      if (_draftId == null && offer['draftId'] is String) {
        setState(() {
          _draftId = offer['draftId'] as String;
          _hasUnsavedPreview = false;
          _previewToken = null;
          if (offer['planVersion'] is int) {
            _planVersion = offer['planVersion'] as int;
          }
        });
        widget.onDraftIdChanged?.call(_draftId);
        widget.onDraftsChanged?.call();
      }
      await Navigator.of(context).push<void>(
        MaterialPageRoute(
          builder: (_) => PhuketCheckoutScreen(
            apiClient: widget.apiClient,
            auth: widget.auth,
            offer: offer,
            onViewBookingInTrips: (_) {
              Navigator.of(context).popUntil((route) => route.isFirst);
              widget.onOpenTrips?.call();
            },
          ),
        ),
      );
    } catch (_) {
      if (!mounted) return;
      _showSnack(
        PlannerStrings.bilingual(
          'Could not open checkout. Accept any price refresh and try again.',
          'تعذّر فتح الدفع. اقبل أي تحديث للسعر وحاول مرة أخرى.',
        ),
        error: true,
      );
    } finally {
      if (mounted) setState(() => _openingCheckout = false);
    }
  }

  Future<void> _save() async {
    if (_saving) return;
    final session = widget.auth.session;
    final token = _previewToken;
    if (session == null) return;
    if (_draftId != null && !_hasUnsavedPreview) {
      await _unsave();
      return;
    }
    if (token == null || token.length < 32) {
      _showSnack(
        PlannerStrings.bilingual(
          PlannerStrings.expiredPreviewEn,
          PlannerStrings.expiredPreviewAr,
        ),
        key: const Key('trip-preview-save-error'),
        error: true,
      );
      return;
    }
    final generation = widget.auth.authGeneration;
    setState(() => _saving = true);
    _saveClientRequestKey ??= newPhuketPlannerClientRequestKey();
    try {
      final view = await widget.apiClient.savePlannerPreview(
        accessToken: session.accessToken,
        previewToken: token,
        clientRequestKey: _saveClientRequestKey,
        title: tripPreviewDraftTitle(_answers),
      );
      if (!mounted || widget.auth.authGeneration != generation) return;
      setState(() {
        _draftId = view.draftId;
        _planVersion = view.planVersion;
        _refreshNeeded = view.refreshNeeded;
        _hasUnsavedPreview = false;
        _previewToken = null;
        _saveClientRequestKey = null;
      });
      widget.onDraftIdChanged?.call(view.draftId);
      widget.onDraftsChanged?.call();
      _showSnack(
        PlannerStrings.bilingual(
          'Saved for later. Reopen anytime from Build → Your journeys.',
          'تم الحفظ للاحقاً. أعد الفتح في أي وقت من الإنشاء ← رحلاتك.',
        ),
        key: const Key('trip-preview-save-success'),
      );
    } catch (e) {
      if (!mounted || widget.auth.authGeneration != generation) return;
      final message = e.toString().toLowerCase();
      final stale = message.contains('expired');
      final needsRefresh = message.contains('refresh and accept');
      if (needsRefresh) {
        setState(() => _refreshNeeded = true);
      }
      _showSnack(
        stale
            ? PlannerStrings.bilingual(
                PlannerStrings.expiredPreviewEn,
                PlannerStrings.expiredPreviewAr,
              )
            : needsRefresh
                ? PlannerStrings.bilingual(
                    PlannerStrings.refreshNeededEn,
                    PlannerStrings.refreshNeededAr,
                  )
                : 'Could not save this trip. Try again.',
        key: const Key('trip-preview-save-error'),
        error: true,
      );
    } finally {
      if (mounted && widget.auth.authGeneration == generation) {
        setState(() => _saving = false);
      }
    }
  }

  Future<void> _unsave() async {
    final session = widget.auth.session;
    final draftId = _draftId;
    if (session == null || draftId == null || _saving) return;
    final generation = widget.auth.authGeneration;
    setState(() => _saving = true);
    try {
      await widget.apiClient.deleteTripDraft(
        accessToken: session.accessToken,
        id: draftId,
      );
      if (!mounted || widget.auth.authGeneration != generation) return;
      setState(() {
        _draftId = null;
        _hasUnsavedPreview = true;
      });
      widget.onDraftIdChanged?.call(null);
      _showSnack(
        'Removed from Your journeys.',
        key: const Key('trip-preview-unsave-success'),
      );
    } catch (_) {
      if (mounted && widget.auth.authGeneration == generation) {
        _showSnack(
          'Could not remove this trip. Try again.',
          key: const Key('trip-preview-unsave-error'),
          error: true,
        );
      }
    } finally {
      if (mounted && widget.auth.authGeneration == generation) {
        setState(() => _saving = false);
      }
    }
  }

  Future<void> _refreshAndAccept() async {
    if (_saving || _mutating || _openingCheckout) return;
    final draftId = _draftId;
    final session = widget.auth.session;
    // Same draft only: preview must already be shown; accept commits it.
    if (draftId != null &&
        session != null &&
        (_refreshNeeded || _versionSubmitConflict)) {
      setState(() => _mutating = true);
      try {
        var previewToken = _pendingRefreshToken;
        var baseVersion = _pendingRefreshBaseVersion ?? _planVersion;
        if (previewToken == null) {
          final preview = await widget.apiClient.previewPlannerDraftRefresh(
            accessToken: session.accessToken,
            draftId: draftId,
            expectedPlanVersion: _planVersion,
          );
          if (!mounted) return;
          previewToken = preview.previewToken;
          baseVersion = preview.basePlanVersion;
          setState(() {
            _pendingRefreshToken = previewToken;
            _pendingRefreshBaseVersion = baseVersion;
            _planVersion = baseVersion;
            _plan = _planFromDraftContent(preview.content);
            _versionSubmitConflict = true;
          });
          return;
        }

        final accepted = await widget.apiClient.acceptPlannerDraftRefresh(
          accessToken: session.accessToken,
          draftId: draftId,
          expectedPlanVersion: baseVersion,
          previewToken: previewToken,
        );
        if (!mounted) return;
        if (accepted.conflict) {
          setState(() {
            _pendingRefreshToken = null;
            _pendingRefreshBaseVersion = null;
            _versionSubmitConflict = true;
          });
          _showSnack(
            PlannerStrings.bilingual(
              PlannerStrings.staleEditEn,
              PlannerStrings.staleEditAr,
            ),
            key: const Key('trip-preview-refresh-accept-error'),
            error: true,
          );
          return;
        }
        setState(() {
          _applyManagedView(accepted.view);
          _pendingRefreshToken = null;
          _pendingRefreshBaseVersion = null;
          _versionSubmitConflict = false;
          _refreshNeeded = false;
        });
        widget.onDraftsChanged?.call();
        _showSnack(
          PlannerStrings.bilingual(
            PlannerStrings.refreshAcceptEn,
            PlannerStrings.refreshAcceptAr,
          ),
          key: const Key('trip-preview-refresh-accepted'),
        );
      } catch (_) {
        if (mounted) {
          setState(() {
            _pendingRefreshToken = null;
            _pendingRefreshBaseVersion = null;
            _versionSubmitConflict = true;
          });
          _showSnack(
            PlannerStrings.bilingual(
              PlannerStrings.staleEditEn,
              PlannerStrings.staleEditAr,
            ),
            key: const Key('trip-preview-refresh-accept-error'),
            error: true,
          );
        }
      } finally {
        if (mounted) setState(() => _mutating = false);
      }
      return;
    }
    if (_hasUnsavedPreview) {
      await _generatePlan();
      return;
    }
    if (draftId != null) {
      await _loadDraft(draftId);
    }
  }

  Future<void> _handleMutation(PlannerDraftMutationResult result) async {
    if (result.conflict) {
      if (!mounted) return;
      setState(() => _applyManagedView(result.view));
      _showSnack(
        PlannerStrings.bilingual(
          PlannerStrings.staleEditEn,
          PlannerStrings.staleEditAr,
        ),
        key: const Key('trip-preview-stale-edit'),
        error: true,
      );
      return;
    }
    if (!mounted) return;
    setState(() => _applyManagedView(result.view));
    widget.onDraftsChanged?.call();
  }

  Future<void> _replaceStayFromSelection() async {
    final draftId = _draftId;
    final session = widget.auth.session;
    final selected = _plan?.selected;
    if (draftId == null ||
        session == null ||
        selected == null ||
        !_savedDraftEditable) {
      return;
    }
    final unitId = selected['accommodationUnitId'] as String?;
    if (unitId == null) return;
    setState(() => _mutating = true);
    try {
      final result = await widget.apiClient.replacePlannerDraftStay(
        accessToken: session.accessToken,
        draftId: draftId,
        expectedPlanVersion: _planVersion,
        unitId: unitId,
        offerId: selected['stayOfferId'] as String?,
      );
      if (!mounted) return;
      await _handleMutation(result);
    } catch (_) {
      if (mounted) {
        _showSnack(
          'Could not update your stay. Try again.',
          key: const Key('trip-preview-replace-stay-error'),
          error: true,
        );
      }
    } finally {
      if (mounted) setState(() => _mutating = false);
    }
  }

  Future<void> _replaceExperienceOnStop(Map<String, dynamic> stop) async {
    final draftId = _draftId;
    final session = widget.auth.session;
    if (draftId == null || session == null || !_savedDraftEditable) return;
    final experienceId = stop['experienceId'] as String?;
    final offerId = stop['offerId'] as String?;
    if (experienceId == null || offerId == null) return;
    setState(() => _mutating = true);
    try {
      final result = await widget.apiClient.replacePlannerDraftExperience(
        accessToken: session.accessToken,
        draftId: draftId,
        expectedPlanVersion: _planVersion,
        experienceId: experienceId,
        offerId: offerId,
        replaceExperienceId: experienceId,
      );
      if (!mounted) return;
      await _handleMutation(result);
    } catch (_) {
      if (mounted) {
        _showSnack(
          'Could not update this experience. Try again.',
          key: const Key('trip-preview-replace-experience-error'),
          error: true,
        );
      }
    } finally {
      if (mounted) setState(() => _mutating = false);
    }
  }

  Future<void> _regenerateDay(int dayNumber) async {
    final draftId = _draftId;
    final session = widget.auth.session;
    if (draftId == null || session == null || !_savedDraftEditable) return;
    setState(() => _mutating = true);
    try {
      final result = await widget.apiClient.regeneratePlannerDraftDay(
        accessToken: session.accessToken,
        draftId: draftId,
        expectedPlanVersion: _planVersion,
        dayNumber: dayNumber,
      );
      if (!mounted) return;
      await _handleMutation(result);
    } catch (_) {
      if (mounted) {
        _showSnack(
          'Could not regenerate this day. Try again.',
          key: const Key('trip-preview-regenerate-day-error'),
          error: true,
        );
      }
    } finally {
      if (mounted) setState(() => _mutating = false);
    }
  }

  void _showSnack(String message, {Key? key, bool error = false}) {
    if (!mounted) return;
    final scheme = Theme.of(context).colorScheme;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        key: key,
        behavior: SnackBarBehavior.floating,
        backgroundColor: error ? scheme.errorContainer : null,
        content: Text(
          message,
          style: error ? TextStyle(color: scheme.onErrorContainer) : null,
        ),
      ),
    );
  }

  void _toggleDay(int day) {
    setState(() {
      if (_expandedDays.contains(day)) {
        _expandedDays.remove(day);
      } else {
        _expandedDays.add(day);
      }
    });
  }

  Future<void> _editAnswers() async {
    if (_saving) return;
    final updated = await Navigator.of(context).push<TripAnswers>(
      MaterialPageRoute<TripAnswers>(
        settings: const RouteSettings(name: tripQuestionnaireRouteName),
        builder: (_) => TripQuestionnaireScreen(
          auth: widget.auth,
          apiClient: widget.apiClient,
          initialAnswers: _answers,
          onAnswersChanged: (_) {},
          returnAnswersOnSubmit: true,
          draftId: _draftId,
          onDraftIdChanged: widget.onDraftIdChanged,
        ),
      ),
    );
    if (!mounted || updated == null) return;
    setState(() {
      _answers = updated;
      _hasUnsavedPreview = true;
    });
    await _generatePlan();
  }

  int _egpWholeFromMinor(int minor) => minor ~/ 100;

  String _formatEstimateMinor(int minor) =>
      TripEgpInput.format(_egpWholeFromMinor(minor));

  int? _groupTotalMinor(PlannerGenerateResponse plan) {
    final estimate = plan.estimate;
    if (estimate == null) return null;
    final totals = estimate['totals'];
    if (totals is! Map) return null;
    final value = totals['groupTotalMinor'] ?? totals['groupSubtotalMinor'];
    return value is num ? value.toInt() : null;
  }

  String? _missingSummary(PlannerGenerateResponse plan) {
    final estimate = plan.estimate;
    if (estimate == null) return null;
    final completeness = estimate['completeness'];
    if (completeness is! Map) return null;
    final missing = completeness['missing'] as List<dynamic>? ?? const [];
    if (missing.isEmpty) return null;
    final codes = missing
        .map((entry) {
          if (entry is Map) return entry['code']?.toString();
          return entry.toString();
        })
        .whereType<String>()
        .where((code) => code.isNotEmpty)
        .toList();
    if (codes.isEmpty) return null;
    return 'Missing priced items: ${codes.join(', ')}';
  }

  List<String> _itemizedLines(PlannerGenerateResponse plan) {
    final estimate = plan.estimate;
    if (estimate == null) return const [];
    final lines = estimate['lineItems'];
    if (lines is! List) return const [];
    final out = <String>[];
    for (final raw in lines) {
      if (raw is! Map) continue;
      final label =
          raw['label']?.toString() ?? raw['key']?.toString() ?? 'Item';
      final total = raw['totalMinor'];
      final currency = raw['currency']?.toString() ?? 'EGP';
      if (total is num) {
        out.add('$label · $currency ${_formatEstimateMinor(total.toInt())}');
      } else {
        out.add('$label · price missing');
      }
    }
    return out;
  }

  String? _datesCheckedSummary(PlannerGenerateResponse plan) {
    final dates = plan.datesEvaluated;
    if (dates.isEmpty) return null;
    final label = _answers.dateMode == TripDateMode.exactDates
        ? 'Requested check-in checked'
        : 'Flexible dates checked';
    return '$label: ${dates.length} (${dates.take(5).join(', ')}${dates.length > 5 ? '…' : ''})';
  }

  List<TripPreviewDayView> _dayViews(PlannerGenerateResponse plan) {
    // No-match / missing pricing: never render empty itinerary day shells.
    if (plan.outcome == 'no_match') return const [];
    final schedule = plan.schedule ?? const [];
    if (schedule.isEmpty) return const [];
    final byDay = <int, List<Map<String, dynamic>>>{};
    for (final stop in schedule) {
      final day = stop['dayNumber'] as int? ?? 1;
      byDay.putIfAbsent(day, () => []).add(stop);
    }
    final days = (plan.nights ?? _answers.nights ?? 1).clamp(1, 14);
    return [
      for (var day = 1; day <= days; day++)
        if ((byDay[day] ?? const []).isNotEmpty)
          TripPreviewDayView(
            dayNumber: day,
            title: 'Day $day in Phuket',
            subtitle: 'At your own pace.',
            dateLabel: tripPreviewExactDayDateLabel(context, _answers, day),
            expanded: _expandedDays.contains(day),
            onToggle: () => _toggleDay(day),
            editor: _savedDraftEditable &&
                    byDay[day]!.any((stop) => stop['role'] == 'experience')
                ? TextButton(
                    key: Key('trip-day-regenerate-$day'),
                    onPressed: _mutating ? null : () => _regenerateDay(day),
                    child: const Text('Regenerate day'),
                  )
                : null,
            stops: [
              for (var i = 0; i < byDay[day]!.length; i++)
                _stopView(byDay[day]![i], i, i == (byDay[day]!.length - 1)),
            ],
          ),
    ];
  }

  TripPreviewStopView _stopView(
    Map<String, dynamic> stop,
    int position,
    bool isLast,
  ) {
    final role = stop['role'] as String? ?? '';
    final slug = '${stopSlug(stop)}-$position';
    final actions = <TripPreviewStopActionView>[];
    if (_savedDraftEditable) {
      if (role == 'accommodation') {
        actions.add(
          TripPreviewStopActionView(
            key: Key('trip-stop-replace-stay-$slug'),
            label: 'Replace stay',
            onSelected: _replaceStayFromSelection,
          ),
        );
      } else if (role == 'experience' &&
          stop['experienceId'] != null &&
          stop['offerId'] != null) {
        actions.add(
          TripPreviewStopActionView(
            key: Key('trip-stop-replace-experience-$slug'),
            label: 'Replace experience',
            onSelected: () => _replaceExperienceOnStop(stop),
          ),
        );
      }
    }
    return TripPreviewStopView(
      slug: slug,
      name: stop['label'] as String? ?? 'Stop',
      categoryLabel: role.isEmpty ? 'stop' : role,
      description:
          '${stop['startLocal'] ?? ''} – ${stop['endLocal'] ?? ''}'.trim(),
      roleLabel: role,
      showTime: true,
      isLast: isLast,
      removed: false,
      showMenu: actions.isNotEmpty,
      actions: actions,
    );
  }

  bool _canCheckHotelQuote(PlannerGenerateResponse plan) =>
      PlannerRollout.isPhuketHotelQuotesEnabled &&
      _answers.resolvedAdultCount == 2 &&
      _answers.childAges.isEmpty &&
      plan.selected?['placeId'] is String &&
      plan.selectedCheckIn != null &&
      plan.selectedCheckOut != null;

  Map<String, dynamic>? _observationFromPlan(PlannerGenerateResponse plan) {
    final raw = plan.hotelObservation;
    if (raw == null) return null;
    if (raw['supplierConfirmationRequired'] != true) return null;
    if (raw['currency'] != 'USD') return null;
    return raw;
  }

  Future<void> _checkHotelQuote(PlannerGenerateResponse plan) async {
    if (!_canCheckHotelQuote(plan)) return;
    if (identical(plan, _liveQuotePlan) && _liveQuoteLoading) return;
    final embedded = _observationFromPlan(plan);
    final embeddedAmount = embedded?['amountMinor'];
    if (embeddedAmount is int && embeddedAmount > 0) {
      setState(() {
        _liveQuotePlan = plan;
        _liveQuoteLoading = false;
        _liveQuoteCompleted = true;
        _liveQuoteTotalMinor = embeddedAmount;
      });
      return;
    }
    // Exact-date follow-up only when the plan did not already include an observation.
    if (_answers.dateMode != TripDateMode.exactDates) return;
    final session = widget.auth.session;
    if (session == null) return;
    final authGeneration = widget.auth.authGeneration;
    final requestGeneration = _requestGeneration;
    final placeId = plan.selected!['placeId'] as String;
    final checkIn = plan.selectedCheckIn!;
    final checkOut = plan.selectedCheckOut!;
    setState(() {
      _liveQuotePlan = plan;
      _liveQuoteLoading = true;
      _liveQuoteCompleted = false;
      _liveQuoteTotalMinor = null;
    });
    int? total;
    try {
      final quote = await widget.apiClient.checkSelectedHotelQuote(
        accessToken: session.accessToken,
        placeId: placeId,
        checkIn: checkIn,
        checkOut: checkOut,
      );
      final amount = quote['totalMinor'];
      if (quote['placeId'] == placeId &&
          quote['checkIn'] == checkIn &&
          quote['checkOut'] == checkOut &&
          quote['currency'] == 'USD' &&
          quote['supplierConfirmationRequired'] == true &&
          amount is int &&
          amount > 0) {
        total = amount;
      }
    } catch (_) {
      // The authoritative trip estimate remains available if the supplier quote fails.
    }
    if (!mounted ||
        authGeneration != widget.auth.authGeneration ||
        requestGeneration != _requestGeneration ||
        !identical(_plan, plan)) {
      return;
    }
    setState(() {
      _liveQuoteLoading = false;
      _liveQuoteCompleted = true;
      _liveQuoteTotalMinor = total;
    });
  }

  Widget _hotelQuotePanel(PlannerGenerateResponse plan) {
    final stay = (plan.schedule ?? const [])
        .where(
          (stop) =>
              stop['role'] == 'accommodation' &&
              stop['placeId'] == plan.selected?['placeId'],
        )
        .firstOrNull;
    final observation = _observationFromPlan(plan);
    final hotelName = observation?['hotelName'] as String? ??
        (stay?['label'] as String?)?.split(' · ').last;
    final isCurrent = identical(plan, _liveQuotePlan);
    final pending = isCurrent && _liveQuoteLoading;
    final total = isCurrent
        ? _liveQuoteTotalMinor
        : (observation?['amountMinor'] is int
            ? observation!['amountMinor'] as int
            : null);
    final checkIn = observation?['checkIn'] as String? ?? plan.selectedCheckIn;
    final checkOut =
        observation?['checkOut'] as String? ?? plan.selectedCheckOut;
    final coverage = observation?['rangeCoverage'];
    final possible = observation?['possibleCheckInDates'];
    final datesChecked = observation?['datesChecked'];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (pending)
          Text(PlannerStrings.bilingual(
            'Checking hotel price…',
            'جارٍ التحقق من سعر الفندق…',
          ))
        else if (total == null && observation == null)
          OutlinedButton(
            key: const Key('trip-preview-check-hotel-quote'),
            onPressed: () => _checkHotelQuote(plan),
            child: Text(PlannerStrings.bilingual(
              'Check live hotel price',
              'تحقق من سعر الفندق المباشر',
            )),
          ),
        if (total != null) ...[
          if (hotelName != null)
            Text(hotelName, key: const Key('trip-preview-quote-hotel-name')),
          Text(
            'USD ${(total / 100).toStringAsFixed(2)} · $checkIn → $checkOut',
            key: const Key('trip-preview-quote-amount'),
          ),
          if (observation?['selectionReason'] == 'Cheapest stay checked.')
            Text(PlannerStrings.bilingual(
              PlannerStrings.cheapestStayCheckedEn,
              PlannerStrings.cheapestStayCheckedAr,
            )),
          if (datesChecked is List && possible is int && possible > 0)
            Text(
              'Checked ${datesChecked.length} of $possible stay starts'
              '${coverage is num ? ' (${(coverage * 100).round()}% of range)' : ''}.',
              key: const Key('trip-preview-hotel-dates-checked'),
            ),
          Text(PlannerStrings.bilingual(
            'Observed stay total after taxes and fees. Supplier confirmation required. Not part of the authoritative trip estimate.',
            'سعر الإقامة المرصود شامل الضرائب والرسوم. يلزم تأكيد المورّد. ليس جزءاً من تقدير الرحلة المعتمد.',
          )),
        ] else if (isCurrent && _liveQuoteCompleted)
          Text(PlannerStrings.bilingual(
            'No verified live hotel price was returned.',
            'لم يتوفر سعر مباشر مؤكد للفندق.',
          )),
      ],
    );
  }

  String _noMatchSummary(PlannerGenerateResponse plan) {
    final blockers = plan.blockingConstraints
        .map((e) => e['message']?.toString() ?? e['code']?.toString() ?? '')
        .where((m) => m.isNotEmpty)
        .toList();
    if (blockers.isEmpty) {
      return PlannerStrings.bilingual(
        PlannerStrings.noMatchEn,
        PlannerStrings.noMatchAr,
      );
    }
    return blockers.join('\n');
  }

  Widget _plannerStatusPanel(PlannerGenerateResponse plan) {
    final children = <Widget>[];
    if (_canCheckHotelQuote(plan)) children.add(_hotelQuotePanel(plan));
    if (_statusBanner != null) {
      children.add(Text(_statusBanner!));
    }
    if (plan.outcome == 'no_match') {
      children.add(Text(
        _noMatchSummary(plan),
        key: const Key('trip-preview-all-in-no-match'),
      ));
    }
    if (plan.syntheticPricing == true ||
        PlannerRollout.isPhuketAllInBudgetEnabled) {
      children.add(Text(
        PlannerStrings.bilingual(
          PlannerStrings.syntheticPricingEn,
          PlannerStrings.syntheticPricingAr,
        ),
        key: const Key('trip-preview-synthetic-pricing'),
      ));
    }
    if (plan.liveBudgetVerified == false ||
        plan.syntheticPricing == true ||
        PlannerRollout.isPhuketAllInBudgetEnabled) {
      children.add(Text(
        PlannerStrings.bilingual(
          PlannerStrings.liveBudgetUnverifiedEn,
          PlannerStrings.liveBudgetUnverifiedAr,
        ),
        key: const Key('trip-preview-live-budget-unverified'),
      ));
    }
    if (plan.selectionReason != null && plan.selectionReason!.isNotEmpty) {
      children.add(Text(
        plan.selectionReason!,
        key: const Key('trip-preview-selection-reason'),
      ));
    }
    if (_datesCheckedSummary(plan) case final dates?) {
      children.add(Text(dates, key: const Key('trip-preview-dates-checked')));
    }
    final itemized = _itemizedLines(plan);
    if (itemized.isNotEmpty) {
      children.add(Column(
        key: const Key('trip-preview-all-in-itemized'),
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final line in itemized) Text(line),
        ],
      ));
    }
    if (_refreshNeeded || _versionSubmitConflict) {
      children.add(Text(
        _versionSubmitConflict
            ? PlannerStrings.bilingual(
                PlannerStrings.priceDriftEn,
                PlannerStrings.priceDriftAr,
              )
            : PlannerStrings.bilingual(
                PlannerStrings.refreshNeededEn,
                PlannerStrings.refreshNeededAr,
              ),
        key: const Key('trip-preview-price-drift'),
      ));
    }
    if (_refreshNeeded ||
        _versionSubmitConflict ||
        (_hasUnsavedPreview && _draftId != null)) {
      children.add(FilledButton(
        key: const Key('trip-preview-refresh-accept'),
        onPressed: (_mutating || _saving) ? null : _refreshAndAccept,
        child: Text(
          PlannerStrings.bilingual(
            _pendingRefreshToken == null
                ? 'Review updated plan'
                : 'Accept updated plan',
            _pendingRefreshToken == null
                ? 'راجع الخطة المحدّثة'
                : 'اقبل الخطة المحدّثة',
          ),
        ),
      ));
    }
    if (plan.supplierConfirmationRequired) {
      children.add(Text(
        PlannerStrings.bilingual(
          PlannerStrings.supplierConfirmationEn,
          PlannerStrings.supplierConfirmationAr,
        ),
      ));
    }
    final missing = _missingSummary(plan);
    if (missing != null) {
      children.add(Text(missing));
    }
    if (_canSaveForLater) {
      children.add(OutlinedButton(
        key: const Key('trip-preview-save-for-later'),
        onPressed: _save,
        child: Text(PlannerStrings.bilingual(
          PlannerStrings.saveForLaterEn,
          PlannerStrings.saveForLaterAr,
        )),
      ));
    }
    if (PlannerRollout.isPhuketBookingCheckoutEnabled) {
      children.add(FilledButton(
        key: const Key('trip-preview-proceed-payment'),
        onPressed: _canProceedToPayment ? _proceedToPayment : null,
        child: Text(PlannerStrings.bilingual(
          _openingCheckout ? 'Opening checkout…' : PlannerStrings.proceedPaymentEn,
          _openingCheckout ? 'جارٍ فتح الدفع…' : PlannerStrings.proceedPaymentAr,
        )),
      ));
    } else if (_plan != null && _plan!.outcome != 'no_match') {
      children.add(Text(
        PlannerStrings.bilingual(
          PlannerStrings.checkoutUnavailableEn,
          PlannerStrings.checkoutUnavailableAr,
        ),
        key: const Key('trip-preview-checkout-unavailable'),
      ));
    }
    if (children.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(bottom: HelmSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (var i = 0; i < children.length; i++) ...[
            if (i > 0) const SizedBox(height: HelmSpacing.sm),
            children[i],
          ],
        ],
      ),
    );
  }

  TripPreviewPresentation _presentation(PlannerGenerateResponse plan) {
    final nights = plan.nights ?? _answers.nights ?? 1;
    final travelers = _answers.travelerCount ?? _answers.resolvedAdultCount;
    final totalMinor = _groupTotalMinor(plan);
    final totalLabel = totalMinor == null
        ? 'Estimate pending'
        : 'EGP ${_formatEstimateMinor(totalMinor)}';
    final interests = [
      for (final interest in _answers.resolvedInterests)
        interestLabel(interest),
    ].join(', ');
    return TripPreviewPresentation(
      capabilities: TripPreviewCapabilities(
        // Keep the estimate strip for no_match so pricing blockers stay visible.
        showBudget: totalMinor != null || plan.outcome == 'no_match',
        showFlights: false,
        showStays: false,
        showTripMode: false,
        showEstimateFooter: PlannerRollout.isPhuketBookingCheckoutEnabled &&
            _plan != null &&
            _plan!.outcome != 'no_match',
      ),
      activeSection: _activeSection,
      onSelectSection: (index) {
        if (index == _activeSection) return;
        setState(() => _activeSection = index);
      },
      onBack: () => Navigator.maybePop(context),
      onBookmark: widget.auth.session == null ? null : _save,
      saving: _saving,
      saved: _draftId != null,
      dirty: _hasUnsavedPreview,
      budget: totalMinor == null && plan.outcome != 'no_match'
          ? null
          : TripPreviewBudgetView(
              totalEgpLabel:
                  plan.outcome == 'no_match' ? 'No matching trip' : totalLabel,
              differenceLabel: [
                if (plan.outcome == 'no_match') _noMatchSummary(plan),
                if (_statusBanner != null) _statusBanner!,
                if (plan.selectionReason case final reason?) reason,
                if (plan.syntheticPricing == true)
                  PlannerStrings.bilingual(
                    PlannerStrings.syntheticPricingEn,
                    PlannerStrings.syntheticPricingAr,
                  ),
                if (_datesCheckedSummary(plan) case final dates?) dates,
                ..._itemizedLines(plan),
                if (_missingSummary(plan) case final missing?) missing,
                if (plan.supplierConfirmationRequired)
                  PlannerStrings.bilingual(
                    PlannerStrings.supplierConfirmationEn,
                    PlannerStrings.supplierConfirmationAr,
                  ),
              ].join('\n'),
              overBudget: plan.hardBudgetFit == false,
              onOpenBreakdown: () {},
            ),
      footer: PlannerRollout.isPhuketBookingCheckoutEnabled &&
              _plan != null &&
              _plan!.outcome != 'no_match'
          ? TripPreviewFooterView(
              showCheckout: true,
              continuing: _openingCheckout,
              onContinue: _canProceedToPayment ? _proceedToPayment : null,
              continueLabel: PlannerStrings.bilingual(
                PlannerStrings.proceedPaymentEn,
                PlannerStrings.proceedPaymentAr,
              ),
              continuingLabel: PlannerStrings.bilingual(
                'Opening checkout…',
                'جارٍ فتح الدفع…',
              ),
              restriction:
                  'Mock payment · Prices are estimates until Operations confirms.',
            )
          : null,
      destinationName: 'Phuket',
      nightsLabel: '$nights ${nights == 1 ? 'night' : 'nights'}',
      travelersLabel: '$travelers ${travelers == 1 ? 'traveler' : 'travelers'}',
      paceText: paceLabel(_answers.pace),
      interestsLabel: interests.isEmpty ? null : interests,
      onEditPace: _saving ? null : () => _editAnswers(),
      daysHeading: 'Your days in Phuket',
      daysSubtitle:
          tripPreviewDaysSubtitle(interests.isEmpty ? null : interests),
      days: _dayViews(plan),
      stays: const TripPreviewStaysView(groups: []),
      details: TripPreviewDetailsView(
        preferences: const [],
        showPreferenceEdit: false,
        onEditPreferences: null,
        showEditAnswers: true,
        onEditAnswers: _saving ? null : _editAnswers,
        showBackToExplore: widget.onExitToExplore != null,
        onBackToExplore: _saving ? null : widget.onExitToExplore,
        coverage: _plannerStatusPanel(plan),
        requestStatusLabel: null,
      ),
      onOpenTripMode: null,
    );
  }

  @override
  Widget build(BuildContext context) {
    final plan = _plan;
    if (_loadError != null) {
      return Scaffold(
        body: ListView(
          padding: const EdgeInsets.all(HelmSpacing.screen),
          children: [
            Text(_loadError!),
            TextButton(
              onPressed: _generatePlan,
              child: const Text('Retry'),
            ),
          ],
        ),
      );
    }
    if (plan == null) {
      return const Scaffold(
        body: Center(child: CircularProgressIndicator()),
      );
    }
    return TripPreviewScaffold(presentation: _presentation(plan));
  }
}

String stopSlug(Map<String, dynamic> stop) {
  final placeId = stop['placeId'] as String?;
  final experienceId = stop['experienceId'] as String?;
  return placeId ?? experienceId ?? stop['label']?.toString() ?? 'stop';
}
