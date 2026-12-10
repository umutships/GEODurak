import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { DRIVER_ACTIVE_STATUSES, Trip, TripStatus } from './trip.entity';
import { DriversService } from '../drivers/drivers.service';

@Injectable()
export class TripsService {
  constructor(
    @InjectRepository(Trip)
    private tripsRepo: Repository<Trip>,
    private driversService: DriversService,
  ) {}

  async createTrip(data: Partial<Trip>): Promise<Trip> {
    const trip = this.tripsRepo.create({ ...data, status: TripStatus.PENDING });
    try { return await this.tripsRepo.save(trip); }
    catch (error) {
      if ((error as { code?: string })?.code === '23505') throw new ConflictException('Passenger already has an active trip.');
      throw error;
    }
  }

  async removePendingTrip(id: string): Promise<void> {
    await this.tripsRepo.createQueryBuilder().delete().from(Trip)
      .where('id = :id AND status = :status', { id, status: TripStatus.PENDING }).execute();
  }

  async findAll(): Promise<Trip[]> {
    return this.tripsRepo.find({ order: { createdAt: 'DESC' } });
  }

  async findOne(id: string): Promise<Trip | null> {
    return this.tripsRepo.findOne({ where: { id } });
  }

  async findPassengerTrip(passengerId: string, tripId: string): Promise<Trip | null> {
    return this.tripsRepo.findOne({ where: { id: tripId, passengerId } });
  }

  async findPassengerTrips(passengerId: string): Promise<Trip[]> {
    return this.tripsRepo.find({ where: { passengerId }, order: { createdAt: 'DESC' } });
  }

  async requirePassengerTrip(passengerId: string, tripId: string): Promise<Trip> {
    const trip = await this.findPassengerTrip(passengerId, tripId);
    if (!trip) throw new NotFoundException('Trip not found.');
    return trip;
  }

  async findAssigned(): Promise<Trip[]> {
    return this.tripsRepo.find({ where: { status: TripStatus.ASSIGNED } });
  }

  async findActiveTrips(): Promise<Trip[]> {
    return this.tripsRepo.find({ where: { status: In(DRIVER_ACTIVE_STATUSES) } });
  }

  async findActiveForDriver(driverId: string): Promise<Trip | null> {
    return this.tripsRepo.createQueryBuilder('trip')
      .where('trip."driverId" = :driverId', { driverId })
      .andWhere('trip.status IN (:...statuses)', { statuses: DRIVER_ACTIVE_STATUSES })
      .getOne();
  }

