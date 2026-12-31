import 'package:helm_api_client/helm_api_client.dart';

import '../build/trip_gen/booked_trip_view.dart';
import '../build/trip_gen/breathtaking_trip.dart';
import '../build/trip_gen/planner_strings.dart';
import '../build/trip_gen/trip_answers.dart';
import '../build/trip_gen/trip_demo_mode_screen.dart';
import '../build/trip_gen/trip_demo_pricing.dart';
import '../build/trip_gen/trip_mode_access.dart';
import '../build/trip_gen/trip_preview_draft.dart';
import '../build/trip_gen/trip_planner.dart';
import 'booking_timeline.dart';

/// A pending or succeeded refund closes balance collection on the server.
bool tripBookingHasRefund(DemoTripBooking booking) =>
    (booking.amountRefundedMinor ?? 0) > 0 ||
    (booking.refundPendingMinor ?? 0) > 0;

/// A refund or a supplier-cancelled service puts the earlier balance on hold.
bool tripBookingBalancePaused(DemoTripBooking booking) =>
    tripBookingHasRefund(booking) ||
    booking.services.any((service) => service.cancelled);

String _money(DemoTripBooking booking, int minor) =>
    '${booking.currency ?? 'EGP'} ${(minor / 100).toStringAsFixed(2)}';

List<String> tripBookingPaymentLines(DemoTripBooking booking) {
  if (tripBookingIsDemoCheckout(booking)) {
    return ['Demo total · ${formatDemoEgp(booking.quote.totalEgp)}'];
  }
  final total = booking.totalMinor;
  if (!_isPlannerBooking(booking) || total == null) return const [];
  String money(int minor) => _money(booking, minor);
  final paid = booking.amountPaidMinor;
  final remaining = paid == null ? null : total - paid;
  final due = booking.balanceDueDate;
  final pendingRefund = booking.refundPendingMinor ?? 0;
  final refunded = booking.amountRefundedMinor ?? 0;
  return [
    PlannerStrings.bilingual(
        'Trip total · ${money(total)}', 'إجمالي الرحلة · ${money(total)}'),
    if (booking.paymentStatus == 'deposit_paid' && paid != null)
      PlannerStrings.bilingual(
          'Deposit paid · ${money(paid)}', 'العربون المدفوع · ${money(paid)}'),
    if (pendingRefund > 0)
      PlannerStrings.bilingual('Pending refund · ${money(pendingRefund)}',
          'استرداد قيد التنفيذ · ${money(pendingRefund)}'),
    if (refunded > 0)
      PlannerStrings.bilingual(
          'Refunded · ${money(refunded)}', 'المبلغ المسترد · ${money(refunded)}'),
    if (remaining != null &&
        remaining > 0 &&
        booking.paymentStatus == 'deposit_paid' &&
        !tripBookingBalancePaused(booking))
      PlannerStrings.bilingual(
        'Remaining balance · ${money(remaining)}${due == null ? '' : ' · due by $due'}',
        'المبلغ المتبقي · ${money(remaining)}${due == null ? '' : ' · يُستحق في $due'}',
      ),
  ];
}

/// Traveler-facing primary CTA on the Trips booking detail (Trip Brief).
enum TripBriefPrimaryAction {
  /// Opens the existing Trip Mode / day companion for a confirmed booking.
  openTripMode,

  /// Pays the remaining Phuket planner balance after Operations confirmation.
  payBalance,
}

/// Editorial Trip Mode card state on paid Trip Brief.
///
/// Preparing: paid but not yet confirmed (or draft unreadable). Open: confirmed
/// with a parseable preview snapshot — same gate as [TripBriefPrimaryAction].
enum TripBriefTripModeState {
  preparing,
  open,
}

/// One substantiated upcoming stop or dated service for the brief header area.
class TripBriefUpcomingItem {
  const TripBriefUpcomingItem({
    required this.title,
    this.whenLabel,
    this.locationLabel,
    this.source = TripBriefUpcomingSource.itinerary,
  });

  final String title;
  final String? whenLabel;
  final String? locationLabel;
  final TripBriefUpcomingSource source;
}

enum TripBriefUpcomingSource { itinerary, service }

/// Read-model for the Trips booking detail “Trip Brief & Readiness” layout.
class TripBrief {
  const TripBrief({
    required this.destinationLabel,
    required this.datesLabel,
    required this.statusLabel,
    required this.pendingExplanation,
    required this.primaryAction,
    required this.tripModeState,
    required this.nextUpcoming,
    required this.itineraryDays,
    required this.services,
  });

  /// Destination when constraints/plan can substantiate it; otherwise null.
  final String? destinationLabel;

  /// Trip dates when answers or confirmed stay details provide them.
  final String? datesLabel;

  /// Reuses [bookingPhaseLabel].
  final String statusLabel;

  /// Plain-language note when Helm is handling work and the traveler has no CTA.
  final String? pendingExplanation;

  /// At most one primary action the traveler can take from this screen.
  final TripBriefPrimaryAction? primaryAction;

  /// Paid Trip Brief always surfaces Trip Mode; [open] only when confirmed.
  final TripBriefTripModeState tripModeState;

