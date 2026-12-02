import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  Type,
  mixin,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { Observable } from 'rxjs';
import { AppException } from '../../../common/errors/app.exception';
import { INTAKE_MAX_UPLOAD_BYTES } from '../domain/intake-bounds';

const MULTIPART_OVERHEAD_BYTES = 128 * 1024;

/**
 * Multipart intake upload: inventory file (+ optional sources companion).
 * Rejects oversized Content-Length before buffering when present.
 */
export function CatalogIntakeUploadInterceptor(): Type<NestInterceptor> {
  @Injectable()
  class MixedInterceptor implements NestInterceptor {
    private readonly fileInterceptor = new (FileFieldsInterceptor(
      [
        { name: 'file', maxCount: 1 },
        { name: 'sourcesFile', maxCount: 1 },
      ],
      {
        limits: {
          fileSize: INTAKE_MAX_UPLOAD_BYTES,
          files: 2,
        },
      },
    ))();

    async intercept(
      context: ExecutionContext,
      next: CallHandler,
    ): Promise<Observable<unknown>> {
      const req = context.switchToHttp().getRequest<Request>();
      const raw = req.headers['content-length'];
      if (raw) {
        const length = Number(raw);
        if (
          Number.isFinite(length) &&
          length > INTAKE_MAX_UPLOAD_BYTES * 2 + MULTIPART_OVERHEAD_BYTES
        ) {
          throw AppException.validation(
            `Intake upload exceeds maximum size of ${INTAKE_MAX_UPLOAD_BYTES} bytes per file`,
          );
        }
      }
      return this.fileInterceptor.intercept(context, next);
    }
  }

  return mixin(MixedInterceptor);
}
