import 'package:flutter/services.dart';

/// Formats and parses EGP group-budget amounts with thousands separators.
///
/// Digits-only storage remains an [int]; separators are presentation only.
abstract final class TripEgpInput {
  static final RegExp _nonDigits = RegExp(r'[^0-9]');

  /// `85000` → `85,000`. Empty / null → `''`.
  static String format(int? amount) {
    if (amount == null) return '';
    final raw = amount.toString();
    final buffer = StringBuffer();
    for (var i = 0; i < raw.length; i++) {
      final fromEnd = raw.length - i;
      if (i > 0 && fromEnd % 3 == 0) buffer.write(',');
      buffer.write(raw[i]);
    }
    return buffer.toString();
  }

  /// Strips separators; empty → null.
  static int? parse(String text) {
    final digits = text.replaceAll(_nonDigits, '');
    if (digits.isEmpty) return null;
    return int.tryParse(digits);
  }

  /// Count of digit characters before [offset] in [text].
  static int digitsBefore(String text, int offset) {
    final end = offset.clamp(0, text.length);
    var count = 0;
    for (var i = 0; i < end; i++) {
      final code = text.codeUnitAt(i);
      if (code >= 0x30 && code <= 0x39) count += 1;
    }
    return count;
  }

  /// Offset in [formatted] after [digitCount] digits (clamped).
  static int offsetForDigits(String formatted, int digitCount) {
    if (digitCount <= 0) return 0;
    var seen = 0;
    for (var i = 0; i < formatted.length; i++) {
      final code = formatted.codeUnitAt(i);
      if (code >= 0x30 && code <= 0x39) {
        seen += 1;
        if (seen >= digitCount) return i + 1;
      }
    }
    return formatted.length;
  }
}

/// Thousands-separated EGP formatter that preserves caret by digit index.
class TripEgpThousandsFormatter extends TextInputFormatter {
  const TripEgpThousandsFormatter();

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    final digits = newValue.text.replaceAll(TripEgpInput._nonDigits, '');
    if (digits.isEmpty) {
      return const TextEditingValue(
        text: '',
        selection: TextSelection.collapsed(offset: 0),
      );
    }

    // Cap at validation maximum digits (5,000,000 → 7 digits).
    final capped =
        digits.length > 7 ? digits.substring(0, 7) : digits;
    final amount = int.tryParse(capped);
    if (amount == null) return oldValue;

    final formatted = TripEgpInput.format(amount);
    final digitIndex = TripEgpInput.digitsBefore(
      newValue.text,
      newValue.selection.end,
    );
    final offset = TripEgpInput.offsetForDigits(formatted, digitIndex);
    return TextEditingValue(
      text: formatted,
      selection: TextSelection.collapsed(offset: offset),
    );
  }
}