  final TripBriefUpcomingItem? nextUpcoming;

  /// Full itinerary days when a preview snapshot is parseable; empty otherwise.
  final List<TripPreviewDay> itineraryDays;

  final List<TripBriefService> services;
}

class TripBriefService {
  const TripBriefService({
    required this.service,
    required this.label,
    required this.statusLabel,
    required this.detailLines,
    this.attentionAction,
    this.lastUpdatedLabel,
    this.showContactHelm = false,
  });

  final DemoBookingService service;
  final String label;
  final String statusLabel;
  final List<String> detailLines;
  final String? attentionAction;
  final String? lastUpdatedLabel;
  final bool showContactHelm;
}

TripBrief buildTripBrief(
  DemoTripBooking booking, {
  DateTime? now,
  TripPreviewDraftSnapshot? snapshot,
}) {
  final resolved = snapshot ?? tryParseTripPreviewDraft(booking.constraints);
  final plan = resolved == null ? null : planFromTripPreviewDraft(resolved);
  final clock = now ?? DateTime.now();
  final stayZone = tripBriefStayTimeZone(booking, resolved);
  // Pickup clocks belong to the trip destination, not the viewer's device.
  final pickupZone = stayZone;

  final destination = _destinationLabel(booking, resolved, plan);
  final dates = _datesLabel(booking, resolved, stayZone);
  final needsAttention =
      booking.services.any((service) => service.status == 'needs_attention');
  final tripReady = booking.status == 'confirmed';
  final canViewItinerary = tripModeAccessible(booking) &&
      (booking.bookingKind == 'bali_stay_mock'
          ? BreathtakingTrip.fromBooking(booking) != null
          : _isPlannerBooking(booking)
              ? phuketBookingTripModeDays(
                    booking.constraints,
                    hasInternationalFlights: booking.services
                        .any((service) => service.kind == 'flights'),
                    services: booking.services,
                  ).isNotEmpty
              : resolved != null);

  final hasRefund = tripBookingHasRefund(booking);
  final canPayBalance = _isPlannerBooking(booking) &&
      !tripBookingBalancePaused(booking) &&
      (booking.canPayBalance ??
          (booking.paymentStatus == 'deposit_paid' &&
              tripReady &&
              (booking.balanceMinor ?? 0) > 0 &&
              ((booking.totalMinor ?? 0) - (booking.amountPaidMinor ?? 0)) >
                  0));

  final confirmedCount =
      booking.services.where((service) => service.status == 'confirmed').length;
  final serviceCount = booking.services.length;

  String? pendingExplanation;
  if (hasRefund && _isPlannerBooking(booking)) {
    final pending = booking.refundPendingMinor ?? 0;
    pendingExplanation = pending > 0
        ? 'HELM is refunding ${_money(booking, pending)} to your payment '
            'method. The earlier balance is no longer due. HELM will contact '
            'you about next steps.'
        : 'HELM refunded ${_money(booking, booking.amountRefundedMinor ?? 0)} '
            'to your payment method. The earlier balance is no longer due. '
            'HELM will contact you about next steps.';
  } else if (tripBookingBalancePaused(booking) &&
      booking.paymentStatus == 'deposit_paid') {
    pendingExplanation = 'A booked service was cancelled, so the earlier '
        'balance is on hold. HELM will contact you about next steps.';
  } else if (canPayBalance) {
    final currency = booking.currency ?? 'EGP';
    final remaining =
        (booking.totalMinor ?? 0) - (booking.amountPaidMinor ?? 0);
    final due = booking.balanceDueDate;
    pendingExplanation = due == null
        ? 'Your itinerary is confirmed. Pay the remaining $currency '
            '${(remaining / 100).toStringAsFixed(2)} to finish payment.'
        : 'Your itinerary is confirmed. Pay the remaining $currency '
            '${(remaining / 100).toStringAsFixed(2)} by $due.';
  } else if (booking.paymentStatus == 'deposit_paid' && !tripReady) {
    pendingExplanation =
        'Deposit received — Operations is confirming your services '
        '($confirmedCount of $serviceCount confirmed).';
  } else if (!tripReady && !needsAttention) {
    pendingExplanation =
        'Helm is confirming your remaining services. There is nothing you need '
        'to do right now — this trip will update when confirmations are ready.';
  } else if (!tripReady && needsAttention) {
    pendingExplanation =
        'Helm is still booking this trip. One or more services below need your '
        'attention before they can be confirmed.';
  }

  // When balance remains after Ops confirmation, show Pay balance as the
  // Trip Brief primary control; Open Trip Mode stays on the companion card.
  TripBriefPrimaryAction? primary;
  if (canPayBalance) {
    primary = TripBriefPrimaryAction.payBalance;
  } else if (canViewItinerary) {
    primary = TripBriefPrimaryAction.openTripMode;
  }
  final tripModeState = canViewItinerary
      ? TripBriefTripModeState.open
      : TripBriefTripModeState.preparing;

  final services = [
    for (final service in booking.services)
      if (_includeService(service, booking))
        TripBriefService(
          service: service,
          label: tripBriefServiceLabel(service, booking: booking),
          statusLabel: tripBriefServiceStatusLabel(service),
          detailLines: tripBriefServiceDetailLines(service,
              stayZone: stayZone, pickupZone: pickupZone, booking: booking),
          attentionAction: service.status == 'needs_attention'
              ? tripBriefAttentionAction(service)
              : null,
          lastUpdatedLabel: _lastUpdatedLabel(service, stayZone),
          showContactHelm: service.status == 'needs_attention',
        ),
  ];

  final itineraryDays = plan == null
      ? const <TripPreviewDay>[]
      : bookedTripDays(resolved!, plan);

  return TripBrief(
    destinationLabel: destination,
    datesLabel: dates,
    statusLabel: bookingPhaseLabel(booking),
    pendingExplanation: pendingExplanation,
    primaryAction: primary,
    tripModeState: tripModeState,
    nextUpcoming: _nextUpcoming(
      booking: booking,
      days: itineraryDays,
      answers: resolved?.answers,
      now: clock,
      stayZone: stayZone,
      pickupZone: pickupZone,
    ),
    itineraryDays: itineraryDays,
    services: services,
  );
}

