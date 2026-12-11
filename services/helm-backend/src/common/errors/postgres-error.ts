export type PostgresErrorFields = {
  pgCode: string;
  pgSchema?: string;
  pgTable?: string;
  pgColumn?: string;
  pgConstraint?: string;
  pgRoutine?: string;
  pgMessage?: string;
};

const SQLSTATE = /^[0-9A-Z]{5}$/;

/** Duplicate objects from a migration that already landed. Not a missing relation. */
const ALREADY_PRESENT_CODES = new Set(['42710', '42P07', '42701', '42P06', '42723', '23505']);

function safePgMessage(message: string): string | undefined {
  const line = message.split('\n')[0]?.trim() ?? '';
  if (!line || line.length > 180) return undefined;
  if (/failed query:|params:|select |insert |update |delete |postgresql:\/\//i.test(line)) return undefined;
  return line;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object') return undefined;
  return value as Record<string, unknown>;
}

/**
 * Pull SQLSTATE and object names off a driver error.
 * Query text and parameters stay out of the result.
 */
export function postgresErrorFields(exception: unknown): PostgresErrorFields | undefined {
  let current = asRecord(exception);
  const seen = new Set<unknown>();
  for (let depth = 0; depth < 6 && current && !seen.has(current); depth += 1) {
    seen.add(current);
    if (typeof current.code === 'string' && SQLSTATE.test(current.code)) {
      const fields: PostgresErrorFields = { pgCode: current.code };
      if (typeof current.schema === 'string' && current.schema) fields.pgSchema = current.schema.slice(0, 80);
      if (typeof current.table === 'string' && current.table) fields.pgTable = current.table.slice(0, 80);
      if (typeof current.column === 'string' && current.column) fields.pgColumn = current.column.slice(0, 80);
      if (typeof current.constraint === 'string' && current.constraint) {
        fields.pgConstraint = current.constraint.slice(0, 120);
      }
      if (typeof current.routine === 'string' && current.routine) fields.pgRoutine = current.routine.slice(0, 80);
      if (typeof current.message === 'string') {
        const message = safePgMessage(current.message);
        if (message) fields.pgMessage = message;
      }
      return fields;
    }
    current = asRecord(current.cause);
  }
  return undefined;
}

export function isAlreadyPresentMigrationError(exception: unknown): boolean {
  const fields = postgresErrorFields(exception);
  return fields != null && ALREADY_PRESENT_CODES.has(fields.pgCode);
}

export function migrationFailureMessage(filename: string, exception: unknown): string {
  const fields = postgresErrorFields(exception);
  const detail = [
    fields?.pgCode,
    fields?.pgSchema,
    fields?.pgTable,
    fields?.pgColumn,
    fields?.pgConstraint,
    fields?.pgMessage,
  ].filter(Boolean).join(' ');
  return detail
    ? `Migration ${filename} failed: ${detail}`
    : `Migration ${filename} failed`;
}
