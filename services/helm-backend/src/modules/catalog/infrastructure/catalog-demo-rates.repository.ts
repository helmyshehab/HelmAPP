import { Inject, Injectable, Optional } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { legacyBaliDemoPlaceRate } from '../../trip_builder/domain/ubud-draft-quote';
import { AppException } from '../../../common/errors/app.exception';
import { DRIZZLE, type DrizzleClient } from '../../../infrastructure/adapters/drizzle/drizzle.client';

@Injectable()
export class CatalogDemoRatesRepository {
  constructor(@Optional() @Inject(DRIZZLE) private readonly db?: DrizzleClient) {}

  private requireDb(): DrizzleClient {
    if (!this.db) throw AppException.validation('Catalog pricing database is not configured');
    return this.db;
  }

  async getPlaceRate(id: string) {
    const [row] = await this.requireDb().execute<{
      amountEgp: number | null;
      updatedAt: string | null;
      slug: string;
      category: string;
      countryCode: string;
    }>(sql`
      select r.amount_egp as "amountEgp", r.updated_at as "updatedAt",
        p.slug, p.category, d.country_code as "countryCode"
      from catalog.places p
      join catalog.destinations d on d.id = p.destination_id
      left join catalog.place_demo_rates r on r.place_id = p.id
      where p.id = ${id}::uuid
    `);
    if (!row) throw AppException.notFound('Place not found');
    return {
      amountEgp: row.amountEgp ?? (row.countryCode === 'ID'
        ? legacyBaliDemoPlaceRate(row.slug, row.category) : null),
      updatedAt: row.updatedAt,
    };
  }

  async setPlaceRate(id: string, amountEgp: number, userId: string) {
    const [row] = await this.requireDb().execute<{
      amountEgp: number;
      updatedAt: string;
    }>(sql`
      insert into catalog.place_demo_rates as r (place_id, amount_egp, updated_by)
      select p.id, ${amountEgp}, ${userId}::uuid from catalog.places p where p.id = ${id}::uuid
      on conflict (place_id) do update set amount_egp = excluded.amount_egp,
        updated_by = excluded.updated_by, updated_at = statement_timestamp()
      returning amount_egp as "amountEgp", updated_at as "updatedAt"
    `);
    if (!row) throw AppException.notFound('Place not found');
    return row;
  }

  async listFlights() {
    return this.requireDb().execute<{
      code: string;
      countryCode: string;
      label: string;
      amountEgp: number;
      updatedAt: string;
    }>(sql`
      select code, country_code as "countryCode", label,
        amount_egp as "amountEgp", updated_at as "updatedAt"
      from catalog.flight_demo_rates order by country_code, code
    `);
  }

  async setFlightRate(code: string, amountEgp: number, userId: string) {
    const [row] = await this.requireDb().execute<{
      amountEgp: number;
      updatedAt: string;
    }>(sql`
      update catalog.flight_demo_rates
      set amount_egp = ${amountEgp}, updated_by = ${userId}::uuid,
        updated_at = statement_timestamp()
      where code = ${code}
      returning amount_egp as "amountEgp", updated_at as "updatedAt"
    `);
    if (!row) throw AppException.notFound('Flight rate not found');
    return row;
  }
}
