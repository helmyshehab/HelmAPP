import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/trip_egp_input.dart';

void main() {
  group('TripEgpInput', () {
    test('formats with thousands separators', () {
      expect(TripEgpInput.format(null), '');
      expect(TripEgpInput.format(0), '0');
      expect(TripEgpInput.format(85000), '85,000');
      expect(TripEgpInput.format(5000000), '5,000,000');
      expect(TripEgpInput.format(999), '999');
    });

    test('parses separators and rejects empty', () {
      expect(TripEgpInput.parse(''), isNull);
      expect(TripEgpInput.parse('85,000'), 85000);
      expect(TripEgpInput.parse('EGP 90,000'), 90000);
      expect(TripEgpInput.parse('5,000,000'), 5000000);
    });

    test('maps caret by digit index across separators', () {
      expect(TripEgpInput.digitsBefore('85,000', 2), 2);
      expect(TripEgpInput.digitsBefore('85,000', 3), 2);
      expect(TripEgpInput.offsetForDigits('85,000', 2), 2);
      expect(TripEgpInput.offsetForDigits('85,000', 3), 4);
    });
  });

  group('TripEgpThousandsFormatter', () {
    const formatter = TripEgpThousandsFormatter();

    TextEditingValue apply(String oldText, String newText, {int caret = -1}) {
      final oldValue = TextEditingValue(
        text: oldText,
        selection: TextSelection.collapsed(offset: oldText.length),
      );
      final newValue = TextEditingValue(
        text: newText,
        selection: TextSelection.collapsed(
          offset: caret < 0 ? newText.length : caret,
        ),
      );
      return formatter.formatEditUpdate(oldValue, newValue);
    }

    test('formats typing, paste, and deletion', () {
      expect(apply('', '85000').text, '85,000');
      expect(apply('85,000', '850001').text, '850,001');
      expect(apply('', '90,000').text, '90,000');
      expect(apply('85,000', '8,500').text, '8,500');
      expect(apply('85,000', '').text, '');
    });

    test('caps at seven digits for validation ceiling', () {
      expect(apply('', '12345678').text, '1,234,567');
    });

    test('keeps caret after the same digit count', () {
      final result = apply('8,500', '85,000', caret: 3);
      expect(result.text, '85,000');
      expect(result.selection.baseOffset, 2);
    });
  });
}
