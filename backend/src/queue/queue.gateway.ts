import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayDisconnect,
  OnGatewayInit,
} from '@nestjs/websockets';
import { Inject, ServiceUnavailableException } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import Redis from 'ioredis';
import { DriversService } from '../drivers/drivers.service';
import { TripsService } from '../trips/trips.service';
import { GeofenceService } from '../geofence/geofence.service';
import { DriverStatus } from '../drivers/driver.entity';
import { DRIVER_ACTIVE_STATUSES, Trip, TripStatus } from '../trips/trip.entity';
import { UserRole } from '../auth/user.entity';
import { JwtStrategy } from '../auth/jwt.strategy';
import { QueueService } from './queue.service';
import { Interval } from '@nestjs/schedule';
import { corsOriginCallback } from '../config/cors';

const TRIP_ACCEPT_TIMEOUT = 30000;
const STALE_RESERVATION_GRACE = 60000;

@WebSocketGateway({
  cors: {
    origin: corsOriginCallback,
    methods: ['GET', 'POST'],
  },
})
export class QueueGateway implements OnGatewayDisconnect, OnGatewayInit {
  @WebSocketServer() server: Server;
  private driverSockets = new Map<string, Set<string>>();
  private socketDrivers = new Map<string, string>();
  private socketUsers = new Map<string, string>();
  private userSockets = new Map<string, Set<string>>();
  private subscriber: Redis;
  private dispatchSubscriber: Redis;
  private driverSubscriber: Redis;
  private authSubscriber: Redis;
  private readonly instanceId = `${process.pid}-${Math.random().toString(36).slice(2)}`;

  constructor(
    private readonly drivers: DriversService,
    private readonly trips: TripsService,
    private readonly geofence: GeofenceService,
    private readonly jwt: JwtStrategy,
    private readonly queues: QueueService,
    @Inject('REDIS_CLIENT') private readonly redis: Redis,
  ) {}

  async afterInit() {
    this.server.use(async (client, next) => {
      const token =
        client.handshake.auth?.token ??
        client.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');
      if (!token) return next(new Error('Authentication required'));
      try {
        const user = await this.jwt.validateSocketToken(token);
        if (!Object.values(UserRole).includes(user.role))
          return next(new Error('Unknown user role'));
        if (user.role === UserRole.DRIVER) {
          const driver = await this.drivers.findOne(user.sub);
          if (!driver?.isApproved)
            return next(new Error('Driver account is not approved'));
        }
        client.data.user = user;
        const userSockets = this.userSockets.get(user.sub) ?? new Set<string>();
        userSockets.add(client.id);
        this.userSockets.set(user.sub, userSockets);
        this.socketUsers.set(client.id, user.sub);
        next();
      } catch {
        next(new Error('Invalid or expired token'));
      }
    });
    this.subscriber = await this.queues.subscribe(() => {
      void this.broadcastState();
    });
    this.dispatchSubscriber = await this.queues.subscribeDispatch(
      (stationId) => {
        void this.dispatchPendingTripsForStation(stationId).catch(
          () => undefined,
        );
      },
    );
    this.dispatchSubscriber.on('ready', () => {
      void this.recoverAfterRedisReady().catch(() => undefined);
    });
    this.driverSubscriber = this.redis.duplicate();
    await this.driverSubscriber.subscribe('queue:driver-events');
    this.driverSubscriber.on('message', (_channel, raw) => {
      try {
        const event = JSON.parse(raw) as {
          id: string;
          event: string;
          payload: unknown;
          origin: string;
        };
        if (event.origin !== this.instanceId)
          for (const socketId of this.driverSockets.get(event.id) ?? [])
            this.server.to(socketId).emit(event.event, event.payload);
      } catch {
        /* Ignore malformed pub/sub messages. */
      }
    });
    this.authSubscriber = this.redis.duplicate();
    await this.authSubscriber.subscribe('auth:session-revoked');
    this.authSubscriber.on('message', (_channel, userId) => {
      for (const socketId of this.userSockets.get(userId) ?? []) {
        this.server.sockets.sockets.get(socketId)?.disconnect(true);
      }
    });
    await this.recoverAfterRedisReady();
    this.geofence.onDriverRemoved = async (driverId: string) => {
      await this.queues.remove(driverId);
      this.emitDriver(driverId, 'geofenceWarning', {
        message: 'Geofence timeout. Removed from queue.',
        type: 'removed',
      });
      await this.broadcastState();
    };
  }
  private async recoverAssignments() {
    const assigned = await this.trips.findAssigned();
    const active = await this.trips.findActiveTrips();
    for (const trip of active) {
      if (!trip.driverId) continue;
      await this.queues.ensureReservation(trip.driverId, trip.id);
    }
    for (const trip of assigned) {
      if (!trip.driverId) continue;
      const elapsed = trip.assignedAt
        ? Date.now() - new Date(trip.assignedAt).getTime()
        : TRIP_ACCEPT_TIMEOUT;
      if (elapsed >= TRIP_ACCEPT_TIMEOUT)
        await this.reassign(trip.id, trip.driverId);
      else
        this.scheduleTimeout(
          trip.id,
          trip.driverId,
          TRIP_ACCEPT_TIMEOUT - elapsed,
        );
    }
  }

