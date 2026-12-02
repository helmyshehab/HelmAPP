import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Res,
  StreamableFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentUser } from '../../../common/auth/current-user.decorator';
import { Roles } from '../../../common/auth/roles.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { CatalogIntakeService } from '../application/catalog-intake.service';
import { CatalogIntakeUploadInterceptor } from './catalog-intake-upload.interceptor';

const applyBody = z
  .object({
    sourceLabel: z.string().min(1).max(200).optional(),
    rowResolutions: z
      .array(
        z.object({
          rowNumber: z.number().int().min(1),
          action: z.enum(['create', 'skip', 'leave_matched', 'propose_revision']),
          nameAr: z.string().min(1).max(200).optional(),
          category: z.string().min(1).max(40).optional(),
          destinationSlug: z.string().min(1).max(120).optional(),
          matchPlaceId: z.string().uuid().optional(),
          proposedFields: z.record(z.unknown()).optional(),
        }),
      )
      .max(2000)
      .optional(),
  })
  .strict();

type UploadedIntakeFile = {
  buffer?: Buffer;
  mimetype?: string;
  originalname?: string;
  size?: number;
};

@Controller('admin/catalog/intake')
export class CatalogIntakeController {
  constructor(@Inject(CatalogIntakeService) private readonly intake: CatalogIntakeService) {}

  @Get('templates/csv')
  @Roles('operator', 'administrator', 'super-administrator')
  getCsvTemplate(): StreamableFile {
    const file = this.intake.getCsvTemplate();
    return new StreamableFile(file.body, {
      type: file.contentType,
      disposition: `attachment; filename="${file.filename}"`,
    });
  }

  @Get('templates/xlsx')
  @Roles('operator', 'administrator', 'super-administrator')
  async getXlsxTemplate(@Res({ passthrough: false }) res: Response): Promise<void> {
    const file = await this.intake.getXlsxTemplate();
    res.setHeader('Content-Type', file.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.filename}"`,
    );
    res.setHeader('Content-Length', String(file.body.length));
    // Binary workbook bytes — do not return a Buffer through Nest JSON serialization.
    res.end(file.body);
  }

  @Post('dry-run')
  @Roles('operator', 'administrator', 'super-administrator')
  @UseInterceptors(CatalogIntakeUploadInterceptor())
  dryRun(
    @CurrentUser() user: AuthPrincipal,
    @UploadedFiles()
    files: { file?: UploadedIntakeFile[]; sourcesFile?: UploadedIntakeFile[] },
    @Body() body: { sourceLabel?: string },
  ) {
    const file = files?.file?.[0];
    if (!file?.buffer) {
      throw AppException.validation('file is required');
    }
    const sources = files?.sourcesFile?.[0];
    return this.intake.dryRun(user, {
      file: {
        buffer: file.buffer,
        mimetype: file.mimetype,
        originalname: file.originalname,
      },
      sourcesFile: sources?.buffer
        ? {
            buffer: sources.buffer,
            mimetype: sources.mimetype,
            originalname: sources.originalname,
          }
        : null,
      sourceLabel: body?.sourceLabel,
    });
  }

  @Get('batches/:batchId')
  @Roles('operator', 'administrator', 'super-administrator')
  getBatch(@CurrentUser() user: AuthPrincipal, @Param('batchId') batchId: string) {
    return this.intake.getBatch(user, batchId);
  }

  @Post('batches/:batchId/apply')
  @Roles('administrator', 'super-administrator')
  apply(
    @CurrentUser() user: AuthPrincipal,
    @Param('batchId') batchId: string,
    @Body(new ZodValidationPipe(applyBody)) body: z.infer<typeof applyBody>,
  ) {
    return this.intake.apply(user, batchId, body);
  }
}
