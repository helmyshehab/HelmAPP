import postgres from 'postgres';
import {
  normalizeName,
  type IdentityRecord,
} from '../src/modules/catalog/domain/expansion-research-seed.ts';

export async function loadExpansionResearchIdentityIndex(databaseUrl: string): Promise<IdentityRecord[]> {
  const url = new URL(databaseUrl);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      !/^\/helm_qa_[a-z0-9_]+$/.test(url.pathname)) {
    throw new Error('Identity preview requires a disposable local helm_qa_ database.');
  }

  const database = postgres(databaseUrl, { max: 1, onnotice() {} });
  try {
    return await database.begin('read only', async (tx) => {
      const rows = await tx<{
        id: string;
        destination: string;
        name: string;
        external_key: string | null;
        approved_keys: string[];
      }[]>`
        select p.id::text, d.slug as destination, p.name_en as name, p.external_key,
          array(
            select m.mapping_key
            from catalog.intake_identity_mappings m
            where m.place_id = p.id and m.approved and m.approved_at is not null
              and m.supplier_code is null
            order by m.mapping_key
          ) as approved_keys
        from catalog.places p
        join catalog.destinations d on d.id = p.destination_id
        where p.lifecycle_status not in ('archived', 'rejected')
          and d.lifecycle_status not in ('archived', 'rejected')
        order by d.slug, p.id
      `;
      return rows.map((row) => ({
        helmId: row.id,
        destinationId: row.destination,
        externalKeys: [...new Set([...(row.external_key ? [row.external_key] : []), ...row.approved_keys])],
        supplierKey: null,
        officialUrl: null,
        normalizedName: normalizeName(row.name),
        linkClass: 'helm_key',
        protectedManualPrice: null,
      }));
    });
  } finally {
    await database.end();
  }
}
