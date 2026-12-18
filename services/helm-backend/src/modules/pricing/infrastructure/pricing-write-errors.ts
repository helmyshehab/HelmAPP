import { AppException } from '../../../common/errors/app.exception';
import { postgresErrorFields } from '../../../common/errors/postgres-error';

/** Map database rule violations from pricing and evidence writes onto API problems. */
export function toPricingWriteException(err: unknown): unknown {
  if (err instanceof AppException) return err;
  const fields = postgresErrorFields(err);
  if (!fields) return err;
  const detail = fields.pgMessage ?? 'Pricing write rejected';
  switch (fields.pgCode) {
    case 'P0002':
      return AppException.notFound(detail);
    case '23505':
    case '23P01':
    case '25006':
      return AppException.conflict(detail);
    case '23502':
    case '23503':
    case '23514':
    case '22P02':
    case '22007':
    case '22008':
      return AppException.validation(detail);
    default:
      return err;
  }
}
