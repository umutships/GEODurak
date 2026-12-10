import { Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

export enum TripStatus {
  PENDING = 'pending',
  ASSIGNED = 'assigned',
  ACCEPTED = 'accepted',
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
}

/** Statuses in which a driver is occupied by the trip. */
export const DRIVER_ACTIVE_STATUSES = [TripStatus.ASSIGNED, TripStatus.ACCEPTED, TripStatus.IN_PROGRESS];

@Entity('trips')
@Index('IDX_trips_passengerId', ['passengerId'])
export class Trip {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', nullable: true })
  driverId: string | null;

  @Column({ type: 'uuid' })
  stationId: string;

  @Column({ type: 'uuid', nullable: true })
  passengerId: string | null;

  @Column({ type: 'double precision', nullable: true })
  pickupLatitude: number | null;

  @Column({ type: 'double precision', nullable: true })
  pickupLongitude: number | null;

  @Column({ type: 'double precision', nullable: true })
  destinationLatitude: number | null;

  @Column({ type: 'double precision', nullable: true })
  destinationLongitude: number | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  pickupAddress: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  destinationAddress: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  customerName: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  customerPhone: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  destination: string;

  @Column({ type: 'enum', enum: TripStatus, default: TripStatus.PENDING })
  status: TripStatus;

  @Column({ type: 'timestamp', nullable: true })
  assignedAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  acceptedAt: Date;

  @Column({ type: 'timestamp', nullable: true })
  startedAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  completedAt: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