String tripBriefPrimaryActionLabel(
  TripBriefPrimaryAction action, {
  DemoTripBooking? booking,
}) {
  switch (action) {
    case TripBriefPrimaryAction.openTripMode:
      return 'Open Trip Mode';
    case TripBriefPrimaryAction.payBalance:
      if (booking == null) return 'Pay balance';
      final currency = booking.currency ?? 'EGP';
      final remaining =
          (booking.totalMinor ?? 0) - (booking.amountPaidMinor ?? 0);
      final amount = '$currency ${(remaining / 100).toStringAsFixed(2)}';
      final due = booking.balanceDueDate;
      return due == null ? 'Pay $amount' : 'Pay $amount by $due';
  }
}

/// A Bali stay without confirmed details is named from [booking]'s accepted
/// checkout snapshot, or "Hotel stay" when the snapshot has no name.
String tripBriefServiceLabel(DemoBookingService service,
    {DemoTripBooking? booking}) {
  if (service.details['label'] case final String label when label.startsWith('Sample ')) {
    return label;
  }
  switch (service.kind) {
    case 'flights':
    case 'domestic_flights':
      final from = tripBriefFlightAirportCode(service, booking, departure: true);
      final to = tripBriefFlightAirportCode(service, booking, departure: false);
      if (from != null && to != null) {
        final prefix =
            service.kind == 'domestic_flights' ? 'Domestic flight' : 'Flight';
        return '$prefix · $from → $to';
      }
      return service.kind == 'domestic_flights' ? 'Domestic flights' : 'Flights';
    case 'stay':
      final named = _stringDetail(service.details, 'property') ??
          _stringDetail(service.details, 'propertyName');
      if (named == null && booking?.bookingKind == 'bali_stay_mock') {
        final accepted = tripBriefAcceptedStayName(booking!, service);
        return accepted == null ? 'Hotel stay' : 'Accommodation · $accepted';
      }
      final property = named ?? service.lodgingSlug;
      final area = _stringDetail(service.details, 'areaLabel');
      if (property != null && area != null) {
        return 'Accommodation · $property ($area)';
      }
      if (property != null) return 'Accommodation · $property';
      return 'Accommodation';
    case 'activity':
      final name = _stringDetail(service.details, 'activityName') ??
          service.activitySlug ??
          'Activity';
      return 'Activity · $name';
    case 'transfers':
      return 'Airport transfers';
    default:
      return service.kind;
  }
}

/// The property name [booking]'s checkout snapshot accepted for [service].
String? tripBriefAcceptedStayName(
    DemoTripBooking booking, DemoBookingService service) {
  final itinerary = booking.constraints['itinerary'];
  final schedule = itinerary is Map ? itinerary['schedule'] : null;
  if (schedule is! List) return null;
  final stays = [
    for (final entry in schedule)
      if (entry is Map && entry['role'] == 'accommodation') entry,
  ];
  final slug = service.lodgingSlug;
  for (final entry in stays) {
    if (slug != null && slug != 'bali-stay-${entry['accommodationUnitId']}') {
      continue;
    }
    if (slug == null && stays.length != 1) return null;
    final label = entry['label'];
    if (label is String && label.trim().isNotEmpty) return label.trim();
    return null;
  }
  return null;
}

String tripBriefServiceStatusLabel(DemoBookingService service) {
  switch (service.status) {
    case 'confirmed':
      return 'Confirmed';
    case 'needs_attention':
      return 'Needs attention';
    default:
      return 'Pending';
  }
}

/// Traveler-facing attention guidance for a service that needs attention.
///
/// When [DemoBookingService.attentionNote] is present, returns that note once
/// with its original wording and punctuation. Does not append another period.
/// When the note is missing, returns clear fallback guidance (Contact Helm
/// remains a separate control on Trip Brief).
String tripBriefAttentionAction(DemoBookingService service) {
  final note = service.attentionNote?.trim();
  if (note == null || note.isEmpty) {
    return 'Helm needs a bit more information for this service. Use Contact '
        'Helm to message the team in the app.';
  }
  return note;
}

