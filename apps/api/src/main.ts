import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { AppModule } from './app.module';
import { config } from './config';

/** How long a new process waits for the old one to let go of the port. */
const PORT_WAIT_MS = 150_000;

/** Whether nothing listens on the port yet. */
function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer()
      .once('error', () => resolve(false))
      .once('listening', () => probe.close(() => resolve(true)))
      .listen(port, '127.0.0.1');
  });
}

/** A restart lets the old process finish the tables' work first (see SessionService), so the new one waits for the port instead of failing on it. */
async function waitForPort(port: number): Promise<void> {
  const log = new Logger('Mythkeeper');
  const until = Date.now() + PORT_WAIT_MS;
  let told = false;
  while (!(await portFree(port))) {
    if (Date.now() > until) throw new Error(`port ${port} still busy after ${PORT_WAIT_MS / 1000}s`);
    if (!told) log.log(`port ${port} busy: waiting for the previous process to finish its tables`);
    told = true;
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function bootstrap() {
  await waitForPort(config.port);
  mkdirSync(config.storageDir, { recursive: true });
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: true });
  app.set('trust proxy', true);
  app.useStaticAssets(config.contentDir, { prefix: '/media/content', maxAge: '1h', dotfiles: 'deny', index: false });
  app.useStaticAssets(config.storageDir, { prefix: '/media/storage', maxAge: '7d', dotfiles: 'deny', index: false });
  app.enableShutdownHooks();
  await app.listen(config.port, '127.0.0.1');
  new Logger('Mythkeeper').log(`API on http://127.0.0.1:${config.port}, table at ${config.publicOrigin}`);
}

void bootstrap();
