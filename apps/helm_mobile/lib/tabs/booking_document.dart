import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:helm_api_client/helm_api_client.dart';

/// A traveler can open a service document once the service is confirmed and
/// a document is uploaded.
bool bookingDocumentOpenable(DemoBookingService service) =>
    service.status == 'confirmed' && service.document.available;

String bookingDocumentActionLabel(DemoBookingService service) =>
    service.kind == 'stay' ? 'Open voucher' : 'Open ticket';

/// Dialog showing a signed document link, or the image inline.
DialogRoute<void> bookingDocumentDialogRoute({
  required BuildContext context,
  required BookingDocumentDownload download,
  required String serviceId,
  ImageProvider? image,
}) {
  return DialogRoute<void>(
    context: context,
    builder: (dialogContext) => AlertDialog(
      key: Key('trips-doc-dialog-$serviceId'),
      title: Text(download.fileName),
      content: image == null
          ? const Text('Copy the link to open this document in your browser.')
          : SizedBox(
              width: 520,
              height: MediaQuery.sizeOf(dialogContext).height * 0.55,
              child: InteractiveViewer(
                child: Image(
                  key: Key('trips-doc-image-$serviceId'),
                  image: image,
                  fit: BoxFit.contain,
                  semanticLabel: download.fileName,
                  frameBuilder: (context, child, frame, synchronous) =>
                      synchronous || frame != null
                          ? child
                          : const Center(child: CircularProgressIndicator()),
                  errorBuilder: (context, error, stackTrace) => const Center(
                    child: Text(
                        'Could not display this image. Close and try again.'),
                  ),
                ),
              ),
            ),
      actions: [
        TextButton(
          onPressed: () async {
            try {
              await Clipboard.setData(ClipboardData(text: download.url));
            } catch (_) {
              if (dialogContext.mounted) {
                ScaffoldMessenger.maybeOf(dialogContext)?.showSnackBar(
                  const SnackBar(
                      content: Text('Could not copy the document link.')),
                );
              }
              return;
            }
            if (!dialogContext.mounted) return;
            final messenger = ScaffoldMessenger.maybeOf(dialogContext);
            Navigator.of(dialogContext).pop();
            messenger?.showSnackBar(
              const SnackBar(content: Text('Document link copied.')),
            );
          },
          child: const Text('Copy link'),
        ),
        TextButton(
          onPressed: () => Navigator.of(dialogContext).pop(),
          child: const Text('Close'),
        ),
      ],
    ),
  );
}
