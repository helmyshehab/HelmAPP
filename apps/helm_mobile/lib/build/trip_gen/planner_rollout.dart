import 'package:flutter/foundation.dart';

/// Compile-time rollout flags for the Phuket server planner (Prompt 6+).
///
/// Production builds leave these off unless explicitly passed via
/// `--dart-define=HELM_PHUKET_PLANNER_ENABLED=true`.
abstract final class PlannerRollout {
  static const isThailandExpansionDemoEnabled =
      bool.fromEnvironment('HELM_THAILAND_EXPANSION_DEMO_ENABLED');

  static const bool _phuketPlannerCompileTime = bool.fromEnvironment(
    'HELM_PHUKET_PLANNER_ENABLED',
    defaultValue: false,
  );

  static const bool _phuketPersonalizationCompileTime = bool.fromEnvironment(
    'HELM_PHUKET_PERSONALIZATION_ENABLED',
    defaultValue: false,
  );

  static const bool _allInBudgetCompileTime = bool.fromEnvironment(
    'HELM_PHUKET_ALL_IN_BUDGET_ENABLED',
    defaultValue: false,
  );

  static const bool _liveItineraryCompileTime = bool.fromEnvironment(
    'HELM_PHUKET_LIVE_ITINERARY_ENABLED',
    defaultValue: false,
  );

  static const bool _hotelQuotesCompileTime = bool.fromEnvironment(
    'HELM_PHUKET_HOTEL_QUOTES_ENABLED',
    defaultValue: false,
  );
  static const bool _bookingCheckoutCompileTime = bool.fromEnvironment(
    'HELM_PHUKET_BOOKING_CHECKOUT_ENABLED',
    defaultValue: false,
  );
  static bool? _hotelQuotesTestOverride;
  static bool? _bookingCheckoutTestOverride;
  static bool get isPhuketHotelQuotesEnabled =>
      _hotelQuotesTestOverride ?? _hotelQuotesCompileTime;
  static bool get isPhuketBookingCheckoutEnabled =>
      _bookingCheckoutTestOverride ?? _bookingCheckoutCompileTime;

  @visibleForTesting
  static set phuketHotelQuotesEnabledOverride(bool? value) {
    _hotelQuotesTestOverride = value;
  }

  static bool? _phuketPlannerTestOverride;
  static bool? _phuketPersonalizationTestOverride;
  static bool? _allInBudgetTestOverride;
  static bool? _liveItineraryTestOverride;

  /// When true, eligible Phuket Build / Surprise handoffs use the shared
  /// planner-backed Trip Preview instead of Thailand demo catalog preview.
  static bool get isPhuketPlannerEnabled =>
      _phuketPlannerTestOverride ?? _phuketPlannerCompileTime;

  /// When true (and planner enabled), generation calls `/v1/planner/personalize`.
  /// Otherwise calls deterministic `/v1/planner/generate`.
  static bool get isPhuketPersonalizationEnabled =>
      _phuketPersonalizationTestOverride ?? _phuketPersonalizationCompileTime;

  /// When true, the planner request includes all-in budget inclusions and
  /// departure airport so the server can rank mock complete trips.
  static bool get isPhuketAllInBudgetEnabled =>
      _allInBudgetTestOverride ?? _allInBudgetCompileTime;

  /// When true, request includes flights/transfers and the server live
  /// itinerary composer prices hotel + flight + transfers + activities in EGP.
  static bool get isPhuketLiveItineraryEnabled =>
      _liveItineraryTestOverride ?? _liveItineraryCompileTime;

  @visibleForTesting
  static set phuketPlannerEnabledOverride(bool? value) {
    _phuketPlannerTestOverride = value;
  }

  @visibleForTesting
  static set phuketPersonalizationEnabledOverride(bool? value) {
    _phuketPersonalizationTestOverride = value;
  }

  @visibleForTesting
  static set phuketAllInBudgetEnabledOverride(bool? value) {
    _allInBudgetTestOverride = value;
  }

  @visibleForTesting
  static set phuketLiveItineraryEnabledOverride(bool? value) {
    _liveItineraryTestOverride = value;
  }

  @visibleForTesting
  static set phuketBookingCheckoutEnabledOverride(bool? value) {
    _bookingCheckoutTestOverride = value;
  }

  @visibleForTesting
  static void resetOverrides() {
    _hotelQuotesTestOverride = null;
    _bookingCheckoutTestOverride = null;
    _phuketPlannerTestOverride = null;
    _phuketPersonalizationTestOverride = null;
    _allInBudgetTestOverride = null;
    _liveItineraryTestOverride = null;
  }
}
