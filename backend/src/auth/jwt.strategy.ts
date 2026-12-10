import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './user.entity';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      issuer: `geodurak:${config.getOrThrow<string>('DB_NAME')}:jwt-v${config.get<string>('JWT_SECRET_VERSION', '1')}`,
    });
  }

  async validate(payload: any) {
    if (payload.tokenUse !== 'access') throw new UnauthorizedException();
    if (!payload.sub) throw new UnauthorizedException();

    const user = await this.usersRepository.findOne({
      where: { id: payload.sub },
      select: { id: true, phone: true, role: true },
    });
    if (!user || user.phone !== payload.phone) throw new UnauthorizedException();

    return { userId: user.id, phone: user.phone, role: user.role };
  }
}
