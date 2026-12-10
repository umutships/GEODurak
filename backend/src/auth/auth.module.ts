import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { User } from './user.entity';
import { JwtStrategy } from './jwt.strategy';
import { DriversModule } from '../drivers/drivers.module';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { PassengerGuard } from './passenger.guard';
import { jwtIssuer } from '../config/jwt-issuer';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([User]),
    RedisModule,
    PassportModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: {
          expiresIn: '15m',
          issuer: jwtIssuer(
            config.getOrThrow<string>('DB_NAME'),
            config.get<string>('JWT_SECRET_VERSION', '1'),
          ),
        },
      }),
    }),
    DriversModule,
  ],
  providers: [AuthService, JwtStrategy, PassengerGuard],
  controllers: [AuthController],
  exports: [AuthService, JwtModule, JwtStrategy, PassengerGuard],
})
export class AuthModule {}