String tripBriefSupportStarter(DemoBookingService service) {
  switch (service.kind) {
    case 'transfers':
      return 'I need help with my airport transfer.';
    case 'stay':
      return 'I need help with my accommodation.';
    case 'flights':
      return 'I need help with my flights.';
    case 'domestic_flights':
      return 'I need help with my domestic flights.';
    case 'activity':
      final name = _stringDetail(service.details, 'activityName') ??
          service.activitySlug ??
          'activity';
      return 'I need help with my $name.';
    default:
      return 'I need help with my ${tripBriefServiceLabel(service).toLowerCase()}.';
  }
}

/// Human-readable detail lines from confirmed (or otherwise exposed) service data.
///
/// Only emits lines for keys the booking payload actually contains. Does not
/// invent times, places, or references.
///
/// Stay check-in and check-out use [stayZone] when the property zone is known.
/// Transfer pickups use [pickupZone] when given, otherwise the viewer's zone.
/// Flight times use the departure or arrival airport zone when it can be
/// determined from [service] or [booking].
List<String> tripBriefServiceDetailLines(
  DemoBookingService service, {
  TripBriefStayTimeZone? stayZone,
  TripBriefStayTimeZone? pickupZone,
  DemoTripBooking? booking,
}) {
  if (service.details.isEmpty) return const [];
  final lines = <String>[];

  void add(String label, String? value) {
    final trimmed = value?.trim();
    if (trimmed == null || trimmed.isEmpty) return;
    lines.add('$label: $trimmed');
  }

  void addStayWhen(String label, String? raw) {
    final formatted = _formatStayDateTime(raw, stayZone);
    if (formatted == null) return;
    lines.add('$label: $formatted');
  }

  switch (service.kind) {
    case 'flights':
    case 'domestic_flights':
      add('Airline', _stringDetail(service.details, 'airline'));
      add('Flight', _stringDetail(service.details, 'flightNumber'));
      final departure = formatTripBriefFlightDateTime(
        _stringDetail(service.details, 'departureAt'),
        airportCode: tripBriefFlightAirportCode(
          service,
          booking,
          departure: true,
        ),
        timeZoneId: _stringDetail(service.details, 'departureTimeZone'),
      );
      if (departure != null) lines.add('Departs: $departure');
      final arrival = formatTripBriefFlightDateTime(
        _stringDetail(service.details, 'arrivalAt'),
        airportCode: tripBriefFlightAirportCode(
          service,
          booking,
          departure: false,
        ),
        timeZoneId: _stringDetail(service.details, 'arrivalTimeZone'),
      );
      if (arrival != null) lines.add('Arrives: $arrival');
      add('Reference', _stringDetail(service.details, 'bookingReference'));
      break;
    case 'stay':
      add(
        'Property',
        _stringDetail(service.details, 'property') ??
            _stringDetail(service.details, 'propertyName'),
      );
      add('Room', _stringDetail(service.details, 'room'));
      addStayWhen('Check-in', _stringDetail(service.details, 'checkInAt'));
      addStayWhen('Check-out', _stringDetail(service.details, 'checkOutAt'));
      add(
        'Reference',
        _stringDetail(service.details, 'reservationReference'),
      );
      break;
    case 'activity':
      add('Activity', _stringDetail(service.details, 'activityName'));
      add('Time', _stringDetail(service.details, 'time'));
      add('Meeting point', _stringDetail(service.details, 'meetingPoint'));
      add('Provider', _stringDetail(service.details, 'provider'));
      break;
    case 'transfers':
      add('Pickup', _stringDetail(service.details, 'pickup'));
      add('Drop-off', _stringDetail(service.details, 'dropoff'));
      final pickupAt = _formatStayDateTime(
          _stringDetail(service.details, 'pickupAt'), pickupZone);
      if (pickupAt != null) lines.add('Pickup time: $pickupAt');
      add('Contact', _stringDetail(service.details, 'providerContact'));
      add(
        'Reference',
        _stringDetail(service.details, 'confirmationReference'),
      );
      break;
    default:
      for (final entry in service.details.entries) {
        final value = entry.value;
        if (value == null) continue;
        final text = value.toString().trim();
        if (text.isEmpty) continue;
        lines.add('${entry.key}: $text');
      }
  }

  return lines;
}

/// Formats an ISO-8601 timestamp for display in the traveler's local zone.
///
/// Returns null when [raw] is missing or not a valid datetime — never fabricates.
String? formatTripBriefDateTime(String? raw) {
  if (raw == null || raw.trim().isEmpty) return null;
  final parsed = DateTime.tryParse(raw.trim());
  if (parsed == null) return null;
  final local = parsed.toLocal();
  final date = _formatDate(local);
  final time = _formatTime(local);
  return '$date · $time local';
}

