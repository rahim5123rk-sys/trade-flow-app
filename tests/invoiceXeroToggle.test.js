import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const invoicePath = new URL('../app/(app)/invoice.tsx', import.meta.url);
const detailPath = new URL('../app/(app)/(tabs)/documents/[id].tsx', import.meta.url);
const typesPath = new URL('../src/types/index.ts', import.meta.url);
const migrationsDir = new URL('../supabase/migrations/', import.meta.url);

async function findToggleMigration() {
  const { readdir } = await import('node:fs/promises');
  const files = await readdir(migrationsDir);
  return files.find((name) => /xero|invoice.*sync|sync.*xero/i.test(name));
}

test('invoice Xero sync is controlled from document details and syncs on share plus draft exit', async () => {
  const [invoiceSource, detailSource, typesSource, migrationFile] = await Promise.all([
    readFile(invoicePath, 'utf8'),
    readFile(detailPath, 'utf8'),
    readFile(typesPath, 'utf8'),
    findToggleMigration(),
  ]);

  assert.doesNotMatch(invoiceSource, /Sync this invoice to Xero/);
  assert.match(invoiceSource, /Save Changes' : 'Save'/);
  assert.match(invoiceSource, /sync_to_xero:\s*syncToXero/);
  assert.match(invoiceSource, /existingDoc\.sync_to_xero/);
  assert.match(invoiceSource, /from\('xero_connection_status'\)/);

  assert.match(detailSource, /const \[syncToXero, setSyncToXero\] = useState/);
  assert.match(detailSource, /Sync this invoice to Xero/);
  assert.match(detailSource, /if \(isInvoice && syncToXero\)[\s\S]*invoke\('xero-push-invoice'/);
  assert.match(detailSource, /doc\.status === 'Draft' && newStatus !== 'Draft'/);
  assert.match(detailSource, /sync_to_xero:\s*value/);

  assert.match(typesSource, /sync_to_xero\?: boolean;|sync_to_xero: boolean;/);
  assert.ok(migrationFile, 'Expected a migration file for invoice Xero sync toggle');
});
