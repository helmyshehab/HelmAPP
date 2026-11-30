import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../../../common/auth/current-user.decorator';
import { Roles } from '../../../common/auth/roles.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { CatalogDemoRatesRepository } from '../infrastructure/catalog-demo-rates.repository';

const rateBody = z.object({ amountEgp: z.number().int().min(0).max(1000000) }).strict();

@Controller('admin/catalog')
@Roles('administrator', 'super-administrator')
export class CatalogDemoRatesController {
  constructor(@Inject(CatalogDemoRatesRepository) private readonly rates: CatalogDemoRatesRepository) {}

  @Get('places/:id/demo-rate')
  getPlaceRate(@Param('id', ParseUUIDPipe) id: string) {
    return this.rates.getPlaceRate(id);
  }

  @Put('places/:id/demo-rate')
  setPlaceRate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(rateBody)) body: z.infer<typeof rateBody>,
    @CurrentUser() user: AuthPrincipal,
  ) {
    return this.rates.setPlaceRate(id, body.amountEgp, user.userId);
  }

  @Get('demo-flight-rates')
  listFlights() {
    return this.rates.listFlights();
  }

  @Put('demo-flight-rates/:code')
  setFlightRate(
    @Param('code') code: string,
    @Body(new ZodValidationPipe(rateBody)) body: z.infer<typeof rateBody>,
    @CurrentUser() user: AuthPrincipal,
  ) {
    return this.rates.setFlightRate(code, body.amountEgp, user.userId);
  }
}