/// Formats a flight timestamp in the airport's local time.
///
/// Uses [airportCode] or [timeZoneId] when they identify a known airport zone.
/// Otherwise uses the offset recorded on [raw]. Legacy timestamps whose zone
/// cannot be determined keep their written clock and label that zone
/// explicitly. Returns null when [raw] is missing or malformed.
String? formatTripBriefFlightDateTime(
  String? raw, {
  String? airportCode,
  String? timeZoneId,
}) {
  final parsed = _parseTripBriefInstant(raw);
  if (parsed == null) return null;
  final zone = _flightDisplayZone(
    utc: parsed.utc,
    airportCode: airportCode ?? _airportCodeForTimeZone(timeZoneId),
  );
  if (zone != null) {
    final wall = parsed.explicitZone ? parsed.utc.add(zone.offset) : parsed.wall;
    return '${_formatDate(wall)} · ${_formatTime(wall)} ${zone.label}';
  }
  if (parsed.explicitZone) {
    return '${_formatDate(parsed.wall)} · ${_formatTime(parsed.wall)} '
        '${_explicitZoneLabel(parsed.recordedOffset!)}';
  }
  return '${_formatDate(parsed.wall)} · ${_formatTime(parsed.wall)} '
      'unspecified time zone';
}

/// IATA code for a flight departure or arrival, when the booking recorded one.
String? tripBriefFlightAirportCode(
  DemoBookingService service,
  DemoTripBooking? booking, {
  required bool departure,
}) {
  final details = service.details;
  final keys = departure
      ? const [
          'departureAirport',
          'departureAirportCode',
          'origin',
          'originCode',
          'from',
        ]
      : const [
          'arrivalAirport',
          'arrivalAirportCode',
          'destination',
          'destinationCode',
          'to',
        ];
  for (final key in keys) {
    final code = _iataCode(details[key]);
    if (code != null) return code;
  }
  final zoneId = _stringDetail(
    details,
    departure ? 'departureTimeZone' : 'arrivalTimeZone',
  );
  final fromZone = _airportCodeForTimeZone(zoneId);
  if (fromZone != null) return fromZone;
  // A bundled label can mention a different leg from the one with these times.
  final flightNumber = _stringDetail(details, 'flightNumber')?.toUpperCase();
  final label = _stringDetail(details, 'label')?.toUpperCase();
  final route = (flightNumber == null
          ? null
          : RegExp(r'^MOCK-([A-Z]{3})-([A-Z]{3})$').firstMatch(flightNumber)) ??
      (label == null
          ? null
          : RegExp(
              r'^(?:(?:SAMPLE )?FLIGHT\s*\u00b7\s*)?([A-Z]{3})\s*(?:\u2192|->|-)\s*([A-Z]{3})$',
            ).firstMatch(label));
  if (route != null) return route.group(departure ? 1 : 2);
  if (booking == null) return null;
  return _bookingFlightAirportCode(booking, service, departure: departure);
}

/// Fixed UTC offset for the property's destination.
typedef TripBriefStayTimeZone = ({String label, Duration offset});

const _baliTime = (label: 'Bali time', offset: Duration(hours: 8));
const _thailandTime = (label: 'Thailand time', offset: Duration(hours: 7));
const _istanbulTime = (label: 'Istanbul time', offset: Duration(hours: 3));

/// Zone for stay times on [booking]. None of these destinations observe
/// daylight saving, so a fixed offset is exact. Null when the destination is
/// unknown.
TripBriefStayTimeZone? tripBriefStayTimeZone(
  DemoTripBooking booking,
  TripPreviewDraftSnapshot? snapshot,
) {
  if (booking.constraints['expansionDemo'] == true) return _thailandTime;
  switch (booking.bookingKind) {
    case 'phuket_planner':
    case 'thailand_combo':
      return _thailandTime;
    case 'bali_stay_mock':
      return _baliTime;
  }
  final resolved = snapshot ?? tryParseTripPreviewDraft(booking.constraints);
  if (resolved == null) return null;
  return switch (resolved.answers.destination) {
    TripDestinationChoice.ubud || TripDestinationChoice.surprise => _baliTime,
    TripDestinationChoice.thailand => _thailandTime,
    TripDestinationChoice.istanbul => _istanbulTime,
  };
}

/// Formats an ISO-8601 timestamp as wall time in [zone], whatever the
/// viewer's zone. Returns null when [raw] is missing or invalid.
String? formatTripBriefPropertyDateTime(
  String? raw,
  TripBriefStayTimeZone zone,
) {
  if (raw == null || raw.trim().isEmpty) return null;
  final parsed = DateTime.tryParse(raw.trim());
  if (parsed == null) return null;
  final wall = parsed.toUtc().add(zone.offset);
  return '${_formatDate(wall)} · ${_formatTime(wall)} ${zone.label}';
}

String? _formatStayDateTime(String? raw, TripBriefStayTimeZone? zone) =>
    zone == null
        ? formatTripBriefDateTime(raw)
        : formatTripBriefPropertyDateTime(raw, zone);

String? formatTripBriefDateOnly(DateTime? date) {
  if (date == null) return null;
  return _formatDate(DateTime(date.year, date.month, date.day));
}

// --- internals -------------------------------------------------------------

