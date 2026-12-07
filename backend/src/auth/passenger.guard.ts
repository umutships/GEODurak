import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { UserRole } from './user.entity';

@Injectable()
export class PassengerGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    return request.user?.role === UserRole.PASSENGER;
  }
}
