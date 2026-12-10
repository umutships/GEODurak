import { validateEnvironment } from './environment';

describe('production environment secret validation', () => {
  it('rejects legacy database and JWT secrets', () => {
    expect(() => validateEnvironment({
      NODE_ENV: 'production',
      DB_HOST: 'db.internal',
      DB_NAME: 'geodurak',
      DB_USER: 'umut',
      DB_PASS: 'durak123',
      DB_SYNC: 'false',
      JWT_SECRET: 'super-secret-geodurak-key',
      JWT_SECRET_VERSION: '2',
      REDIS_URL: 'redis://:strong-password@redis.internal:6379/0',
    })).toThrow();
  });

  it('rejects a non-positive JWT secret version', () => {
    expect(() => validateEnvironment({
      NODE_ENV: 'development',
      JWT_SECRET: 'new-random-secret-with-at-least-32-characters',
      JWT_SECRET_VERSION: '0',
    })).toThrow('JWT_SECRET_VERSION');
  });
});
