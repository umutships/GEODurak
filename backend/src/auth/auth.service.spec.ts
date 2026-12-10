import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { AuthService } from './auth.service';
import { User, UserRole } from './user.entity';
import { DriversService } from '../drivers/drivers.service';

class MemoryUsersRepository {
  private readonly users = new Map<string, User>();

  create(values: Partial<User>) {
    return { id: values.id ?? randomUUID(), ...values } as User;
  }

  async findOne(options: { where: Partial<User> }) {
    return (
      [...this.users.values()].find((user) =>
        Object.entries(options.where).every(
          ([key, value]) => user[key as keyof User] === value,
        ),
      ) ?? null
    );
  }

  async save(user: User) {
    const duplicate = [...this.users.values()].find(
      (existing) => existing.phone === user.phone && existing.id !== user.id,
    );
    if (duplicate) throw new Error('unique phone constraint');
    this.users.set(user.id, user);
    return user;
  }

  async update(criteria: string | Partial<User>, values: Partial<User>) {
    const user =
      typeof criteria === 'string'
        ? this.users.get(criteria)
        : [...this.users.values()].find((existing) =>
            Object.entries(criteria).every(
              ([key, value]) => existing[key as keyof User] === value,
            ),
          );
    if (!user) return { affected: 0 };
    Object.assign(user, values);
    return { affected: 1 };
  }

  async query(_sql: string, [userId]: [string]) {
    const user = this.users.get(userId);
    if (!user) return [];
    user.refreshToken = null;
    user.tokenVersion = (user.tokenVersion ?? 1) + 1;
    return [];
  }
}

describe('AuthService passenger and driver registration', () => {
  const originalDbName = process.env.DB_NAME;
  let repository: MemoryUsersRepository;
  let service: AuthService;
  let createDriver: jest.Mock;

  beforeEach(() => {
    process.env.DB_NAME = 'geodurak_test';
    repository = new MemoryUsersRepository();
    createDriver = jest.fn(async () => ({
      id: '22222222-2222-4222-8222-222222222222',
    }));
    const drivers = {
      create: createDriver,
      findByPhone: async () => ({ id: '22222222-2222-4222-8222-222222222222' }),
    } as unknown as DriversService;
    service = new AuthService(
      repository as unknown as Repository<User>,
      new JwtService({
        secret: 'phase-one-test-secret-at-least-32-characters',
        signOptions: { issuer: 'geodurak_test' },
      }),
      drivers,
      { publish: jest.fn().mockResolvedValue(1) } as any,
    );
  });

  afterAll(() => {
    if (originalDbName === undefined) delete process.env.DB_NAME;
    else process.env.DB_NAME = originalDbName;
  });

  it('registers a passenger without creating a driver and returns access/refresh tokens', async () => {
    const result = await service.registerPassenger({
      phone: '+905551234567',
      password: 'secure-passphrase',
      name: '  Ada Rider  ',
    });
    const user = await repository.findOne({
      where: { phone: '+905551234567' },
    });

    expect(user?.role).toBe(UserRole.PASSENGER);
    expect(user?.name).toBe('Ada Rider');
    expect(user?.passwordHash).not.toBe('secure-passphrase');
    expect(result).toEqual(
      expect.objectContaining({
        role: UserRole.PASSENGER,
        accessToken: expect.any(String),
        refreshToken: expect.any(String),
      }),
    );
    expect(createDriver).not.toHaveBeenCalled();
  });

  it('rejects duplicate phone registration', async () => {
    await service.registerPassenger({
      phone: '05551234567',
      password: 'secure-passphrase',
      name: 'Rider',
    });
    await expect(
      service.registerPassenger({
        phone: '05551234567',
        password: 'another-password',
        name: 'Second Rider',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('keeps driver registration behavior and driver role intact', async () => {
    const result = await service.register({
      phone: '05557654321',
      password: 'driver-password',
      name: 'Driver One',
      licensePlate: '34 ABC 123',
      stationId: '11111111-1111-4111-8111-111111111111',
    });
    const user = await repository.findOne({ where: { phone: '05557654321' } });

    expect(user?.role).toBe(UserRole.DRIVER);
    expect(createDriver).toHaveBeenCalledWith(
      expect.objectContaining({
        licensePlate: '34 ABC 123',
        isApproved: false,
      }),
    );
    expect(result.role).toBe(UserRole.DRIVER);
  });

  it('uses the stored bcrypt hash to authenticate registered passengers', async () => {
    await service.registerPassenger({
      phone: '05550000001',
      password: 'secure-passphrase',
      name: 'Rider',
    });
    const user = await service.validateUser('05550000001', 'secure-passphrase');
    const rejected = await service.validateUser(
      '05550000001',
      'incorrect-password',
    );

    expect(user.role).toBe(UserRole.PASSENGER);
    expect(rejected).toBeNull();
  });

  it('returns only safe passenger profile fields', async () => {
    const login = await service.registerPassenger({
      phone: '05550000002',
      password: 'secure-passphrase',
      name: 'Rider Profile',
    });
    const profile = await service.getProfile(login.userId);

    expect(profile).toEqual({
      id: login.userId,
      phone: '05550000002',
      role: UserRole.PASSENGER,
      name: 'Rider Profile',
    });
    expect(profile).not.toHaveProperty('passwordHash');
    expect(profile).not.toHaveProperty('refreshToken');
  });

  it('stores only a refresh-token digest and rejects reuse after rotation', async () => {
    const login = await service.registerPassenger({
      phone: '05550000003',
      password: 'secure-passphrase',
      name: 'Refresh User',
    });
    const user = await repository.findOne({ where: { phone: '05550000003' } });

    expect(user?.refreshToken).toHaveLength(64);
    expect(user?.refreshToken).not.toBe(login.refreshToken);

    const rotated = await service.refresh(login.refreshToken);
    expect(rotated.refreshToken).not.toBe(login.refreshToken);
    await expect(service.refresh(login.refreshToken)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('allows only one concurrent refresh to rotate a given token', async () => {
    const login = await service.registerPassenger({
      phone: '05550000005',
      password: 'secure-passphrase',
      name: 'Concurrent Refresh',
    });

    const results = await Promise.allSettled([
      service.refresh(login.refreshToken),
      service.refresh(login.refreshToken),
    ]);

    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === 'rejected'),
    ).toHaveLength(1);
  });

  it('logout revokes the refresh token and already-issued access token', async () => {
    const login = await service.registerPassenger({
      phone: '05550000004',
      password: 'secure-passphrase',
      name: 'Logout User',
    });
    const user = await repository.findOne({ where: { phone: '05550000004' } });
    const payload = (service as any).jwtService.verify(login.accessToken, {
      issuer: `geodurak:${process.env.DB_NAME}:jwt-v1`,
    });
    const strategy = Object.create(
      (await import('./jwt.strategy')).JwtStrategy.prototype,
    );
    strategy.usersRepository = repository;
    await expect(strategy.validate(payload)).resolves.toMatchObject({
      role: UserRole.PASSENGER,
    });

    await service.logout(user!.id);

    await expect(strategy.validate(payload)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(service.refresh(login.refreshToken)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