  async findPendingForStation(stationId: string): Promise<Trip[]> {
    return this.tripsRepo.find({
      where: { stationId, status: TripStatus.PENDING },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
  }

  async findPending(): Promise<Trip[]> {
    return this.tripsRepo.find({ where: { status: TripStatus.PENDING }, order: { createdAt: 'ASC', id: 'ASC' } });
  }

  async assignTrip(tripId: string, driverId: string): Promise<Trip | null> {
    return this.tripsRepo.manager.transaction(async (manager) => {
      // Serialize assignment attempts for a driver. The following conditional
      // update then observes any active trip committed by the prior waiter.
      await manager.query('SELECT id FROM drivers WHERE id = $1 FOR UPDATE', [driverId]);
      const repository = manager.getRepository(Trip);
      const result = await repository.createQueryBuilder()
        .update(Trip)
        .set({ driverId, status: TripStatus.ASSIGNED, assignedAt: new Date() })
        .where(`
          "trips"."id" = :tripId
          AND "trips"."status" = :status
          AND NOT EXISTS (
            SELECT 1 FROM trips earlier
            WHERE earlier."stationId" = "trips"."stationId"
              AND earlier.status = :status
              AND (earlier."createdAt" < "trips"."createdAt"
                OR (earlier."createdAt" = "trips"."createdAt" AND earlier.id < "trips".id))
          )
          AND NOT EXISTS (
            SELECT 1 FROM trips active
            WHERE active."driverId" = :driverId
              AND active.status IN (:...activeStatuses)
          )
        `, {
          tripId,
          driverId,
          status: TripStatus.PENDING,
          activeStatuses: DRIVER_ACTIVE_STATUSES,
        })
        .execute();
      if (!result.affected) return null;
      return repository.findOne({ where: { id: tripId } });
    });
  }

  async unassignTrip(tripId: string, driverId: string): Promise<boolean> {
    const result = await this.tripsRepo.createQueryBuilder()
      .update(Trip)
      .set({ driverId: null, status: TripStatus.PENDING, assignedAt: null })
      .where('id = :tripId AND "driverId" = :driverId AND status = :status', { tripId, driverId, status: TripStatus.ASSIGNED })
      .execute();
    return !!result.affected;
  }

  async acceptTrip(tripId: string, driverId: string): Promise<Trip | null> {
    const result = await this.tripsRepo.createQueryBuilder()
      .update(Trip)
      .set({
      status: TripStatus.ACCEPTED,
      acceptedAt: new Date(),
      })
      .where('id = :tripId AND "driverId" = :driverId AND status = :status', { tripId, driverId, status: TripStatus.ASSIGNED })
      .execute();
    if (!result.affected) return null;
    return this.tripsRepo.findOne({ where: { id: tripId } });
  }

  /** Atomic: only the assigned driver, and only from accepted. */
  async startTrip(tripId: string, driverId: string): Promise<Trip | null> {
    const result = await this.tripsRepo.createQueryBuilder()
      .update(Trip)
      .set({ status: TripStatus.IN_PROGRESS, startedAt: new Date() })
      .where('id = :tripId AND "driverId" = :driverId AND status = :status', { tripId, driverId, status: TripStatus.ACCEPTED })
      .execute();
    if (!result.affected) return null;
    return this.tripsRepo.findOne({ where: { id: tripId } });
  }

  async completeTrip(tripId: string, driverId: string): Promise<Trip | null> {
    const result = await this.tripsRepo.createQueryBuilder()
      .update(Trip)
      .set({
      status: TripStatus.COMPLETED,
      completedAt: new Date(),
      })
      .where('id = :tripId AND "driverId" = :driverId AND status = :status', { tripId, driverId, status: TripStatus.IN_PROGRESS })
      .execute();
    if (!result.affected) return null;
    return this.tripsRepo.findOne({ where: { id: tripId } });
  }

  async cancelTrip(tripId: string): Promise<Trip | null> {
    const result = await this.tripsRepo.createQueryBuilder()
      .update(Trip)
      .set({ status: TripStatus.CANCELLED })
      .where('id = :tripId AND status IN (:...statuses)', {
        tripId,
        statuses: [TripStatus.PENDING, ...DRIVER_ACTIVE_STATUSES],
      })
      .execute();
    if (!result.affected) return null;
    return this.tripsRepo.findOne({ where: { id: tripId } });
  }

  /** A passenger may cancel their own trip until the ride has started. */
  async cancelPassengerTrip(passengerId: string, tripId: string): Promise<Trip | null> {
    const result = await this.tripsRepo.createQueryBuilder()
      .update(Trip)
      .set({ status: TripStatus.CANCELLED })
      .where('id = :tripId AND "passengerId" = :passengerId AND status IN (:...statuses)', {
        tripId,
        passengerId,
        statuses: [TripStatus.PENDING, TripStatus.ASSIGNED, TripStatus.ACCEPTED],
      })
      .execute();
    if (!result.affected) return null;
    return this.tripsRepo.findOne({ where: { id: tripId } });
  }

  async remove(id: string): Promise<{ deleted: boolean }> {
    await this.tripsRepo.delete(id);
    return { deleted: true };
  }

  async getTodayTrips(): Promise<Trip[]> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return this.tripsRepo
      .createQueryBuilder('trip')
      .where('trip.createdAt >= :today', { today })
      .orderBy('trip.createdAt', 'DESC')
      .getMany();
  }

  async getHourlyStats(): Promise<any[]> {
    return this.tripsRepo.query(`
      SELECT 
        EXTRACT(HOUR FROM "createdAt") as hour,
        COUNT(*) as count
      FROM trips
      WHERE "createdAt" >= CURRENT_DATE
      GROUP BY hour
      ORDER BY hour
    `);
  }
}
