// DO NOT EDIT.
// Generated from packages/openapi/openapi.yaml
// Run: pnpm --filter @helm/api-client-dart codegen

import 'dart:convert';
import 'package:http/http.dart' as http;

String _queryNumber(num value) {
  if (value == value.roundToDouble()) return value.toInt().toString();
  return value.toString();
}

class HealthResponse {
  HealthResponse({required this.status, required this.service, this.timestamp});
  final String status;
  final String service;
  final String? timestamp;

  factory HealthResponse.fromJson(Map<String, dynamic> json) => HealthResponse(
        status: json['status'] as String,
        service: json['service'] as String,
        timestamp: json['timestamp'] as String?,
      );
}

class ReadyResponse {
  ReadyResponse({
    required this.status,
    required this.service,
    required this.checks,
    this.detail,
    this.timestamp,
  });
  final String status;
  final String service;
  final Map<String, dynamic> checks;
  final String? detail;
  final String? timestamp;

  factory ReadyResponse.fromJson(Map<String, dynamic> json) => ReadyResponse(
        status: json['status'] as String,
        service: json['service'] as String,
        checks: Map<String, dynamic>.from(json['checks'] as Map),
        detail: json['detail'] as String?,
        timestamp: json['timestamp'] as String?,
      );
}

class MetaResponse {
  MetaResponse({required this.name, required this.version, required this.apiVersion, this.buildSha});
  final String name;
  final String version;
  final String apiVersion;
  final String? buildSha;

  factory MetaResponse.fromJson(Map<String, dynamic> json) => MetaResponse(
        name: json['name'] as String,
        version: json['version'] as String,
        apiVersion: json['apiVersion'] as String,
        buildSha: json['buildSha'] as String?,
      );
}

class MeResponse {
  MeResponse({required this.userId, required this.roles, required this.rolesSource, this.email});
  final String userId;
  final String? email;
  final List<String> roles;
  final String rolesSource;

  factory MeResponse.fromJson(Map<String, dynamic> json) => MeResponse(
        userId: json['userId'] as String,
        email: json['email'] as String?,
        roles: (json['roles'] as List<dynamic>).map((e) => e as String).toList(),
        rolesSource: json['rolesSource'] as String? ?? 'fallback',
      );
}

class PlannerGenerateResponse {
  PlannerGenerateResponse({
    required this.outcome,
    required this.destinationScope,
    required this.datesEvaluated,
    required this.hardBudgetFit,
    required this.supplierConfirmationRequired,
    required this.limitations,
    required this.blockingConstraints,
    required this.versions,
    required this.aiProviderCalls,
    this.selectedCheckIn,
    this.selectedCheckOut,
    this.nights,
    this.schedule,
    this.selected,
    this.estimate,
    this.allInQuoteVersion,
    this.selectionReason,
    this.syntheticPricing,
    this.liveBudgetVerified,
    this.hotelObservation,
    this.flightObservation,
    this.transferReferences,
    this.transferFitAssumed,
    this.liveItineraryQuoteVersion,
    this.previewToken,
    this.previewExpiresAt,
    this.liveSearch,
    this.alternateOptions,
  });

  final String outcome;
  final String destinationScope;
  final List<String> datesEvaluated;
  final bool? hardBudgetFit;
  final bool supplierConfirmationRequired;
  final List<Map<String, dynamic>> limitations;
  final List<Map<String, dynamic>> blockingConstraints;
  final Map<String, dynamic> versions;
  final int aiProviderCalls;
  final String? selectedCheckIn;
  final String? selectedCheckOut;
  final int? nights;
  final List<Map<String, dynamic>>? schedule;
  final Map<String, dynamic>? selected;
  final Map<String, dynamic>? estimate;
  final String? allInQuoteVersion;
  final String? selectionReason;
  final bool? syntheticPricing;
  final bool? liveBudgetVerified;
  final Map<String, dynamic>? hotelObservation;
  final Map<String, dynamic>? flightObservation;
  final List<Map<String, dynamic>>? transferReferences;
  final bool? transferFitAssumed;
  final String? liveItineraryQuoteVersion;
  final String? previewToken;
  final String? previewExpiresAt;
  final Map<String, dynamic>? liveSearch;
  final List<Map<String, dynamic>>? alternateOptions;

  factory PlannerGenerateResponse.fromJson(Map<String, dynamic> json) =>
      PlannerGenerateResponse(
        outcome: json['outcome'] as String,
        destinationScope: json['destinationScope'] as String,
        datesEvaluated: (json['datesEvaluated'] as List<dynamic>)
            .map((e) => e as String)
            .toList(),
        hardBudgetFit: json['hardBudgetFit'] as bool?,
        supplierConfirmationRequired:
            json['supplierConfirmationRequired'] as bool? ?? false,
        limitations: (json['limitations'] as List<dynamic>? ?? const [])
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList(),
        blockingConstraints:
            (json['blockingConstraints'] as List<dynamic>? ?? const [])
                .map((e) => Map<String, dynamic>.from(e as Map))
                .toList(),
        versions: Map<String, dynamic>.from(json['versions'] as Map),
        aiProviderCalls: json['aiProviderCalls'] as int? ?? 0,
        selectedCheckIn: json['selectedCheckIn'] as String?,
        selectedCheckOut: json['selectedCheckOut'] as String?,
        nights: json['nights'] as int?,
        schedule: (json['schedule'] as List<dynamic>?)
            ?.map((e) => Map<String, dynamic>.from(e as Map))
            .toList(),
        selected: json['selected'] == null
            ? null
            : Map<String, dynamic>.from(json['selected'] as Map),
        estimate: json['estimate'] == null
            ? null
            : Map<String, dynamic>.from(json['estimate'] as Map),
        allInQuoteVersion: json['allInQuoteVersion'] as String?,
        selectionReason: json['selectionReason'] as String?,
        syntheticPricing: json['syntheticPricing'] as bool?,
        liveBudgetVerified: json['liveBudgetVerified'] as bool?,
        hotelObservation: json['hotelObservation'] == null
            ? null
            : Map<String, dynamic>.from(json['hotelObservation'] as Map),
        flightObservation: json['flightObservation'] == null
            ? null
            : Map<String, dynamic>.from(json['flightObservation'] as Map),
        transferReferences: (json['transferReferences'] as List<dynamic>?)
            ?.map((e) => Map<String, dynamic>.from(e as Map))
            .toList(),
        transferFitAssumed: json['transferFitAssumed'] as bool?,
        liveItineraryQuoteVersion: json['liveItineraryQuoteVersion'] as String?,
        previewToken: json['previewToken'] as String?,
        previewExpiresAt: json['previewExpiresAt'] as String?,
        liveSearch: json['liveSearch'] == null
            ? null
            : Map<String, dynamic>.from(json['liveSearch'] as Map),
        alternateOptions: (json['alternateOptions'] as List<dynamic>?)
            ?.map((e) => Map<String, dynamic>.from(e as Map))
            .toList(),
      );
}

class PlannerPersonalizeResponse {
  PlannerPersonalizeResponse({
    required this.plan,
    this.mode,
    this.previewToken,
    this.previewExpiresAt,
  });

  final PlannerGenerateResponse plan;
  final String? mode;
  final String? previewToken;
  final String? previewExpiresAt;

  factory PlannerPersonalizeResponse.fromJson(Map<String, dynamic> json) =>
      PlannerPersonalizeResponse(
        plan: PlannerGenerateResponse.fromJson(json),
        mode: json['mode'] as String?,
        previewToken: json['previewToken'] as String?,
        previewExpiresAt: json['previewExpiresAt'] as String?,
      );
}

class PlannerManagedDraftView {
  PlannerManagedDraftView({
    required this.draft,
    required this.content,
    required this.refreshNeeded,
  });

  final Map<String, dynamic> draft;
  final Map<String, dynamic> content;
  final bool refreshNeeded;

  String get draftId => draft['id'] as String;
  int get planVersion => (draft['planVersion'] as num?)?.toInt() ?? 1;
}

class PlannerDraftMutationResult {
  PlannerDraftMutationResult({
    required this.view,
    required this.conflict,
    this.estimateDeltaGroupTotalMinor,
    this.previousGroupTotalMinor,
    this.nextGroupTotalMinor,
  });

  final PlannerManagedDraftView view;
  final bool conflict;
  /// Signed minor-unit change vs the draft estimate before this mutation.
  final int? estimateDeltaGroupTotalMinor;
  final int? previousGroupTotalMinor;
  final int? nextGroupTotalMinor;
}

class PlannerDraftRefreshPreview {
  PlannerDraftRefreshPreview({
    required this.draftId,
    required this.basePlanVersion,
    required this.previewToken,
    required this.previewExpiresAt,
    required this.content,
    required this.estimateSummary,
  });

  final String draftId;
  final int basePlanVersion;
  final String previewToken;
  final String previewExpiresAt;
  final Map<String, dynamic> content;
  final Map<String, dynamic>? estimateSummary;

  factory PlannerDraftRefreshPreview.fromJson(Map<String, dynamic> json) {
    return PlannerDraftRefreshPreview(
      draftId: json['draftId'] as String,
      basePlanVersion: (json['basePlanVersion'] as num).toInt(),
      previewToken: json['previewToken'] as String,
      previewExpiresAt: json['previewExpiresAt'] as String,
      content: Map<String, dynamic>.from(json['content'] as Map),
      estimateSummary: json['estimateSummary'] is Map
          ? Map<String, dynamic>.from(json['estimateSummary'] as Map)
          : null,
    );
  }
}

