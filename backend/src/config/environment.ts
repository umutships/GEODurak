const DEMO_DATABASE_NAME = 'geodurak_demo';
const PLACEHOLDER_VALUES = new Set([
  'your_username',
  'your_database_password',
  'your_database_name',
  'replace_with_a_random_secret_of_at_least_32_characters',
]);
const LEGACY_DB_VALUES = new Set(['umut', 'durak123']);
const LEGACY_JWT_VALUES = new Set([
  'super-secret-key',
  'super-secret-geodurak-key',
]);

/** Fail fast when an environment could connect to or expose the wrong dataset. */
export function validateEnvironment(config: Record<string, unknown>) {
  const env = config as Record<string, string | undefined>;
  const isProduction = env.NODE_ENV === 'production';
  const demoMode = env.DEMO_MODE === 'true';
  const jwtSecret = env.JWT_SECRET ?? '';

  if (jwtSecret.length < 32 || PLACEHOLDER_VALUES.has(jwtSecret) || LEGACY_JWT_VALUES.has(jwtSecret)) {
    throw new Error('JWT_SECRET must be an environment-specific secret of at least 32 characters.');
  }
  const secretVersion = env.JWT_SECRET_VERSION ?? '1';
  if (!/^[1-9][0-9]*$/.test(secretVersion)) {
    throw new Error('JWT_SECRET_VERSION must be a positive integer.');
  }
  if (demoMode && (isProduction || env.DB_NAME !== DEMO_DATABASE_NAME)) {
    throw new Error(`DEMO_MODE requires a non-production environment and DB_NAME=${DEMO_DATABASE_NAME}.`);
  }
  if (isProduction) {
    if (!env.CORS_ORIGIN?.split(',').map(origin => origin.trim()).filter(Boolean).length) {
      throw new Error('Production requires an explicit CORS_ORIGIN allowlist.');
    }
    if (demoMode || env.DB_NAME === DEMO_DATABASE_NAME) {
      throw new Error('Production cannot use the demo environment or demo database.');
    }
    if (!env.DB_HOST || !env.DB_NAME || !env.DB_USER || !env.DB_PASS || env.DB_USER === 'postgres') {
      throw new Error('Production requires an explicit application database host, name, user, and password.');
    }
    if (PLACEHOLDER_VALUES.has(env.DB_PASS) || LEGACY_DB_VALUES.has(env.DB_PASS)
      || LEGACY_DB_VALUES.has(env.DB_USER)) {
      throw new Error('Production DB_PASS must be an environment-specific secret.');
    }
    if (env.DB_SYNC === 'true') throw new Error('DB_SYNC must be false in production.');

    const redisUrl = env.REDIS_URL;
    if (!redisUrl) throw new Error('Production requires a dedicated authenticated REDIS_URL.');
    let redis: URL;
    try {
      redis = new URL(redisUrl);
    } catch {
      throw new Error('Production REDIS_URL must be a valid Redis URL.');
    }
    const redisHost = redis.hostname.replace(/^\[|\]$/g, '');
    if (!redis.password || ['localhost', '127.0.0.1', '::1'].includes(redisHost)) {
      throw new Error('Production REDIS_URL must use a remote Redis host and an environment-specific password.');
    }
  }
  return config;
}
