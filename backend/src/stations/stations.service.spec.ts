import { Repository } from 'typeorm';
import { Station } from './station.entity';
import { StationsService } from './stations.service';

describe('StationsService pickup selection', () => {
  it('queries only stations covering the pickup and ranks availability, distance, then id', async () => {
    const query = jest.fn().mockResolvedValue([{ id: 'station-a' }]);
    const service = new StationsService({ query } as unknown as Repository<Station>);
    await expect(service.findServingPickup(41, 29)).resolves.toEqual([{ id: 'station-a' }]);
    expect(query.mock.calls[0][0]).toContain('ST_Covers');
    expect(query.mock.calls[0][0]).toContain('ST_DWithin');
    expect(query.mock.calls[0][0]).toContain('d.status = \'available\'');
    expect(query.mock.calls[0][0]).toContain('s.id ASC');
    expect(query).toHaveBeenCalledWith(expect.any(String), [29, 41]);
  });
});
