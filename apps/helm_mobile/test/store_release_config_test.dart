import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

const _tool = 'tool/check_store_release_config.dart';
const _secretMarker = 'DO_NOT_ECHO_TEST_VALUE';
const _valid = <String, Object?>{
  'HELM_API_BASE_URL': 'https://api.helm-ci-fixture.com',
  'HELM_SUPABASE_URL': 'https://helm-ci-fixture.supabase.co',
  'HELM_PRIVACY_POLICY_URL': 'https://helm-ci-fixture.com/privacy',
  'HELM_SUPPORT_CHANNEL_URL': 'https://helm-ci-fixture.com/help',
  'HELM_SUPABASE_ANON_KEY': 'sb_publishable_fixture_only',
};

void main() {
  late Directory fixtures;

  setUp(() async {
    fixtures = await Directory.systemTemp.createTemp('helm-store-preflight-');
  });

  tearDown(() async {
    await fixtures.delete(recursive: true);
  });

  Future<ProcessResult> check(String contents) async {
    final file = File.fromUri(fixtures.uri.resolve('defines.json'));
    await file.writeAsString(contents);
    final result = await Process.run('dart', [
      _tool,
      file.path,
    ], runInShell: Platform.isWindows);
    expect(result.stdout.toString(), isNot(contains(_secretMarker)));
    expect(result.stderr.toString(), isNot(contains(_secretMarker)));
    return result;
  }

  test('accepts valid public store defines', () async {
    final result = await check(jsonEncode(_valid));
    expect(result.exitCode, 0);
    expect(result.stdout, contains('passed its offline checks'));
  });

  test('accepts the legacy anon role', () async {
    final result = await check(
      jsonEncode({
        ..._valid,
        'HELM_SUPABASE_ANON_KEY': 'e30.eyJyb2xlIjoiYW5vbiJ9.fixture',
      }),
    );
    expect(result.exitCode, 0);
  });

  final rejected = <(String, String, Object?)>[
    ('missing API', 'HELM_API_BASE_URL', null),
    (
      'staging API',
      'HELM_API_BASE_URL',
      'https://helm-staging-api-ujqa.onrender.com',
    ),
    (
      'staging API with DNS dot',
      'HELM_API_BASE_URL',
      'https://helm-staging-api-ujqa.onrender.com.',
    ),
    ('loopback API', 'HELM_API_BASE_URL', 'https://127.0.0.1:8443'),
    ('empty privacy URL', 'HELM_PRIVACY_POLICY_URL', ''),
    (
      'HTTP support URL',
      'HELM_SUPPORT_CHANNEL_URL',
      'http://helm-ci-fixture.com/help',
    ),
    (
      'placeholder support URL',
      'HELM_SUPPORT_CHANNEL_URL',
      'https://help.example.com/contact',
    ),
    (
      'URL credentials',
      'HELM_PRIVACY_POLICY_URL',
      'https://$_secretMarker@helm-ci-fixture.com/privacy',
    ),
    (
      'base URL with a query',
      'HELM_SUPABASE_URL',
      'https://helm-ci-fixture.supabase.co?key=$_secretMarker',
    ),
    ('secret key', 'HELM_SUPABASE_ANON_KEY', 'sb_secret_$_secretMarker'),
    (
      'service-role key',
      'HELM_SUPABASE_ANON_KEY',
      'e30.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.$_secretMarker',
    ),
    ('malformed JWT', 'HELM_SUPABASE_ANON_KEY', 'e30.a.fixture'),
  ];

  for (final (label, key, value) in rejected) {
    test('rejects $label without printing its value', () async {
      final result = await check(jsonEncode({..._valid, key: value}));
      expect(result.exitCode, 1);
      expect(result.stderr, contains(key));
    });
  }

  test('rejects malformed JSON without echoing it', () async {
    final result = await check('{"$_secretMarker":');
    expect(result.exitCode, 2);
    expect(result.stderr, contains('must be valid JSON'));
  });
}
