import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test('interest JPEGs are registered assets', () async {
    for (final path in [
      'assets/build/interests/interest_culture.jpg',
      'assets/build/interests/interest_adventure.jpg',
      'assets/build/interests/interest_food.jpg',
      'assets/build/interests/interest_nature.jpg',
      'assets/build/interests/interest_nightlife.jpg',
    ]) {
      final data = await rootBundle.load(path);
      expect(data.lengthInBytes, greaterThan(10000), reason: path);
    }
  });
}
