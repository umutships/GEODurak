import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Station } from './station.entity';

@Injectable()
export class StationsService {
  constructor(
    @InjectRepository(Station)
    private stationsRepo: Repository<Station>,
  ) {}

  async findAll(): Promise<Station[]> {
    return this.stationsRepo.find();
  }

  /** Stations whose configured service area covers the pickup, ordered by
   * live availability first, then center distance and stable station id. */
  async findServingPickup(latitude: number, longitude: number): Promise<Station[]> {
    return this.stationsRepo.query(`
      SELECT s.*
      FROM stations s
      WHERE ST_Covers(s.geofence, ST_SetSRID(ST_MakePoint($1, $2), 4326))
         OR ST_DWithin(
              ST_SetSRID(ST_MakePoint(s."centerLng", s."centerLat"), 4326)::geography,
              ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
              s."radiusMeters"
            )
      ORDER BY
        EXISTS (
          SELECT 1 FROM drivers d
          WHERE d."stationId" = s.id AND d.status = 'available'
            AND d."isInsideGeofence" = true
        ) DESC,
        ST_Distance(
          ST_SetSRID(ST_MakePoint(s."centerLng", s."centerLat"), 4326)::geography,
          ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
        ) ASC,
        s.id ASC
    `, [longitude, latitude]);
  }

  async findOne(id: string): Promise<Station | null> {
    return this.stationsRepo.findOne({ where: { id } });
  }

  async create(data: Partial<Station>): Promise<Station> {
    const station = this.stationsRepo.create(data);
    return this.stationsRepo.save(station);
  }

  async getGeofenceWKT(stationId: string): Promise<string | null> {
    const result = await this.stationsRepo.query(
      `SELECT ST_AsEWKT(geofence) as wkt FROM stations WHERE id = $1`,
      [stationId],
    );
    return result.length > 0 ? result[0].wkt : null;
  }
}
