import 'dart:async';

import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../auth/traveler_session.dart';
import '../../theme/helm_tokens.dart';
import 'checkout_prepare_failure.dart';
import 'phuket_checkout_screen.dart';
import 'phuket_planner_draft_answers.dart';
import 'planner_rollout.dart';
import 'planner_strings.dart';
import 'phuket_planner_eligibility.dart';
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
  String? _previewToken;
  String? _mode;
  String? _statusBanner;
  bool _refreshNeeded = false;
  bool _alternateAcceptancePending = false;
  late String? _draftId = widget.draftId;
  int _planVersion = 1;
  int _requestGeneration = 0;
  int _boundGeneration = 0;
  String? _saveClientRequestKey;
  String? _checkoutClientRequestKey;
  bool _saving = false;
  bool _openingCheckout = false;
  bool _hasUnsavedPreview = true;
  bool _mutating = false;
  bool _versionSubmitConflict = false;
  String? _pendingRefreshToken;
  int? _pendingRefreshBaseVersion;
  int _activeSection = 0;
  final _priceBreakdownKey = GlobalKey();
  final Set<int> _expandedDays = <int>{1};
  String? _loadError;
  Timer? _liveSearchPoll;
  String? _liveSearchSessionId;
  List<Map<String, dynamic>> _liveAlternates = const [];
  String? _liveComparisonStatus;
  int _selectGeneration = 0;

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
    _stopLiveSearchPoll();
    widget.auth.sessionListenable.removeListener(_onAuthChanged);
    super.dispose();
  }

  void _stopLiveSearchPoll() {
    _liveSearchPoll?.cancel();
    _liveSearchPoll = null;
  }

  void _startLiveSearchPoll(String sessionId) {
    _stopLiveSearchPoll();
    _liveSearchSessionId = sessionId;
    _liveSearchPoll = Timer.periodic(const Duration(seconds: 2), (_) {
      unawaited(_pollLiveSearch());
    });
    unawaited(_pollLiveSearch());
  }

  Future<void> _pollLiveSearch() async {
    final sessionId = _liveSearchSessionId;
    final selectionGeneration = _selectGeneration;
    final session = widget.auth.session;
    if (sessionId == null || session == null || !mounted) {
      _stopLiveSearchPoll();
      return;
    }
    try {
      final poll = await widget.apiClient.getPlannerLiveSearch(
        accessToken: session.accessToken,
        sessionId: sessionId,
      );
      if (!mounted ||
          _liveSearchSessionId != sessionId ||
          selectionGeneration != _selectGeneration) {
        return;
      }
      final liveSearch = poll['liveSearch'];
      final status = liveSearch is Map
          ? liveSearch['status']?.toString()
          : null;
      final alternates = (poll['alternateOptions'] as List<dynamic>? ?? const [])
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
      final selectionReason = poll['selectionReason'] as String?;
      setState(() {
        _liveComparisonStatus = status;
        _liveAlternates = alternates;
        // Keep reviewed plan in place — only update comparison metadata.
        if (_plan != null && selectionReason != null && status == 'complete') {
          _plan = PlannerGenerateResponse.fromJson({
            ..._planToJson(_plan!),
            'selectionReason': selectionReason,
            'datesEvaluated': liveSearch is Map
                ? (liveSearch['datesChecked'] as List<dynamic>? ??
                    _plan!.datesEvaluated)
                : _plan!.datesEvaluated,
            'liveSearch': liveSearch,
            'alternateOptions': alternates,
          });
        } else if (_plan != null && liveSearch is Map) {
          _plan = PlannerGenerateResponse.fromJson({
            ..._planToJson(_plan!),
            'datesEvaluated':
                (liveSearch['datesChecked'] as List<dynamic>? ??
                    _plan!.datesEvaluated),
            'liveSearch': liveSearch,
            'alternateOptions': alternates,
          });
        }
      });
      if (status != null && status != 'comparing') {
        _stopLiveSearchPoll();
      }
    } catch (_) {
      // Keep the reviewed itinerary; retry on the next tick while mounted.
    }
  }

  Map<String, dynamic> _planToJson(PlannerGenerateResponse plan) => {
        'outcome': plan.outcome,
        'destinationScope': plan.destinationScope,
        'datesEvaluated': plan.datesEvaluated,
        'hardBudgetFit': plan.hardBudgetFit,
        'supplierConfirmationRequired': plan.supplierConfirmationRequired,
        'limitations': plan.limitations,
        'blockingConstraints': plan.blockingConstraints,
        'versions': plan.versions,
        'aiProviderCalls': plan.aiProviderCalls,
        'selectedCheckIn': plan.selectedCheckIn,
        'selectedCheckOut': plan.selectedCheckOut,
        'nights': plan.nights,
        'schedule': plan.schedule,
        'selected': plan.selected,
        'estimate': plan.estimate,
        'allInQuoteVersion': plan.allInQuoteVersion,
        'selectionReason': plan.selectionReason,
        'syntheticPricing': plan.syntheticPricing,
        'liveBudgetVerified': plan.liveBudgetVerified,
        'hotelObservation': plan.hotelObservation,
        'flightObservation': plan.flightObservation,
        'transferReferences': plan.transferReferences,
        'transferFitAssumed': plan.transferFitAssumed,
        'liveItineraryQuoteVersion': plan.liveItineraryQuoteVersion,
        'previewToken': plan.previewToken ?? _previewToken,
        'previewExpiresAt': plan.previewExpiresAt,
        'liveSearch': plan.liveSearch,
        'alternateOptions': plan.alternateOptions,
      };

  Future<void> _selectThailandOption(
    String choice,
    Map<String, dynamic> option,
  ) async {
    final session = widget.auth.session;
    if (session == null ||
        _plan == null ||
        _mutating ||
        _saving ||
        _openingCheckout) {
      return;
    }
    final generation = ++_selectGeneration;
    setState(() => _mutating = true);
    try {
      final body = buildPhuketPlannerRequestBody(
        _answers,
        surpriseHandoff: widget.surpriseHandoff,
      );
      body['thailandComboChoice'] = choice;
      final response = await widget.apiClient.personalizePlannerItinerary(
        accessToken: session.accessToken,
        body: body,
      );
      if (!mounted || generation != _selectGeneration) return;
      if (response.plan.outcome != 'validated_complete' ||
          response.previewToken == null) {
        throw StateError('Live Thailand option is no longer available');
      }
      final changedPrice =
          _groupTotalMinor(response.plan) != option['totalMinor'];
      setState(() {
        _plan = response.plan;
        _mode = response.mode;
        _previewToken = response.previewToken;
        _liveAlternates = response.plan.alternateOptions ?? const [];
        _hasUnsavedPreview = true;
        _saveClientRequestKey = null;
        _alternateAcceptancePending = changedPrice;
        _mutating = false;
        _statusBanner = changedPrice
            ? PlannerStrings.bilingual(
                'Prices updated. Review the new total before checkout.',
                'تم تحديث الأسعار. راجع الإجمالي الجديد قبل الدفع.',
              )
            : _modeBanner(_mode);
      });
      if (changedPrice) _scrollToPriceBreakdown();
    } catch (_) {
      if (!mounted || generation != _selectGeneration) return;
      setState(() {
        _mutating = false;
        _statusBanner = PlannerStrings.bilingual(
          'That option is no longer available. Refresh the trip to check current prices.',
          'هذا الخيار لم يعد متاحًا. حدّث الرحلة للتحقق من الأسعار الحالية.',
        );
      });
    }
  }

  String _alternateLabel(Map<String, dynamic> option) {
    final key = option['selectionKey'];
    final currency = option['currency']?.toString() ?? 'EGP';
    final total = option['totalMinor'];
    final delta = total is num
        ? total.toInt() - (_groupTotalMinor(_plan!) ?? total.toInt())
        : 0;
    final sign = delta > 0 ? '+' : '−';
    final difference = delta == 0
        ? PlannerStrings.bilingual(' · No price change', ' · بدون فرق سعر')
        : ' · $sign$currency ${_formatEstimateMinor(delta.abs())}';
    final activities = option['activityNames'];
    final activity = activities is List
        ? activities.whereType<String>().join(', ')
        : '';
    final label = switch (key) {
      'thailand:activity_add' => '${PlannerStrings.bilingual('Add activity', 'أضف نشاطًا')} · $activity',
      'thailand:base' when activity.isNotEmpty =>
        '${PlannerStrings.bilingual('Remove activity', 'إزالة النشاط')} · $activity',
      'thailand:base' => PlannerStrings.bilingual(
        'Recommended trip',
        'الرحلة الأساسية',
      ),
      'thailand:flight_upgrade' => PlannerStrings.bilingual(
        'Flights up to 18 hours per leg',
        'رحلات تصل إلى 18 ساعة لكل اتجاه',
      ),
      'thailand:hotel_upgrade' => PlannerStrings.bilingual(
        'Hotel upgrade',
        'ترقية الفندق',
      ),
      _ => PlannerStrings.bilingual(
        PlannerStrings.betterOptionEn,
        PlannerStrings.betterOptionAr,
      ),
    };
    final date = key is String && key.startsWith('thailand:')
        ? ''
        : " · ${option['selectedCheckIn']}";
    final names = option['hotelNames'];
    final hotels = names is List && names.isNotEmpty
        ? ' · ${names.whereType<String>().join(' + ')}'
        : '';
    return '$label$date$hotels$difference';
  }

  Future<void> _selectAlternate(Map<String, dynamic> option) async {
    // Explicit traveler choice — replace dates, itinerary, estimate, and token together.
    final selectionKey = option['selectionKey'] as String?;
    if (selectionKey != null && selectionKey.startsWith('thailand:')) {
      await _selectThailandOption(selectionKey.substring('thailand:'.length), option);
      return;
    }
    final sessionId = _liveSearchSessionId;
    final session = widget.auth.session;
    if (selectionKey == null ||
        sessionId == null ||
        session == null ||
        _plan == null ||
        _mutating ||
        _saving ||
        _openingCheckout) {
      return;
    }
    final generation = ++_selectGeneration;
    final previousPlan = _plan;
    final previousToken = _previewToken;
    final previousAlternates = _liveAlternates;
    setState(() => _mutating = true);
    try {
      final selected = await widget.apiClient.selectPlannerLiveSearchAlternate(
        accessToken: session.accessToken,
        sessionId: sessionId,
        selectionKey: selectionKey,
      );
      if (!mounted || generation != _selectGeneration) return;
      final planJson = selected['plan'];
      if (planJson is! Map) {
        throw Exception('select response missing plan');
      }
      final plan = PlannerGenerateResponse.fromJson(
        Map<String, dynamic>.from(planJson),
      );
      final requiresAcceptance = selected['requiresAcceptance'] == true;
      final priceDifferenceMinor = selected['priceDifferenceMinor'];
      final difference = priceDifferenceMinor is int
          ? priceDifferenceMinor
          : priceDifferenceMinor is num
              ? priceDifferenceMinor.toInt()
              : null;
      setState(() {
        _plan = plan;
        _previewToken = plan.previewToken;
        _liveAlternates = plan.alternateOptions ?? const [];
        _hasUnsavedPreview = true;
        _saveClientRequestKey = null;
        _alternateAcceptancePending = requiresAcceptance;
        _mutating = false;
        _statusBanner = _modeBanner(_mode);
        if (requiresAcceptance) {
          final diffLabel = difference == null
              ? null
              : difference == 0
                  ? 'Same total as your previous plan.'
                  : difference > 0
                      ? 'EGP ${_formatEstimateMinor(difference)} more than your previous plan.'
                      : 'EGP ${_formatEstimateMinor(-difference)} less than your previous plan.';
          final diffLabelAr = difference == null
              ? 'راجع الإجمالي الجديد قبل الدفع.'
              : difference == 0
                  ? 'الإجمالي يساوي سعر خطتك السابقة.'
                  : '${_formatEstimateMinor(difference.abs())} ج.م ${difference > 0 ? 'أكثر' : 'أقل'} من خطتك السابقة.';
          _statusBanner = PlannerStrings.bilingual(
            diffLabel == null
                ? 'Prices updated — review the new total before checkout.'
                : 'Prices updated — $diffLabel Review before checkout.',
            'تم تحديث الأسعار. $diffLabelAr',
          );
        }
      });
      if (requiresAcceptance && mounted) {
        _scrollToPriceBreakdown();
      }
    } catch (_) {
      if (!mounted || generation != _selectGeneration) return;
      // Keep the last accepted plan intact on failure.
      setState(() {
        _plan = previousPlan;
        _previewToken = previousToken;
        _liveAlternates = previousAlternates;
        _mutating = false;
      });
      _showSnack(
        PlannerStrings.bilingual(
          'Could not select that trip. Your current plan is unchanged.',
          'تعذر اختيار تلك الرحلة. خطتك الحالية لم تتغير.',
        ),
        key: const Key('trip-preview-select-alternate-error'),
        error: true,
      );
    }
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
    _alternateAcceptancePending = false;
    _hasUnsavedPreview = false;
    if (!preserveSubmitConflict) {
      _versionSubmitConflict = false;
    }
    _plan = _planFromDraftContent(view.content);
    _mode = view.content['mode'] as String? ?? _mode;
    _answers = tripAnswersFromPlannerDraftContent(
      view.content,
      base: _answers,
    );
  }

  bool get _savedDraftEditable =>
      !isThailandComboBuild(_answers) &&
      _draftId != null &&
      !_hasUnsavedPreview &&
      PlannerRollout.isPhuketPersonalizationEnabled &&
      !_mutating &&
      !_saving;

  bool get _liveEstimateComplete {
    final estimate = _plan?.estimate;
    if (estimate == null) return _plan?.outcome == 'validated_complete';
    final completeness = estimate['completeness'];
    if (completeness is Map && completeness['isComplete'] == false) return false;
    return _plan?.outcome == 'validated_complete';
  }

  bool get _canProceedToPayment =>
      PlannerRollout.isPhuketBookingCheckoutEnabled &&
      (_draftId != null || (_previewToken != null && _previewToken!.length >= 32)) &&
      !_refreshNeeded &&
      !_alternateAcceptancePending &&
      !_versionSubmitConflict &&
      _pendingRefreshToken == null &&
      !_openingCheckout &&
      !_mutating &&
      !_saving &&
      _plan != null &&
      _plan!.outcome != 'no_match' &&
      (_plan!.liveItineraryQuoteVersion == null || _liveEstimateComplete);

  String? get _livePreviewCheckoutRestriction {
    final plan = _plan;
    if (plan?.liveItineraryQuoteVersion == null || plan?.outcome == 'no_match') {
      return null;
    }
    final missing = plan?.estimate?['completeness'] is Map
        ? (plan!.estimate!['completeness'] as Map)['missing']
        : null;
    final gaps = missing is List
        ? missing.whereType<Map>().map((m) => m['code']?.toString()).toSet()
        : <String?>{};
    if (gaps.contains('missing_transfer_drive_duration') ||
        gaps.contains('transfer_timing_unverified')) {
      return PlannerStrings.bilingual(
        PlannerStrings.transferTimingBlockedEn,
        PlannerStrings.transferTimingBlockedAr,
      );
    }
    if (_draftId == null && (_previewToken == null || _previewToken!.length < 32)) {
      return PlannerStrings.bilingual(
        'Price preview only. Regenerate to receive a checkout credential.',
        'هذه معاينة للأسعار. أعد الإنشاء للحصول على اعتماد الدفع.',
      );
    }
    if (!_liveEstimateComplete) {
      return PlannerStrings.bilingual(
        'Checkout needs a complete quote. Review missing prices before payment.',
        'يتطلب الدفع سعراً كاملاً. راجع الأسعار الناقصة قبل الدفع.',
      );
    }
    return null;
  }

  bool get _canSaveForLater =>
      widget.auth.session != null &&
      ((_draftId == null && _previewToken != null) ||
          (_draftId != null && _hasUnsavedPreview)) &&
      !_saving &&
      !_alternateAcceptancePending &&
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
    final rawLines = summary['lineItems'];
    return {
      if (rawLines is List)
        'hotels': summary['hotels'],
        'lineItems': [
          for (final line in rawLines)
            if (line is Map) Map<String, dynamic>.from(line),
        ],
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
    ++_selectGeneration;
    _stopLiveSearchPoll();
    _liveSearchSessionId = null;
    final session = widget.auth.session;
    if (session == null) {
      setState(() => _loadError = 'Sign in to plan Phuket.');
      return;
    }
    setState(() {
      _loadError = null;
      _plan = null;
      _alternateAcceptancePending = false;
      _mutating = false;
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
        response = PlannerPersonalizeResponse(
          plan: plan,
          previewToken: plan.previewToken,
          previewExpiresAt: plan.previewExpiresAt,
        );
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
        _liveAlternates = response.plan.alternateOptions ?? const [];
        _liveComparisonStatus =
            response.plan.liveSearch?['status']?.toString();
      });
      final sessionId = response.plan.liveSearch?['sessionId']?.toString();
      if (sessionId != null && sessionId.isNotEmpty) {
        // Keep session id for owner-scoped alternate select even when comparison
        // already finished; only poll while status is still comparing.
        _liveSearchSessionId = sessionId;
        if (response.plan.liveSearch?['status'] == 'comparing') {
          _startLiveSearchPoll(sessionId);
        }
      }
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
    final checkoutDraftId = _hasUnsavedPreview && _previewToken != null
        ? null
        : _draftId;
    setState(() => _openingCheckout = true);
    try {
      _checkoutClientRequestKey ??= newPhuketPlannerClientRequestKey();
      final offer = await widget.apiClient.preparePhuketCheckoutOffer(
        accessToken: session.accessToken,
        clientRequestKey: _checkoutClientRequestKey!,
        draftId: checkoutDraftId,
        previewToken: checkoutDraftId == null ? _previewToken : null,
        expectedPlanVersion: checkoutDraftId != null ? _planVersion : null,
        title: tripPreviewDraftTitle(_answers),
      );
      if (!mounted) return;
      _checkoutClientRequestKey = null;
      if (checkoutDraftId == null && offer['draftId'] is String) {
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
    } catch (e) {
      if (!mounted) return;
      _showCheckoutPrepareFailure(checkoutPrepareFailureFor(e));
    } finally {
      if (mounted) setState(() => _openingCheckout = false);
    }
  }

  void _showCheckoutPrepareFailure(CheckoutPrepareFailure failure) {
    SnackBarAction? action;
    switch (failure.kind) {
      case CheckoutPrepareFailureKind.priceChanged:
        setState(() => _versionSubmitConflict = true);
      case CheckoutPrepareFailureKind.pricesExpired:
        action = _snackAction(
          key: const Key('trip-preview-checkout-refresh-prices'),
          label: 'Refresh prices',
          onPressed: _refreshExpiredPrices,
        );
      case CheckoutPrepareFailureKind.planChanged:
        final draftId = _draftId;
        if (draftId != null) {
          action = _snackAction(
            key: const Key('trip-preview-checkout-reload-plan'),
            label: 'Refresh',
            onPressed: () => _loadDraft(draftId),
          );
        }
      case CheckoutPrepareFailureKind.startDatePassed:
        action = _snackAction(
          key: const Key('trip-preview-checkout-change-dates'),
          label: 'Change dates',
          onPressed: _editAnswers,
        );
      case CheckoutPrepareFailureKind.incompleteQuote:
      case CheckoutPrepareFailureKind.overBudget:
      case CheckoutPrepareFailureKind.unavailable:
        break;
    }
    _showSnack(
      PlannerStrings.bilingual(failure.messageEn, failure.messageAr),
      key: Key('trip-preview-checkout-error-${failure.kind.name}'),
      error: true,
      action: action,
    );
  }

  SnackBarAction _snackAction({
    required Key key,
    required String label,
    required VoidCallback onPressed,
  }) {
    return SnackBarAction(
      key: key,
      label: label,
      textColor: Theme.of(context).colorScheme.onErrorContainer,
      onPressed: onPressed,
    );
  }

  Future<void> _refreshExpiredPrices() async {
    if (_saving || _mutating || _openingCheckout) return;
    if (_hasUnsavedPreview || _draftId == null) {
      await _generatePlan();
      return;
    }
    setState(() => _refreshNeeded = true);
    await _refreshAndAccept();
  }

  Future<void> _save() async {
    if (_saving || _mutating || _alternateAcceptancePending) return;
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
    if (_alternateAcceptancePending) {
      setState(() {
        _alternateAcceptancePending = false;
        _statusBanner = PlannerStrings.bilingual(
          'Updated prices accepted. You can continue to checkout.',
          'تم قبول الأسعار المحدّثة. يمكنك المتابعة إلى الدفع.',
        );
      });
      return;
    }
    if (isThailandComboBuild(_answers) && (_refreshNeeded || _versionSubmitConflict)) {
      await _generatePlan();
      if (!mounted || _plan?.outcome != 'validated_complete' || _previewToken == null) return;
      setState(() {
        _refreshNeeded = false;
        _versionSubmitConflict = false;
        _alternateAcceptancePending = true;
      });
      return;
    }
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
    final difference = result.estimateDeltaGroupTotalMinor;
    setState(() {
      _applyManagedView(result.view);
      if (difference != null) {
        final diffLabel = difference == 0
            ? 'Same total as before this edit.'
            : difference > 0
                ? 'EGP ${_formatEstimateMinor(difference)} more after this edit.'
                : 'EGP ${_formatEstimateMinor(-difference)} less after this edit.';
        final diffLabelAr = difference == 0
            ? 'الإجمالي يساوي السعر قبل هذا التعديل.'
            : '${_formatEstimateMinor(difference.abs())} ج.م ${difference > 0 ? 'أكثر' : 'أقل'} بعد هذا التعديل.';
        _statusBanner = PlannerStrings.bilingual(diffLabel, diffLabelAr);
      }
    });
    widget.onDraftsChanged?.call();
    if (difference != null && mounted) {
      _scrollToPriceBreakdown();
    }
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

  int get _experienceStopCount {
    final schedule = _plan?.schedule ?? const [];
    return schedule.where((stop) => stop['role'] == 'experience').length;
  }

  Future<void> _removeExperienceOnStop(Map<String, dynamic> stop) async {
    final draftId = _draftId;
    final session = widget.auth.session;
    if (draftId == null || session == null || !_savedDraftEditable) return;
    final experienceId = stop['experienceId'] as String?;
    if (experienceId == null) return;
    if (_experienceStopCount <= 1) {
      _showSnack(
        PlannerStrings.bilingual(
          'Keep at least one experience on this trip.',
          'أبقِ تجربة واحدة واحدة على الأقل في هذه الرحلة.',
        ),
        key: const Key('trip-preview-remove-experience-blocked'),
        error: true,
      );
      return;
    }
    setState(() => _mutating = true);
    try {
      final result = await widget.apiClient.removePlannerDraftExperience(
        accessToken: session.accessToken,
        draftId: draftId,
        expectedPlanVersion: _planVersion,
        experienceId: experienceId,
      );
      if (!mounted) return;
      await _handleMutation(result);
    } catch (_) {
      if (mounted) {
        _showSnack(
          PlannerStrings.bilingual(
            PlannerStrings.removeExperienceErrorEn,
            PlannerStrings.removeExperienceErrorAr,
          ),
          key: const Key('trip-preview-remove-experience-error'),
          error: true,
        );
      }
    } finally {
      if (mounted) setState(() => _mutating = false);
    }
  }

  void _showSnack(
    String message, {
    Key? key,
    bool error = false,
    SnackBarAction? action,
  }) {
    if (!mounted) return;
    final scheme = Theme.of(context).colorScheme;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        key: key,
        behavior: SnackBarBehavior.floating,
        backgroundColor: error ? scheme.errorContainer : null,
        action: action,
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

  String _formatEstimateMinor(int minor) {
    final amount = minor.abs();
    final whole = TripEgpInput.format(amount ~/ 100);
    final fraction = amount % 100;
    final sign = minor < 0 ? '-' : '';
    if (fraction == 0) return '$sign$whole';
    return '$sign$whole.${fraction.toString().padLeft(2, '0')}';
  }

  int? _groupTotalMinor(PlannerGenerateResponse plan) {
    final estimate = plan.estimate;
    if (estimate == null) return null;
    final totals = estimate['totals'];
    if (totals is! Map) return null;
    final value = totals['groupTotalMinor'];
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

  List<String> _activityPrices(PlannerGenerateResponse plan) {
    final estimate = plan.estimate;
    if (estimate == null) return const [];
    final lines = estimate['lineItems'];
    if (lines is! List) return const [];
    final out = <String>[];
    for (final raw in lines) {
      if (raw is! Map) continue;
      final key = raw['key']?.toString() ?? '';
      final legacyActivity = RegExp(
        r'^(?:(?:bangkok|phuket)-)?(?:allin-)?(?:experience|activity)[.:-]',
      ).hasMatch(key);
      if (raw['kind'] != 'experience' &&
          !(raw['kind'] == null && legacyActivity)) {
        continue;
      }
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

  List<String> _liveSelectionLines(PlannerGenerateResponse plan) {
    final out = <String>[];
    final hotel = plan.hotelObservation;
    if (hotel != null) {
      final name = hotel['hotelName']?.toString() ?? 'Selected hotel';
      out.add('Hotel · $name');
    }
    final flight = plan.flightObservation;
    final quote = flight?['quote'];
    if (quote is Map) {
      final seller = quote['seller']?.toString() ?? 'Selected flight';
      final bags = quote['baggageEvidence']?.toString();
      out.add(bags == null || bags.isEmpty
          ? 'Flight · $seller'
          : 'Flight · $seller · $bags');
    } else if (flight != null) {
      out.add('Flight · ${flight['status'] ?? 'unavailable'}');
    }
    for (final transfer in plan.transferReferences ?? const []) {
      final direction = transfer['direction']?.toString() ?? 'transfer';
      final vehicle = transfer['vehicle']?.toString() ?? 'vehicle';
      out.add('Transfer · $direction · $vehicle');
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
    final flatSchedule = [
      for (final stops in byDay.values) ...stops,
    ];
    return [
      for (var day = 1; day <= days; day++)
        if ((byDay[day] ?? const []).isNotEmpty)
          TripPreviewDayView(
            dayNumber: day,
            title: 'Day $day in ${plannerDayCityLabel(day, flatSchedule)}',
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
        actions.add(
          TripPreviewStopActionView(
            key: Key('trip-stop-remove-experience-$slug'),
            label: PlannerStrings.removeExperienceEn,
            onSelected: () => _removeExperienceOnStop(stop),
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

  List<String> _hotelDescriptions(Object? hotels) {
    if (hotels is! List) return const [];
    String words(Object? value) =>
        value?.toString().replaceAll(RegExp(r'[-_]+'), ' ') ?? '';
    return [
      for (final hotel in hotels.whereType<Map>())
        [
          words(hotel['destination']),
          hotel['name']?.toString() ?? '',
          words(hotel['area']),
          words(hotel['room']),
        ].where((part) => part.isNotEmpty).join(' · '),
    ];
  }

  Widget _personalSpending(int nights, int travelers) {
    final days = nights + 1;
    String range(int low, int high) =>
        'THB ${TripEgpInput.format(low)}–${TripEgpInput.format(high)}';
    return Column(
      key: const Key('trip-preview-personal-spending'),
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(PlannerStrings.bilingual(
          'Estimated personal spending', 'تقدير المصروفات الشخصية',
        ), style: Theme.of(context).textTheme.titleMedium),
        Text(PlannerStrings.bilingual(
          'Your group pays these costs locally, outside the trip total.',
          'تدفع المجموعة هذه التكاليف محليًا خارج إجمالي الرحلة.',
        )),
        Text('${PlannerStrings.bilingual('Food and cafés', 'الطعام والمقاهي')} · '
            '${range(350 * days * travelers, 750 * days * travelers)}'),
        Text('${PlannerStrings.bilingual('Local rides', 'المواصلات المحلية')} · '
            '${range(250 * nights, 650 * nights)}'),
        Text('${PlannerStrings.bilingual('Nightlife (one optional outing)', 'الحياة الليلية (خروجة اختيارية واحدة)')} · '
            '${range(400 * travelers, 950 * travelers)}'),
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
    if (_statusBanner != null) {
      children.add(Text(_statusBanner!));
    }
    if (plan.outcome == 'no_match') {
      children.add(Text(
        _noMatchSummary(plan),
        key: const Key('trip-preview-all-in-no-match'),
      ));
    }
    if (plan.liveItineraryQuoteVersion == null &&
        (plan.syntheticPricing == true ||
            PlannerRollout.isPhuketAllInBudgetEnabled)) {
      children.add(Text(
        PlannerStrings.bilingual(
          PlannerStrings.syntheticPricingEn,
          PlannerStrings.syntheticPricingAr,
        ),
        key: const Key('trip-preview-synthetic-pricing'),
      ));
    }
    if (plan.liveItineraryQuoteVersion == null &&
        (plan.liveBudgetVerified == false ||
            plan.syntheticPricing == true ||
            PlannerRollout.isPhuketAllInBudgetEnabled)) {
      children.add(Text(
        PlannerStrings.bilingual(
          PlannerStrings.liveBudgetUnverifiedEn,
          PlannerStrings.liveBudgetUnverifiedAr,
        ),
        key: const Key('trip-preview-live-budget-unverified'),
      ));
    }
    if (plan.transferFitAssumed == true) {
      children.add(Text(
        PlannerStrings.bilingual(
          PlannerStrings.transferFitAssumedEn,
          PlannerStrings.transferFitAssumedAr,
        ),
        key: const Key('trip-preview-transfer-fit-assumed'),
      ));
    }
    if (_liveComparisonStatus == 'comparing') {
      children.add(Text(
        PlannerStrings.bilingual(
          PlannerStrings.stillComparingEn,
          PlannerStrings.stillComparingAr,
        ),
        key: const Key('trip-preview-live-comparing'),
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
    for (final limitation in plan.limitations) {
      if (limitation['code'] == 'live_search_quota_limited') {
        children.add(Text(
          PlannerStrings.bilingual(
            limitation['message']?.toString() ??
                'The remaining live quote allowance covered fewer dates.',
            'كان رصيد البحث المباشر المتبقي يكفي للتحقق من بعض التواريخ فقط.',
          ),
          key: const Key('trip-preview-live-quota-coverage'),
        ));
        break;
      }
    }
    final selectedHotels = _hotelDescriptions(plan.estimate?['hotels']);
    if (selectedHotels.isNotEmpty) {
      children.add(Column(
        key: const Key('trip-preview-selected-hotels'),
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(PlannerStrings.bilingual('Hotels in this trip', 'فنادق هذه الرحلة')),
          for (final hotel in selectedHotels) Text(hotel),
        ],
      ));
    }
    if (_liveAlternates.isNotEmpty) {
      children.add(Column(
        key: const Key('trip-preview-live-alternates'),
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final option in _liveAlternates)
            Padding(
              padding: const EdgeInsets.only(bottom: HelmSpacing.sm),
              child: OutlinedButton(
                key: Key(
                  'trip-preview-live-alternate-${option['selectionKey']}',
                ),
                onPressed: _mutating ? null : () => _selectAlternate(option),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(_alternateLabel(option)),
                    for (final hotel in _hotelDescriptions(option['hotels']))
                      Text(hotel),
                  ],
                ),
              ),
            ),
        ],
      ));
    }
    final liveSelection = _liveSelectionLines(plan);
    if (liveSelection.isNotEmpty) {
      children.add(Column(
        key: const Key('trip-preview-live-selection'),
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final line in liveSelection) Text(line),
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
    if (_alternateAcceptancePending ||
        _refreshNeeded ||
        _versionSubmitConflict ||
        (_hasUnsavedPreview && _draftId != null)) {
      children.add(FilledButton(
        key: const Key('trip-preview-refresh-accept'),
        onPressed: (_mutating || _saving) ? null : _refreshAndAccept,
        child: Text(
          PlannerStrings.bilingual(
            !_alternateAcceptancePending && _pendingRefreshToken == null
                ? 'Review updated plan'
                : 'Accept updated plan',
            !_alternateAcceptancePending && _pendingRefreshToken == null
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
      final restriction = _livePreviewCheckoutRestriction;
      if (restriction != null) {
        children.add(Text(
          restriction,
          key: const Key('trip-preview-live-checkout-restriction'),
        ));
      }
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

  void _scrollToPriceBreakdown() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final breakdown = _priceBreakdownKey.currentContext;
      if (breakdown != null) Scrollable.ensureVisible(breakdown);
    });
  }

  String _destinationHeading() {
    final areas = _answers.selectedAreaSlugs
        .map((slug) => slug.trim().toLowerCase())
        .where((slug) => slug.isNotEmpty)
        .toSet();
    if (areas.contains('bangkok') && areas.contains('phuket')) {
      return 'Bangkok → Phuket';
    }
    if (areas.contains('bangkok')) return 'Bangkok';
    return 'Phuket';
  }

  String _daysHeading() {
    final areas = _answers.selectedAreaSlugs
        .map((slug) => slug.trim().toLowerCase())
        .where((slug) => slug.isNotEmpty)
        .toSet();
    if (areas.contains('bangkok') && areas.contains('phuket')) {
      return 'Your days in Bangkok and Phuket';
    }
    if (areas.contains('bangkok')) return 'Your days in Bangkok';
    return 'Your days in Phuket';
  }

  TripPreviewPresentation _presentation(PlannerGenerateResponse plan) {
    final nights = plan.nights ?? _answers.nights ?? 1;
    final travelers = _answers.resolvedTravelerCount;
    final totalMinor = _groupTotalMinor(plan);
    final totalLabel = totalMinor == null
        ? 'Estimate pending'
        : 'EGP ${_formatEstimateMinor(totalMinor)}';
    final interests = [
      for (final interest in _answers.resolvedInterests)
        interestLabel(interest),
    ].join(', ');
    final activities = _activityPrices(plan);
    final capabilities = TripPreviewCapabilities(
      // Keep the estimate strip visible when a quote has pricing gaps.
      showBudget: totalMinor != null ||
          plan.outcome == 'no_match' ||
          plan.outcome == 'validated_incomplete_estimate' ||
          plan.liveItineraryQuoteVersion != null,
      showFlights: false,
      showStays: false,
      showTripMode: false,
      showEstimateFooter: PlannerRollout.isPhuketBookingCheckoutEnabled &&
          _plan != null &&
          _plan!.outcome != 'no_match',
    );
    return TripPreviewPresentation(
      capabilities: capabilities,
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
      budget: totalMinor == null &&
              plan.outcome != 'no_match' &&
              plan.outcome != 'validated_incomplete_estimate' &&
              plan.liveItineraryQuoteVersion == null
          ? null
          : TripPreviewBudgetView(
              totalEgpLabel: plan.outcome == 'no_match'
                  ? 'No matching trip'
                  : totalMinor == null
                      ? 'Estimate pending'
                      : totalLabel,
              differenceLabel: [
                if (plan.outcome == 'no_match') _noMatchSummary(plan),
                if (_statusBanner != null) _statusBanner!,
                if (plan.selectionReason case final reason?) reason,
                if (plan.syntheticPricing == true)
                  PlannerStrings.bilingual(
                    PlannerStrings.syntheticPricingEn,
                    PlannerStrings.syntheticPricingAr,
                  ),
                if (plan.transferFitAssumed == true)
                  PlannerStrings.bilingual(
                    PlannerStrings.transferFitAssumedEn,
                    PlannerStrings.transferFitAssumedAr,
                  ),
                if (_datesCheckedSummary(plan) case final dates?) dates,
                if (_missingSummary(plan) case final missing?) missing,
                if (plan.supplierConfirmationRequired)
                  PlannerStrings.bilingual(
                    PlannerStrings.supplierConfirmationEn,
                    PlannerStrings.supplierConfirmationAr,
                  ),
              ].join('\n'),
              overBudget: plan.hardBudgetFit == false,
              onOpenBreakdown: () {
                final index =
                    capabilities.sections.indexOf(TripPreviewSectionId.details);
                if (_activeSection != index) {
                  setState(() => _activeSection = index);
                }
                _scrollToPriceBreakdown();
              },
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
              estimateNote: PlannerStrings.bilingual(
                'You pay HELM for flights, the stay, activities, and the airport transfer. '
                    'Cafes, restaurants, and free time are information and are paid locally.',
                'تدفع لـ HELM ثمن الطيران والإقامة والأنشطة ونقل المطار. '
                    'المقاهي والمطاعم والوقت الحر معلومات تدفعها محلياً.',
              ),
              restriction: _livePreviewCheckoutRestriction ??
                  'Mock payment · Prices are estimates until Operations confirms.',
            )
          : null,
      destinationName: _destinationHeading(),
      nightsLabel: '$nights ${nights == 1 ? 'night' : 'nights'}',
      travelersLabel:
          '$travelers ${travelers == 1 ? 'traveler' : 'travelers'}',
      paceText: paceLabel(_answers.pace),
      interestsLabel: interests.isEmpty ? null : interests,
      onEditPace: _saving ? null : () => _editAnswers(),
      daysHeading: _daysHeading(),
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
        priceBreakdown: plan.outcome == 'no_match'
            ? null
            : KeyedSubtree(
                key: _priceBreakdownKey,
                child: Column(
                  key: const Key('trip-preview-all-in-itemized'),
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (activities.isNotEmpty) ...[
                      Text(
                        PlannerStrings.bilingual('Activity prices', 'أسعار الأنشطة'),
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      for (final line in activities) Text(line),
                      const SizedBox(height: HelmSpacing.md),
                    ],
                    _personalSpending(nights, travelers),
                  ],
                ),
              ),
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
