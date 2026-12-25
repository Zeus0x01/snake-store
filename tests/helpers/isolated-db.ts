import path from 'node:path';

/**
 * DB-mutating tests must never run against the shared/production schema.
 *
 * Run them through `tests/run-db-tests.ts` (which provisions and drops a
 * throwaway schema), or pass a DATABASE_URL whose `schema` parameter contains
 * "test". This guard fails fast before any fixture writes can pollute live
 * orders, inventory, finance or notifications.
 */
export function requireIsolatedTestDatabase(): string {
  if (!process.env.DATABASE_URL) {
    try {
      process.loadEnvFile(path.resolve(process.cwd(), '.env'));
    } catch {
      // ignore missing .env; the check below will fail with a clear message
    }
  }

  const raw = process.env.DATABASE_URL || '';
  let schema = 'public';
  try {
    const url = new URL(raw);
    schema = (url.searchParams.get('schema') || 'public').toLowerCase();
  } catch {
    // keep default
  }

  if (!raw || schema === 'public' || !schema.includes('test')) {
    throw new Error(
      `Refusing to run a DB-mutating test against schema "${schema}". ` +
        'Use `npm run test:db` or `npx tsx tests/run-db-tests.ts <test-file...>` to provision an isolated schema.',
    );
  }
  return schema;
}
