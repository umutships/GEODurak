import { Controller, Post, Body, UnauthorizedException, Get, Request, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { DriverRegistrationDto, LoginDto, PassengerRegistrationDto, RefreshTokenDto } from './dto/auth.dto';
import {
  DriverRegistrationDtoPipe,
  LoginDtoPipe,
  PassengerRegistrationDtoPipe,
  RefreshTokenDtoPipe,
} from './dto/auth-validation.pipe';

@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Post('login')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async login(@Body(new LoginDtoPipe()) body: LoginDto) {
    const user = await this.authService.validateUser(body.phone, body.password);
    if (!user) {
      throw new UnauthorizedException('Geçersiz telefon veya şifre');
    }
    return this.authService.login(user);
  }

  @Post('register')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async register(@Body(new DriverRegistrationDtoPipe()) body: DriverRegistrationDto) {
    return this.authService.register(body);
  }

  @Post('register/passenger')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async registerPassenger(@Body(new PassengerRegistrationDtoPipe()) body: PassengerRegistrationDto) {
    return this.authService.registerPassenger(body);
  }

  @Post('refresh')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async refresh(@Body(new RefreshTokenDtoPipe()) body: RefreshTokenDto) {
    return this.authService.refresh(body.refreshToken);
  }

  @UseGuards(JwtAuthGuard)
  @Post('logout')
  async logout(@Request() req: any) {
    await this.authService.logout(req.user.userId);
    return { success: true };
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  getProfile(@Request() req: { user: { userId: string } }) {
    return this.authService.getProfile(req.user.userId);
  }
}