bool _includeService(DemoBookingService service, DemoTripBooking booking) {
  // Transfers appear only when the booking actually includes that service row.
  if (service.kind == 'transfers') {
    return booking.services
        .any((s) => s.id == service.id && s.kind == 'transfers');
  }
  return true;
}

String? _destinationLabel(
  DemoTripBooking booking,
  TripPreviewDraftSnapshot? snapshot,
  TripPreviewPlan? plan,
) {
  if (plan != null) return bookedTripDestinationLabel(snapshot!, plan);
  if (booking.constraints['expansionDemo'] == true) return 'Thailand sample trip';
  if (booking.bookingKind == 'thailand_combo') return 'Thailand';
  if (snapshot != null) {
    return destinationChoiceLabel(snapshot.answers.destination);
  }
  final title = booking.title?.trim();
  if (title != null && title.isNotEmpty) {
    // Title alone is not a reliable destination; leave blank rather than guess.
  }
  return null;
}

String? _datesLabel(
  DemoTripBooking booking,
  TripPreviewDraftSnapshot? snapshot,
  TripBriefStayTimeZone? stayZone,
) {
  final itinerary = booking.constraints['itinerary'];
  if (_isPlannerBooking(booking) && itinerary is Map) {
    final start = DateTime.tryParse(itinerary['selectedCheckIn']?.toString() ?? '');
    final end = DateTime.tryParse(itinerary['selectedCheckOut']?.toString() ?? '');
    if (start != null && end != null) {
      return '${formatTripBriefDateOnly(start)} – ${formatTripBriefDateOnly(end)}';
    }
  }
  final answers = snapshot?.answers;
  if (answers != null) {
    switch (answers.dateMode) {
      case TripDateMode.exactDates:
        final start = formatTripBriefDateOnly(answers.exactStartDate);
        final end = formatTripBriefDateOnly(answers.exactEndDate);
        if (start != null && end != null) return '$start – $end';
        if (start != null) return 'From $start';
        if (end != null) return 'Until $end';
        break;
      case TripDateMode.flexibleRange:
        final start = formatTripBriefDateOnly(answers.flexibleStartDate);
        final end = formatTripBriefDateOnly(answers.flexibleEndDate);
        if (start != null && end != null) {
          return 'Flexible · $start – $end';
        }
        if (start != null) return 'Flexible from $start';
        if (end != null) return 'Flexible until $end';
        break;
      case TripDateMode.preferredMonth:
        final month = answers.preferredMonth;
        if (month != null && month >= 1 && month <= 12) {
          const names = <String>[
            'January',
            'February',
            'March',
            'April',
            'May',
            'June',
            'July',
            'August',
            'September',
            'October',
            'November',
            'December',
          ];
          return 'Preferred · ${names[month - 1]}';
        }
        break;
      case TripDateMode.nightsOnly:
        final nights = answers.nights;
        if (nights != null) {
          return '$nights night${nights == 1 ? '' : 's'}';
        }
        break;
    }
  }

  // Fall back to confirmed stay check-in/out when answers have no dates.
  for (final service in booking.services) {
    if (service.kind != 'stay' || service.status != 'confirmed') continue;
    final checkIn = _formatStayDateTime(
      _stringDetail(service.details, 'checkInAt'),
      stayZone,
    );
    final checkOut = _formatStayDateTime(
      _stringDetail(service.details, 'checkOutAt'),
      stayZone,
    );
    if (checkIn != null && checkOut != null) {
      return '$checkIn → $checkOut';
    }
  }
  return null;
}

String? _lastUpdatedLabel(
  DemoBookingService service,
  TripBriefStayTimeZone? stayZone,
) {
  final raw = service.confirmedAt?.trim();
  if (raw == null || raw.isEmpty) return null;
  final formatted = _formatStayDateTime(raw, stayZone);
  if (formatted == null) return null;
  return 'Updated $formatted';
}

TripBriefUpcomingItem? _nextUpcoming({
  required DemoTripBooking booking,
  required List<TripPreviewDay> days,
  required TripAnswers? answers,
  required DateTime now,
  required TripBriefStayTimeZone? stayZone,
  required TripBriefStayTimeZone? pickupZone,
}) {
  final candidates = <({DateTime at, TripBriefUpcomingItem item})>[];

  for (final service in booking.services) {
    if (service.status != 'confirmed') continue;
    final dated = _serviceDatedEvent(service, booking, stayZone, pickupZone);
    if (dated == null) continue;
    candidates.add(dated);
  }

  final start = answers?.exactStartDate;
  if (start != null && days.isNotEmpty) {
    final tripStart = DateTime(start.year, start.month, start.day);
    for (final day in days) {
      if (day.stops.isEmpty) continue;
      final dayDate = tripStart.add(Duration(days: day.dayNumber - 1));
      final first = day.stops.first;
      candidates.add((
        at: dayDate,
        item: TripBriefUpcomingItem(
          title: first.place.nameEn,
          whenLabel: 'Day ${day.dayNumber} · ${_formatDate(dayDate)}',
          locationLabel: null,
          source: TripBriefUpcomingSource.itinerary,
        ),
      ));
    }
  }

  if (candidates.isEmpty) {
    // Without absolute dates, surface the first itinerary stop as context only
    // when the trip is not clearly in the past.
    if (days.isEmpty) return null;
    final end = answers?.exactEndDate;
    if (end != null && end.isBefore(DateTime(now.year, now.month, now.day))) {
      return null;
    }
    for (final day in days) {
      if (day.stops.isEmpty) continue;
      final first = day.stops.first;
      return TripBriefUpcomingItem(
        title: first.place.nameEn,
        whenLabel: 'Day ${day.dayNumber}',
        source: TripBriefUpcomingSource.itinerary,
      );
    }
    return null;
  }

  candidates.sort((a, b) => a.at.compareTo(b.at));
  final startOfToday = DateTime(now.year, now.month, now.day);
  for (final candidate in candidates) {
    if (!candidate.at.isBefore(startOfToday)) return candidate.item;
  }
  // All dated items are in the past — do not invent a next action.
  return null;
}