  private async recoverAfterRedisReady() {
    await this.recoverAssignments();
    await this.reconcileStaleReservations();
    const pending = await this.trips.findPending();
    for (const stationId of [
      ...new Set(pending.map((trip) => trip.stationId)),
    ]) {
      await this.dispatchPendingTripsForStation(stationId);
    }
  }

  private async reconcileStaleReservations() {
    const [reservations, timestamps] = await Promise.all([
      this.queues.reservationsSnapshot(),
      this.queues.reservationTimesSnapshot(),
    ]);
    const now = Date.now();
    for (const [driverId, tripId] of Object.entries(reservations)) {
      const reservedAt = Number(timestamps[driverId] ?? 0);
      if (!reservedAt) {
        await this.queues.ensureReservation(driverId, tripId);
        continue;
      }
      if (now - reservedAt < STALE_RESERVATION_GRACE) continue;
      const [trip, activeForDriver] = await Promise.all([
        this.trips.findOne(tripId),
        this.trips.findActiveForDriver(driverId),
      ]);
      if (
        trip &&
        trip.driverId === driverId &&
        DRIVER_ACTIVE_STATUSES.includes(trip.status)
      ) {
        await this.queues.ensureReservation(driverId, tripId);
        continue;
      }
      const driver = await this.drivers.findOne(driverId);
      const stationId = trip?.stationId ?? driver?.stationId;
      if (activeForDriver) {
        await this.queues.clearReservation(driverId, tripId);
      } else if (
        stationId &&
        (!trip ||
          trip.status !== TripStatus.PENDING ||
          driver?.stationId === stationId)
      ) {
        await this.queues.releaseReservation(driverId, tripId, stationId, true);
      } else {
        await this.queues.clearReservation(driverId, tripId);
      }
    }
  }

  handleDisconnect(client: Socket) {
    const userId = this.socketUsers.get(client.id);
    if (userId) {
      this.socketUsers.delete(client.id);
      const sockets = this.userSockets.get(userId);
      sockets?.delete(client.id);
      if (!sockets?.size) this.userSockets.delete(userId);
    }
    const id = this.socketDrivers.get(client.id);
    if (id) {
      this.socketDrivers.delete(client.id);
      const sockets = this.driverSockets.get(id);
      sockets?.delete(client.id);
      if (!sockets?.size) this.driverSockets.delete(id);
    }
  }

