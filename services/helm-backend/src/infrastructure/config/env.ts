import { z } from 'zod';

function parseEnvironmentJson(value: unknown): unknown {
  if (value === '') return undefined;
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value) as unknown; } catch { return value; }
}

const theannaApproval = z.object({
  quoteId: z.string().uuid(),
  travelerId: z.string().uuid(),
  revision: z.number().int().positive().max(2_147_483_647),
}).strict();

const optionalCommitSha = z.string().optional().transform((value) =>
  value && /^[a-f\d]{40}$/i.test(value) ? value.toLowerCase() : undefined,
);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8080),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  APP_NAME: z.string().default('Helm حلم'),
  APP_VERSION: z.string().default('0.1.0'),
  API_VERSION: z.string().default('v1'),
  APP_GIT_SHA: optionalCommitSha,
  RENDER_GIT_COMMIT: optionalCommitSha,

  DATABASE_URL: z.string().optional(),

  // Auth — secrets stay server-side. Prefer mock locally; never in production.
  AUTH_PROVIDER: z.enum(['mock', 'supabase_jwt']).default('mock'),
  SUPABASE_URL: z.string().url().optional().or(z.literal('').transform(() => undefined)),
  SUPABASE_ANON_KEY: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  SUPABASE_JWT_SECRET: z.string().min(32).optional(),
  SUPABASE_JWT_AUDIENCE: z.string().default('authenticated'),
  /** Optional explicit issuer; defaults to `${SUPABASE_URL}/auth/v1` when URL is set. */
  SUPABASE_JWT_ISSUER: z.string().url().optional().or(z.literal('').transform(() => undefined)),

  AI_PROVIDER: z.enum(['mock']).default('mock'),
  PAYMENT_PROVIDER: z.enum(['mock', 'paymob_sandbox', 'paymob_live']).default('mock'),
  PAYMOB_SECRET_KEY: z.string().min(1).optional(),
  PAYMOB_PUBLIC_KEY: z.string().min(1).optional(),
  PAYMOB_API_KEY: z.string().min(1).optional(),
  PAYMOB_HMAC_SECRET: z.string().min(1).optional(),
  PAYMOB_INTEGRATION_ID: z.string().regex(/^\d+$/).optional(),
  PAYMOB_BASE_URL: z.string().url().optional(),
  PAYMOB_CHECKOUT_URL: z.string().url().optional(),
  PAYMOB_NOTIFICATION_URL: z.string().url().optional(),
  PAYMOB_REDIRECTION_URL: z.string().url().optional(),
  FLIGHT_PROVIDER: z.enum(['mock']).default('mock'),
  NOTIFY_PROVIDER: z.enum(['console', 'mock']).default('console'),

  /**
   * Prompt 5 deterministic Phuket planner HTTP path.
   * Default off so existing travelers/clients are unaffected until rollout.
   * Parse explicitly — z.coerce.boolean() treats the string "false" as true.
   */
  PLANNER_DETERMINISTIC_ENABLED: z
    .union([
      z.boolean(),
      z
        .enum(['true', 'false', '1', '0'])
        .transform((v) => v === 'true' || v === '1'),
    ])
    .default(false),
  /**
   * Prompt 6 personalized Phuket planner (AI mock). Default off.
   * Requires PLANNER_DETERMINISTIC_ENABLED for deterministic fallback.
   */
  PLANNER_PERSONALIZATION_ENABLED: z
    .union([
      z.boolean(),
      z
        .enum(['true', 'false', '1', '0'])
        .transform((v) => v === 'true' || v === '1'),
    ])
    .default(false),
  /**
   * Mock all-in budget planner (flights + stays + activities + airport transfers).
   * Default off. Requires PLANNER_DETERMINISTIC_ENABLED for the generate path.
   */
  PLANNER_ALL_IN_MOCK_BUDGET_ENABLED: z
    .union([
      z.boolean(),
      z
        .enum(['true', 'false', '1', '0'])
        .transform((v) => v === 'true' || v === '1'),
    ])
    .default(false),
  /**
   * When true, blocks AI adapter planItinerary calls while still allowing
   * gated deterministic generation / fallback.
   */
  PLANNER_AI_KILL_SWITCH: z
    .union([
      z.boolean(),
      z
        .enum(['true', 'false', '1', '0'])
        .transform((v) => v === 'true' || v === '1'),
    ])
    .default(false),
  HOTEL_LIVE_QUOTES_ENABLED: z.enum(['true', 'false']).default('false'),
  HOTEL_TRAVELER_QUOTES_ENABLED: z.enum(['true', 'false']).default('false'),
  PLANNER_LIVE_QUOTE_PILOT_ENABLED: z.enum(['true', 'false']).default('false'),
  /** Exact-unit whole-stay comparison preview. Default off. Requires PLANNER_DETERMINISTIC_ENABLED. */
  PLANNER_STAY_COMPARISON_ENABLED: z.enum(['true', 'false']).default('false'),
  /**
   * Live Cairo↔Phuket itinerary (hotel + flight + transfers + activities → EGP).
   * Default off. Requires PLANNER_DETERMINISTIC_ENABLED and HOTEL_LIVE_QUOTES_ENABLED.
   */
  PLANNER_LIVE_ITINERARY_ENABLED: z.enum(['true', 'false']).default('false'),
  PLANNER_THAILAND_LOCAL_AI_MODEL: z.string().regex(/^[A-Za-z0-9._:-]+$/).max(100).optional(),
  PLANNER_THAILAND_EXPANSION_PREVIEW_ENABLED: z.enum(['true', 'false']).default('false'),
  PLANNER_THAILAND_EXPANSION_LIVE_QUOTES_ENABLED: z.enum(['true', 'false']).default('false'),
  PLANNER_THAILAND_EXPANSION_MOCK_CHECKOUT_ENABLED: z.enum(['true', 'false']).default('false'),
  PLANNER_THAILAND_LIVE_COMBO_ENABLED: z.enum(['true', 'false']).default('false'),
  /** Live combo stays may use a stored exact room or villa quote; mock-supplier quotes need PAYMENT_PROVIDER=mock. */
  PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED: z.enum(['true', 'false']).default('false'),
  /** Bali stay quote and checkout from mock supplier rates; honored only with NODE_ENV=test and PAYMENT_PROVIDER=mock. */
  PLANNER_BALI_STAY_MOCK_ENABLED: z.enum(['true', 'false']).default('false'),
  /** Staff-issued property-level stay quotes; honored only with NODE_ENV=test and mock or Paymob sandbox payments. */
  PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED: z.enum(['true', 'false']).default('false'),
  /** Approves exactly one quote revision for one traveler in the isolated Paymob sandbox. */
  PLANNER_THEANNA_SANDBOX_APPROVAL: z.preprocess(parseEnvironmentJson, theannaApproval.optional()),
  /** Production collection is disabled independently of settlement and refunds for existing intents. */
  PLANNER_THEANNA_PAYMOB_LIVE_ENABLED: z.enum(['true', 'false']).default('false'),
  PLANNER_THEANNA_PAYMOB_LIVE_APPROVAL: z.preprocess(parseEnvironmentJson, theannaApproval.extend({
    totalMinor: z.number().int().positive().max(2_147_483_647),
  }).optional()),
  PLANNER_AIR_ARABIA_VERIFIED_FARES_JSON: z.string().max(32768).optional(),
  PLANNER_AIR_ARABIA_VERIFIED_ONE_WAY_FARES_JSON: z.string().max(32768).optional(),
  PLANNER_AIR_ARABIA_PILOT_FARE_JSON: z.string().max(1024).optional(),
  PLANNER_PREFERRED_AIRLINES_ENABLED: z.enum(['true', 'false']).default('false'),
  PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH: z.coerce.number().int().min(1).max(10_000).default(30),
  /** Per-search SerpAPI request budget for multi-combination flight checks. Default 8. */
  PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: z.coerce.number().int().min(1).max(50).default(8),
  SERPAPI_KEY: z.string().min(1).optional(),
  HOTEL_LIVE_QUOTE_SERPAPI_KEY: z.string().min(1).optional(),
  HOTEL_LIVE_QUOTE_MAPPINGS_JSON: z.string().max(32_768).optional(),
  /** Monthly SerpAPI attempt budget (includes retries). Default 200. */
  HOTEL_LIVE_QUOTE_MAX_CALLS_PER_MONTH: z.coerce.number().int().min(1).max(10_000).default(200),
  /** Extra attempts after the first failure for timeout/provider_error. Default 1. */
  HOTEL_LIVE_QUOTE_MAX_RETRIES: z.coerce.number().int().min(0).max(3).default(1),
  /** Max evenly spaced check-in samples for flexible windows. Default 6. */
  HOTEL_LIVE_QUOTE_DATE_SAMPLE_LIMIT: z.coerce.number().int().min(1).max(21).default(6),
  /** Max mapped eligible hotels per search. Default 8. */
  HOTEL_LIVE_QUOTE_MAX_HOTELS: z.coerce.number().int().min(1).max(32).default(8),
  /** Max concurrent live date candidates under one generate request. Default 2. */
  PLANNER_LIVE_SEARCH_MAX_CONCURRENT_DATES: z.coerce.number().int().min(1).max(4).default(2),
  /** Wall-clock deadline for a live itinerary search (ms). Default 45000. */
  PLANNER_LIVE_SEARCH_DEADLINE_MS: z.coerce.number().int().min(1000).max(180_000).default(45_000),
  /**
   * When false, live generate stays serial (baseline measurement).
   * Default true whenever live itinerary is enabled at runtime.
   */
  PLANNER_LIVE_SEARCH_ORCHESTRATOR_ENABLED: z.enum(['true', 'false']).default('true'),
  PLANNER_PHUKET_TRANSFER_MINUTES_JSON: z.string().max(32_768).optional(),
  /** Optional Bangkok area drive-minute matrix override; defaults to in-code OSRM table. */
  PLANNER_BANGKOK_TRANSFER_MINUTES_JSON: z.string().max(32_768).optional(),
  /** Optional Chiang Mai area drive-minute matrix override; defaults to in-code planning table. */
  PLANNER_CHIANG_MAI_TRANSFER_MINUTES_JSON: z.string().max(32_768).optional(),
  /** Daily full personalized generation quota per authenticated traveler. */
  PLANNER_QUOTA_FULL_GENERATE_PER_DAY: z.coerce.number().int().min(0).max(100).default(5),
  /** Daily day-regeneration quota per authenticated traveler. */
  PLANNER_QUOTA_DAY_REGEN_PER_DAY: z.coerce.number().int().min(0).max(100).default(10),
  /** Preview session TTL in seconds. */
  PLANNER_PREVIEW_TTL_SECONDS: z.coerce.number().int().min(60).max(86_400).default(1800),
  /**
   * Phuket planner booking checkout (deposit/balance, mock payments).
   * Default off — does not replace Ubud demo checkout or trip requests.
   */
  PHUKET_BOOKING_CHECKOUT_ENABLED: z
    .union([
      z.boolean(),
      z
        .enum(['true', 'false', '1', '0'])
        .transform((v) => v === 'true' || v === '1'),
    ])
    .default(false),

  /**
   * Object storage for catalog covers.
   * `mock` — in-memory (tests / unpaid local MVP).
   * `supabase` — thin Storage REST via service role (never anon).
   */
  STORAGE_PROVIDER: z.enum(['mock', 'supabase']).default('mock'),
});

