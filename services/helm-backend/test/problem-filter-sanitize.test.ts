import assert from 'node:assert/strict';
import test from 'node:test';
import { redactRequestPath, sanitizeUnhandledDetail } from '../src/common/errors/problem.filter.ts';

test('sanitizeUnhandledDetail redacts token hashes and preview fragments', () => {
  const withToken = sanitizeUnhandledDetail(
    'duplicate key token_hash=abcdef1234567890 for owner',
  );
  assert.ok(!withToken.includes('abcdef1234567890'));
  assert.match(withToken, /token_hash=\*\*\*/i);

  const withPreview = sanitizeUnhandledDetail(
    'insert into planner.preview_sessions (id, token_hash) values (...secret...) failed ?user=secret',
  );
  assert.ok(!withPreview.includes('?user=secret'));
  assert.match(withPreview, /preview_sessions \*\*\*/i);
});

test('driver parameters and credentials are excluded from error logs', () => {
  assert.equal(
    sanitizeUnhandledDetail('Failed query: insert into planner.preview_sessions values ($1)\nparams: secret'),
    'Database query failed',
  );
  assert.equal(
    redactRequestPath('/v1/planner/previews/secret/save?key=secret'),
    '/v1/planner/previews/[redacted]/save',
  );
});