  @SubscribeMessage('register') async handleRegister(
    @MessageBody() data: { driverId: string },
    @ConnectedSocket() client: Socket,
  ) {
    if (!this.requireDriver(client, data?.driverId)) return;
    const sockets = this.driverSockets.get(data.driverId) ?? new Set<string>();
    sockets.add(client.id);
    this.driverSockets.set(data.driverId, sockets);
    this.socketDrivers.set(client.id, data.driverId);
    client.emit('registered', { success: true });
    // Restore an offer or accepted trip after an app restart or reconnect.
    const active = await this.trips.findActiveForDriver(data.driverId);
    if (active)
      client.emit(
        active.status === TripStatus.IN_PROGRESS
          ? 'tripStarted'
          : active.status === TripStatus.ACCEPTED
            ? 'tripAccepted'
            : 'tripAssigned',
        active,
      );
    await this.broadcastState();
  }
  @SubscribeMessage('updateLocation') async handleUpdateLocation(
    @MessageBody()
    data: { driverId: string; latitude: number; longitude: number },
    @ConnectedSocket() client: Socket,
  ) {
    if (!this.requireDriver(client, data?.driverId)) return;
    try {
      const previous = await this.drivers.findOne(data.driverId);
      if (!previous?.isApproved)
        return client.emit('error', {
          message: 'Hesabınız yönetici onayı bekliyor.',
        });
      const d = await this.drivers.updateLocation(
        data.driverId,
        data.latitude,
        data.longitude,
      );
      if (!d) return client.emit('error', { message: 'Driver not found' });
      const pos = d.stationId
        ? await this.queues.position(d.stationId, d.id)
        : 0;
      if (!d.isInsideGeofence && pos)
        client.emit('geofenceWarning', {
          message: 'You are leaving station boundary.',
          type: 'warning',
        });
      if (
        d.stationId &&
        d.isInsideGeofence &&
        d.status === DriverStatus.AVAILABLE &&
        (!previous?.isInsideGeofence ||
          previous.status !== DriverStatus.AVAILABLE)
      )
        await this.queues.notifyStationReady(d.stationId);
      client.emit('locationUpdated', {
        isInsideGeofence: d.isInsideGeofence,
        status: d.status,
      });
      await this.broadcastState();
    } catch {
      client.emit('error', { message: 'Could not update location.' });
    }
  }
  @SubscribeMessage('joinQueue') async handleJoinQueue(
    @MessageBody() data: { driverId: string },
    @ConnectedSocket() client: Socket,
  ) {
    if (!this.requireDriver(client, data?.driverId)) return;
    try {
      const d = await this.drivers.findOne(data.driverId);
      if (!d) return client.emit('error', { message: 'Driver not found' });
      if (d.isApproved === false)
        return client.emit('error', {
          message: 'Hesabınız yönetici onayı bekliyor.',
        });
      if (
        !d.stationId ||
        !d.isInsideGeofence ||
        d.status !== DriverStatus.AVAILABLE ||
        (await this.trips.findActiveForDriver(d.id))
      )
        return client.emit('error', {
          message:
            'Queue join requires an available driver inside their station with no active trip.',
        });
      const result = await this.queues.join(d.stationId, d.id);
      client.emit('joinedQueue', result);
      await this.broadcastState();
    } catch (e) {
      this.sendFailure(client, e);
    }
  }
  @SubscribeMessage('leaveQueue') async handleLeaveQueue(
    @MessageBody() data: { driverId: string },
    @ConnectedSocket() client: Socket,
  ) {
    if (!this.requireDriver(client, data?.driverId)) return;
    try {
      await this.queues.leave(data.driverId);
      client.emit('leftQueue', { message: 'Left queue.' });
      await this.broadcastState();
    } catch (e) {
      this.sendFailure(client, e);
    }
  }
  @SubscribeMessage('changeStatus') async handleChangeStatus(
    @MessageBody() data: { driverId: string; status: DriverStatus },
    @ConnectedSocket() client: Socket,
  ) {
    if (!this.requireDriver(client, data?.driverId)) return;
    const driver = await this.drivers.findOne(data.driverId);
    if (!driver?.isApproved)
      return client.emit('error', {
        message: 'Hesabınız yönetici onayı bekliyor.',
      });
    if (![DriverStatus.AVAILABLE, DriverStatus.OFFLINE].includes(data.status))
      return client.emit('error', {
        message: 'Drivers cannot set this status directly.',
      });
    const active = await this.trips.findActiveForDriver(data.driverId);
    if (active && active.status !== TripStatus.ASSIGNED)
      return client.emit('error', {
        message: 'Finish your current trip before changing status.',
      });
    const previous = await this.drivers.findOne(data.driverId);
    const d = await this.drivers.updateStatus(data.driverId, data.status);
    if (d) {
      if (data.status === DriverStatus.OFFLINE) await this.queues.remove(d.id);
      else if (
        previous?.status !== DriverStatus.AVAILABLE &&
        d.stationId &&
        d.isInsideGeofence
      )
        await this.queues.notifyStationReady(d.stationId);
      client.emit('statusChanged', { status: d.status });
      await this.broadcastState();
    }
  }
  @SubscribeMessage('respondToTrip') async handleTripResponse(
    @MessageBody()
    data: { tripId: string; driverId: string; accepted: boolean },
    @ConnectedSocket() client: Socket,
  ) {
    if (!this.requireDriver(client, data?.driverId)) return;
    try {
      const trip = await this.trips.findOne(data.tripId);
      if (
        !trip ||
        trip.driverId !== data.driverId ||
        trip.status !== TripStatus.ASSIGNED
      )
        return client.emit('error', {
          message: 'This trip is not assigned to you.',
        });
      if (data.accepted) {
        const accepted = await this.trips.acceptTrip(
          data.tripId,
          data.driverId,
        );
        if (!accepted)
          return client.emit('error', {
            message: 'Trip is no longer available.',
          });
        await this.drivers.updateStatus(data.driverId, DriverStatus.BUSY);
        client.emit('tripAccepted', accepted);
        this.emitExistingTripStatus({
          tripId: accepted.id,
          status: accepted.status,
        });
      } else {
        await this.reassign(trip.id, data.driverId);
      }
      await this.broadcastState();
    } catch (e) {
      this.sendFailure(client, e);
    }
  }
  @SubscribeMessage('startTrip') async handleStartTrip(
    @MessageBody() data: { tripId: string; driverId: string },
    @ConnectedSocket() client: Socket,
  ) {
    if (!this.requireDriver(client, data?.driverId)) return;
    try {
      const trip = await this.trips.startTrip(data.tripId, data.driverId);
      if (!trip)
        return client.emit('error', {
          message: 'Only your accepted trip can be started.',
        });
      client.emit('tripStarted', trip);
      this.emitExistingTripStatus({ tripId: trip.id, status: trip.status });
      await this.broadcastState();
    } catch (e) {
      this.sendFailure(client, e);
    }
  }
  @SubscribeMessage('completeTrip') async handleCompleteTrip(
    @MessageBody() data: { tripId: string; driverId: string },
    @ConnectedSocket() client: Socket,
  ) {
    if (!this.requireDriver(client, data?.driverId)) return;
    try {
      const trip = await this.trips.completeTrip(data.tripId, data.driverId);
      if (!trip)
        return client.emit('error', {
          message: 'Only your trip in progress can be completed.',
        });
      await this.queues.releaseReservation(
        data.driverId,
        trip.id,
        trip.stationId,
        false,
      );
      await this.drivers.updateStatus(data.driverId, DriverStatus.AVAILABLE);
      client.emit('tripCompleted', trip);
      this.emitExistingTripStatus({ tripId: trip.id, status: trip.status });
      await this.broadcastState();
    } catch (e) {
      this.sendFailure(client, e);
    }
  }
  @SubscribeMessage('getState') async handleGetState(
    @ConnectedSocket() client: Socket,
  ) {
    if (
      (client.data.user as { role?: UserRole } | undefined)?.role ===
      UserRole.PASSENGER
    ) {
      return client.emit('error', {
        message: 'Passenger sockets cannot access driver state.',
      });
    }
    if (
      (client.data.user as { role?: UserRole } | undefined)?.role ===
      UserRole.DRIVER
    ) {
      const userId = (client.data.user as { sub?: string }).sub;
      const driver = userId ? await this.drivers.findOne(userId) : null;
      if (!driver?.isApproved)
        return client.emit('error', {
          message: 'Hesabınız yönetici onayı bekliyor.',
        });
    }
    await this.sendState(client);
  }
  @SubscribeMessage('admin:reorderQueue') async handleReorder(
    @MessageBody() data: { stationId?: string; queue: string[] },
    @ConnectedSocket() client: Socket,
  ) {
    if (!this.requireAdmin(client)) return;
    const sid =
      data.stationId ?? (await this.drivers.findOne(data.queue[0]))?.stationId;
    if (!sid) return client.emit('error', { message: 'Station required.' });
    try {
      const ok = await this.queues.reorder(sid, data.queue);
      client.emit('admin:queueReordered', { success: ok });
      if (!ok) client.emit('error', { message: 'Queue order is invalid.' });
      await this.broadcastState();
    } catch (e) {
      this.sendFailure(client, e);
    }
  }
  @SubscribeMessage('admin:removeFromQueue') async handleAdminRemove(
    @MessageBody() data: { driverId: string },
    @ConnectedSocket() client: Socket,
  ) {
    if (!this.requireAdmin(client)) return;
    await this.queues.remove(data.driverId);
    await this.broadcastState();
    client.emit('admin:removed', { success: true });
  }
  @SubscribeMessage('admin:createTrip') async handleAdminCreate(
    @MessageBody()
    data: {
      stationId: string;
      customerName?: string;
      customerPhone?: string;
      destination?: string;
    },
    @ConnectedSocket() client: Socket,
  ) {
    if (!this.requireAdmin(client)) return;
    const trip = await this.trips.createTrip(data);
    await this.dispatchPendingTripsForStation(trip.stationId);
    client.emit('admin:tripCreated', trip);
    await this.broadcastState();
  }
  @SubscribeMessage('admin:manualAssign') async handleManualAssign(
    @MessageBody() data: { tripId: string; driverId: string },
    @ConnectedSocket() client: Socket,
  ) {
    if (!this.requireAdmin(client)) return;
    const trip = await this.trips.findOne(data.tripId);
    const d = await this.drivers.findOne(data.driverId);
    if (
      !trip ||
      !d ||
      d.isApproved === false ||
      d.status !== DriverStatus.AVAILABLE ||
      !d.isInsideGeofence ||
      d.stationId !== trip.stationId ||
      (await this.trips.findActiveForDriver(d.id))
    )
      return client.emit('error', { message: 'Driver is not eligible.' });
    const reserved = await this.redis.hsetnx(
      'queue:reservations',
      d.id,
      trip.id,
    );
    if (!reserved)
      return client.emit('error', {
        message: 'Driver already has an assignment.',
      });
    await this.queues.remove(d.id);
    const assigned = await this.trips.assignTrip(trip.id, d.id);
    if (assigned) {
      this.emitDriver(d.id, 'tripAssigned', assigned);
      client.emit('admin:assigned', assigned);
    } else
      await this.queues.releaseReservation(d.id, trip.id, trip.stationId, true);
  }
  @SubscribeMessage('admin:cancelTrip') async handleCancel(
    @MessageBody() data: { tripId: string },
    @ConnectedSocket() client: Socket,
  ) {
    if (!this.requireAdmin(client)) return;
    const t = await this.trips.cancelTrip(data.tripId);
    if (!t)
      return client.emit('error', {
        message: 'Trip can no longer be cancelled.',
      });
    await this.releaseCancelledTrip(t);
    client.emit('admin:tripCancelled', { success: true });
  }
  /** Frees the driver and notifies clients after a trip was cancelled. */
  async releaseCancelledTrip(t: Trip) {
    if (t.driverId) {
      if (
        (await this.drivers.findOne(t.driverId))?.status === DriverStatus.BUSY
      )
        await this.drivers.updateStatus(t.driverId, DriverStatus.AVAILABLE);
      await this.queues.releaseReservation(t.driverId, t.id, t.stationId, true);
      this.emitDriver(t.driverId, 'tripCancelled', { tripId: t.id });
    }
    this.emitExistingTripStatus({ tripId: t.id, status: t.status });
    await this.broadcastState();
  }
  @SubscribeMessage('admin:forceOffline') async handleForceOffline(
    @MessageBody() data: { driverId: string },
    @ConnectedSocket() client: Socket,
  ) {
    if (!this.requireAdmin(client)) return;
    const d = await this.drivers.updateStatus(
      data.driverId,
      DriverStatus.OFFLINE,
    );
    if (d) {
      await this.queues.remove(d.id);
      this.emitDriver(d.id, 'admin:kicked', {
        message: 'Set offline by administrator.',
      });
      await this.broadcastState();
      client.emit('admin:forcedOffline', { success: true });
    }
  }

