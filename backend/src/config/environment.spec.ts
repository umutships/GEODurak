import { validateEnvironment } from './environment';

describe('production environment secret validation', () => {
  const validProductionEnvironment = () => ({
    NODE_ENV: 'production',
    CORS_ORIGIN: 'https://admin.geodurak.example',
    DB_HOST: 'db',
    DB_NAME: 'geodurak_db',
    DB_USER: 'geodurak_app',
    DB_PASS: 'b6f8a17d3c9e5a2f7b4d6c8e1a3f5b7d',
    DB_SYNC: 'false',
    TRUST_PROXY: '172.28.0.2',
    REDIS_HOST: 'redis',
    REDIS_PASSWORD: '9a4f6c2d8e1b5a7f3c6d9e2b4a8f1c5d',
    JWT_SECRET: '0x6ba72f0c4e8d1a5f9b3c7e2d6a0f4c8b',
    JWT_SECRET_VERSION: '1',
  });

  it('rejects legacy database and JWT secrets', () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: 'production',
        DB_HOST: 'db.internal',
        DB_NAME: 'geodurak',
        DB_USER: 'umut',
        DB_PASS: 'durak123',
        DB_SYNC: 'false',
        JWT_SECRET: 'super-secret-geodurak-key',
        JWT_SECRET_VERSION: '2',
        REDIS_URL: 'redis://:strong-password@redis.internal:6379/0',
      }),
    ).toThrow();
  });

  it('rejects a non-positive JWT secret version', () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: 'development',
        JWT_SECRET: 'new-random-secret-with-at-least-32-characters',
        JWT_SECRET_VERSION: '0',
      }),
    ).toThrow('JWT_SECRET_VERSION');
  });

  it.each([
    'replace_with_a_unique_app_database_password',
    'replace_with_a_unique_database_password',
    'your_database_password',
    'durak123',
  ])('rejects placeholder or legacy database passwords (%s)', (password) => {
    expect(() =>
      validateEnvironment({
        ...validProductionEnvironment(),
        DB_PASS: password,
      }),
    ).toThrow();
  });

  it.each(['replace_with_a_unique_redis_password', 'your_redis_password'])(
    'rejects placeholder Redis passwords (%s)',
    (password) => {
      expect(() =>
        validateEnvironment({
          ...validProductionEnvironment(),
          REDIS_PASSWORD: password,
        }),
      ).toThrow();
    },
  );

  it('rejects placeholder passwords for every supplied production secret setting', () => {
    expect(() =>
      validateEnvironment({
        ...validProductionEnvironment(),
        DEMO_ADMIN_PASSWORD:
          'replace_with_a_unique_password_of_at_least_10_characters',
      }),
    ).toThrow('DEMO_ADMIN_PASSWORD');
  });

  it.each([
    'replace_with_a_random_secret_of_at_least_32_characters',
    'A'.repeat(48),
    'password',
  ])('rejects weak JWT secrets (%s)', (secret) => {
    expect(() =>
      validateEnvironment({
        ...validProductionEnvironment(),
        JWT_SECRET: secret,
      }),
    ).toThrow('JWT_SECRET');
  });

  it('requires an HTTPS CORS allowlist, explicit DB_SYNC false, and a trusted proxy IP', () => {
    const config = validProductionEnvironment();
    expect(() => validateEnvironment({ ...config, CORS_ORIGIN: '*' })).toThrow(
      'CORS_ORIGIN',
    );
    expect(() => validateEnvironment({ ...config, DB_SYNC: 'true' })).toThrow(
      'DB_SYNC',
    );
    expect(() =>
      validateEnvironment({ ...config, TRUST_PROXY: '172.28.0.0/24' }),
    ).toThrow('TRUST_PROXY');
  });
});
