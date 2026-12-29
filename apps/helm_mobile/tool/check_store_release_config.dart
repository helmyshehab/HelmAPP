import 'dart:convert';
import 'dart:io';

const _urlKeys = [
  'HELM_API_BASE_URL',
  'HELM_SUPABASE_URL',
  'HELM_PRIVACY_POLICY_URL',
  'HELM_SUPPORT_CHANNEL_URL',
];
const _authKey = 'HELM_SUPABASE_ANON_KEY';
const _knownStagingApi = 'helm-staging-api-ujqa.onrender.com';

/// Checks the public defines passed to the native store build.
/// Diagnostics name settings so that their values stay out of build logs.
void main(List<String> args) {
  if (args.length != 1) {
    stderr.writeln(
      'Usage: dart tool/check_store_release_config.dart <defines.json>',
    );
    exitCode = 2;
    return;
  }

  final Object? config;
  try {
    config = jsonDecode(File(args.single).readAsStringSync());
  } on FileSystemException {
    stderr.writeln('Could not read the release defines file.');
    exitCode = 2;
    return;
  } on FormatException {
    stderr.writeln('Release defines must be valid JSON.');
    exitCode = 2;
    return;
  }
  if (config is! Map<String, dynamic>) {
    stderr.writeln('Release defines must be a JSON object.');
    exitCode = 2;
    return;
  }

  final errors = <String>[];
  for (final key in _urlKeys) {
    final url = _publicHttpsUrl(config[key]);
    if (url == null) {
      errors.add('$key must be an explicit public HTTPS URL.');
    } else if (key == 'HELM_API_BASE_URL' && url.host == _knownStagingApi) {
      errors.add('$key points to HELM staging.');
    } else if ((key == 'HELM_API_BASE_URL' || key == 'HELM_SUPABASE_URL') &&
        (url.hasQuery || url.hasFragment)) {
      errors.add('$key must be a base URL without a query or fragment.');
    }
  }
  if (!_isClientKey(config[_authKey])) {
    errors.add('$_authKey must be a Supabase publishable or legacy anon key.');
  }

  if (errors.isNotEmpty) {
    stderr.writeln(errors.join('\n'));
    exitCode = 1;
    return;
  }
  stdout.writeln('Store release configuration passed its offline checks.');
}

Uri? _publicHttpsUrl(Object? value) {
  if (value is! String || value != value.trim()) return null;
  final url = Uri.tryParse(value);
  if (url == null || url.scheme != 'https' || url.authority.contains('@')) {
    return null;
  }
  final host = url.host.toLowerCase().replaceFirst(RegExp(r'\.$'), '');
  if (!RegExp(r'^[a-z0-9-]+(\.[a-z0-9-]+)+$').hasMatch(host) ||
      InternetAddress.tryParse(host) != null ||
      [
        'localhost',
        'local',
        'test',
        'invalid',
        'example',
      ].any((suffix) => host.endsWith('.$suffix')) ||
      [
        'example.com',
        'example.net',
        'example.org',
      ].any((domain) => host == domain || host.endsWith('.$domain'))) {
    return null;
  }
  return url.replace(host: host);
}

bool _isClientKey(Object? value) {
  if (value is! String || value != value.trim()) return false;
  if (RegExp(r'^sb_publishable_[A-Za-z0-9_-]+$').hasMatch(value)) {
    return true;
  }
  final parts = value.split('.');
  if (parts.length != 3 || parts.any((part) => part.isEmpty)) return false;
  try {
    final payload = jsonDecode(
      utf8.decode(base64Url.decode(base64Url.normalize(parts[1]))),
    );
    return payload is Map<String, dynamic> && payload['role'] == 'anon';
  } on FormatException {
    return false;
  }
}
