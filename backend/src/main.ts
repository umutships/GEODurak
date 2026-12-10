import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import helmet from 'helmet';
import { corsOriginCallback } from './config/cors';
import type { Express } from 'express';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.use(helmet());
  app.enableCors({ origin: corsOriginCallback });
  const trustedProxy = process.env.TRUST_PROXY?.trim();
  if (trustedProxy) {
    const express = app.getHttpAdapter().getInstance() as Express;
    express.set('trust proxy', trustedProxy);
  }
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  console.log(`GeoDurak Backend running on port ${port}`);
}

bootstrap();