  async evictDriver(driverId: string) {
    await this.queues.remove(driverId);
    this.emitDriver(driverId, 'geofenceWarning', {
      message: 'Removed from queue.',
      type: 'removed',
    });
    await this.broadcastState();
  }
  async createAndAssignTrip(data: {
    stationId: string;
    customerName?: string;
    customerPhone?: string;
    destination?: string;
  }) {
    const trip = await this.trips.createTrip(data);
    await this.dispatchPendingTripsForStation(trip.stationId);
    return trip;
  }
  async dispatchExistingTrip(
    _tripId: string,
    stationId: string,
  ): Promise<void> {
    await this.dispatchPendingTripsForStation(stationId);
  }
  async stationHasAvailableDriver(stationId: string): Promise<boolean> {
    const queued = await this.queues.list(stationId);
    const reservations = await this.queues.reservationsSnapshot();
    for (const id of queued) {
      const [driver, heartbeat, activeTrip] = await Promise.all([
        this.drivers.findOne(id),
        this.redis.exists(`heartbeat:${id}`),
        this.trips.findActiveForDriver(id),
      ]);
      if (
        driver?.stationId === stationId &&
        driver.status === DriverStatus.AVAILABLE &&
        driver.isInsideGeofence &&
        heartbeat === 1 &&
        !reservations[id] &&
        !activeTrip
      )
        return true;
    }
    return false;
  }
  async dispatchPendingTripsForStation(stationId: string): Promise<void> {
    const pending = await this.trips.findPendingForStation(stationId);
    for (const trip of pending) await this.assignNext(trip.id, stationId);
  }
  @Interval(15000)
  private async reconcileExpiredAssignments(): Promise<void> {
    // The interval is shared by all backend instances; PostgreSQL's conditional
    // unassignment lets only one instance win each timeout transition.
    await this.reconcileStaleReservations();
    const assigned = await this.trips.findAssigned();
    for (const trip of assigned) {
      if (
        trip.driverId &&
        trip.assignedAt &&
        Date.now() - new Date(trip.assignedAt).getTime() >= TRIP_ACCEPT_TIMEOUT
      ) {
        await this.reassign(trip.id, trip.driverId);
      }
    }
  }
  private async assignNext(tripId: string, stationId: string, skip?: string) {
    if (skip)
      await this.queues.releaseReservation(skip, tripId, stationId, false);
    for (let attempt = 0; attempt < 100; attempt++) {
      const id = await this.queues.reserveNext(stationId, tripId);
      if (!id) break;
      let d;
      let heartbeat: number;
      try {
        [d, heartbeat] = await Promise.all([
          this.drivers.findOne(id),
          this.redis.exists(`heartbeat:${id}`),
        ]);
      } catch (error) {
        await this.queues
          .releaseReservation(id, tripId, stationId, true)
          .catch(() => undefined);
        throw error;
      }
      const activeTrip = await this.trips.findActiveForDriver(id);
      if (
        !d ||
        d.isApproved === false ||
        d.stationId !== stationId ||
        !d.isInsideGeofence ||
        d.status !== DriverStatus.AVAILABLE ||
        heartbeat !== 1 ||
        activeTrip ||
        (skip && id === skip)
      ) {
        await this.queues.releaseReservation(id, tripId, stationId, false);
        continue;
      }
      let trip;
      try {
        trip = await this.trips.assignTrip(tripId, id);
      } catch (error) {
        await this.queues
          .releaseReservation(id, tripId, stationId, true)
          .catch(() => undefined);
        throw error;
      }
      if (!trip) {
        const active = await this.trips.findActiveForDriver(id);
        await this.queues.releaseReservation(id, tripId, stationId, !active);
        return;
      }
      this.emitDriver(id, 'tripAssigned', trip);
      this.scheduleTimeout(tripId, id, TRIP_ACCEPT_TIMEOUT);
      this.emitExistingTripStatus({ tripId, status: TripStatus.ASSIGNED });
      return;
    }
    this.emitExistingTripStatus({ tripId, status: 'no_driver_available' });
  }
  private async reassign(tripId: string, driverId: string) {
    const trip = await this.trips.findOne(tripId);
    if (
      !trip ||
      trip.status !== TripStatus.ASSIGNED ||
      trip.driverId !== driverId
    )
      return;
    // Clear Redis first so an outage cannot leave PostgreSQL pending while the
    // driver's old reservation still blocks the retry. The conditional database
    // update remains the winner check against acceptance and competing retries.
    await this.queues.clearReservation(driverId, tripId);
    const unassigned = await this.trips.unassignTrip(tripId, driverId);
    if (!unassigned) {
      const current = await this.trips.findOne(tripId);
      if (
        current?.driverId === driverId &&
        DRIVER_ACTIVE_STATUSES.includes(current.status)
      ) {
        await this.queues.ensureReservation(driverId, tripId);
      }
      return;
    }
    await this.assignNext(tripId, trip.stationId, driverId);
  }
  private scheduleTimeout(tripId: string, driverId: string, delay: number) {
    setTimeout(
      () => {
        void this.trips
          .findOne(tripId)
          .then(async (current) => {
            if (
              current?.status === TripStatus.ASSIGNED &&
              current.driverId === driverId
            ) {
              this.emitDriver(driverId, 'tripTimeout', {
                message: 'Trip assignment timed out.',
              });
              await this.reassign(tripId, driverId);
            }
          })
          .catch(() => undefined);
      },
      Math.max(0, delay),
    );
  }
  private emitDriver(id: string, event: string, payload: unknown) {
    for (const socketId of this.driverSockets.get(id) ?? [])
      this.server.to(socketId).emit(event, payload);
    void this.redis.publish(
      'queue:driver-events',
      JSON.stringify({ id, event, payload, origin: this.instanceId }),
    );
  }
  private requireDriver(client: Socket, id?: string) {
    const u = client.data.user as { sub?: string; role?: UserRole } | undefined;
    if (u?.role === UserRole.DRIVER && u.sub === id) return true;
    client.emit('error', {
      message: 'Driver identity does not match authenticated user.',
    });
    return false;
  }
  private requireAdmin(client: Socket) {
    if (
      (client.data.user as { role?: UserRole } | undefined)?.role ===
      UserRole.ADMIN
    )
      return true;
    client.emit('error', { message: 'Administrator access required.' });
    return false;
  }
  private async sendState(client: Socket) {
    const user = client.data.user as { sub?: string; role?: UserRole };
    const allDrivers = (await this.drivers.getAllWithCoordinates()).filter(
      (driver: any) => driver.isApproved !== false,
    );
    if (user.role === UserRole.ADMIN) {
      const stationIds = [
        ...new Set(allDrivers.map((d: any) => d.stationId).filter(Boolean)),
      ];
      const queue: Record<string, string[]> = {};
      for (const stationId of stationIds)
        queue[stationId] = await this.queues.list(stationId);
      client.emit('stateUpdate', { queue, drivers: allDrivers });
      return;
    }
    const driver = user.sub ? await this.drivers.findOne(user.sub) : null;
    const stationId = driver?.stationId;
    client.emit('stateUpdate', {
      queue: stationId ? await this.queues.list(stationId) : [],
      drivers: stationId
        ? allDrivers
            .filter((item: any) => item.stationId === stationId)
            .map((item: any) => this.projectDriverState(item, user.sub))
        : [],
    });
  }
  private async broadcastState() {
    const drivers = (await this.drivers.getAllWithCoordinates()).filter(
      (driver: any) => driver.isApproved !== false,
    );
    const stationIds = [
      ...new Set(drivers.map((d: any) => d.stationId).filter(Boolean)),
    ];
    const queues: Record<string, string[]> = {};
    for (const sid of stationIds) queues[sid] = await this.queues.list(sid);
    for (const socket of this.server.sockets.sockets.values()) {
      const user = socket.data.user as
        | { sub?: string; role?: UserRole }
        | undefined;
      if (user?.role === UserRole.ADMIN) {
        socket.emit('stateUpdate', { queue: queues, drivers });
      } else if (user?.role === UserRole.DRIVER) {
        const driver = drivers.find((item: any) => item.id === user.sub);
        const stationId = driver?.stationId;
        socket.emit('stateUpdate', {
          queue: stationId ? (queues[stationId] ?? []) : [],
          drivers: stationId
            ? drivers
                .filter((item: any) => item.stationId === stationId)
                .map((item: any) => this.projectDriverState(item, user.sub))
            : [],
        });
      }
    }
  }
  private projectDriverState(driver: any, currentDriverId?: string) {
    if (driver.id === currentDriverId) return driver;
    return { id: driver.id, status: driver.status };
  }
  private emitExistingTripStatus(payload: { tripId: string; status: string }) {
    for (const socket of this.server.sockets.sockets.values()) {
      const role = (socket.data.user as { role?: UserRole } | undefined)?.role;
      if (role !== UserRole.PASSENGER) socket.emit('tripStatusUpdate', payload);
    }
  }
  private sendFailure(client: Socket, e: unknown) {
    client.emit('error', {
      message:
        e instanceof ServiceUnavailableException
          ? 'Queue service unavailable.'
          : 'Queue operation failed.',
    });
  }
}
