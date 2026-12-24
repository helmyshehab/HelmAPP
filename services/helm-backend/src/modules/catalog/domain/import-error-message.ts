import { AppException } from '../../../common/errors/app.exception';

const SQLSTATE_MESSAGES: Record<string, string> = {
  '23505': 'Row conflicts with an existing catalog record; check its externalKey, id, and slug',
  '23503': 'Row references a catalog record that does not exist',
  '23514': 'Row breaks a catalog rule; check required fields and allowed values',
  '23502': 'Row is missing a required value',
  '22P02': 'Row contains a value in an invalid format',
};

/**
 * Row-level import message that is safe to return to staff. Validation details pass through;
 * database errors map to a generic message by SQLSTATE so no SQL, parameters, or constraint
 * names leave the server.
 */
export function importErrorMessage(err: unknown): string {
  if (err instanceof AppException) return err.detail ?? 'Row could not be imported';
  const code = sqlState(err);
  return (code ? SQLSTATE_MESSAGES[code] : undefined) ?? 'Row could not be imported';
}

/** True when the error is not a validation result and its raw cause should be logged server-side. */
export function isUnexpectedImportError(err: unknown): boolean {
  return !(err instanceof AppException);
}

function sqlState(err: unknown): string | null {
  for (let current = err, depth = 0; current && depth < 5; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}