class BootstrapCustomerProfileResponse {
  BootstrapCustomerProfileResponse({
    required this.userId,
    required this.accountStatus,
    required this.preferredLocale,
    required this.preferredCurrency,
    required this.accountCreated,
    required this.profileCreated,
    this.email,
    this.displayName,
  });
  final String userId;
  final String? email;
  final String accountStatus;
  final String? displayName;
  final String preferredLocale;
  final String preferredCurrency;
  final bool accountCreated;
  final bool profileCreated;

  factory BootstrapCustomerProfileResponse.fromJson(Map<String, dynamic> json) =>
      BootstrapCustomerProfileResponse(
        userId: json['userId'] as String,
        email: json['email'] as String?,
        accountStatus: json['accountStatus'] as String,
        displayName: json['displayName'] as String?,
        preferredLocale: json['preferredLocale'] as String,
        preferredCurrency: json['preferredCurrency'] as String,
        accountCreated: json['accountCreated'] as bool,
        profileCreated: json['profileCreated'] as bool,
      );
}

class TripDraft {
  TripDraft({
    required this.id,
    required this.constraints,
    required this.status,
    required this.createdAt,
    required this.updatedAt,
    this.destinationId,
    this.title,
  });
  final String id;
  final String? destinationId;
  final String? title;
  final Map<String, dynamic> constraints;
  final String status;
  final String createdAt;
  final String updatedAt;

  factory TripDraft.fromJson(Map<String, dynamic> json) => TripDraft(
        id: json['id'] as String,
        destinationId: json['destinationId'] as String?,
        title: json['title'] as String?,
        constraints: Map<String, dynamic>.from(json['constraints'] as Map),
        status: json['status'] as String,
        createdAt: json['createdAt'] as String,
        updatedAt: json['updatedAt'] as String,
      );
}

class TripDraftListResponse {
  TripDraftListResponse({required this.items});
  final List<TripDraft> items;

  factory TripDraftListResponse.fromJson(Map<String, dynamic> json) =>
      TripDraftListResponse(
        items: (json['items'] as List<dynamic>)
            .map((e) => TripDraft.fromJson(e as Map<String, dynamic>))
            .toList(),
      );
}

class TripDraftItineraryItem {
  TripDraftItineraryItem({
    required this.id,
    required this.position,
    this.title,
    this.notes,
  });
  final String id;
  final int position;
  final String? title;
  final String? notes;

  factory TripDraftItineraryItem.fromJson(Map<String, dynamic> json) =>
      TripDraftItineraryItem(
        id: json['id'] as String,
        position: json['position'] as int,
        title: json['title'] as String?,
        notes: json['notes'] as String?,
      );
}

class TripDraftItineraryDay {
  TripDraftItineraryDay({
    required this.id,
    required this.position,
    required this.items,
    this.label,
  });
  final String id;
  final int position;
  final String? label;
  final List<TripDraftItineraryItem> items;

  factory TripDraftItineraryDay.fromJson(Map<String, dynamic> json) =>
      TripDraftItineraryDay(
        id: json['id'] as String,
        position: json['position'] as int,
        label: json['label'] as String?,
        items: (json['items'] as List<dynamic>)
            .map((e) => TripDraftItineraryItem.fromJson(e as Map<String, dynamic>))
            .toList(),
      );
}

class TripDraftItineraryResponse {
  TripDraftItineraryResponse({required this.days});
  final List<TripDraftItineraryDay> days;

  factory TripDraftItineraryResponse.fromJson(Map<String, dynamic> json) =>
      TripDraftItineraryResponse(
        days: (json['days'] as List<dynamic>)
            .map((e) => TripDraftItineraryDay.fromJson(e as Map<String, dynamic>))
            .toList(),
      );
}

class TripDraftQuoteLodgingLineItem {
  const TripDraftQuoteLodgingLineItem({
    required this.overnightStopId,
    required this.lodgingSlug,
    required this.propertyName,
    required this.fromNight,
    required this.toNight,
    required this.nights,
    required this.amountEgp,
    this.areaLabel,
    this.checkInDate,
    this.checkOutDate,
  });

  final String overnightStopId;
  final String lodgingSlug;
  final String propertyName;
  final int fromNight;
  final int toNight;
  final int nights;
  final int amountEgp;
  final String? areaLabel;
  final String? checkInDate;
  final String? checkOutDate;

  factory TripDraftQuoteLodgingLineItem.fromJson(Map<String, dynamic> json) =>
      TripDraftQuoteLodgingLineItem(
        overnightStopId: json['overnightStopId'] as String,
        lodgingSlug: json['lodgingSlug'] as String,
        propertyName: json['propertyName'] as String,
        fromNight: json['fromNight'] as int,
        toNight: json['toNight'] as int,
        nights: json['nights'] as int,
        amountEgp: json['amountEgp'] as int,
        areaLabel: json['areaLabel'] as String?,
        checkInDate: json['checkInDate'] as String?,
        checkOutDate: json['checkOutDate'] as String?,
      );
}

class TripDraftQuote {
  const TripDraftQuote({
    required this.id,
    required this.draftId,
    required this.currency,
    required this.source,
    required this.rateVersion,
    required this.travelerCount,
    required this.nights,
    required this.flightTotalEgp,
    required this.lodgingTotalEgp,
    required this.activitiesTotalEgp,
    required this.transferTotalEgp,
    required this.totalEgp,
    required this.createdAt,
    required this.expiresAt,
    this.lodgingLineItems = const [],
  });

  final String id;
  final String draftId;
  final String currency;
  final String source;
  final String rateVersion;
  final int travelerCount;
  final int nights;
  final int flightTotalEgp;
  final int lodgingTotalEgp;
  final int activitiesTotalEgp;
  final int transferTotalEgp;
  final int totalEgp;
  final String createdAt;
  final String expiresAt;
  final List<TripDraftQuoteLodgingLineItem> lodgingLineItems;

  factory TripDraftQuote.fromJson(Map<String, dynamic> json) => TripDraftQuote(
        id: json['id'] as String,
        draftId: json['draftId'] as String,
        currency: json['currency'] as String,
        source: json['source'] as String,
        rateVersion: json['rateVersion'] as String,
        travelerCount: json['travelerCount'] as int,
        nights: json['nights'] as int,
        flightTotalEgp: json['flightTotalEgp'] as int,
        lodgingTotalEgp: json['lodgingTotalEgp'] as int,
        activitiesTotalEgp: json['activitiesTotalEgp'] as int,
        transferTotalEgp: json['transferTotalEgp'] as int? ?? 0,
        totalEgp: json['totalEgp'] as int,
        createdAt: json['createdAt'] as String,
        expiresAt: json['expiresAt'] as String,
        lodgingLineItems: (json['lodgingLineItems'] as List<dynamic>? ?? const [])
            .map(
              (item) => TripDraftQuoteLodgingLineItem.fromJson(
                item as Map<String, dynamic>,
              ),
            )
            .toList(growable: false),
      );
}

class DemoBookingServiceDocument {
  const DemoBookingServiceDocument({
    required this.available,
    required this.fileName,
    required this.contentType,
  });

  final bool available;
  final String? fileName;
  final String? contentType;

  factory DemoBookingServiceDocument.fromJson(Map<String, dynamic> json) =>
      DemoBookingServiceDocument(
        available: json['available'] as bool,
        fileName: json['fileName'] as String?,
        contentType: json['contentType'] as String?,
      );
}

class DemoBookingService {
  const DemoBookingService({
    required this.id,
    required this.kind,
    required this.activitySlug,
    this.lodgingSlug,
    this.serviceKey,
    required this.status,
    required this.details,
    required this.attentionNote,
    required this.document,
    required this.confirmedAt,
    this.cancelled = false,
  });

  final String id;
  final String kind;
  final String? activitySlug;
  final String? lodgingSlug;
  final String? serviceKey;
  final String status;
  final Map<String, dynamic> details;
  final String? attentionNote;
  final DemoBookingServiceDocument document;
  final String? confirmedAt;

  /// The supplier cancelled this stay and it has not been confirmed again.
  final bool cancelled;

  factory DemoBookingService.fromJson(Map<String, dynamic> json) =>
      DemoBookingService(
        id: json['id'] as String,
        kind: json['kind'] as String,
        activitySlug: json['activitySlug'] as String?,
        lodgingSlug: json['lodgingSlug'] as String?,
        serviceKey: json['serviceKey'] as String?,
        status: json['status'] as String,
        details: Map<String, dynamic>.from(json['details'] as Map? ?? const {}),
        attentionNote: json['attentionNote'] as String?,
        document: DemoBookingServiceDocument.fromJson(
          json['document'] as Map<String, dynamic>,
        ),
        confirmedAt: json['confirmedAt'] as String?,
        cancelled: json['cancelled'] == true,
      );
}

class HotelMaterialChange {
  const HotelMaterialChange({
    required this.term,
    required this.accepted,
    required this.booked,
  });

  /// property, checkIn, checkOut, guests, travelerPrice, or other.
  final String term;
  final String? accepted;
  final String booked;

  factory HotelMaterialChange.fromJson(Map<String, dynamic> json) =>
      HotelMaterialChange(
        term: json['term'] as String,
        accepted: json['accepted'] as String?,
        booked: json['booked'] as String,
      );
}

class HotelChangeBookedTerms {
  const HotelChangeBookedTerms({
    required this.room,
    required this.meals,
    required this.cancellationTerms,
  });

  final String? room;
  final String? meals;
  final String? cancellationTerms;

  factory HotelChangeBookedTerms.fromJson(Map<String, dynamic> json) =>
      HotelChangeBookedTerms(
        room: json['room'] as String?,
        meals: json['meals'] as String?,
        cancellationTerms: json['cancellationTerms'] as String?,
      );
}

/// Traveler view of hotel terms that differ from the accepted stay.
class HotelChange {
  const HotelChange({
    required this.status,
    required this.version,
    required this.changes,
    required this.bookedTerms,
    required this.newTotalMinor,
    required this.newTotalCurrency,
  });

