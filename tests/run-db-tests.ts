import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

/**
 * Runs DB-mutating tests against a throwaway Postgres schema so running the
 * suite can never create test orders, push notifications or settings in the
 * live database. Usage:
 *   npx tsx tests/run-db-tests.ts                 # all DB-backed tests
 *   npx tsx tests/run-db-tests.ts tests/x.test.ts # one or more test files
 */
const DEFAULT_TESTS = [
  'tests/payment-telegram-service.test.ts',
  'tests/payment-status-route.test.ts',
  'tests/finance.test.ts',
  'tests/cod-regression.test.ts',
  'tests/automations.test.ts',
  'tests/drops.test.ts',
  'tests/meta.test.ts',
  'tests/mobile-auth.test.ts',
  'tests/products-enhancements.test.ts',
  'tests/scheduler.test.ts',
  'tests/store-control.test.ts',
];

function loadBaseUrl(): string {
  if (!process.env.DATABASE_URL) {
    try {
      process.loadEnvFile(path.resolve(process.cwd(), '.env'));
    } catch {
      // handled below
    }
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('[db-tests] DATABASE_URL is not configured in the environment or .env');
    process.exit(1);
  }
  return url;
}

async function dropSchema(baseUrl: string, schema: string) {
  const prisma = new PrismaClient({ datasourceUrl: baseUrl });
  try {
    await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  } catch (error) {
    console.error('[db-tests] failed to drop temporary schema', schema, error);
  } finally {
    await prisma.$disconnect();
  }
}

async function main() {
  const baseUrl = loadBaseUrl();
  const schema = `snake_test_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const testUrl = new URL(baseUrl);
  testUrl.searchParams.set('schema', schema);
  const env = {
    ...process.env,
    DATABASE_URL: testUrl.toString(),
    COD_REGRESSION_ISOLATED_DB: '1',
  };
  const requested = process.argv.slice(2);
  const tests = (requested.length ? requested : DEFAULT_TESTS).filter((testFile) => {
    if (fs.existsSync(testFile)) return true;
    if (requested.length) throw new Error(`Test file not found: ${testFile}`);
    return false;
  });
  const prismaCli = path.resolve('node_modules/prisma/build/index.js');
  const tsxCli = path.resolve('node_modules/tsx/dist/cli.mjs');

  console.log(`[db-tests] creating isolated schema ${schema}`);
  let exitCode = 0;
  try {
    const push = spawnSync(process.execPath, [prismaCli, 'db', 'push', '--skip-generate'], {
      env,
      stdio: 'inherit',
    });
    if (push.status !== 0) {
      throw new Error(`prisma db push failed with exit code ${push.status}`);
    }
    // Some DB-backed tests (finance audit logging) require an OWNER admin row.
    // Seed a throwaway owner into the isolated schema only.
    const seedPrisma = new PrismaClient({ datasourceUrl: testUrl.toString() });
    try {
      await seedPrisma.adminUser.upsert({
        where: { email: 'owner@snake-test.local' },
        create: {
          email: 'owner@snake-test.local',
          name: 'Test Owner',
          passwordHash: 'scrypt:test:not-a-real-login',
          role: 'OWNER',
          active: true,
        },
        update: {},
      });
    } finally {
      await seedPrisma.$disconnect();
    }
    for (const testFile of tests) {
      console.log(`\n[db-tests] running ${testFile}`);
      const started = Date.now();
      const result = spawnSync(process.execPath, [tsxCli, testFile], { env, stdio: 'inherit' });
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      if (result.status !== 0) {
        console.error(`[db-tests] FAILED ${testFile} (exit ${result.status}, ${seconds}s)`);
        exitCode = 1;
      } else {
        console.log(`[db-tests] passed ${testFile} (${seconds}s)`);
      }
    }
  } catch (error) {
    console.error('[db-tests]', error instanceof Error ? error.message : error);
    exitCode = 1;
  } finally {
    console.log(`\n[db-tests] dropping isolated schema ${schema}`);
    await dropSchema(baseUrl, schema);
  }
  process.exitCode = exitCode;
}

void main();
