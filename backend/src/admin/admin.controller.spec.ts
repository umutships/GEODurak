import { BadRequestException } from '@nestjs/common';
import { AdminController } from './admin.controller';

describe('AdminController station creation', () => {
  const controller = new AdminController({} as any, {} as any, { create: jest.fn() } as any, {} as any);

  it('rejects non-numeric coordinates before constructing the geofence expression', async () => {
    const malicious = {
      name: 'Station',
      centerLat: 0,
      centerLng: "0'); DROP TABLE stations; --" as unknown as number,
    };

    await expect(controller.createStation(malicious)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects coordinates outside geographic bounds', async () => {
    await expect(controller.createStation({ name: 'Station', centerLat: 91, centerLng: 0 }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('stores a closed GeoJSON ring around the center', async () => {
    const create = jest.fn();
    const withCreate = new AdminController({} as any, {} as any, { create } as any, {} as any);
    await withCreate.createStation({ name: ' Beşiktaş ', centerLat: 41, centerLng: 29, radiusMeters: 300 });
    const station = create.mock.calls[0][0];
    const ring = station.geofence.coordinates[0];
    expect(station.name).toBe('Beşiktaş');
    expect(ring).toHaveLength(33);
    expect(ring[32]).toEqual(ring[0]);
  });
});