  /// none, awaiting_acceptance, or accepted.
  final String status;
  final String? version;
  final List<HotelMaterialChange> changes;
  final HotelChangeBookedTerms? bookedTerms;

  /// Set only when the booked terms would raise the traveler's price.
  final int? newTotalMinor;
  final String? newTotalCurrency;

  factory HotelChange.fromJson(Map<String, dynamic> json) {
    final booked = json['bookedTerms'] as Map<String, dynamic>?;
    final total = json['newTotal'] as Map<String, dynamic>?;
    return HotelChange(
      status: json['status'] as String,
      version: json['version'] as String?,
      changes: (json['changes'] as List<dynamic>? ?? const [])
          .map((item) =>
              HotelMaterialChange.fromJson(item as Map<String, dynamic>))
          .toList(growable: false),
      bookedTerms:
          booked == null ? null : HotelChangeBookedTerms.fromJson(booked),
      newTotalMinor: (total?['totalMinor'] as num?)?.toInt(),
      newTotalCurrency: total?['currency'] as String?,
    );
  }
}

class BookingDocumentDownload {
  const BookingDocumentDownload({
    required this.url,
    required this.expiresInSeconds,
    required this.fileName,
    required this.contentType,
  });

  final String url;
  final int expiresInSeconds;
  final String fileName;
  final String contentType;

  factory BookingDocumentDownload.fromJson(Map<String, dynamic> json) =>
      BookingDocumentDownload(
        url: json['url'] as String,
        expiresInSeconds: json['expiresInSeconds'] as int,
        fileName: json['fileName'] as String,
        contentType: json['contentType'] as String,
      );
}

class StaffDemoTripBooking {
  const StaffDemoTripBooking({
    this.tripModeAvailable,
    required this.id,
    required this.title,
    required this.status,
    required this.services,
    required this.quote,
    required this.constraints,
    required this.createdAt,
  });

  final String id;
  final String? title;
  final String status;
  final List<DemoBookingService> services;
  final TripDraftQuote quote;
  final Map<String, dynamic> constraints;
  final String createdAt;

  final bool? tripModeAvailable;

  factory StaffDemoTripBooking.fromJson(Map<String, dynamic> json) =>
      StaffDemoTripBooking(
        tripModeAvailable: json['tripModeAvailable'] as bool?,
        id: json['id'] as String,
        title: json['title'] as String?,
        status: json['status'] as String,
        services: (json['services'] as List<dynamic>)
            .map((item) => DemoBookingService.fromJson(item as Map<String, dynamic>))
            .toList(),
        quote: TripDraftQuote.fromJson(json['quote'] as Map<String, dynamic>),
        constraints: Map<String, dynamic>.from(json['constraints'] as Map),
        createdAt: json['createdAt'] as String,
      );
}
class DemoTripBooking {
  const DemoTripBooking({
    required this.id,
    required this.draftId,
    required this.title,
    required this.status,
    required this.services,
    required this.quote,
    required this.constraints,
    required this.createdAt,
    this.bookingKind,
    this.paymentStatus,
    this.fulfillmentStatus,
    this.tripModeAvailable,
    this.currency,
    this.totalMinor,
    this.depositMinor,
    this.balanceMinor,
    this.amountPaidMinor,
    this.balanceDueDate,
    this.amountRefundedMinor,
    this.refundPendingMinor,
    this.canPayBalance,
    this.syntheticPricing,
    this.mockPayment,
  });

  final String id;
  final String draftId;
  final String? title;
  final String status;
  final List<DemoBookingService> services;
  final TripDraftQuote quote;
  final Map<String, dynamic> constraints;
  final String createdAt;
  final String? bookingKind;
  final String? paymentStatus;
  final String? fulfillmentStatus;
  final bool? tripModeAvailable;
  final String? currency;
  final int? totalMinor;
  final int? depositMinor;
  final int? balanceMinor;
  final int? amountPaidMinor;
  final String? balanceDueDate;
  final int? amountRefundedMinor;
  final int? refundPendingMinor;

  /// Server decision on balance collection; false once any refund exists.
  final bool? canPayBalance;
  final bool? syntheticPricing;
  final bool? mockPayment;

  factory DemoTripBooking.fromJson(Map<String, dynamic> json) => DemoTripBooking(
        id: json['id'] as String,
        draftId: json['draftId'] as String,
        title: json['title'] as String?,
        status: json['status'] as String,
        services: (json['services'] as List<dynamic>)
            .map((item) => DemoBookingService.fromJson(item as Map<String, dynamic>))
            .toList(),
        quote: TripDraftQuote.fromJson(json['quote'] as Map<String, dynamic>),
        constraints: json['constraints'] as Map<String, dynamic>,
        createdAt: json['createdAt'] as String,
        bookingKind: json['bookingKind'] as String?,
        paymentStatus: json['paymentStatus'] as String?,
        fulfillmentStatus: json['fulfillmentStatus'] as String?,
        tripModeAvailable: json['tripModeAvailable'] as bool?,
        currency: json['currency'] as String?,
        totalMinor: (json['totalMinor'] as num?)?.toInt(),
        depositMinor: (json['depositMinor'] as num?)?.toInt(),
        balanceMinor: (json['balanceMinor'] as num?)?.toInt(),
        amountPaidMinor: (json['amountPaidMinor'] as num?)?.toInt(),
        balanceDueDate: json['balanceDueDate'] as String?,
        amountRefundedMinor: (json['amountRefundedMinor'] as num?)?.toInt(),
        refundPendingMinor: (json['refundPendingMinor'] as num?)?.toInt(),
        canPayBalance: json['canPayBalance'] as bool?,
        syntheticPricing: json['syntheticPricing'] as bool?,
        mockPayment: json['mockPayment'] as bool?,
      );
}

class SupportMessage {
  const SupportMessage({
    required this.id,
    required this.threadId,
    required this.senderUserId,
    required this.senderRole,
    required this.senderLabel,
    required this.body,
    required this.createdAt,
  });

  final String id;
  final String threadId;
  final String senderUserId;
  final String senderRole;
  final String senderLabel;
  final String body;
  final String createdAt;

  factory SupportMessage.fromJson(Map<String, dynamic> json) => SupportMessage(
        id: json['id'] as String,
        threadId: json['threadId'] as String,
        senderUserId: json['senderUserId'] as String,
        senderRole: json['senderRole'] as String,
        senderLabel: json['senderLabel'] as String,
        body: json['body'] as String,
        createdAt: json['createdAt'] as String,
      );
}

class SupportThreadSummary {
  const SupportThreadSummary({
    required this.id,
    required this.bookingId,
    required this.bookingTitle,
    required this.bookingReference,
    required this.travelerUserId,
    required this.travelerLabel,
    required this.createdAt,
    required this.updatedAt,
    required this.lastMessageAt,
    required this.lastMessagePreview,
    required this.travelerHasUnread,
    required this.staffHasUnread,
    required this.messageCount,
  });

  final String id;
  final String bookingId;
  final String? bookingTitle;
  final String bookingReference;
  final String travelerUserId;
  final String travelerLabel;
  final String createdAt;
  final String updatedAt;
  final String? lastMessageAt;
  final String? lastMessagePreview;
  final bool travelerHasUnread;
  final bool staffHasUnread;
  final int messageCount;

  factory SupportThreadSummary.fromJson(Map<String, dynamic> json) =>
      SupportThreadSummary(
        id: json['id'] as String,
        bookingId: json['bookingId'] as String,
        bookingTitle: json['bookingTitle'] as String?,
        bookingReference: json['bookingReference'] as String,
        travelerUserId: json['travelerUserId'] as String,
        travelerLabel: json['travelerLabel'] as String,
        createdAt: json['createdAt'] as String,
        updatedAt: json['updatedAt'] as String,
        lastMessageAt: json['lastMessageAt'] as String?,
        lastMessagePreview: json['lastMessagePreview'] as String?,
        travelerHasUnread: json['travelerHasUnread'] as bool,
        staffHasUnread: json['staffHasUnread'] as bool,
        messageCount: (json['messageCount'] as num).toInt(),
      );
}

class SupportThreadDetail {
  const SupportThreadDetail({
    required this.id,
    required this.bookingId,
    required this.bookingTitle,
    required this.bookingReference,
    required this.travelerUserId,
    required this.travelerLabel,
    required this.createdAt,
    required this.updatedAt,
    required this.lastMessageAt,
    required this.lastMessagePreview,
    required this.travelerHasUnread,
    required this.staffHasUnread,
    required this.messageCount,
    required this.messages,
  });

  final String id;
  final String bookingId;
  final String? bookingTitle;
  final String bookingReference;
  final String travelerUserId;
  final String travelerLabel;
  final String createdAt;
  final String updatedAt;
  final String? lastMessageAt;
  final String? lastMessagePreview;
  final bool travelerHasUnread;
  final bool staffHasUnread;
  final int messageCount;
  final List<SupportMessage> messages;

  factory SupportThreadDetail.fromJson(Map<String, dynamic> json) =>
      SupportThreadDetail(
        id: json['id'] as String,
        bookingId: json['bookingId'] as String,
        bookingTitle: json['bookingTitle'] as String?,
        bookingReference: json['bookingReference'] as String,
        travelerUserId: json['travelerUserId'] as String,
        travelerLabel: json['travelerLabel'] as String,
        createdAt: json['createdAt'] as String,
        updatedAt: json['updatedAt'] as String,
        lastMessageAt: json['lastMessageAt'] as String?,
        lastMessagePreview: json['lastMessagePreview'] as String?,
        travelerHasUnread: json['travelerHasUnread'] as bool,
        staffHasUnread: json['staffHasUnread'] as bool,
        messageCount: (json['messageCount'] as num).toInt(),
        messages: (json['messages'] as List<dynamic>)
            .map((item) => SupportMessage.fromJson(item as Map<String, dynamic>))
            .toList(),
      );
}

