import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/auth/supabase_traveler_auth.dart';

void main() {
  test('web signup returns to the deployment directory', () {
    expect(
      SupabaseTravelerAuth.webSignupReturnUrl(
        Uri.parse('https://helmyshehab.github.io/HelmAPP/?preview=sha#/profile'),
      ),
      'https://helmyshehab.github.io/HelmAPP/',
    );
    expect(
      SupabaseTravelerAuth.webSignupReturnUrl(
        Uri.parse('https://helm.example/?source=packages#profile'),
      ),
      'https://helm.example/',
    );
  });
}
