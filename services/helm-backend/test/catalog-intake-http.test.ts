/**
 * Prompt 3 intake HTTP: XLSX template must return workbook bytes (not Buffer JSON).
 * Single Nest boot per file.
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseWorkbookBuffer } from '../src/modules/catalog/domain/intake-xlsx.ts';

const databaseUrl = process.env.DATABASE_URL;
const jwtSecret =
  process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!';
const ADMIN_ID = '77777777-7777-7777-7777-777777777777';

test('intake HTTP: XLSX template downloads as binary workbook bytes', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  process.env.NODE_ENV = 'test';
  process.env.AUTH_PROVIDER = 'mock';
  process.env.SUPABASE_JWT_SECRET = jwtSecret;
  process.env.SUPABASE_JWT_AUDIENCE = process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated';
  process.env.DATABASE_URL = databaseUrl;
  process.env.LOG_LEVEL = 'error';
  process.env.API_VERSION = 'v1';
  process.env.AI_PROVIDER = 'mock';
  process.env.PAYMENT_PROVIDER = 'mock';
  process.env.FLIGHT_PROVIDER = 'mock';
  process.env.NOTIFY_PROVIDER = 'console';

  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../src/app.module.ts');
  const { MockAuthAdapter } = await import(
    '../src/infrastructure/adapters/mock/mock-auth.adapter.ts'
  );

  const nestApp = await NestFactory.create(AppModule, { logger: false });
  nestApp.setGlobalPrefix('v1');
  await nestApp.listen(0, '127.0.0.1');
  try {
    const baseUrl = await nestApp.getUrl();
    const auth = nestApp.get(MockAuthAdapter);
    const adminToken = await auth.issueAccessToken({
      userId: ADMIN_ID,
      email: 'demo.admin@helm.local',
    });

    const res = await fetch(`${baseUrl}/v1/admin/catalog/intake/templates/xlsx`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const buf = Buffer.from(await res.arrayBuffer());
    assert.equal(
      res.status,
      200,
      `status=${res.status} head=${buf.subarray(0, 80).toString('utf8')}`,
    );
    const contentType = res.headers.get('content-type') ?? '';
    assert.match(contentType, /spreadsheetml|octet-stream|excel/i);
    assert.ok(buf.length > 64, `expected workbook bytes, got length=${buf.length}`);
    const asText = buf.subarray(0, Math.min(buf.length, 64)).toString('utf8');
    assert.ok(
      !asText.startsWith('{"type":"Buffer"'),
      `XLSX endpoint returned Buffer JSON serialization: ${asText}`,
    );
    assert.equal(buf.readUInt32LE(0), 0x04034b50, 'expected ZIP/xlsx local file signature');

    const parsed = await parseWorkbookBuffer(buf);
    assert.ok(parsed.sheetNames.includes('Inventory'));
    assert.ok(parsed.inventory.length >= 1);
  } finally {
    await nestApp.close();
  }
});
