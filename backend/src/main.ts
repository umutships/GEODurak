import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors({ origin: process.env.CORS_ORIGIN?.split(',') ?? false });
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  console.log(`GeoDurak Backend running on port ${port}`);
}

bootstrap();