({DateTime at, TripBriefUpcomingItem item})? _serviceDatedEvent(
  DemoBookingService service,
  DemoTripBooking booking,
  TripBriefStayTimeZone? stayZone,
  TripBriefStayTimeZone? pickupZone,
) {
  switch (service.kind) {
    case 'flights':
    case 'domestic_flights':
      final raw = _stringDetail(service.details, 'departureAt');
      final at = _parseDateTime(raw);
      if (at == null) return null;
      final airline = _stringDetail(service.details, 'airline');
      final flight = _stringDetail(service.details, 'flightNumber');
      final title = [
        if (airline != null) airline,
        if (flight != null) flight,
      ].join(' ');
      return (
        at: at,
        item: TripBriefUpcomingItem(
          title: title.isEmpty ? tripBriefServiceLabel(service) : title,
          whenLabel: formatTripBriefFlightDateTime(
            raw,
            airportCode: tripBriefFlightAirportCode(
              service,
              booking,
              departure: true,
            ),
            timeZoneId: _stringDetail(service.details, 'departureTimeZone'),
          ),
          source: TripBriefUpcomingSource.service,
        ),
      );
    case 'stay':
      final raw = _stringDetail(service.details, 'checkInAt');
      final at = _parseDateTime(raw);
      if (at == null) return null;
      final property = _stringDetail(service.details, 'property');
      return (
        at: at,
        item: TripBriefUpcomingItem(
          title: property ?? tripBriefServiceLabel(service),
          whenLabel: _formatStayDateTime(raw, stayZone),
          locationLabel: property,
          source: TripBriefUpcomingSource.service,
        ),
      );
    case 'transfers':
      final raw = _stringDetail(service.details, 'pickupAt');
      final at = _parseDateTime(raw);
      if (at == null) return null;
      final pickup = _stringDetail(service.details, 'pickup');
      final dropoff = _stringDetail(service.details, 'dropoff');
      final route = [
        if (pickup != null) pickup,
        if (dropoff != null) dropoff,
      ].join(' → ');
      return (
        at: at,
        item: TripBriefUpcomingItem(
          title: route.isEmpty ? tripBriefServiceLabel(service) : route,
          whenLabel: _formatStayDateTime(raw, pickupZone),
          locationLabel: pickup,
          source: TripBriefUpcomingSource.service,
        ),
      );
    case 'activity':
      // Activity "time" is a free-text local clock, not a dated instant.
      return null;
    default:
      return null;
  }
}

String? _stringDetail(Map<String, dynamic> details, String key) {
  final value = details[key];
  if (value is String) {
    final trimmed = value.trim();
    return trimmed.isEmpty ? null : trimmed;
  }
  return null;
}

DateTime? _parseDateTime(String? raw) {
  if (raw == null || raw.trim().isEmpty) return null;
  return DateTime.tryParse(raw.trim());
}

class _TripBriefInstant {
  const _TripBriefInstant({
    required this.utc,
    required this.wall,
    required this.explicitZone,
    this.recordedOffset,
  });

  final DateTime utc;
  final DateTime wall;
  final bool explicitZone;
  final Duration? recordedOffset;
}

final _isoZoneSuffix = RegExp(r'(Z|[+-]\d{2}:?\d{2})$');

_TripBriefInstant? _parseTripBriefInstant(String? raw) {
  if (raw == null || raw.trim().isEmpty) return null;
  final text = raw.trim();
  final parsed = DateTime.tryParse(text);
  if (parsed == null) return null;
  final match = _isoZoneSuffix.firstMatch(text);
  if (match == null) {
    return _TripBriefInstant(
      utc: parsed.toUtc(),
      wall: DateTime(
        parsed.year,
        parsed.month,
        parsed.day,
        parsed.hour,
        parsed.minute,
        parsed.second,
      ),
      explicitZone: false,
    );
  }
  final offset = _offsetFromSuffix(match.group(1)!);
  if (offset == null) return null;
  final utc = parsed.toUtc();
  return _TripBriefInstant(
    utc: utc,
    wall: utc.add(offset),
    explicitZone: true,
    recordedOffset: offset,
  );
}

