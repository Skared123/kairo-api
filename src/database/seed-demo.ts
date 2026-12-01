import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { DemoSeedRefused, seedDemo } from './demo/seed-demo.js';

/**
 * `pnpm seed:demo`: creates the demo account, or deletes and creates it again (decision 056). It boots the API's
 * modules without the HTTP server, against `DATABASE_URL`, and prints how to sign in.
 */
const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
try {
  const { email, temporaryPassword } = await seedDemo(app);
  console.log(`Demo account ready.
  Email:              ${email}
  Temporary password: ${temporaryPassword}
It works for 72 hours, and the first sign-in asks for a new password.`);
} catch (error) {
  if (!(error instanceof DemoSeedRefused)) {
    throw error;
  }
  console.error(`Nothing was changed. ${error.message}`);
  process.exitCode = 1;
} finally {
  await app.close();
}
