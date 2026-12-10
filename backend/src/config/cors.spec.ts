import { corsOriginCallback, getAllowedOrigins } from './cors';

describe('CORS origin configuration', () => {
  const original = process.env.CORS_ORIGIN;

  afterEach(() => {
    if (original === undefined) delete process.env.CORS_ORIGIN;
    else process.env.CORS_ORIGIN = original;
  });

  it('returns an explicit allowlist and trims whitespace', () => {
    process.env.CORS_ORIGIN =
      'https://admin.example.com, https://second.example.com';
    expect(getAllowedOrigins()).toEqual([
      'https://admin.example.com',
      'https://second.example.com',
    ]);
  });

  it('fails closed when no origins are configured', () => {
    delete process.env.CORS_ORIGIN;
    expect(getAllowedOrigins()).toBe(false);
  });

  it('uses the same exact allowlist at request time and allows non-browser clients', () => {
    process.env.CORS_ORIGIN = 'https://admin.example.com';
    const callback = jest.fn();

    corsOriginCallback('https://admin.example.com', callback);
    expect(callback).toHaveBeenLastCalledWith(null, true);
    corsOriginCallback('https://attacker.example', callback);
    expect(callback).toHaveBeenLastCalledWith(null, false);
    corsOriginCallback(undefined, callback);
    expect(callback).toHaveBeenLastCalledWith(null, true);
  });
});