Duration? _offsetFromSuffix(String suffix) {
  if (suffix == 'Z') return Duration.zero;
  final sign = suffix.startsWith('-') ? -1 : 1;
  final digits = suffix.substring(1).replaceAll(':', '');
  if (digits.length != 4) return null;
  final hours = int.tryParse(digits.substring(0, 2));
  final minutes = int.tryParse(digits.substring(2, 4));
  if (hours == null || minutes == null) return null;
  return Duration(hours: sign * hours, minutes: sign * minutes);
}

TripBriefStayTimeZone? _flightDisplayZone({
  required DateTime utc,
  String? airportCode,
}) {
  return tripBriefAirportTimeZone(airportCode, utc);
}

/// Zone for a known HELM airport. Cairo uses Egypt daylight saving; the
/// Thailand, Bali, and Istanbul airports in this map do not.
TripBriefStayTimeZone? tripBriefAirportTimeZone(String? code, DateTime utc) {
  switch (code?.trim().toUpperCase()) {
    case 'CAI':
      return (label: 'Cairo time', offset: _cairoOffset(utc));
    case 'BKK':
    case 'DMK':
    case 'HKT':
      return _thailandTime;
    case 'DPS':
      return _baliTime;
    case 'IST':
      return _istanbulTime;
  }
  return null;
}

String? _airportCodeForTimeZone(String? timeZoneId) {
  switch (timeZoneId?.trim()) {
    case 'Africa/Cairo':
      return 'CAI';
    case 'Asia/Bangkok':
      return 'BKK';
    case 'Asia/Makassar':
      return 'DPS';
    case 'Europe/Istanbul':
      return 'IST';
  }
  return null;
}

String? _bookingFlightAirportCode(
  DemoTripBooking booking,
  DemoBookingService service, {
  required bool departure,
}) {
  // Booking-level origin/destination belongs to the trip, not to every leg.
  // A pending international flight still counts, so a confirmed domestic
  // service cannot inherit Cairo as its departure airport.
  final flights = booking.services
      .where((row) => row.kind == 'flights' || row.kind == 'domestic_flights')
      .toList();
  if (flights.length != 1 || flights.single.id != service.id) return null;
  if (service.kind == 'domestic_flights') return null;
  if (departure) {
    return _iataCode(booking.constraints['departureAirportCode']) ??
        _nestedAirportCode(booking.constraints, 'departureAirportCode');
  }
  return _iataCode(booking.constraints['arrivalAirportCode']) ??
      _nestedAirportCode(booking.constraints, 'arrivalAirportCode');
}

String? _nestedAirportCode(Map<String, dynamic> constraints, String key) {
  for (final value in constraints.values) {
    if (value is Map) {
      final direct = _iataCode(value[key]);
      if (direct != null) return direct;
      final nested = value['answers'] ?? value['request'];
      if (nested is Map) {
        final code = _iataCode(nested[key]);
        if (code != null) return code;
      }
    }
  }
  return null;
}

String? _iataCode(Object? value) {
  if (value is! String) return null;
  final code = value.trim().toUpperCase();
  return RegExp(r'^[A-Z]{3}$').hasMatch(code) ? code : null;
}

/// Egypt daylight saving: last Friday of April through last Thursday of October.
Duration _cairoOffset(DateTime utc) {
  final year = utc.year;
  final dstStartDay = _lastWeekdayOfMonth(year, 4, DateTime.friday);
  final dstEndDay = _lastWeekdayOfMonth(year, 10, DateTime.thursday);
  final startUtc = DateTime.utc(year, 4, dstStartDay).subtract(
    const Duration(hours: 2),
  );
  final endUtc = DateTime.utc(year, 10, dstEndDay, 21);
  if (!utc.isBefore(startUtc) && utc.isBefore(endUtc)) {
    return const Duration(hours: 3);
  }
  return const Duration(hours: 2);
}

int _lastWeekdayOfMonth(int year, int month, int weekday) {
  final lastDay = DateTime.utc(year, month + 1, 0).day;
  for (var day = lastDay; day >= 1; day--) {
    if (DateTime.utc(year, month, day).weekday == weekday) return day;
  }
  return lastDay;
}

String _explicitZoneLabel(Duration offset) {
  if (offset == Duration.zero) return 'UTC';
  final sign = offset.isNegative ? '-' : '+';
  final total = offset.inMinutes.abs();
  final hours = (total ~/ 60).toString().padLeft(2, '0');
  final minutes = (total % 60).toString().padLeft(2, '0');
  return 'UTC$sign$hours:$minutes';
}

String _formatDate(DateTime date) {
  const months = <String>[
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return '${months[date.month - 1]} ${date.day}, ${date.year}';
}

String _formatTime(DateTime date) {
  final hour = date.hour;
  final minute = date.minute.toString().padLeft(2, '0');
  final period = hour >= 12 ? 'PM' : 'AM';
  final hour12 = hour % 12 == 0 ? 12 : hour % 12;
  return '$hour12:$minute $period';
}


bool _isPlannerBooking(DemoTripBooking booking) =>
    booking.bookingKind == 'phuket_planner' || booking.bookingKind == 'thailand_combo';
