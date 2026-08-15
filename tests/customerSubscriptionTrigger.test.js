import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';

const migrationsDir = new URL('../supabase/migrations/', import.meta.url);

async function findLatestCustomerLimitMigration() {
  const files = await readdir(migrationsDir);
  return files
    .filter((name) => /customer|feature_gating/i.test(name))
    .sort()
    .at(-1);
}

test('customer subscription trigger does not reference a missing customers.user_id column', async () => {
  const migrationFile = await findLatestCustomerLimitMigration();
  assert.ok(migrationFile, 'Expected a migration defining customer subscription limits');

  const source = await readFile(new URL(`../supabase/migrations/${migrationFile}`, import.meta.url), 'utf8');
  const functionBody = source.match(
    /CREATE OR REPLACE FUNCTION public\.enforce_customer_subscription_limits\(\)[\s\S]*?\$\$([\s\S]*?)\$\$;/,
  )?.[1];

  assert.ok(functionBody, 'Expected enforce_customer_subscription_limits() definition');
  assert.doesNotMatch(functionBody, /NEW\.user_id/);
  assert.match(functionBody, /NEW\.company_id/);
});
