import assert from 'node:assert/strict';
import test from 'node:test';
import { AppException } from '../src/common/errors/app.exception.ts';
import { importErrorMessage, isUnexpectedImportError } from '../src/modules/catalog/domain/import-error-message.ts';

test('import row errors pass validation details through and never expose database text', () => {
  const validation = AppException.validation("Place id 3c4f already belongs to externalKey 'a', not 'b'");
  assert.equal(importErrorMessage(validation), "Place id 3c4f already belongs to externalKey 'a', not 'b'");
  assert.equal(isUnexpectedImportError(validation), false);

  const pgError = Object.assign(new Error('duplicate key value violates unique constraint "places_slug_key"'), { code: '23505' });
  const wrapped = Object.assign(
    new Error('Failed query: insert into catalog.places (id, slug) values ($1, $2)\nparams: 3c4f,uluwatu-alila-villas'),
    { cause: pgError },
  );
  const message = importErrorMessage(wrapped);
  assert.equal(message, 'Row conflicts with an existing catalog record; check its externalKey, id, and slug');
  assert.doesNotMatch(message, /insert|catalog\.places|places_slug_key|params|\$1/);
  assert.equal(isUnexpectedImportError(wrapped), true);

  assert.equal(importErrorMessage(new Error('select * from secret_table')), 'Row could not be imported');
  assert.equal(importErrorMessage('raw string'), 'Row could not be imported');
});
