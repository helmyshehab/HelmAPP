import assert from 'node:assert/strict';
import test from 'node:test';
import { AppException } from '../src/common/errors/app.exception.ts';
import { CatalogAdminService } from '../src/modules/catalog/application/catalog-admin.service.ts';
import { CatalogQueryService } from '../src/modules/catalog/application/catalog-query.service.ts';
import {
  pickCountryMediaForPlatform,
  toPublicCountryMedia,
} from '../src/modules/catalog/application/country-media.mapper.ts';
import { MockStorageAdapter } from '../src/infrastructure/adapters/mock/mock-storage.adapter.ts';
import {
  COUNTRY_MEDIA_BUCKET,
  CATALOG_COVER_URL_TTL_SECONDS,
} from '../src/infrastructure/ports/storage.port.ts';
import type { AuthPrincipal } from '../src/infrastructure/ports/auth.port.ts';

function principal(
  roles: AuthPrincipal['roles'],
): AuthPrincipal {
  return {
    userId: '55555555-5555-5555-5555-555555555555',
    roles,
    rolesSource: 'database',
  };
}

async function expectCode(fn: () => Promise<unknown>, code: string) {
  try {
    await fn();
    assert.fail(`expected ${code}`);
  } catch (err) {
    assert.ok(err instanceof AppException);
    assert.equal(err.code, code);
  }
}

function jpegBytes(): Uint8Array {
  const body = new Uint8Array(32);
  body[0] = 0xff;
  body[1] = 0xd8;
  body[2] = 0xff;
  body[3] = 0xd9;
  return body;
}

const countryRow = {
  code: 'ID',
  nameEn: 'Indonesia',
  nameAr: 'إندونيسيا',
  defaultCurrency: 'IDR',
  phoneCode: '+62',
  isActive: true,
};

test('pickCountryMediaForPlatform prefers platform then shared; no cross-role', () => {
  const rows = [
    {
      countryCode: 'ID',
      role: 'cover',
      platform: 'shared',
      mediaId: '1',
      storageBucket: COUNTRY_MEDIA_BUCKET,
      storagePath: 'countries/ID/cover/shared/a.jpg',
      altTextEn: 'Shared cover',
      altTextAr: null,
      attribution: null,
      sourceUrl: null,
    },
    {
      countryCode: 'ID',
      role: 'cover',
      platform: 'mobile',
      mediaId: '2',
      storageBucket: COUNTRY_MEDIA_BUCKET,
      storagePath: 'countries/ID/cover/mobile/b.jpg',
      altTextEn: 'Mobile cover',
      altTextAr: null,
      attribution: null,
      sourceUrl: null,
    },
    {
      countryCode: 'ID',
      role: 'portrait',
      platform: 'shared',
      mediaId: '3',
      storageBucket: COUNTRY_MEDIA_BUCKET,
      storagePath: 'countries/ID/portrait/shared/c.jpg',
      altTextEn: 'Portrait',
      altTextAr: null,
      attribution: null,
      sourceUrl: null,
    },
  ];

  assert.equal(
    pickCountryMediaForPlatform(rows, 'cover', 'mobile')?.mediaId,
    '2',
  );
  assert.equal(
    pickCountryMediaForPlatform(rows, 'cover', 'web')?.mediaId,
    '1',
  );
  assert.equal(
    pickCountryMediaForPlatform(rows, 'hero', 'mobile'),
    null,
  );
});

test('toPublicCountryMedia includes expiresAt and omits storage fields', () => {
  const expiresAt = '2026-12-04T20:00:00.000Z';
  const media = toPublicCountryMedia(
    { altTextEn: 'Bali coast', altTextAr: 'ساحل بالي' },
    'https://example.test/signed',
    expiresAt,
  );
  assert.equal(media.url, 'https://example.test/signed');
  assert.equal(media.expiresAt, expiresAt);
  assert.equal(media.altTextEn, 'Bali coast');
  assert.equal('storagePath' in media, false);
});

test('uploadCountryMedia forbids operators and requires alt + file', async () => {
  const storage = new MockStorageAdapter();
  const repo = {
    getCountryByCode: async () => countryRow,
  };
  const admin = new CatalogAdminService(
    repo as never,
    { record: async () => undefined } as never,
    null,
    storage,
  );

  await expectCode(
    () =>
      admin.uploadCountryMedia(
        principal(['operator']),
        'ID',
        'cover',
        'shared',
        { buffer: jpegBytes(), mimetype: 'image/jpeg' },
        'Cover',
      ),
    'FORBIDDEN',
  );

  await expectCode(
    () =>
      admin.uploadCountryMedia(
        principal(['administrator']),
        'ID',
        'cover',
        'shared',
        { buffer: jpegBytes(), mimetype: 'image/jpeg' },
        '   ',
      ),
    'VALIDATION_FAILED',
  );
});

