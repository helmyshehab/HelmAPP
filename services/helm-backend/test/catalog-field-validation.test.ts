import assert from 'node:assert/strict';
import test from 'node:test';
import { AppException } from '../src/common/errors/app.exception.ts';
import {
  isIanaTimeZone,
  isUsableCoverAlt,
  normalizeCoverAltEn,
  normalizeDestinationTimeZone,
} from '../src/modules/catalog/domain/catalog-field-validation.ts';

test('IANA timezone names are accepted and truncated labels are rejected', () => {
  assert.equal(isIanaTimeZone('Asia/Bangkok'), true);
  assert.equal(isIanaTimeZone('Europe/Istanbul'), true);
  assert.equal(isIanaTimeZone('Asia/Makassar'), true);
  assert.equal(isIanaTimeZone('Europe'), false);
  assert.equal(isIanaTimeZone('Asia/Indonesia'), false);
  assert.equal(isIanaTimeZone('+07:00'), false);
  assert.equal(isIanaTimeZone('-05'), false);
  assert.throws(() => normalizeDestinationTimeZone(' +07:00 '), AppException);
  assert.equal(normalizeDestinationTimeZone(' Asia/Bangkok '), 'Asia/Bangkok');
  assert.equal(normalizeDestinationTimeZone(null), null);
  assert.throws(
    () => normalizeDestinationTimeZone('Europe'),
    (error: unknown) =>
      error instanceof AppException &&
      error.detail === 'Timezone must be an IANA name such as Asia/Bangkok',
  );
});

test('cover alt text rejects probe labels and truncated place names', () => {
  assert.equal(isUsableCoverAlt('Ubud rice terraces'), true);
  assert.equal(isUsableCoverAlt('staging probe cover'), false);
  assert.equal(isUsableCoverAlt('bangok'), false);
  assert.equal(isUsableCoverAlt('koh'), false);
  assert.equal(normalizeCoverAltEn(' Bangkok '), 'Bangkok');
  assert.throws(
    () => normalizeCoverAltEn('staging probe cover'),
    (error: unknown) =>
      error instanceof AppException &&
      error.detail ===
        'altTextEn must describe the photograph, not a probe label or truncated place name',
  );
});
