/**
 * Assert Bangkok generic / held rows are not traveler-visible (published).
 */
import postgres from 'postgres';

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const sql = postgres(databaseUrl, { max: 1 });
  try {
    const heldGenerics = await sql<{
      slug: string;
      lifecycle_status: string;
      category: string;
    }[]>`
      select p.slug,
             p.lifecycle_status::text as lifecycle_status,
             p.category::text as category
      from catalog.places p
      join catalog.destinations d on d.id = p.destination_id
      where d.slug = 'bangkok'
        and p.lifecycle_status <> 'published'
        and (
          p.slug ilike '%cooking%'
          or p.slug ilike '%massage%'
          or p.slug ilike '%cruise%'
          or p.slug ilike '%ayutthaya%'
          or p.slug ilike '%maeklong%'
          or p.slug ilike '%grand-palace-and%'
        )
      order by p.slug
    `;

    const publishedGenerics = await sql<{ slug: string }[]>`
      select p.slug
      from catalog.places p
      join catalog.destinations d on d.id = p.destination_id
      where d.slug = 'bangkok'
        and p.lifecycle_status = 'published'
        and (
          p.slug ilike '%cooking%'
          or p.slug ilike '%massage%'
          or p.slug ilike '%cruise%'
          or p.slug ilike '%ayutthaya%'
          or p.slug ilike '%maeklong%'
          or p.slug ilike '%grand-palace-and%'
        )
      order by p.slug
    `;

    const publishedByCategory = await sql<{ category: string; n: number }[]>`
      select p.category::text as category, count(*)::int as n
      from catalog.places p
      join catalog.destinations d on d.id = p.destination_id
      where d.slug = 'bangkok'
        and p.lifecycle_status = 'published'
      group by 1
      order by 1
    `;

    const report = {
      publishedByCategory,
      heldGenerics,
      publishedGenerics,
      ok: publishedGenerics.length === 0,
    };
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exitCode = 1;
  } finally {
    await sql.end({ timeout: 1 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
