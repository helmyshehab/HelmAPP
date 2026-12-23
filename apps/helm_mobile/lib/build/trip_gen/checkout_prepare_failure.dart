import 'dart:convert';

/// Traveler next step after checkout could not open.
enum CheckoutPrepareFailureKind {
  /// Supplier or plan prices changed; the traveler reviews and accepts them.
  priceChanged,

  /// The priced offer expired; refreshing prices is enough to continue.
  pricesExpired,

  /// The saved plan changed elsewhere; reload it before paying.
  planChanged,

  /// The trip start date is in the past; new dates are required.
  startDatePassed,

  /// Some costs could not be priced, so the trip cannot be paid yet.
  incompleteQuote,

  /// The trip no longer fits the saved budget at current prices.
  overBudget,

  /// Any other failure, including network and server errors.
  unavailable,
}

class CheckoutPrepareFailure {
  const CheckoutPrepareFailure(this.kind, this.messageEn, this.messageAr);

  final CheckoutPrepareFailureKind kind;
  final String messageEn;
  final String messageAr;
}

/// Maps a failed `preparePhuketCheckoutOffer` call to traveler-safe copy.
///
/// Only HTTP 409 problem details are classified; the backend reason text is
/// matched but never shown, so supplier or internal wording cannot leak.
CheckoutPrepareFailure checkoutPrepareFailureFor(Object error) {
  final detail = _conflictDetail(error.toString());
  if (detail == null) return _unavailable;
  if (detail.contains('expired')) return _pricesExpired;
  if (detail.contains('trip start has passed')) return _startDatePassed;
  if (detail.contains('plan version changed') ||
      detail.contains('draft changed')) {
    return _planChanged;
  }
  if (detail.contains('prices changed') ||
      detail.contains('pricing changed') ||
      detail.contains('accept the updated total') ||
      detail.contains('accept the hotel upgrade') ||
      detail.contains('review the selected activities')) {
    return _priceChanged;
  }
  if (detail.contains('incomplete') ||
      detail.contains('missing costs') ||
      detail.contains('complete quote')) {
    return _incompleteQuote;
  }
  if (detail.contains('exceeds the saved budget') ||
      detail.contains('top-tier activity')) {
    return _overBudget;
  }
  return _unavailable;
}

String? _conflictDetail(String message) {
  final match = RegExp(r'failed: 409\s*(\{.*\})', dotAll: true)
      .firstMatch(message);
  if (match == null) return null;
  try {
    final body = jsonDecode(match.group(1)!);
    if (body is Map && body['detail'] is String) {
      return (body['detail'] as String).toLowerCase();
    }
  } on FormatException {
    return null;
  }
  return null;
}

const _priceChanged = CheckoutPrepareFailure(
  CheckoutPrepareFailureKind.priceChanged,
  'Prices changed. Review the updated plan, then accept it to continue.',
  'تغيّرت الأسعار. راجع الخطة المحدّثة ثم اقبلها للمتابعة.',
);

const _pricesExpired = CheckoutPrepareFailure(
  CheckoutPrepareFailureKind.pricesExpired,
  'These prices expired. Refresh prices to continue.',
  'انتهت صلاحية هذه الأسعار. حدّث الأسعار للمتابعة.',
);

const _planChanged = CheckoutPrepareFailure(
  CheckoutPrepareFailureKind.planChanged,
  'This plan changed on another device. Refresh and try again.',
  'تغيّرت الخطة على جهاز آخر. حدّث المحتوى وحاول مجدداً.',
);

const _startDatePassed = CheckoutPrepareFailure(
  CheckoutPrepareFailureKind.startDatePassed,
  'Your trip start date has passed. Choose new dates to continue.',
  'تاريخ بدء رحلتك قد مضى. اختر تواريخ جديدة للمتابعة.',
);

const _incompleteQuote = CheckoutPrepareFailure(
  CheckoutPrepareFailureKind.incompleteQuote,
  'Some trip costs could not be priced yet, so checkout is not available. Save for later or adjust your trip.',
  'تعذّر تسعير بعض تكاليف الرحلة حتى الآن، لذا الدفع غير متاح. احفظ للاحقاً أو عدّل رحلتك.',
);

const _overBudget = CheckoutPrepareFailure(
  CheckoutPrepareFailureKind.overBudget,
  'At current prices this trip no longer fits your budget. Adjust your budget or activities to continue.',
  'بالأسعار الحالية لم تعد هذه الرحلة ضمن ميزانيتك. عدّل الميزانية أو الأنشطة للمتابعة.',
);

const _unavailable = CheckoutPrepareFailure(
  CheckoutPrepareFailureKind.unavailable,
  'We could not open checkout. Try again in a moment.',
  'تعذّر فتح الدفع. حاول مرة أخرى بعد قليل.',
);
