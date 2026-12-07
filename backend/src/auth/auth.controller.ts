import { Controller, Post, Body, UnauthorizedException, Get, Request, UseGuards } from '@nestjs/common';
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
  async login(@Body(new LoginDtoPipe()) body: LoginDto) {
    const user = await this.authService.validateUser(body.phone, body.password);
    if (!user) {
      throw new UnauthorizedException('Geçersiz telefon veya şifre');
    }
    return this.authService.login(user);
  }

  @Post('register')
  async register(@Body(new DriverRegistrationDtoPipe()) body: DriverRegistrationDto) {
    return this.authService.register(body);
  }

  @Post('register/passenger')
  async registerPassenger(@Body(new PassengerRegistrationDtoPipe()) body: PassengerRegistrationDto) {
    return this.authService.registerPassenger(body);
  }

  @Post('refresh')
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
