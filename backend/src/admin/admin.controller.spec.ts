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
});
