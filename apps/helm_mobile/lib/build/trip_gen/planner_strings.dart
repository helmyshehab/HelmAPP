/// Bilingual traveler copy for Phuket planner edge cases.
abstract final class PlannerStrings {
  static const String expiredPreviewEn =
      'This preview expired. Regenerate your trip to continue.';
  static const String expiredPreviewAr =
      'انتهت صلاحية المعاينة. أعد إنشاء رحلتك للمتابعة.';

  static const String staleEditEn =
      'This plan changed on another device. Refresh and try again.';
  static const String staleEditAr =
      'تغيّرت الخطة على جهاز آخر. حدّث المحتوى وحاول مجدداً.';

  static const String aiFallbackEn =
      'We used a rule-based plan while personalization was unavailable.';
  static const String aiFallbackAr =
      'استخدمنا خطة قائمة على القواعد لأن التخصيص لم يكن متاحاً.';

  static const String quotaExceededEn =
      'Daily planner limit reached. Try again tomorrow.';
  static const String quotaExceededAr =
      'وصلتَ إلى حد المخطط اليومي. حاول مرة أخرى غداً.';

  static const String loadErrorEn =
      'We could not load your Phuket plan. Try again in a moment.';
  static const String loadErrorAr =
      'تعذّر تحميل خطة بوكيت. حاول مرة أخرى بعد قليل.';

  static const String supplierConfirmationEn =
      'Some offers need supplier confirmation before booking.';
  static const String supplierConfirmationAr =
      'بعض العروض تحتاج تأكيد المورّد قبل الحجز.';

  static const String refreshNeededEn =
      'Catalog updates may affect this saved plan. Review before you continue.';
  static const String refreshNeededAr =
      'قد تؤثر تحديثات الدليل على هذه الخطة المحفوظة. راجعها قبل المتابعة.';

  static const String priceDriftEn =
      'Prices changed since you saved this plan. Accept the refreshed version before continuing.';
  static const String priceDriftAr =
      'تغيّرت الأسعار منذ حفظ هذه الخطة. اقبل النسخة المحدّثة قبل المتابعة.';

  static const String refreshAcceptEn = 'Refresh and accept';
  static const String refreshAcceptAr = 'تحديث وقبول';

  static const String syntheticPricingEn =
      'All-in totals use labeled synthetic test quotes — not live supplier prices.';
  static const String syntheticPricingAr =
      'إجمالي الرحلة الشامل يعتمد على أسعار تجريبية وهمية — وليست أسعار مورّدين مباشرة.';

  static const String liveBudgetUnverifiedEn =
      'Live all-in budget fit is unverified until real flight and transfer prices are available.';
  static const String liveBudgetUnverifiedAr =
      'ملاءمة الميزانية الشاملة المباشرة غير مؤكدة حتى تتوفر أسعار الرحلات والنقل الحقيقية.';

  static const String transferFitAssumedEn =
      'Pilot transfer fit assumed: staff-approved THB references are treated as fitting the selected flights.';
  static const String transferFitAssumedAr =
      'افتُرض ملاءمة النقل للمطار في التجربة: تُعامل مراجع الأسعار بالبات كمناسبة للرحلات المختارة.';

  static const String transferTimingBlockedEn =
      'Transfer prices are shown, but checkout is blocked until a sourced drive duration confirms airport pickup timing.';
  static const String transferTimingBlockedAr =
      'أسعار النقل ظاهرة، لكن الدفع متوقف حتى يؤكد زمن القيادة المسجّل مواعيد النقل من وإلى المطار.';

  static const String cheapestStayCheckedEn = 'Cheapest stay checked.';
  static const String cheapestStayCheckedAr = 'أرخص إقامة تم فحصها.';

  static const String stillComparingEn =
      'Still checking other dates. Your current trip stays until you choose another.';
  static const String stillComparingAr =
      'ما زلنا نتحقق من تواريخ أخرى. تبقى رحلتك الحالية حتى تختار غيرها.';

  static const String betterOptionEn = 'Better trip found — tap to switch';
  static const String betterOptionAr = 'وُجدت رحلة أفضل — اضغط للتبديل';

  static const String saveForLaterEn = 'Save for later';
  static const String saveForLaterAr = 'احفظ للاحقاً';

  static const String proceedPaymentEn = 'Proceed to payment';
  static const String proceedPaymentAr = 'المتابعة إلى الدفع';

  static const String checkoutUnavailableEn =
      'Checkout is not available for this trip yet. Save for later and reopen from Your journeys.';
  static const String checkoutUnavailableAr =
      'الدفع غير متاح لهذه الرحلة بعد. احفظ للاحقاً وأعد فتحها من رحلاتك.';

  static const String saveTripEn = 'Save for later';
  static const String saveTripAr = 'احفظ للاحقاً';

  static const String noMatchEn =
      'No complete trip fit your hard budget with the checked dates and inclusions.';
  static const String noMatchAr =
      'لم تُوجد رحلة مكتملة ضمن ميزانيتك الصارمة للتواريخ والبنود المحددة.';

  static const String removeExperienceEn = 'Remove experience';
  static const String removeExperienceAr = 'إزالة التجربة';

  static const String removeExperienceErrorEn =
      'Could not remove this experience. Try again.';
  static const String removeExperienceErrorAr =
      'تعذّر إزالة هذه التجربة. حاول مرة أخرى.';

  static String bilingual(String en, String ar) => '$en\n$ar';
}