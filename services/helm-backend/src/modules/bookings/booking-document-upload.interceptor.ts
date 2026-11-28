import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  Type,
  mixin,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { Observable } from 'rxjs';
import { AppException } from '../../common/errors/app.exception';
import { BOOKING_DOCUMENT_MAX_BYTES } from '../../infrastructure/ports/storage.port';

const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

export function BookingDocumentUploadInterceptor(
  fieldName = 'file',
): Type<NestInterceptor> {
  @Injectable()
  class MixedInterceptor implements NestInterceptor {
    private readonly fileInterceptor = new (FileInterceptor(fieldName, {
      limits: {
        fileSize: BOOKING_DOCUMENT_MAX_BYTES,
        files: 1,
      },
    }))();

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
          length > BOOKING_DOCUMENT_MAX_BYTES + MULTIPART_OVERHEAD_BYTES
        ) {
          throw AppException.validation(
            `Booking document exceeds maximum size of ${BOOKING_DOCUMENT_MAX_BYTES} bytes`,
          );
        }
      }
      return this.fileInterceptor.intercept(context, next);
    }
  }

  return mixin(MixedInterceptor);
}