export type AppEnv = z.infer<typeof envSchema>;

export type PaymobProvider = Exclude<AppEnv['PAYMENT_PROVIDER'], 'mock'>;

export function isPaymobProvider(provider: AppEnv['PAYMENT_PROVIDER']): provider is PaymobProvider {
  return provider === 'paymob_sandbox' || provider === 'paymob_live';
}

/** Egypt dashboard keys use egy_sk_test_/egy_pk_test_; older Accept keys use sk_test_/pk_test_. */
export function isPaymobTestSecretKey(value: string): boolean {
  return value.startsWith('sk_test_') || value.startsWith('egy_sk_test_');
}

export function isPaymobTestPublicKey(value: string): boolean {
  return value.startsWith('pk_test_') || value.startsWith('egy_pk_test_');
}

export function isPaymobLiveKey(value: string): boolean {
  return value.startsWith('sk_live') || value.startsWith('pk_live')
    || value.startsWith('egy_sk_live') || value.startsWith('egy_pk_live');
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${detail}`);
  }
  const env = parsed.data;

  // Hard fail: mock auth must never run in production.
  if (env.NODE_ENV === 'production' && env.AUTH_PROVIDER === 'mock') {
    throw new Error(
      'AUTH_PROVIDER=mock is forbidden when NODE_ENV=production; set AUTH_PROVIDER=supabase_jwt',
    );
  }

  if (env.AUTH_PROVIDER === 'mock' && !env.SUPABASE_JWT_SECRET) {
    throw new Error(
      'AUTH_PROVIDER=mock requires SUPABASE_JWT_SECRET (min 32 chars); refusing hardcoded shared secret',
    );
  }

  if (env.AUTH_PROVIDER === 'supabase_jwt' && !env.SUPABASE_JWT_SECRET && !env.SUPABASE_URL) {
    throw new Error(
      'AUTH_PROVIDER=supabase_jwt requires SUPABASE_JWT_SECRET (local) or SUPABASE_URL (JWKS)',
    );
  }

  if (env.NODE_ENV === 'production' && !env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required when NODE_ENV=production');
  }

  if (env.STORAGE_PROVIDER === 'supabase') {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error(
        'STORAGE_PROVIDER=supabase requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (backend-only)',
      );
    }
  }

  if (env.PLANNER_THEANNA_SANDBOX_APPROVAL && (
    env.NODE_ENV !== 'test' || env.PAYMENT_PROVIDER !== 'paymob_sandbox' ||
    env.PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED !== 'false' ||
    env.PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED !== 'false' || env.PLANNER_BALI_STAY_MOCK_ENABLED !== 'false'
  )) {
    throw new Error('Theanna approval requires Paymob sandbox test mode with the general stay flags off');
  }

  const liveEnabled = env.PLANNER_THEANNA_PAYMOB_LIVE_ENABLED === 'true';
  if ((liveEnabled || env.PLANNER_THEANNA_PAYMOB_LIVE_APPROVAL) && env.PAYMENT_PROVIDER !== 'paymob_live') {
    throw new Error('Theanna live settings require PAYMENT_PROVIDER=paymob_live');
  }
  if (env.PAYMENT_PROVIDER === 'paymob_live') {
    if (env.NODE_ENV !== 'production' || env.AUTH_PROVIDER !== 'supabase_jwt' ||
        !env.PLANNER_THEANNA_PAYMOB_LIVE_APPROVAL ||
        env.PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED !== 'false' ||
        env.PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED !== 'false' || env.PLANNER_BALI_STAY_MOCK_ENABLED !== 'false') {
      throw new Error('Paymob live requires production Supabase auth, one Theanna approval, and general stay flags off');
    }
    if (!/^(egy_)?sk_live_\S+$/.test(env.PAYMOB_SECRET_KEY ?? '') ||
        !/^(egy_)?pk_live_\S+$/.test(env.PAYMOB_PUBLIC_KEY ?? '') ||
        !env.PAYMOB_API_KEY || !env.PAYMOB_HMAC_SECRET || !env.PAYMOB_INTEGRATION_ID) {
      throw new Error('Paymob live requires live secret and public keys, API key, HMAC secret, and live card integration ID');
    }
    if ((env.PAYMOB_BASE_URL ?? 'https://accept.paymob.com') !== 'https://accept.paymob.com' ||
        new URL(env.PAYMOB_CHECKOUT_URL ?? 'https://eg.checkout.paymob.com/').href !== 'https://eg.checkout.paymob.com/') {
      throw new Error('Paymob live uses only the official Egypt API and hosted checkout');
    }
    const callback = env.PAYMOB_NOTIFICATION_URL && new URL(env.PAYMOB_NOTIFICATION_URL);
    if (!callback || callback.protocol !== 'https:' || !callback.hostname.includes('.') ||
        callback.hostname.endsWith('.localhost') || callback.username || callback.password || callback.search || callback.hash ||
        callback.pathname !== '/v1/planner/checkout/paymob/callback') {
      throw new Error('Paymob live requires an HTTPS notification URL for the HELM callback route');
    }
    if (env.PAYMOB_REDIRECTION_URL && new URL(env.PAYMOB_REDIRECTION_URL).protocol !== 'https:') {
      throw new Error('Paymob live redirect must use HTTPS');
    }
  }

  if (env.PAYMENT_PROVIDER === 'paymob_sandbox') {
    if (env.NODE_ENV !== 'test') {
      throw new Error('PAYMENT_PROVIDER=paymob_sandbox is allowed only when NODE_ENV=test');
    }
    const secret = env.PAYMOB_SECRET_KEY ?? '';
    const publicKey = env.PAYMOB_PUBLIC_KEY ?? '';
    if (!isPaymobTestSecretKey(secret) || !isPaymobTestPublicKey(publicKey)) {
      throw new Error('Paymob sandbox requires test secret and public keys');
    }
    if (isPaymobLiveKey(secret) || isPaymobLiveKey(publicKey)) {
      throw new Error('Live Paymob keys are refused');
    }
    if (!env.PAYMOB_API_KEY || !env.PAYMOB_HMAC_SECRET || !env.PAYMOB_INTEGRATION_ID) {
      throw new Error('Paymob sandbox requires API key, HMAC secret, and test integration id');
    }
    const base = env.PAYMOB_BASE_URL ?? 'https://accept.paymob.com';
    const checkout = env.PAYMOB_CHECKOUT_URL ?? 'https://eg.checkout.paymob.com/';
    const localFixture = (value: string) => {
      const url = new URL(value);
      return url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost');
    };
    if (base !== 'https://accept.paymob.com' && !localFixture(base)) {
      throw new Error('Paymob sandbox base URL must be accept.paymob.com or a local fixture');
    }
    if (new URL(checkout).href !== 'https://eg.checkout.paymob.com/' && !localFixture(checkout)) {
      throw new Error('Paymob sandbox checkout URL must be the Egypt hosted checkout or a local fixture');
    }
  }

  return env;
}

export const APP_ENV = Symbol('APP_ENV');

/** Resolve JWT issuer for Supabase tokens. */
export function resolveJwtIssuer(env: AppEnv): string | undefined {
  if (env.SUPABASE_JWT_ISSUER) return env.SUPABASE_JWT_ISSUER;
  if (env.SUPABASE_URL) {
    return new URL('/auth/v1', env.SUPABASE_URL).toString().replace(/\/$/, '');
  }
  return undefined;
}
