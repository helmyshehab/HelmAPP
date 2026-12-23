import assert from 'node:assert/strict';
import test from 'node:test';
import { isJobFingerprintConflict } from '../src/modules/catalog/infrastructure/catalog-enrichment.repository.ts';

function wrapped(cause: Record<string, unknown>): Error {
  return new Error('Failed query: insert into catalog.enrichment_jobs ...', { cause });
}

test('fingerprint conflict: wrapped unique violation on the job fingerprint is recognised', () => {
  assert.equal(
    isJobFingerprintConflict(
      wrapped({ code: '23505', constraint_name: 'uq_enrichment_jobs_fingerprint' }),
    ),
    true,
  );
  assert.equal(
    isJobFingerprintConflict({ code: '23505', constraint: 'uq_enrichment_jobs_fingerprint' }),
    true,
  );
});

test('fingerprint conflict: unrelated database errors stay visible', () => {
  assert.equal(
    isJobFingerprintConflict(
      wrapped({ code: '23505', constraint_name: 'enrichment_job_excerpts_pkey' }),
    ),
    false,
  );
  assert.equal(
    isJobFingerprintConflict(
      wrapped({ code: '23503', constraint_name: 'uq_enrichment_jobs_fingerprint' }),
    ),
    false,
  );
  assert.equal(
    isJobFingerprintConflict(
      new Error('duplicate key value violates unique constraint "uq_enrichment_jobs_fingerprint"'),
    ),
    false,
  );
  assert.equal(isJobFingerprintConflict(wrapped({ code: '40P01' })), false);
  assert.equal(isJobFingerprintConflict(null), false);
});
