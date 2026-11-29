import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import express from 'express';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Database } from './db';
import { AuthController, AuthGuard, Public } from './auth';
import { CatalogController, DataService, PeriodController } from './data';
import { CalculationsController, CalculationsService } from './calculations';
import { FilesController } from './files';
import { ErrorFilter } from './errors';
@Controller('health')
class HealthController {
  constructor(private readonly db: Database) {}
  @Public() @Get() async get() {
    await this.db.$queryRaw`SELECT 1`;
    return { ok: true, application: 'Alrosa', version: '0.3.0' };
  }
}
@Module({
  controllers: [
    HealthController,
    AuthController,
    CatalogController,
    PeriodController,
    CalculationsController,
    FilesController,
  ],
  providers: [Database, DataService, CalculationsService, { provide: APP_GUARD, useClass: AuthGuard }],
})
export class AppModule {}
export async function createApp(quiet = false) {
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32)
    throw new Error('SESSION_SECRET должен содержать не менее 32 символов. Создайте .env по примеру.');
  const app = await NestFactory.create(AppModule, { logger: quiet ? false : ['error', 'warn', 'log'] });
  app.setGlobalPrefix('api/v1');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          upgradeInsecureRequests: null,
        },
      },
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.useGlobalFilters(new ErrorFilter());
  app.enableShutdownHooks();
  const webRoot = resolve(__dirname, '../../web/dist');
  if (existsSync(resolve(webRoot, 'index.html'))) {
    const instance = app.getHttpAdapter().getInstance() as express.Express;
    instance.use(express.static(webRoot));
    instance.get('/{*path}', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(resolve(webRoot, 'index.html'));
    });
  }
  return app;
}
