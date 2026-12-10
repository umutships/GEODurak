import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './user.entity';
import { JwtService } from '@nestjs/jwt';
import { jwtIssuer } from '../config/jwt-issuer';

interface AccessTokenPayload {
  sub?: string;
  phone?: string;
  role?: string;
  tokenUse?: string;
  tokenVersion?: number;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  private readonly issuer: string;

  constructor(
    config: ConfigService,
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
    private readonly jwt: JwtService,
  ) {
    const issuer = jwtIssuer(
      config.getOrThrow<string>('DB_NAME'),
      config.get<string>('JWT_SECRET_VERSION', '1'),
    );
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      issuer,
    });
    this.issuer = issuer;
  }

  async validateSocketToken(token: string) {
    const payload = await this.jwt.verifyAsync<AccessTokenPayload>(token, { issuer: this.issuer });
    const principal = await this.validate(payload);
    return { ...payload, ...principal, sub: principal.userId };
  }

  async validate(payload: AccessTokenPayload) {
    if (payload.tokenUse !== 'access' || !payload.sub)
      throw new UnauthorizedException();

    const user = await this.usersRepository.findOne({
      where: { id: payload.sub },
      select: {
        id: true,
        phone: true,
        role: true,
        tokenVersion: true,
        isActive: true,
      },
    });
    if (
      !user ||
      user.isActive === false ||
      user.phone !== payload.phone ||
      user.role !== payload.role ||
      (user.tokenVersion ?? 1) !== payload.tokenVersion
    ) {
      throw new UnauthorizedException();
    }

    return { userId: user.id, phone: user.phone, role: user.role };
  }
}
