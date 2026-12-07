export class LoginDto {
  phone: string;
  password: string;
}

export class RefreshTokenDto {
  refreshToken: string;
}

export class DriverRegistrationDto {
  phone: string;
  password: string;
  name: string;
  licensePlate: string;
  stationId: string;
}

export class PassengerRegistrationDto {
  phone: string;
  password: string;
  name: string;
}
