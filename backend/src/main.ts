import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import helmet from 'helmet';
import { getAllowedOrigins } from './config/cors';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.use(helmet());
  app.enableCors({ origin: getAllowedOrigins() });
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  console.log(`GeoDurak Backend running on port ${port}`);
}

bootstrap();
