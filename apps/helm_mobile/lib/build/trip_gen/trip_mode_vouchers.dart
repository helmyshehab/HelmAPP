import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'trip_mode_theme.dart';

/// Presentation-only vouchers list. Save/open callbacks stay on the screen.
class TripModeVouchers extends StatelessWidget {
  const TripModeVouchers({
    super.key,
    required this.services,
    required this.savedIds,
    required this.busyId,
    required this.onOpenOrSave,
    this.opensDocument = false,
  });

  static const heading = 'Trip vouchers';
  static const emptyLabel =
      'No vouchers have been uploaded for this trip.';
  static const savedStatus = 'Saved on this device';
  static const unsavedStatus = 'Download while connected';

  final List<DemoBookingService> services;
  final Set<String> savedIds;
  final String? busyId;
  final ValueChanged<DemoBookingService> onOpenOrSave;

  /// The action opens the document dialog instead of saving offline.
  final bool opensDocument;

  @override
  Widget build(BuildContext context) {
    final documents = [
      for (final service in services)
        if (service.document.available) service,
    ];

    return ListView(
      padding: const EdgeInsets.fromLTRB(
        HelmSpacing.screen,
        HelmSpacing.lg,
        HelmSpacing.screen,
        HelmSpacing.xl,
      ),
      children: [
        const Text(
          heading,
          style: TextStyle(
            color: TripModeTheme.ivory,
            fontFamily: HelmFonts.fraunces,
            fontFamilyFallback: HelmFonts.arabicFallback,
            fontSize: HelmTypeSize.section,
            height: 1.15,
          ),
        ),
        const SizedBox(height: HelmSpacing.lg),
        if (documents.isEmpty)
          const Text(
            emptyLabel,
            style: TextStyle(
              color: TripModeTheme.sage,
              fontFamily: HelmFonts.outfit,
              fontFamilyFallback: HelmFonts.arabicFallback,
              fontSize: HelmTypeSize.bodySmall,
              height: 1.4,
            ),
          )
        else
          for (var i = 0; i < documents.length; i++) ...[
            if (i > 0) const Divider(height: 1, color: TripModeTheme.border),
            _VoucherRow(
              service: documents[i],
              saved: savedIds.contains(documents[i].id),
              busy: busyId == documents[i].id,
              locked: busyId != null,
              opensDocument: opensDocument,
              onOpenOrSave: () => onOpenOrSave(documents[i]),
            ),
          ],
      ],
    );
  }
}

String tripModeVoucherDocumentLabel(DemoBookingService service) {
  final name = service.document.fileName?.trim();
  if (name != null && name.isNotEmpty) return name;
  return tripModeVoucherServiceLabel(service);
}

String tripModeVoucherServiceLabel(DemoBookingService service) {
  final details = service.details;
  return switch (service.kind) {
    'activity' => details['activityName'] as String? ?? 'Activity',
    'stay' => details['property'] as String? ?? 'Stay',
    'transfers' => 'Transfer',
    'flights' || 'domestic_flights' => () {
        final label = [
          details['airline'],
          details['flightNumber'],
        ].whereType<String>().where((part) => part.trim().isNotEmpty).join(' ');
        return label.isEmpty ? 'Flight' : label;
      }(),
    _ => service.kind,
  };
}

class _VoucherRow extends StatelessWidget {
  const _VoucherRow({
    required this.service,
    required this.saved,
    required this.busy,
    required this.locked,
    required this.opensDocument,
    required this.onOpenOrSave,
  });

  final DemoBookingService service;
  final bool saved;
  final bool busy;
  final bool locked;
  final bool opensDocument;
  final VoidCallback onOpenOrSave;

  @override
  Widget build(BuildContext context) {
    final document = tripModeVoucherDocumentLabel(service);
    final associated = tripModeVoucherServiceLabel(service);

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: HelmSpacing.sm),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  document,
                  style: const TextStyle(
                    color: TripModeTheme.ivory,
                    fontFamily: HelmFonts.fraunces,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.body,
                    height: 1.25,
                  ),
                ),
                const SizedBox(height: HelmSpacing.xxs),
                Text(
                  associated,
                  style: const TextStyle(
                    color: TripModeTheme.sage,
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.bodySmall,
                    height: 1.35,
                  ),
                ),
                const SizedBox(height: HelmSpacing.xxs),
                Text(
                  saved
                      ? TripModeVouchers.savedStatus
                      : TripModeVouchers.unsavedStatus,
                  style: TextStyle(
                    color:
                        saved ? TripModeTheme.champagne : TripModeTheme.sage,
                    fontFamily: HelmFonts.outfit,
                    fontFamilyFallback: HelmFonts.arabicFallback,
                    fontSize: HelmTypeSize.meta,
                    height: 1.3,
                  ),
                ),
              ],
            ),
          ),
          if (busy)
            const Padding(
              padding: EdgeInsets.all(12),
              child: SizedBox(
                width: 20,
                height: 20,
                child: CircularProgressIndicator(strokeWidth: 2),
              ),
            )
          else
            IconButton(
              tooltip: opensDocument
                  ? 'Open voucher'
                  : saved
                      ? 'Open offline voucher'
                      : 'Save voucher offline',
              onPressed: locked ? null : onOpenOrSave,
              icon: Icon(
                opensDocument || saved
                    ? Icons.open_in_new
                    : Icons.download_outlined,
                color: TripModeTheme.champagne,
              ),
            ),
        ],
      ),
    );
  }
}
