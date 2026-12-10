import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'crypto';
import { User, UserRole } from './user.entity';
import { DriversService } from '../drivers/drivers.service';
import { jwtIssuer } from '../config/jwt-issuer';
import Redis from 'ioredis';
import { Inject } from '@nestjs/common';

const PUBLIC_DEMO_PHONES = new Set(['05001234567', '05009876543']);

const tokenIssuer = () =>
  jwtIssuer(process.env.DB_NAME ?? '', process.env.JWT_SECRET_VERSION ?? '1');
const refreshTokenDigest = (token: string) =>
  createHash('sha256').update(token).digest('hex');

export interface DriverRegistrationInput {
  phone: string;
  password: string;
  name: string;
  licensePlate: string;
  stationId: string;
}

export interface PassengerRegistrationInput {
  phone: string;
  password: string;
  name: string;
}

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private usersRepository: Repository<User>,
    private jwtService: JwtService,
    private driversService: DriversService,
    @Inject('REDIS_CLIENT') private readonly redis: Redis,
  ) {}

  async validateUser(phone: string, pass: string): Promise<any> {
    if (process.env.NODE_ENV === 'production' && PUBLIC_DEMO_PHONES.has(phone))
      return null;
    const user = await this.usersRepository.findOne({ where: { phone } });
    if (
      user &&
      user.isActive !== false &&
      (await bcrypt.compare(pass, user.passwordHash))
    ) {
      const { passwordHash, refreshToken, ...result } = user;
      return result;
    }
    return null;
  }

  async register(data: DriverRegistrationInput) {
    if (
      typeof data?.phone !== 'string' ||
      !/^\+?[0-9]{8,15}$/.test(data.phone) ||
      typeof data?.password !== 'string' ||
      data.password.length < 10 ||
      typeof data?.name !== 'string' ||
      !data.name.trim() ||
      typeof data?.licensePlate !== 'string' ||
      !data.licensePlate.trim() ||
      typeof data?.stationId !== 'string'
    ) {
      throw new BadRequestException(
        'Geçerli telefon, en az 10 karakterli şifre, ad, plaka ve durak gereklidir.',
      );
    }
    if (
      process.env.NODE_ENV === 'production' &&
      PUBLIC_DEMO_PHONES.has(data.phone)
    ) {
      throw new BadRequestException(
        'This account is reserved for the local demo environment.',
      );
    }
    const existing = await this.usersRepository.findOne({
      where: { phone: data.phone },
    });
    if (existing) {
      throw new UnauthorizedException('Bu telefon numarası zaten kayıtlı.');
    }

    // Create the driver details first
    const driver = await this.driversService.create({
      name: data.name,
      phone: data.phone,
      licensePlate: data.licensePlate,
      stationId: data.stationId,
      status: 'available' as any,
      isApproved: false,
    });

    const passwordHash = await bcrypt.hash(data.password, 10);
    const user = this.usersRepository.create({
      id: driver.id, // Keep IDs synced
      phone: data.phone,
      passwordHash,
      role: UserRole.DRIVER,
      name: data.name,
    });

    await this.usersRepository.save(user);

    return this.login(user);
  }

  async registerPassenger(data: PassengerRegistrationInput) {
    if (
      typeof data?.phone !== 'string' ||
      !/^\+?[0-9]{8,15}$/.test(data.phone) ||
      typeof data?.password !== 'string' ||
      data.password.length < 10 ||
      typeof data?.name !== 'string' ||
      !data.name.trim()
    ) {
      throw new BadRequestException(
        'Geçerli telefon, en az 10 karakterli şifre ve ad gereklidir.',
      );
    }
    if (
      process.env.NODE_ENV === 'production' &&
      PUBLIC_DEMO_PHONES.has(data.phone)
    ) {
      throw new BadRequestException(
        'This account is reserved for the local demo environment.',
      );
    }
    const existing = await this.usersRepository.findOne({
      where: { phone: data.phone },
    });
    if (existing) {
      throw new UnauthorizedException('Bu telefon numarası zaten kayıtlı.');
    }

    const user = this.usersRepository.create({
      phone: data.phone,
      passwordHash: await bcrypt.hash(data.password, 10),
      role: UserRole.PASSENGER,
      name: data.name.trim(),
    });
    await this.usersRepository.save(user);
    return this.login(user);
  }

  async login(user: any) {
    if (user.isActive === false) throw new UnauthorizedException();
    const payload = {
      phone: user.phone,
      sub: user.id,
      role: user.role,
      tokenUse: 'access',
      tokenVersion: user.tokenVersion ?? 1,
      jti: randomBytes(16).toString('hex'),
    };
    const issuer = tokenIssuer();
    const accessToken = this.jwtService.sign(payload, {
      expiresIn: '15m',
      issuer,
    });
    const refreshToken = this.jwtService.sign(
      { ...payload, tokenUse: 'refresh', jti: randomBytes(16).toString('hex') },
      { expiresIn: '7d', issuer },
    );

    await this.usersRepository.update(user.id, {
      refreshToken: refreshTokenDigest(refreshToken),
    });

    let userIdStr = user.id;
    if (user.role === UserRole.DRIVER) {
      const driver = await this.driversService.findByPhone(user.phone);
      if (driver) {
        userIdStr = driver.id;
      }
    }

    return {
      accessToken,
      refreshToken,
      role: user.role,
      userId: userIdStr,
    };
  }

  async refresh(refreshToken: string) {
    try {
      const payload = this.jwtService.verify(refreshToken, {
        issuer: tokenIssuer(),
      });
      if (payload.tokenUse !== 'refresh')
        throw new UnauthorizedException('Invalid refresh token');
      const user = await this.usersRepository.findOne({
        where: { id: payload.sub },
      });
      const suppliedDigest = refreshTokenDigest(refreshToken);

      if (
        !user ||
        user.isActive === false ||
        (user.tokenVersion ?? 1) !== payload.tokenVersion ||
        user.phone !== payload.phone ||
        user.role !== payload.role ||
        user.refreshToken !== suppliedDigest
      ) {
        throw new UnauthorizedException('Invalid refresh token');
      }

      // Rotate both tokens so a refresh token can only be used once.
      const newPayload = {
        phone: user.phone,
        sub: user.id,
        role: user.role,
        tokenVersion: user.tokenVersion,
        tokenUse: 'access',
        jti: randomBytes(16).toString('hex'),
      };
      const issuer = tokenIssuer();
      const accessToken = this.jwtService.sign(newPayload, {
        expiresIn: '15m',
        issuer,
      });
      const rotatedRefreshToken = this.jwtService.sign(
        {
          ...newPayload,
          tokenUse: 'refresh',
          jti: randomBytes(16).toString('hex'),
        },
        { expiresIn: '7d', issuer },
      );
      const rotation = await this.usersRepository.update(
        { id: user.id, refreshToken: suppliedDigest },
        { refreshToken: refreshTokenDigest(rotatedRefreshToken) },
      );
      if (!rotation.affected)
        throw new UnauthorizedException('Invalid refresh token');
      return {
        accessToken,
        refreshToken: rotatedRefreshToken,
        role: user.role,
        userId: user.id,
      };
    } catch (e) {
      throw new UnauthorizedException('Invalid refresh token');
    }
  }

  async logout(userId: string): Promise<void> {
    await this.usersRepository.query(
      'UPDATE "users" SET "refreshToken" = NULL, "tokenVersion" = "tokenVersion" + 1 WHERE "id" = $1',
      [userId],
    );
    await this.redis.publish('auth:session-revoked', userId);
  }

  async getProfile(
    userId: string,
  ): Promise<Pick<User, 'id' | 'phone' | 'role' | 'name'>> {
    const user = await this.usersRepository.findOne({
      where: { id: userId },
      select: { id: true, phone: true, role: true, name: true },
    });
    if (!user) throw new NotFoundException('User not found.');
    return { id: user.id, phone: user.phone, role: user.role, name: user.name };
  }
}
