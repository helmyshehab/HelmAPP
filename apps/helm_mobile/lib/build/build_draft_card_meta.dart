import 'package:helm_api_client/helm_api_client.dart';

import 'draft_title_patch.dart';
import 'trip_gen/trip_answers.dart';
import 'trip_gen/trip_preview_draft.dart';

const _monthShort = <String>[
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

/// Human-readable "Updated …" line from a draft `updatedAt` ISO timestamp.
///
/// Uses the UTC calendar date so the label stays stable across time zones.
/// Returns null when the timestamp cannot be parsed.
String? formatDraftUpdatedLabel(String rawUpdatedAt) {
  final parsed = DateTime.tryParse(rawUpdatedAt.trim());
  if (parsed == null) return null;
  final utc = parsed.toUtc();
  if (utc.month < 1 || utc.month > 12) return null;
  return 'Updated ${utc.day} ${_monthShort[utc.month - 1]} ${utc.year}';
}

/// Destination / nights / travel-window line from verified preview answers.
///
/// Reads only the `answers` object inside a known preview constraint kind.
/// Does not invent dates, join catalog covers, or require itinerary/selections.
String? formatDraftTravelMeta(TripDraft draft) {
  final answers = _previewAnswers(draft.constraints);
  if (answers == null) return null;

  final destination = _parseDestination(answers['destination']);
  if (destination == null) return null;

  final parts = <String>[
    switch (destination) {
      TripDestinationChoice.istanbul => 'Istanbul',
      TripDestinationChoice.thailand =>
        (draft.constraints['kind'] == 'phuket_planner_v1' ||
                (draft.constraints['phuket'] is Map &&
                    (draft.constraints['phuket'] as Map)['kind'] ==
                        'phuket_planner_v1') ||
                answers['destination']?.toString() == 'phuket')
            ? 'Phuket'
            : 'Thailand',
      TripDestinationChoice.ubud || TripDestinationChoice.surprise => 'Ubud',
    },
  ];

  final nights = answers['nights'];
  if (nights is int && nights > 0) {
    parts.add('$nights night${nights == 1 ? '' : 's'}');
  }

  final window = _travelWindowLabel(answers);
  if (window != null) parts.add(window);

  return parts.join(' · ');
}

String draftCardTitle(TripDraft draft) => draftListLabel(draft);

Map<String, dynamic>? _previewAnswers(Map<String, dynamic> constraints) {
  final nested = constraints['phuket'];
  if (nested is Map) {
    final fromNested = _previewAnswers(Map<String, dynamic>.from(nested));
    if (fromNested != null) return fromNested;
  }
  final kind = constraints['kind'];
  if (kind == 'phuket_planner_v1') {
    final answersRaw = constraints['answers'];
    if (answersRaw is Map) {
      return Map<String, dynamic>.from(answersRaw);
    }
    return null;
  }
  if (kind != ubudTripPreviewConstraintKind &&
      kind != tripPreviewConstraintKind) {
    return null;
  }
  final version = constraints['version'];
  if (version is! int || version < 1) return null;
  final answersRaw = constraints['answers'];
  if (answersRaw is! Map) return null;
  return Map<String, dynamic>.from(answersRaw);
}

TripDestinationChoice? _parseDestination(Object? raw) {
  if (raw is! String) return null;
  if (raw == 'phuket') return TripDestinationChoice.thailand;
  for (final value in TripDestinationChoice.values) {
    if (value.name == raw) return value;
  }
  return null;
}

TripDateMode? _parseDateMode(Object? raw) {
  if (raw is! String) return null;
  for (final value in TripDateMode.values) {
    if (value.name == raw) return value;
  }
  return null;
}

String? _travelWindowLabel(Map<String, dynamic> answers) {
  final mode = _parseDateMode(answers['dateMode']) ?? TripDateMode.nightsOnly;
  switch (mode) {
    case TripDateMode.nightsOnly:
      return null;
    case TripDateMode.exactDates:
      final start = _parseDate(answers['exactStartDate']);
      final end = _parseDate(answers['exactEndDate']);
      if (start == null || end == null) return null;
      return '${_shortDate(start)} – ${_shortDate(end)}';
    case TripDateMode.flexibleRange:
      final start = _parseDate(answers['flexibleStartDate']);
      final end = _parseDate(answers['flexibleEndDate']);
      if (start == null || end == null) return null;
      return '${_shortDate(start)} – ${_shortDate(end)}';
    case TripDateMode.preferredMonth:
      final month = answers['preferredMonth'];
      if (month is! int || month < 1 || month > 12) return null;
      return _monthShort[month - 1];
  }
}

DateTime? _parseDate(Object? raw) {
  if (raw is! String) return null;
  return DateTime.tryParse(raw);
}

String _shortDate(DateTime value) {
  final utc = value.toUtc();
  if (utc.month < 1 || utc.month > 12) return '${utc.day} ${utc.year}';
  return '${utc.day} ${_monthShort[utc.month - 1]} ${utc.year}';
}