test('uploadCountryMedia success retires unreferenced prior asset', async () => {
  const storage = new MockStorageAdapter();
  const oldPath = 'countries/ID/cover/shared/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg';
  await storage.uploadPrivateObject({
    bucket: COUNTRY_MEDIA_BUCKET,
    path: oldPath,
    body: jpegBytes(),
    contentType: 'image/jpeg',
  });

  const repo = {
    getCountryByCode: async () => countryRow,
    replaceCountryMedia: async (input: { mediaId: string; storagePath: string }) => ({
      mediaId: input.mediaId,
      replaced: [
        {
          mediaId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          storageBucket: COUNTRY_MEDIA_BUCKET,
          storagePath: oldPath,
        },
      ],
    }),
    countActiveMediaReferences: async () => 0,
    deactivateMediaAsset: async () => undefined,
    listCountryMedia: async () => [],
  };
  const admin = new CatalogAdminService(
    repo as never,
    { record: async () => undefined } as never,
    null,
    storage,
  );

  const result = await admin.uploadCountryMedia(
    principal(['administrator']),
    'ID',
    'cover',
    'shared',
    { buffer: jpegBytes(), mimetype: 'image/jpeg' },
    'Indonesia cover',
    'غلاف إندونيسيا',
    'Photo © HELM',
    'https://example.test/license',
  );

  assert.equal(result.code, 'ID');
  assert.equal(storage.objects.has(`${COUNTRY_MEDIA_BUCKET}:${oldPath}`), false);
});

test('listCountries includeMedia resolves platform fallback and expiresAt', async () => {
  const storage = new MockStorageAdapter();
  const path = 'countries/ID/cover/shared/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.jpg';
  await storage.uploadPrivateObject({
    bucket: COUNTRY_MEDIA_BUCKET,
    path,
    body: jpegBytes(),
    contentType: 'image/jpeg',
  });

  const repo = {
    listCountries: async () => ({
      items: [countryRow],
      total: 1,
      limit: 20,
      offset: 0,
    }),
    listCountryMedia: async () => [
      {
        countryCode: 'ID',
        role: 'cover',
        platform: 'shared',
        mediaId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
        storageBucket: COUNTRY_MEDIA_BUCKET,
        storagePath: path,
        altTextEn: 'Indonesia',
        altTextAr: null,
        attribution: null,
        sourceUrl: null,
        isPublic: true,
        isActive: true,
      },
    ],
  };

  const queries = new CatalogQueryService(repo as never, storage);
  const withoutMedia = await queries.listCountries({});
  assert.equal('media' in (withoutMedia.items[0] as object), false);

  const withMedia = await queries.listCountries({
    includeMedia: true,
    platform: 'mobile',
  });
  const item = withMedia.items[0] as {
    media?: { cover?: { url: string; expiresAt: string; altTextEn?: string } };
  };
  assert.ok(item.media?.cover?.url);
  assert.ok(item.media?.cover?.expiresAt);
  assert.equal(item.media?.cover?.altTextEn, 'Indonesia');
  const expiresMs = Date.parse(item.media!.cover!.expiresAt);
  assert.ok(
    Math.abs(expiresMs - (Date.now() + CATALOG_COVER_URL_TTL_SECONDS * 1000)) <
      5000,
  );
});

test('listCountries omits role when signing fails without failing the list', async () => {
  const brokenStorage = {
    createSignedDownloadUrl: async () => {
      throw new Error('signing down');
    },
  };
  const repo = {
    listCountries: async () => ({
      items: [countryRow],
      total: 1,
      limit: 20,
      offset: 0,
    }),
    listCountryMedia: async () => [
      {
        countryCode: 'ID',
        role: 'cover',
        platform: 'shared',
        mediaId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
        storageBucket: COUNTRY_MEDIA_BUCKET,
        storagePath: 'countries/ID/cover/shared/a.jpg',
        altTextEn: 'Indonesia',
        altTextAr: null,
        attribution: null,
        sourceUrl: null,
        isPublic: true,
        isActive: true,
      },
    ],
  };
  const queries = new CatalogQueryService(repo as never, brokenStorage as never);
  const result = await queries.listCountries({
    includeMedia: true,
    platform: 'web',
  });
  assert.equal((result.items[0] as { media?: unknown }).media, undefined);
});
