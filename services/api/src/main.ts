import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './bootstrap.js';
import { ENV } from './config/config.module.js';
import type { Env } from './config/env.js';

async function main() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const env = app.get<Env>(ENV);
  // Behind CloudFront/ALB: trust the first proxy hop for client IPs.
  app.getHttpAdapter().getInstance().set('trust proxy', 1);
  configureApp(app, env);
  await app.listen(env.PORT);
  Logger.log(`API listening on :${env.PORT}/api/v1 (${env.NODE_ENV})`, 'Bootstrap');
}

void main();
