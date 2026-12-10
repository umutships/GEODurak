import { isIP } from 'node:net';

const DEMO_DATABASE_NAME = 'geodurak_demo';
const PLACEHOLDER_VALUES = new Set([
  'your_username',
  'your_database_password',
  'your_database_name',
  'replace_with_a_random_secret_of_at_least_32_characters',
  'replace_with_a_unique_database_password',
  'replace_with_a_unique_redis_password',
  'replace_with_a_unique_password_of_at_least_10_characters',
  'replace_with_a_different_unique_password_of_at_least_10_characters',
]);
const LEGACY_DB_VALUES = new Set(['umut', 'durak123']);
const LEGACY_JWT_VALUES = new Set([
  'super-secret-key',
  'super-secret-geodurak-key',
]);
const WEAK_JWT_VALUES = new Set([
  'changeme',
  'password',
  'secret',
  'development-secret',
  'test-secret',
  'jwt-secret',
]);

function isPlaceholder(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return (
    PLACEHOLDER_VALUES.has(normalized) ||
    normalized.startsWith('replace_with_') ||
    normalized.startsWith('your_') ||
    normalized.includes('example')
  );
}

function isWeakJwtSecret(secret: string): boolean {
  const normalized = secret.trim().toLowerCase();
  return (
    secret.length < 32 ||
    isPlaceholder(secret) ||
    LEGACY_JWT_VALUES.has(secret) ||
    WEAK_JWT_VALUES.has(normalized) ||
    new Set(secret).size < 12 ||
    /^(.)\1+$/.test(secret)
  );
}

function isWeakDatabasePassword(password: string): boolean {
  return (
    password.length < 24 ||
    isPlaceholder(password) ||
    LEGACY_DB_VALUES.has(password) ||
    new Set(password).size < 12
  );
}

/** Fail fast when an environment could connect to or expose the wrong dataset. */
export function validateEnvironment(config: Record<string, unknown>) {
  const env = config as Record<string, string | undefined>;
  const isProduction = env.NODE_ENV === 'production';
  const demoMode = env.DEMO_MODE === 'true';
  const jwtSecret = env.JWT_SECRET ?? '';

  if (isWeakJwtSecret(jwtSecret)) {
    throw new Error(
      'JWT_SECRET must be a strong, environment-specific secret of at least 32 characters.',
    );
  }
  const secretVersion = env.JWT_SECRET_VERSION ?? '1';
  if (!/^[1-9][0-9]*$/.test(secretVersion)) {
    throw new Error('JWT_SECRET_VERSION must be a positive integer.');
  }
  if (demoMode && (isProduction || env.DB_NAME !== DEMO_DATABASE_NAME)) {
    throw new Error(
      `DEMO_MODE requires a non-production environment and DB_NAME=${DEMO_DATABASE_NAME}.`,
    );
  }
  if (
    env.NODE_ENV === 'development' &&
    env.DEV_GEOFENCE_ENABLED === 'true' &&
    ((env.DEV_GEOFENCE_TOKEN?.length ?? 0) < 32 ||
      isPlaceholder(env.DEV_GEOFENCE_TOKEN) ||
      new Set(env.DEV_GEOFENCE_TOKEN ?? '').size < 12)
  ) {
    throw new Error(
      'DEV_GEOFENCE_TOKEN must contain at least 32 characters when the development endpoint is enabled.',
    );
  }

  if (isProduction) {
    const placeholderSecret = Object.entries(env).find(
      ([key, value]) =>
        /(PASS(?:WORD)?|SECRET|TOKEN)$/i.test(key) && isPlaceholder(value),
    );
    if (placeholderSecret) {
      throw new Error(
        `${placeholderSecret[0]} must not use a placeholder value in production.`,
      );
    }

    const origins =
      env.CORS_ORIGIN?.split(',')
        .map((origin) => origin.trim())
        .filter(Boolean) ?? [];
    if (
      !origins.length ||
      origins.some((origin) => {
        try {
          const parsed = new URL(origin);
          return (
            parsed.protocol !== 'https:' ||
            parsed.origin !== origin ||
            parsed.hostname.includes('*')
          );
        } catch {
          return true;
        }
      })
    ) {
      throw new Error(
        'Production requires an explicit HTTPS CORS_ORIGIN allowlist without wildcards.',
      );
    }
    if (demoMode || env.DB_NAME === DEMO_DATABASE_NAME) {
      throw new Error(
        'Production cannot use the demo environment or demo database.',
      );
    }
    if (
      !env.DB_HOST ||
      !env.DB_NAME ||
      env.DB_USER !== 'geodurak_app' ||
      !env.DB_PASS
    ) {
      throw new Error(
        'Production requires the restricted geodurak_app database role and explicit connection credentials.',
      );
    }
    if (isWeakDatabasePassword(env.DB_PASS)) {
      throw new Error(
        'Production DB_PASS must be an environment-specific secret.',
      );
    }
    if (env.DB_SYNC !== 'false') {
      throw new Error('DB_SYNC must be explicitly set to false in production.');
    }
    if (!env.TRUST_PROXY || isIP(env.TRUST_PROXY) !== 4) {
      throw new Error(
        'Production TRUST_PROXY must be the exact IPv4 address of the reverse proxy.',
      );
    }

    let redisPassword = env.REDIS_PASSWORD;
    if (env.REDIS_URL) {
      let redis: URL;
      try {
        redis = new URL(env.REDIS_URL);
      } catch {
        throw new Error('Production REDIS_URL must be a valid Redis URL.');
      }
      if (!['redis:', 'rediss:'].includes(redis.protocol)) {
        throw new Error('Production REDIS_URL must use the Redis protocol.');
      }
      redisPassword = decodeURIComponent(redis.password);
      if (
        ['localhost', '127.0.0.1', '::1'].includes(
          redis.hostname.replace(/^\[|\]$/g, ''),
        )
      ) {
        throw new Error(
          'Production Redis must use a dedicated non-local host.',
        );
      }
    } else if (
      !env.REDIS_HOST ||
      ['localhost', '127.0.0.1', '::1'].includes(env.REDIS_HOST)
    ) {
      throw new Error('Production requires a dedicated Redis host.');
    }
    if (!redisPassword || isWeakDatabasePassword(redisPassword)) {
      throw new Error(
        'Production Redis must use an environment-specific password.',
      );
    }
  }
  return config;
}
