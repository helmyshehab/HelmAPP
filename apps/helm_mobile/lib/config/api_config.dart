/// Runtime API configuration for helm_mobile.
///
/// Override at launch with:
/// `flutter run --dart-define=HELM_API_BASE_URL=https://example.com`
class ApiConfig {
  const ApiConfig._();

  static const String _stagingApiHost = 'helm-staging-api-ujqa.onrender.com';

  /// Base URL for the Helm حلم backend (no trailing slash required).
  static const String apiBaseUrl = String.fromEnvironment(
    'HELM_API_BASE_URL',
    defaultValue: 'https://$_stagingApiHost',
  );

  // Render Free may take about a minute to wake before serving the first read.
  static Duration tripListTimeout(String baseUrl) =>
      Uri.tryParse(baseUrl)?.host == _stagingApiHost
          ? const Duration(seconds: 75)
          : const Duration(seconds: 10);
}