class TripRequest {
  const TripRequest({
    required this.id,
    required this.draftId,
    required this.title,
    required this.destinationSlug,
    required this.status,
    required this.constraints,
    required this.createdAt,
    required this.updatedAt,
  });

  final String id;
  final String draftId;
  final String? title;
  final String destinationSlug;
  final String status;
  final Map<String, dynamic> constraints;
  final String createdAt;
  final String updatedAt;

  factory TripRequest.fromJson(Map<String, dynamic> json) => TripRequest(
        id: json['id'] as String,
        draftId: json['draftId'] as String,
        title: json['title'] as String?,
        destinationSlug: json['destinationSlug'] as String,
        status: json['status'] as String,
        constraints: Map<String, dynamic>.from(json['constraints'] as Map),
        createdAt: json['createdAt'] as String,
        updatedAt: json['updatedAt'] as String,
      );
}

const Object _omit = Object();

/// Generated Helm حلم API client (meta/identity + catalog discovery + trip drafts).
class HelmApiClient {
  HelmApiClient({required this.baseUrl, http.Client? httpClient})
      : _http = httpClient ?? http.Client();

  final String baseUrl;
  final http.Client _http;

  Uri _u(String path) {
    final base = baseUrl.replaceAll(RegExp(r'/$'), '');
    return Uri.parse('$base$path');
  }

