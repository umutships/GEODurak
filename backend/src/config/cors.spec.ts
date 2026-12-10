import { getAllowedOrigins } from './cors';

describe('CORS origin configuration', () => {
  const original = process.env.CORS_ORIGIN;

  afterEach(() => {
    if (original === undefined) delete process.env.CORS_ORIGIN;
    else process.env.CORS_ORIGIN = original;
  });

  it('returns an explicit allowlist and trims whitespace', () => {
    process.env.CORS_ORIGIN = 'https://admin.example.com, https://second.example.com';
    expect(getAllowedOrigins()).toEqual([
      'https://admin.example.com',
      'https://second.example.com',
    ]);
  });

  it('fails closed when no origins are configured', () => {
    delete process.env.CORS_ORIGIN;
    expect(getAllowedOrigins()).toBe(false);
  });
});
