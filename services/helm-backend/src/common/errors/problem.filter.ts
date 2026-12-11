import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Inject,
  Optional,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { APP_ENV, type AppEnv } from '../../infrastructure/config/env';
import { StructuredLogger } from '../logging/structured-logger';
import { AppException } from './app.exception';
import { postgresErrorFields } from './postgres-error';

export type ProblemDetails = {
  type: string;
  title: string;
  status: number;
  detail?: string;
  code?: string;
  request_id?: string;
};

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  constructor(
    @Optional() @Inject(StructuredLogger) private readonly logger?: StructuredLogger,
    @Optional() @Inject(APP_ENV) private readonly env?: AppEnv,
  ) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { requestId?: string }>();
    const requestId = req.requestId;

    const problem = this.toProblem(exception, requestId);
    this.logger?.error(
      {
        msg: 'request_failed',
        status: problem.status,
        code: problem.code,
        path: redactRequestPath(req.originalUrl),
        request_id: requestId,
      },
      undefined,
      'ProblemDetailsFilter',
    );

    res.status(problem.status);
    res.setHeader('Content-Type', 'application/problem+json');
    res.json(problem);
  }

  private toProblem(exception: unknown, requestId?: string): ProblemDetails {
    if (exception instanceof AppException) {
      const body = exception.getResponse() as ProblemDetails;
      return { ...body, request_id: requestId };
    }

    // Multer LIMIT_FILE_SIZE (and siblings) arrive as plain errors with a code.
    if (
      exception &&
      typeof exception === 'object' &&
      'code' in exception &&
      (exception as { code?: string }).code === 'LIMIT_FILE_SIZE'
    ) {
      return {
        type: 'https://helm.app/errors/validation-failed',
        title: 'Validation failed',
        status: HttpStatus.BAD_REQUEST,
        detail: 'Cover image exceeds the maximum allowed size (5 MiB)',
        code: 'VALIDATION_FAILED',
        request_id: requestId,
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      const detail =
        typeof response === 'string'
          ? response
          : typeof response === 'object' && response && 'message' in response
            ? Array.isArray((response as { message: unknown }).message)
              ? ((response as { message: string[] }).message).join('; ')
              : String((response as { message: unknown }).message)
            : exception.message;

      const code =
        status === HttpStatus.UNAUTHORIZED
          ? 'UNAUTHORIZED'
          : status === HttpStatus.FORBIDDEN
            ? 'FORBIDDEN'
            : status === HttpStatus.NOT_FOUND
              ? 'NOT_FOUND'
              : status === HttpStatus.BAD_REQUEST
                ? 'BAD_REQUEST'
                : status >= 500
                  ? 'INTERNAL_ERROR'
                  : 'BAD_REQUEST';

      return {
        type: `https://helm.app/errors/${code.toLowerCase().replace(/_/g, '-')}`,
        title: HttpStatus[status] ?? 'Error',
        status,
        detail,
        code,
        request_id: requestId,
      };
    }

    const isProd = this.env?.NODE_ENV === 'production';
    const rawDetail = exception instanceof Error ? exception.message : 'unknown';
    this.logger?.error(
      {
        msg: 'unhandled_exception',
        detail: sanitizeUnhandledDetail(rawDetail),
        ...postgresErrorFields(exception),
        // Stack traces stay server-side and only outside production.
        ...(isProd || !(exception instanceof Error)
          ? {}
          : { stack: exception.stack?.split('\n').filter((line) => /^\s+at /.test(line)).join('\n') }),
      },
      undefined,
      'ProblemDetailsFilter',
    );
    return {
      type: 'https://helm.app/errors/internal-error',
      title: 'Internal Server Error',
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      detail: 'An unexpected error occurred',
      code: 'INTERNAL_ERROR',
      request_id: requestId,
    };
  }
}

export function redactRequestPath(url: string): string {
  const path = url.split('?')[0] ?? '';
  return path.replace(/(\/planner\/previews\/)[^/]+/g, '$1[redacted]');
}

/** Strip query params, token hashes, and preview payload fragments from driver errors. */
export function sanitizeUnhandledDetail(message: string): string {
  if (/^failed query:|^params:/im.test(message)) return 'Database query failed';
  return message
    .replace(/postgresql:\/\/[^\s]+/gi, 'postgresql://***')
    .replace(/password=[^\s&]+/gi, 'password=***')
    .replace(/token_hash[=:\s]+[a-f0-9]+/gi, 'token_hash=***')
    .replace(/preview[_-]?token[=:\s]+[A-Za-z0-9._-]+/gi, 'preview_token=***')
    .replace(/\?[^\s]+/g, '?***')
    .replace(/"payload"\s*:\s*\{[\s\S]*?\}/gi, '"payload":{}')
    .replace(/preview_sessions[^\n]{0,200}/gi, 'preview_sessions ***')
    .slice(0, 240);
}
