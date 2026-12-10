import { GeocodeService } from './geocode.service';

describe('GeocodeService', () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; delete process.env.GEOCODER_URL; });

  it('maps results, identifies itself and caches repeated queries', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => [{ display_name: 'Taksim Meydanı', lat: '41.0369', lon: '28.9850' }],
    });
    global.fetch = fetchMock as any;
    const service = new GeocodeService();

    const expected = [{ address: 'Taksim Meydanı', latitude: 41.0369, longitude: 28.985 }];
    await expect(service.search('Taksim')).resolves.toEqual(expected);
    await expect(service.search('Taksim')).resolves.toEqual(expected);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].headers['User-Agent']).toContain('GeoDurak');
  });

  it('can be switched off without a code change', async () => {
    process.env.GEOCODER_URL = 'off';
    await expect(new GeocodeService().search('Taksim')).rejects.toMatchObject({ status: 503 });
  });
});