  Future<Map<String, dynamic>> _getJson(String path, {String? accessToken}) async {
    final headers = <String, String>{};
    if (accessToken != null) {
      headers['Authorization'] = 'Bearer $accessToken';
    }
    final res = await _http.get(_u(path), headers: headers);
    if (res.statusCode != 200) {
      throw Exception('$path failed: ${res.statusCode}');
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<HealthResponse> getHealth() async {
    final res = await _http.get(_u('/v1/health'));
    if (res.statusCode != 200) {
      throw Exception('getHealth failed: ${res.statusCode}');
    }
    return HealthResponse.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<ReadyResponse> getReady() async {
    final res = await _http.get(_u('/v1/ready'));
    if (res.statusCode != 200 && res.statusCode != 503) {
      throw Exception('getReady failed: ${res.statusCode}');
    }
    return ReadyResponse.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<MetaResponse> getMeta() async {
    final res = await _http.get(_u('/v1/meta'));
    if (res.statusCode != 200) {
      throw Exception('getMeta failed: ${res.statusCode}');
    }
    return MetaResponse.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<MeResponse> getMe({required String accessToken}) async {
    final res = await _http.get(
      _u('/v1/me'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode != 200) {
      throw Exception('getMe failed: ${res.statusCode}');
    }
    return MeResponse.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<BootstrapCustomerProfileResponse> bootstrapCustomerProfile({
    required String accessToken,
  }) async {
    final res = await _http.post(
      _u('/v1/customer/profile/bootstrap'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode != 200) {
      throw Exception('bootstrapCustomerProfile failed: ${res.statusCode}');
    }
    return BootstrapCustomerProfileResponse.fromJson(
      jsonDecode(res.body) as Map<String, dynamic>,
    );
  }

  Future<void> requestAccountDeletion({required String accessToken}) async {
    final res = await _http.post(
      _u('/v1/customer/profile/deletion'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode != 202) {
      throw Exception('requestAccountDeletion failed: ${res.statusCode}');
    }
  }

  /// Observe flight and hotel prices for the default-off two-adult Phuket pilot.
  Future<Map<String, dynamic>> observePhuketLiveQuotePilot({
    required String accessToken,
    required String origin,
    required String placeId,
    required String checkIn,
    required String checkOut,
  }) async {
    final response = await _http.post(
      _u('/v1/planner/live-quote-pilot'),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode({
        'origin': origin,
        'placeId': placeId,
        'checkIn': checkIn,
        'checkOut': checkOut,
        'adults': 2,
      }),
    );
    if (response.statusCode != 200) {
      throw Exception('observePhuketLiveQuotePilot failed: ${response.statusCode}');
    }
    return jsonDecode(response.body) as Map<String, dynamic>;
  }

  /// Prompt 5 deterministic Phuket planner (AI disabled). Requires server flag.
  Future<Map<String, dynamic>> checkSelectedHotelQuote({
    required String accessToken,
    required String placeId,
    required String checkIn,
    required String checkOut,
  }) async {
    final response = await _http.post(
      _u('/v1/planner/selected-hotel-quote'),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode({
        'placeId': placeId,
        'checkIn': checkIn,
        'checkOut': checkOut,
        'adults': 2,
        'children': 0,
      }),
    );
    if (response.statusCode != 200) {
      throw Exception('checkSelectedHotelQuote failed: ${response.statusCode}');
    }
    return jsonDecode(response.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> preparePhuketCheckoutOffer({
    required String accessToken,
    required String clientRequestKey,
    String? draftId,
    String? previewToken,
    int? expectedPlanVersion,
    String? title,
  }) async {
    final response = await _http.post(
      _u('/v1/planner/checkout/prepare'),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode({
        'clientRequestKey': clientRequestKey,
        if (draftId != null) 'draftId': draftId,
        if (previewToken != null) 'previewToken': previewToken,
        if (expectedPlanVersion != null) 'expectedPlanVersion': expectedPlanVersion,
        if (title != null) 'title': title,
      }),
    );
    if (response.statusCode != 200) {
      throw Exception(
        'preparePhuketCheckoutOffer failed: ${response.statusCode} ${response.body}',
      );
    }
    return jsonDecode(response.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> payPhuketCheckoutOffer({
    required String accessToken,
    required String offerToken,
    required String offerFingerprint,
    required String clientRequestKey,
    bool simulateFailure = false,
    bool acknowledgeLivePayment = false,
  }) async {
    final response = await _http.post(
      _u('/v1/planner/checkout/pay'),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode({
        'offerToken': offerToken,
        'offerFingerprint': offerFingerprint,
        'clientRequestKey': clientRequestKey,
        if (simulateFailure) 'simulateFailure': true,
        if (acknowledgeLivePayment) 'acknowledgeLivePayment': true,
      }),
    );
    if (response.statusCode != 200) {
      throw Exception('payPhuketCheckoutOffer failed: ${response.statusCode}');
    }
    return jsonDecode(response.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> payPhuketBookingBalance({
    required String accessToken,
    required String bookingId,
    required String clientRequestKey,
    bool simulateFailure = false,
  }) async {
    final response = await _http.post(
      _u('/v1/planner/checkout/bookings/$bookingId/pay-balance'),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode({
        'clientRequestKey': clientRequestKey,
        if (simulateFailure) 'simulateFailure': true,
      }),
    );
    if (response.statusCode != 200) {
      throw Exception('payPhuketBookingBalance failed: ${response.statusCode}');
    }
    return jsonDecode(response.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getPhuketBookingPayment({
    required String accessToken,
    required String bookingId,
  }) async {
    final response = await _http.get(
      _u('/v1/planner/checkout/bookings/$bookingId'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (response.statusCode != 200) {
      throw Exception('getPhuketBookingPayment failed: ${response.statusCode}');
    }
    return jsonDecode(response.body) as Map<String, dynamic>;
  }

  Future<PlannerGenerateResponse> generatePlannerItinerary({
    required String accessToken,
    required Map<String, dynamic> body,
  }) async {
    final res = await _http.post(
      _u('/v1/planner/generate'),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode(body),
    );
    if (res.statusCode != 200) {
      throw Exception('generatePlannerItinerary failed: ${res.statusCode}');
    }
    return PlannerGenerateResponse.fromJson(
      jsonDecode(res.body) as Map<String, dynamic>,
    );
  }

  /// Poll progressive live itinerary search comparison status.
  Future<Map<String, dynamic>> getPlannerLiveSearch({
    required String accessToken,
    required String sessionId,
  }) async {
    final res = await _http.get(
      _u('/v1/planner/live-search/$sessionId'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode != 200) {
      throw Exception('getPlannerLiveSearch failed: ${res.statusCode}');
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  /// Owner-scoped selection of a live-search alternate with full plan + checkout token.
  Future<Map<String, dynamic>> selectPlannerLiveSearchAlternate({
    required String accessToken,
    required String sessionId,
    required String selectionKey,
    String? clientRequestKey,
  }) async {
    final body = <String, dynamic>{'selectionKey': selectionKey};
    if (clientRequestKey != null) body['clientRequestKey'] = clientRequestKey;
    final res = await _http.post(
      _u('/v1/planner/live-search/$sessionId/select'),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode(body),
    );
    if (res.statusCode != 200) {
      throw Exception(
        'selectPlannerLiveSearchAlternate failed: ${res.statusCode} ${res.body}',
      );
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> previewThailandExpansion({
    required String accessToken,
    required Map<String, dynamic> body,
  }) async {
    final response = await _http.post(
      _u('/v1/planner/thailand/route-preview'),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode(body),
    );
    if (response.statusCode != 200) {
      throw Exception('Thailand preview failed: ${response.statusCode}');
    }
    return jsonDecode(response.body) as Map<String, dynamic>;
  }

  /// Prompt 6 personalized Phuket planner (requires server personalization flag).
  Future<PlannerPersonalizeResponse> personalizePlannerItinerary({
    required String accessToken,
    required Map<String, dynamic> body,
  }) async {
    final res = await _http.post(
      _u('/v1/planner/personalize'),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode(body),
    );
    if (res.statusCode != 200) {
      throw Exception('personalizePlannerItinerary failed: ${res.statusCode} ${res.body}');
    }
    return PlannerPersonalizeResponse.fromJson(
      jsonDecode(res.body) as Map<String, dynamic>,
    );
  }

  Future<PlannerManagedDraftView> savePlannerPreview({
    required String accessToken,
    required String previewToken,
    String? clientRequestKey,
    String? title,
  }) async {
    final body = <String, dynamic>{};
    if (clientRequestKey != null) body['clientRequestKey'] = clientRequestKey;
    if (title != null) body['title'] = title;
    final res = await _http.post(
      _u('/v1/planner/previews/${Uri.encodeComponent(previewToken)}/save'),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode(body),
    );
    if (res.statusCode != 200) {
      throw Exception('savePlannerPreview failed: ${res.statusCode} ${res.body}');
    }
  return _plannerManagedDraftFromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<PlannerManagedDraftView> getPlannerDraft({
    required String accessToken,
    required String id,
  }) async {
    final res = await _http.get(
      _u('/v1/planner/drafts/${Uri.encodeComponent(id)}'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode != 200) {
      throw Exception('getPlannerDraft failed: ${res.statusCode} ${res.body}');
    }
    return _plannerManagedDraftFromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  PlannerDraftMutationResult _plannerMutationFromJson(Map<String, dynamic> json) {
    int? asInt(Object? value) {
      if (value is int) return value;
      if (value is num) return value.toInt();
      return null;
    }

    return PlannerDraftMutationResult(
      view: _plannerManagedDraftFromJson(json),
      conflict: json['conflict'] as bool? ?? false,
      estimateDeltaGroupTotalMinor: asInt(json['estimateDeltaGroupTotalMinor']),
      previousGroupTotalMinor: asInt(json['previousGroupTotalMinor']),
      nextGroupTotalMinor: asInt(json['nextGroupTotalMinor']),
    );
  }

  PlannerManagedDraftView _plannerManagedDraftFromJson(Map<String, dynamic> json) {
    final draft = Map<String, dynamic>.from(json['draft'] as Map);
    final topPlanVersion = (json['planVersion'] as num?)?.toInt();
    if (topPlanVersion != null) {
      draft['planVersion'] = topPlanVersion;
    }
    final contentRaw = json['content'];
    final Map<String, dynamic> content;
    if (contentRaw is Map) {
      content = Map<String, dynamic>.from(contentRaw);
    } else {
      final nested = draft['constraints'];
      final phuket = nested is Map ? nested['phuket'] : null;
      content = phuket is Map
          ? Map<String, dynamic>.from(phuket)
          : <String, dynamic>{
              if (json['schedule'] != null) 'schedule': json['schedule'],
              if (json['selected'] != null) 'selected': json['selected'],
              if (json['estimateSummary'] != null)
                'estimateSummary': json['estimateSummary'],
              if (json['limitations'] != null) 'limitations': json['limitations'],
            };
    }
    // Prefer traveler-visible line items from the hydrated top-level summary when
    // the nested draft snapshot still omits them (older saves / snapshot-only rows).
    final topSummary = json['estimateSummary'];
    if (topSummary is Map) {
      final topLines = topSummary['lineItems'];
      if (topLines is List) {
        final nestedRaw = content['estimateSummary'];
        final nested = nestedRaw is Map
            ? Map<String, dynamic>.from(nestedRaw)
            : <String, dynamic>{};
        if (nested['lineItems'] is! List) {
          nested['lineItems'] = [
            for (final line in topLines)
              if (line is Map) Map<String, dynamic>.from(line),
          ];
          content['estimateSummary'] = nested;
        }
      }
    }
    return PlannerManagedDraftView(
      draft: draft,
      content: content,
      refreshNeeded: json['refreshNeeded'] as bool? ?? false,
    );
  }

  Future<PlannerDraftMutationResult> replacePlannerDraftStay({
    required String accessToken,
    required String draftId,
    required int expectedPlanVersion,
    required String unitId,
    String? offerId,
  }) async {
    final body = <String, dynamic>{
      'expectedPlanVersion': expectedPlanVersion,
      'unitId': unitId,
    };
    if (offerId != null) body['offerId'] = offerId;
    final res = await _http.post(
      _u(
        '/v1/planner/drafts/${Uri.encodeComponent(draftId)}/replace-stay',
      ),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode(body),
    );
    if (res.statusCode != 200) {
      throw Exception(
        'replacePlannerDraftStay failed: ${res.statusCode} ${res.body}',
      );
    }
    return _plannerMutationFromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<PlannerDraftMutationResult> replacePlannerDraftExperience({
    required String accessToken,
    required String draftId,
    required int expectedPlanVersion,
    required String experienceId,
    required String offerId,
    String? replaceExperienceId,
  }) async {
    final body = <String, dynamic>{
      'expectedPlanVersion': expectedPlanVersion,
      'experienceId': experienceId,
      'offerId': offerId,
    };
    if (replaceExperienceId != null) {
      body['replaceExperienceId'] = replaceExperienceId;
    }
    final res = await _http.post(
      _u(
        '/v1/planner/drafts/${Uri.encodeComponent(draftId)}/replace-experience',
      ),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode(body),
    );
    if (res.statusCode != 200) {
      throw Exception(
        'replacePlannerDraftExperience failed: ${res.statusCode} ${res.body}',
      );
    }
    return _plannerMutationFromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<PlannerDraftMutationResult> removePlannerDraftExperience({
    required String accessToken,
    required String draftId,
    required int expectedPlanVersion,
    required String experienceId,
  }) async {
    final res = await _http.post(
      _u(
        '/v1/planner/drafts/${Uri.encodeComponent(draftId)}/remove-experience',
      ),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode({
        'expectedPlanVersion': expectedPlanVersion,
        'experienceId': experienceId,
      }),
    );
    if (res.statusCode != 200) {
      throw Exception(
        'removePlannerDraftExperience failed: ${res.statusCode} ${res.body}',
      );
    }
    return _plannerMutationFromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<PlannerDraftMutationResult> regeneratePlannerDraftDay({
    required String accessToken,
    required String draftId,
    required int expectedPlanVersion,
    required int dayNumber,
  }) async {
    final res = await _http.post(
      _u(
        '/v1/planner/drafts/${Uri.encodeComponent(draftId)}/regenerate-day',
      ),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode({
        'expectedPlanVersion': expectedPlanVersion,
        'dayNumber': dayNumber,
      }),
    );
    if (res.statusCode != 200) {
      throw Exception(
        'regeneratePlannerDraftDay failed: ${res.statusCode} ${res.body}',
      );
    }
    return _plannerMutationFromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<PlannerDraftRefreshPreview> previewPlannerDraftRefresh({
    required String accessToken,
    required String draftId,
    required int expectedPlanVersion,
  }) async {
    final res = await _http.post(
      _u(
        '/v1/planner/drafts/${Uri.encodeComponent(draftId)}/refresh-preview',
      ),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode({'expectedPlanVersion': expectedPlanVersion}),
    );
    if (res.statusCode != 200) {
      throw Exception(
        'previewPlannerDraftRefresh failed: ${res.statusCode} ${res.body}',
      );
    }
    return PlannerDraftRefreshPreview.fromJson(
      jsonDecode(res.body) as Map<String, dynamic>,
    );
  }

  Future<PlannerDraftMutationResult> acceptPlannerDraftRefresh({
    required String accessToken,
    required String draftId,
    required int expectedPlanVersion,
    required String previewToken,
  }) async {
    final res = await _http.post(
      _u(
        '/v1/planner/drafts/${Uri.encodeComponent(draftId)}/accept-refresh',
      ),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode({
        'expectedPlanVersion': expectedPlanVersion,
        'previewToken': previewToken,
      }),
    );
    if (res.statusCode != 200) {
      throw Exception(
        'acceptPlannerDraftRefresh failed: ${res.statusCode} ${res.body}',
      );
    }
    return _plannerMutationFromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<TripDraftListResponse> listTripDrafts({required String accessToken}) async {
    final res = await _http.get(
      _u('/v1/trips/drafts'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode != 200) {
      throw Exception('listTripDrafts failed: ${res.statusCode}');
    }
    return TripDraftListResponse.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<TripDraft> createTripDraft({
    required String accessToken,
    String? destinationId,
    String? title,
    Map<String, dynamic>? constraints,
    String? clientRequestKey,
  }) async {
    final body = <String, dynamic>{};
    if (destinationId != null) body['destinationId'] = destinationId;
    if (title != null) body['title'] = title;
    if (constraints != null) body['constraints'] = constraints;
    if (clientRequestKey != null) body['clientRequestKey'] = clientRequestKey;
    final res = await _http.post(
      _u('/v1/trips/drafts'),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode(body),
    );
    if (res.statusCode != 201) {
      throw Exception('createTripDraft failed: ${res.statusCode}');
    }
    return TripDraft.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<TripDraft> getTripDraft({
    required String accessToken,
    required String id,
  }) async {
    final res = await _http.get(
      _u('/v1/trips/drafts/${Uri.encodeComponent(id)}'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode != 200) {
      throw Exception('getTripDraft failed: ${res.statusCode}');
    }
    return TripDraft.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  /// Soft-deletes an editable owned draft. Throws on non-204 responses.
  Future<void> deleteTripDraft({
    required String accessToken,
    required String id,
  }) async {
    final res = await _http.delete(
      _u('/v1/trips/drafts/${Uri.encodeComponent(id)}'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode == 204) return;
    if (res.statusCode == 409) {
      throw Exception(
        'deleteTripDraft conflict: this journey has a paid booking in Trips',
      );
    }
    throw Exception('deleteTripDraft failed: ${res.statusCode}');
  }

  Future<TripDraftItineraryResponse> getTripDraftItinerary({
    required String accessToken,
    required String id,
  }) async {
    final res = await _http.get(
      _u('/v1/trips/drafts/${Uri.encodeComponent(id)}/itinerary'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode != 200) {
      throw Exception('getTripDraftItinerary failed: ${res.statusCode}');
    }
    return TripDraftItineraryResponse.fromJson(
      jsonDecode(res.body) as Map<String, dynamic>,
    );
  }

  Future<List<StaffDemoTripBooking>> listStaffDemoTripBookings({
    required String accessToken,
    String? bookingId,
  }) async {
    final uri = _u('/v1/admin/trips/demo-bookings');
    final res = await _http.get(
      bookingId == null ? uri : uri.replace(queryParameters: {'id': bookingId}),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode != 200) {
      throw Exception('listStaffDemoTripBookings failed: ${res.statusCode}');
    }
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    return (data['items'] as List<dynamic>)
        .map((item) => StaffDemoTripBooking.fromJson(item as Map<String, dynamic>))
        .toList();
  }

  Future<DemoTripBooking> updateDemoBookingService({
    required String accessToken,
    required String bookingId,
    required String serviceId,
    required String status,
    Map<String, dynamic>? details,
    String? attentionNote,
  }) async {
    final id = Uri.encodeComponent(bookingId);
    final service = Uri.encodeComponent(serviceId);
    final body = <String, dynamic>{
      'status': status,
      if (details != null) 'details': details,
      if (attentionNote != null) 'attentionNote': attentionNote,
    };
    final res = await _http.patch(
      _u('/v1/admin/trips/demo-bookings/$id/services/$service'),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode(body),
    );
    if (res.statusCode != 200) {
      throw Exception('updateDemoBookingService failed: ${res.statusCode}');
    }
    return DemoTripBooking.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<List<DemoTripBooking>> listDemoTripBookings({
    required String accessToken,
  }) async {
    final res = await _http.get(
      _u('/v1/trips/demo-bookings'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode != 200) {
      throw Exception('listDemoTripBookings failed: ${res.statusCode}');
    }
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    return (data['items'] as List<dynamic>)
        .map((item) => DemoTripBooking.fromJson(item as Map<String, dynamic>))
        .toList();
  }

  Future<DemoTripBooking> getDemoTripBooking({
    required String accessToken,
    required String bookingId,
  }) async {
    final id = Uri.encodeComponent(bookingId);
    final res = await _http.get(
      _u('/v1/trips/demo-bookings/$id'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode != 200) {
      throw Exception('getDemoTripBooking failed: ${res.statusCode}');
    }
    return DemoTripBooking.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<BookingDocumentDownload> getDemoBookingServiceDocument({
    required String accessToken,
    required String bookingId,
    required String serviceId,
  }) async {
    final id = Uri.encodeComponent(bookingId);
    final service = Uri.encodeComponent(serviceId);
    final res = await _http.get(
      _u('/v1/trips/demo-bookings/$id/services/$service/document'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode != 200) {
      throw Exception('getDemoBookingServiceDocument failed: ${res.statusCode}');
    }
    return BookingDocumentDownload.fromJson(
      jsonDecode(res.body) as Map<String, dynamic>,
    );
  }

  Future<HotelChange> getHotelChange({
    required String accessToken,
    required String bookingId,
    required String serviceId,
  }) async {
    final id = Uri.encodeComponent(bookingId);
    final service = Uri.encodeComponent(serviceId);
    final res = await _http.get(
      _u('/v1/trips/demo-bookings/$id/services/$service/hotel-change'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode != 200) {
      throw Exception('getHotelChange failed: ${res.statusCode}');
    }
    return HotelChange.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  /// Accepts exactly [version]. Returns null when the changes were updated
  /// since they were shown, or none are waiting (409).
  Future<HotelChange?> acceptHotelChange({
    required String accessToken,
    required String bookingId,
    required String serviceId,
    required String version,
  }) async {
    final id = Uri.encodeComponent(bookingId);
    final service = Uri.encodeComponent(serviceId);
    final res = await _http.post(
      _u('/v1/trips/demo-bookings/$id/services/$service/hotel-change/accept'),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode({'version': version}),
    );
    if (res.statusCode == 409) return null;
    if (res.statusCode != 200) {
      throw Exception('acceptHotelChange failed: ${res.statusCode}');
    }
    return HotelChange.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<DemoTripBooking?> createDemoTripBooking({
    required String accessToken,
    required String draftId,
    required String quoteId,
  }) async {
    final res = await _http.post(
      _u('/v1/trips/demo-bookings'),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode({'draftId': draftId, 'quoteId': quoteId}),
    );
    if (res.statusCode == 409) return null;
    if (res.statusCode != 201) {
      throw Exception('createDemoTripBooking failed: ${res.statusCode}');
    }
    return DemoTripBooking.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<List<SupportThreadSummary>> listSupportThreads({
    required String accessToken,
  }) async {
    final res = await _http.get(
      _u('/v1/support/threads'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode != 200) {
      throw Exception('listSupportThreads failed: ${res.statusCode}');
    }
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    return (data['items'] as List<dynamic>)
        .map((item) => SupportThreadSummary.fromJson(item as Map<String, dynamic>))
        .toList();
  }

  Future<SupportThreadDetail> getSupportThread({
    required String accessToken,
    required String threadId,
  }) async {
    final id = Uri.encodeComponent(threadId);
    final res = await _http.get(
      _u('/v1/support/threads/$id'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode != 200) {
      throw Exception('getSupportThread failed: ${res.statusCode}');
    }
    return SupportThreadDetail.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<SupportThreadDetail?> getSupportThreadByBooking({
    required String accessToken,
    required String bookingId,
  }) async {
    final id = Uri.encodeComponent(bookingId);
    final res = await _http.get(
      _u('/v1/support/threads/by-booking/$id'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode == 404) return null;
    if (res.statusCode != 200) {
      throw Exception('getSupportThreadByBooking failed: ${res.statusCode}');
    }
    return SupportThreadDetail.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<SupportThreadDetail> postSupportMessageByBooking({
    required String accessToken,
    required String bookingId,
    required String body,
    required String clientRequestKey,
  }) async {
    final id = Uri.encodeComponent(bookingId);
    final res = await _http.post(
      _u('/v1/support/threads/by-booking/$id/messages'),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode({
        'body': body,
        'clientRequestKey': clientRequestKey,
      }),
    );
    if (res.statusCode != 200) {
      throw Exception('postSupportMessageByBooking failed: ${res.statusCode}');
    }
    return SupportThreadDetail.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<List<TripRequest>> listTripRequests({
    required String accessToken,
  }) async {
    final res = await _http.get(
      _u('/v1/trips/requests'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode != 200) {
      throw Exception('listTripRequests failed: ${res.statusCode}');
    }
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    return (data['items'] as List<dynamic>)
        .map((item) => TripRequest.fromJson(item as Map<String, dynamic>))
        .toList();
  }

  Future<TripRequest> getTripRequest({
    required String accessToken,
    required String id,
  }) async {
    final res = await _http.get(
      _u('/v1/trips/requests/${Uri.encodeComponent(id)}'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode != 200) {
      throw Exception('getTripRequest failed: ${res.statusCode}');
    }
    return TripRequest.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<TripRequest> createTripRequest({
    required String accessToken,
    required String draftId,
    int? expectedPlanVersion,
  }) async {
    final body = <String, dynamic>{'draftId': draftId};
    if (expectedPlanVersion != null) {
      body['expectedPlanVersion'] = expectedPlanVersion;
    }
    final res = await _http.post(
      _u('/v1/trips/requests'),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode(body),
    );
    if (res.statusCode != 201) {
      throw Exception('createTripRequest failed: ${res.statusCode}');
    }
    return TripRequest.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<TripDraftQuote> createTripDraftQuote({
    required String accessToken,
    required String id,
    Map<String, dynamic>? expectedConstraints,
  }) async {
    final res = await _http.post(
      _u('/v1/trips/drafts/${Uri.encodeComponent(id)}/quote'),
      headers: {
        'Authorization': 'Bearer $accessToken',
        if (expectedConstraints != null) 'Content-Type': 'application/json',
      },
      body: expectedConstraints == null
          ? null
          : jsonEncode({'expectedConstraints': expectedConstraints}),
    );
    if (res.statusCode != 201) {
      throw Exception('createTripDraftQuote failed: ${res.statusCode}');
    }
    return TripDraftQuote.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<TripDraftQuote?> getTripDraftQuote({
    required String accessToken,
    required String id,
  }) async {
    final res = await _http.get(
      _u('/v1/trips/drafts/${Uri.encodeComponent(id)}/quote'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode == 404) return null;
    if (res.statusCode != 200) {
      throw Exception('getTripDraftQuote failed: ${res.statusCode}');
    }
    return TripDraftQuote.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<TripDraft> updateTripDraft({
    required String accessToken,
    required String id,
    Object? destinationId = _omit,
    Object? title = _omit,
    Map<String, dynamic>? constraints,
  }) async {
    final body = <String, dynamic>{};
    if (!identical(destinationId, _omit)) body['destinationId'] = destinationId;
    if (!identical(title, _omit)) body['title'] = title;
    if (constraints != null) body['constraints'] = constraints;
    final res = await _http.patch(
      _u('/v1/trips/drafts/${Uri.encodeComponent(id)}'),
      headers: {
        'Authorization': 'Bearer $accessToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode(body),
    );
    if (res.statusCode != 200) {
      throw Exception('updateTripDraft failed: ${res.statusCode}');
    }
    return TripDraft.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<Map<String, dynamic>> listPackages() => _getJson('/v1/packages');

  Future<Map<String, dynamic>> getPackage(String slug) =>
      _getJson('/v1/packages/${Uri.encodeComponent(slug)}');

  Future<Map<String, dynamic>> listDestinations({
    String? country,
    bool? featured,
    String? q,
    int? limit,
    int? offset,
  }) {
    final params = <String, String>{};
    if (country != null) params['country'] = country;
    // OpenAPI FeaturedFilter is the string enum "true" | "false".
    if (featured != null) params['featured'] = featured ? 'true' : 'false';
    if (q != null) params['q'] = q;
    if (limit != null) params['limit'] = '$limit';
    if (offset != null) params['offset'] = '$offset';
    final query = params.isEmpty ? '' : '?${Uri(queryParameters: params).query}';
    return _getJson('/v1/destinations$query');
  }

  Future<Map<String, dynamic>> getDestination(String slug) =>
      _getJson('/v1/destinations/${Uri.encodeComponent(slug)}');

  Future<Map<String, dynamic>> listCatalogPlaces({
    String? category,
    String? subcategory,
    String? country,
    String? city,
    String? area,
    String? destinationSlug,
    String? tag,
    bool? featured,
    num? minRating,
    int? priceLevel,
    String? q,
    String? sort,
    int? limit,
    int? offset,
  }) {
    final params = <String, String>{};
    if (category != null) params['category'] = category;
    if (subcategory != null) params['subcategory'] = subcategory;
    if (country != null) params['country'] = country;
    if (city != null) params['city'] = city;
    if (area != null) params['area'] = area;
    if (destinationSlug != null) params['destinationSlug'] = destinationSlug;
    if (tag != null) params['tag'] = tag;
    // OpenAPI FeaturedFilter is the string enum "true" | "false".
    if (featured != null) params['featured'] = featured ? 'true' : 'false';
    if (minRating != null) params['minRating'] = _queryNumber(minRating);
    if (priceLevel != null) params['priceLevel'] = '$priceLevel';
    if (q != null) params['q'] = q;
    if (sort != null) params['sort'] = sort;
    if (limit != null) params['limit'] = '$limit';
    if (offset != null) params['offset'] = '$offset';
    final query = params.isEmpty ? '' : '?${Uri(queryParameters: params).query}';
    return _getJson('/v1/catalog/places$query');
  }

  Future<Map<String, dynamic>> getCatalogPlace(String slug) =>
      _getJson('/v1/catalog/places/${Uri.encodeComponent(slug)}');

  Future<Map<String, dynamic>> listCatalogCategories() => _getJson('/v1/catalog/categories');

  Future<Map<String, dynamic>> listCatalogTags() => _getJson('/v1/catalog/tags');

  Future<Map<String, dynamic>> listGeoCountries({
    String? q,
    int? limit,
    int? offset,
    bool? includeMedia,
    String? platform,
  }) {
    final params = <String, String>{};
    if (q != null) params['q'] = q;
    if (limit != null) params['limit'] = '$limit';
    if (offset != null) params['offset'] = '$offset';
    if (includeMedia != null) params['includeMedia'] = '$includeMedia';
    if (platform != null) params['platform'] = platform;
    final query = params.isEmpty ? '' : '?${Uri(queryParameters: params).query}';
    return _getJson('/v1/geo/countries$query');
  }

  Future<Map<String, dynamic>> getGeoCountry(
    String code, {
    String? platform,
  }) {
    final params = <String, String>{};
    if (platform != null) params['platform'] = platform;
    final query = params.isEmpty ? '' : '?${Uri(queryParameters: params).query}';
    return _getJson(
      '/v1/geo/countries/${Uri.encodeComponent(code)}$query',
    );
  }

  Future<Map<String, dynamic>> listGeoCities({String? country, String? q}) {
    final params = <String, String>{};
    if (country != null) params['country'] = country;
    if (q != null) params['q'] = q;
    final query = params.isEmpty ? '' : '?${Uri(queryParameters: params).query}';
    return _getJson('/v1/geo/cities$query');
  }

  Future<Map<String, dynamic>> adminListCatalogDestinations({
    required String accessToken,
    String? country,
    String? q,
    String? lifecycleStatus,
  }) {
    final params = <String, String>{};
    if (country != null) params['country'] = country;
    if (q != null) params['q'] = q;
    if (lifecycleStatus != null) params['lifecycleStatus'] = lifecycleStatus;
    final query = params.isEmpty ? '' : '?${Uri(queryParameters: params).query}';
    return _getJson('/v1/admin/catalog/destinations$query', accessToken: accessToken);
  }

  Future<Map<String, dynamic>> adminGetCatalogDestination({
    required String accessToken,
    required String id,
  }) =>
      _getJson('/v1/admin/catalog/destinations/${Uri.encodeComponent(id)}',
          accessToken: accessToken);

  Future<Map<String, dynamic>> adminCreateCatalogDestination({
    required String accessToken,
    required Map<String, dynamic> body,
  }) =>
      _sendJson('/v1/admin/catalog/destinations',
          method: 'POST', accessToken: accessToken, body: body);

  Future<Map<String, dynamic>> adminUpdateCatalogDestination({
    required String accessToken,
    required String id,
    required Map<String, dynamic> body,
  }) =>
      _sendJson('/v1/admin/catalog/destinations/${Uri.encodeComponent(id)}',
          method: 'PATCH', accessToken: accessToken, body: body);

  Future<Map<String, dynamic>> adminTransitionCatalogDestination({
    required String accessToken,
    required String id,
    required Map<String, dynamic> body,
  }) =>
      _sendJson(
          '/v1/admin/catalog/destinations/${Uri.encodeComponent(id)}/transition',
          method: 'POST',
          accessToken: accessToken,
          body: body);

  Future<Map<String, dynamic>> adminReplaceCatalogDestinationTags({
    required String accessToken,
    required String id,
    required Map<String, dynamic> body,
  }) =>
      _sendJson('/v1/admin/catalog/destinations/${Uri.encodeComponent(id)}/tags',
          method: 'PUT', accessToken: accessToken, body: body);

  Future<Map<String, dynamic>> adminUploadDestinationCover({
    required String accessToken,
    required String id,
    required List<int> fileBytes,
    required String altTextEn,
    String? altTextAr,
    String fileName = 'cover.jpg',
  }) async {
    final path =
        '/v1/admin/catalog/destinations/${Uri.encodeComponent(id)}/cover';
    final request = http.MultipartRequest('POST', _u(path));
    request.headers['Authorization'] = 'Bearer $accessToken';
    request.files.add(http.MultipartFile.fromBytes(
      'file',
      fileBytes,
      filename: fileName,
    ));
    request.fields['altTextEn'] = altTextEn;
    if (altTextAr != null) {
      request.fields['altTextAr'] = altTextAr;
    }
    final streamed = await _http.send(request);
    final res = await http.Response.fromStream(streamed);
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception('$path failed: ${res.statusCode}');
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> adminUpdateDestinationCoverAlt({
    required String accessToken,
    required String id,
    required Map<String, dynamic> body,
  }) =>
      _sendJson(
          '/v1/admin/catalog/destinations/${Uri.encodeComponent(id)}/cover',
          method: 'PATCH',
          accessToken: accessToken,
          body: body);

  Future<Map<String, dynamic>> adminDeleteDestinationCover({
    required String accessToken,
    required String id,
  }) async {
    final path =
        '/v1/admin/catalog/destinations/${Uri.encodeComponent(id)}/cover';
    final res = await _http.delete(
      _u(path),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception('$path failed: ${res.statusCode}');
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> adminListAuditEvents({
    required String accessToken,
    required String entityType,
    required String entityId,
  }) {
    final query = '?${Uri(queryParameters: {
      'entityType': entityType,
      'entityId': entityId,
    }).query}';
    return _getJson('/v1/admin/audit-events$query', accessToken: accessToken);
  }

  Future<Map<String, dynamic>> adminCreateCatalogRevision({
    required String accessToken,
    required Map<String, dynamic> body,
  }) =>
      _sendJson('/v1/admin/catalog/revisions',
          method: 'POST', accessToken: accessToken, body: body);

  Future<Map<String, dynamic>> adminListCatalogRevisions({
    required String accessToken,
    required String entity,
    required String entityId,
    int? limit,
    int? offset,
  }) {
    final params = <String, String>{
      'entity': entity,
      'entityId': entityId,
    };
    if (limit != null) params['limit'] = '$limit';
    if (offset != null) params['offset'] = '$offset';
    final query = '?${Uri(queryParameters: params).query}';
    return _getJson('/v1/admin/catalog/revisions$query', accessToken: accessToken);
  }

  Future<Map<String, dynamic>> adminSubmitCatalogRevision({
    required String accessToken,
    required String id,
  }) =>
      _sendJson('/v1/admin/catalog/revisions/${Uri.encodeComponent(id)}/submit',
          method: 'POST', accessToken: accessToken, body: const {});

  Future<Map<String, dynamic>> adminApproveCatalogRevision({
    required String accessToken,
    required String id,
    Map<String, dynamic>? body,
  }) =>
      _sendJson('/v1/admin/catalog/revisions/${Uri.encodeComponent(id)}/approve',
          method: 'POST', accessToken: accessToken, body: body ?? const {});

  Future<Map<String, dynamic>> adminRejectCatalogRevision({
    required String accessToken,
    required String id,
    required Map<String, dynamic> body,
  }) =>
      _sendJson('/v1/admin/catalog/revisions/${Uri.encodeComponent(id)}/reject',
          method: 'POST', accessToken: accessToken, body: body);

  Future<Map<String, dynamic>> adminAttachCatalogFieldEvidence({
    required String accessToken,
    required String id,
    required Map<String, dynamic> body,
  }) =>
      _sendJson('/v1/admin/catalog/revisions/${Uri.encodeComponent(id)}/evidence',
          method: 'POST', accessToken: accessToken, body: body);

  Future<Map<String, dynamic>> adminProtectCatalogField({
    required String accessToken,
    required Map<String, dynamic> body,
  }) =>
      _sendJson('/v1/admin/catalog/protected-fields/protect',
          method: 'POST', accessToken: accessToken, body: body);

  Future<Map<String, dynamic>> adminReleaseCatalogField({
    required String accessToken,
    required Map<String, dynamic> body,
  }) =>
      _sendJson('/v1/admin/catalog/protected-fields/release',
          method: 'POST', accessToken: accessToken, body: body);

  Future<Map<String, dynamic>> adminListPlaceExperiences({
    required String accessToken,
    required String id,
  }) =>
      _getJson('/v1/admin/catalog/places/${Uri.encodeComponent(id)}/experiences',
          accessToken: accessToken);

  Future<Map<String, dynamic>> adminCreatePlaceExperience({
    required String accessToken,
    required String id,
    required Map<String, dynamic> body,
  }) =>
      _sendJson(
          '/v1/admin/catalog/places/${Uri.encodeComponent(id)}/experiences',
          method: 'POST',
          accessToken: accessToken,
          body: body);

  Future<Map<String, dynamic>> adminGetCatalogExperience({
    required String accessToken,
    required String id,
  }) =>
      _getJson('/v1/admin/catalog/experiences/${Uri.encodeComponent(id)}',
          accessToken: accessToken);

  Future<Map<String, dynamic>> adminTransitionCatalogExperience({
    required String accessToken,
    required String id,
    required Map<String, dynamic> body,
  }) =>
      _sendJson(
          '/v1/admin/catalog/experiences/${Uri.encodeComponent(id)}/transition',
          method: 'POST',
          accessToken: accessToken,
          body: body);

  Future<List<int>> adminGetCatalogIntakeCsvTemplate({
    required String accessToken,
  }) async {
    final res = await _http.get(
      _u('/v1/admin/catalog/intake/templates/csv'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception('/v1/admin/catalog/intake/templates/csv failed: ${res.statusCode}');
    }
    return res.bodyBytes;
  }

  Future<List<int>> adminGetCatalogIntakeXlsxTemplate({
    required String accessToken,
  }) async {
    final res = await _http.get(
      _u('/v1/admin/catalog/intake/templates/xlsx'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception('/v1/admin/catalog/intake/templates/xlsx failed: ${res.statusCode}');
    }
    return res.bodyBytes;
  }

  Future<Map<String, dynamic>> adminDryRunCatalogIntake({
    required String accessToken,
    required List<int> fileBytes,
    required String filename,
    List<int>? sourcesFileBytes,
    String? sourcesFilename,
    String? sourceLabel,
  }) async {
    final request = http.MultipartRequest(
      'POST',
      _u('/v1/admin/catalog/intake/dry-run'),
    );
    request.headers['Authorization'] = 'Bearer $accessToken';
    request.files.add(http.MultipartFile.fromBytes(
      'file',
      fileBytes,
      filename: filename,
    ));
    if (sourcesFileBytes != null) {
      request.files.add(http.MultipartFile.fromBytes(
        'sourcesFile',
        sourcesFileBytes,
        filename: sourcesFilename ?? 'sources.csv',
      ));
    }
    if (sourceLabel != null && sourceLabel.isNotEmpty) {
      request.fields['sourceLabel'] = sourceLabel;
    }
    final streamed = await _http.send(request);
    final res = await http.Response.fromStream(streamed);
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception('/v1/admin/catalog/intake/dry-run failed: ${res.statusCode}');
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> adminGetCatalogIntakeBatch({
    required String accessToken,
    required String batchId,
  }) =>
      _getJson(
        '/v1/admin/catalog/intake/batches/${Uri.encodeComponent(batchId)}',
        accessToken: accessToken,
      );

  Future<Map<String, dynamic>> adminApplyCatalogIntakeBatch({
    required String accessToken,
    required String batchId,
    Map<String, dynamic> body = const {},
  }) =>
      _sendJson(
        '/v1/admin/catalog/intake/batches/${Uri.encodeComponent(batchId)}/apply',
        method: 'POST',
        accessToken: accessToken,
        body: body,
      );

  Future<Map<String, dynamic>> adminListEnrichmentPermissions({
    required String accessToken,
  }) =>
      _getJson(
        '/v1/admin/catalog/enrichment/permissions',
        accessToken: accessToken,
      );

  Future<Map<String, dynamic>> adminCreateEnrichmentPermission({
    required String accessToken,
    required Map<String, dynamic> body,
  }) =>
      _sendJson(
        '/v1/admin/catalog/enrichment/permissions',
        method: 'POST',
        accessToken: accessToken,
        body: body,
      );

  Future<Map<String, dynamic>> adminListEnrichmentExcerpts({
    required String accessToken,
    required String id,
  }) =>
      _getJson(
        '/v1/admin/catalog/enrichment/permissions/${Uri.encodeComponent(id)}/excerpts',
        accessToken: accessToken,
      );

  Future<Map<String, dynamic>> adminRevokeEnrichmentPermission({
    required String accessToken,
    required String id,
  }) =>
      _sendJson(
        '/v1/admin/catalog/enrichment/permissions/${Uri.encodeComponent(id)}/revoke',
        method: 'POST',
        accessToken: accessToken,
        body: const {},
      );

  Future<Map<String, dynamic>> adminCreateEnrichmentExcerpt({
    required String accessToken,
    required Map<String, dynamic> body,
  }) =>
      _sendJson(
        '/v1/admin/catalog/enrichment/excerpts',
        method: 'POST',
        accessToken: accessToken,
        body: body,
      );

  Future<Map<String, dynamic>> adminPurgeExpiredEnrichmentExcerpts({
    required String accessToken,
  }) =>
      _sendJson(
        '/v1/admin/catalog/enrichment/excerpts/purge-expired',
        method: 'POST',
        accessToken: accessToken,
        body: const {},
      );

  Future<Map<String, dynamic>> adminStartEnrichmentJob({
    required String accessToken,
    required Map<String, dynamic> body,
  }) =>
      _sendJson(
        '/v1/admin/catalog/enrichment/jobs',
        method: 'POST',
        accessToken: accessToken,
        body: body,
      );

  Future<Map<String, dynamic>> adminGetEnrichmentJob({
    required String accessToken,
    required String id,
  }) =>
      _getJson(
        '/v1/admin/catalog/enrichment/jobs/${Uri.encodeComponent(id)}',
        accessToken: accessToken,
      );

  Future<Map<String, dynamic>> adminRetryEnrichmentJob({
    required String accessToken,
    required String id,
  }) =>
      _sendJson(
        '/v1/admin/catalog/enrichment/jobs/${Uri.encodeComponent(id)}/retry',
        method: 'POST',
        accessToken: accessToken,
        body: const {},
      );

  Future<Map<String, dynamic>> listStaffStayQuotes({
    required String accessToken,
    String? placeId,
  }) async {
    final query = placeId == null ? '' : '?placeId=${Uri.encodeQueryComponent(placeId)}';
    final response = await _http.get(
      _u('/v1/admin/hotel-quotes$query'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (response.statusCode != 200) {
      throw Exception('listStaffStayQuotes failed: ${response.statusCode}');
    }
    return jsonDecode(response.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> issueStaffStayQuote({
    required String accessToken,
    required Map<String, dynamic> body,
  }) =>
      _sendJson('/v1/admin/hotel-quotes', method: 'POST', accessToken: accessToken, body: body);

  Future<Map<String, dynamic>> reviseStaffStayQuote({
    required String accessToken,
    required String id,
    required Map<String, dynamic> body,
  }) =>
      _sendJson(
        '/v1/admin/hotel-quotes/${Uri.encodeComponent(id)}',
        method: 'PATCH',
        accessToken: accessToken,
        body: body,
      );

  Future<Map<String, dynamic>> listTravelerStayQuotes({required String accessToken}) async {
    final response = await _http.get(
      _u('/v1/trips/hotel-quotes'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (response.statusCode != 200) {
      throw Exception('listTravelerStayQuotes failed: ${response.statusCode}');
    }
    return jsonDecode(response.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getTravelerStayQuote({
    required String accessToken,
    required String id,
  }) async {
    final response = await _http.get(
      _u('/v1/trips/hotel-quotes/${Uri.encodeComponent(id)}'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (response.statusCode != 200) {
      throw Exception('getTravelerStayQuote failed: ${response.statusCode}');
    }
    return jsonDecode(response.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> acceptTravelerStayQuote({
    required String accessToken,
    required String id,
    required int revision,
  }) =>
      _sendJson(
        '/v1/trips/hotel-quotes/${Uri.encodeComponent(id)}/accept',
        method: 'POST',
        accessToken: accessToken,
        body: {'revision': revision},
      );

  Future<Map<String, dynamic>> _sendJson(
    String path, {
    required String method,
    required String accessToken,
    required Map<String, dynamic> body,
  }) async {
    final headers = <String, String>{
      'Authorization': 'Bearer $accessToken',
      'Content-Type': 'application/json',
    };
    late http.Response res;
    if (method == 'POST') {
      res = await _http.post(_u(path), headers: headers, body: jsonEncode(body));
    } else if (method == 'PATCH') {
      res = await _http.patch(_u(path), headers: headers, body: jsonEncode(body));
    } else if (method == 'PUT') {
      res = await _http.put(_u(path), headers: headers, body: jsonEncode(body));
    } else {
      throw Exception('Unsupported method $method');
    }
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception('$path failed: ${res.statusCode}');
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }
}
