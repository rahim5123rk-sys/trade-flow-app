import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const dashboardPath = new URL('../app/(app)/(tabs)/dashboard.tsx', import.meta.url);
const settingsPath = new URL('../app/(app)/settings/index.tsx', import.meta.url);
const companyDetailsPath = new URL('../app/(app)/settings/company-details.tsx', import.meta.url);
const workersAddPath = new URL('../app/(app)/workers/add.tsx', import.meta.url);
const bleModalPath = new URL('../components/BleConnectModal.tsx', import.meta.url);
const jobsDetailPath = new URL('../app/(app)/(tabs)/jobs/[id]/index.tsx', import.meta.url);
const formServicePath = new URL('../src/services/formDocumentService.ts', import.meta.url);
const jobLinkServicePath = new URL('../src/services/jobDocumentLink.ts', import.meta.url);

test('settings, dashboard, TPI, and job attachments include the requested UX updates', async () => {
  const [
    dashboardSource,
    settingsSource,
    companyDetailsSource,
    workersAddSource,
    bleModalSource,
    jobsDetailSource,
    formServiceSource,
    jobLinkServiceSource,
  ] = await Promise.all([
    readFile(dashboardPath, 'utf8'),
    readFile(settingsPath, 'utf8'),
    readFile(companyDetailsPath, 'utf8'),
    readFile(workersAddPath, 'utf8'),
    readFile(bleModalPath, 'utf8'),
    readFile(jobsDetailPath, 'utf8'),
    readFile(formServicePath, 'utf8'),
    readFile(jobLinkServicePath, 'utf8').catch(() => ''),
  ]);

  assert.match(dashboardSource, /jobTimeCol:\s*\{width:\s*58/);
  assert.match(dashboardSource, /numberOfLines=\{1\}\s+adjustsFontSizeToFit\s+minimumFontScale=\{0\.8\}>\{datePart\}<\/Text>/);
  assert.match(dashboardSource, /statusPill:\s*\{borderRadius:\s*999, paddingHorizontal:\s*8, paddingVertical:\s*3/);
  assert.match(dashboardSource, /statusLabel:\s*\{fontSize:\s*10/);
  assert.doesNotMatch(dashboardSource, /jobTimeColWide/);

  assert.match(settingsSource, /Call Support/);
  assert.match(settingsSource, /074804561846/);
  assert.match(settingsSource, /blueflameworc@gmail\.com/);
  assert.match(settingsSource, /Suggestions/);
  assert.doesNotMatch(settingsSource, /Help Center/);

  assert.doesNotMatch(companyDetailsSource, /const TRADES = \[/);
  assert.doesNotMatch(companyDetailsSource, /tradeGrid|tradeChip|Trade/);

  assert.match(workersAddSource, /!showSeatLimit && \(/);
  assert.match(workersAddSource, /No seats available/);

  assert.match(bleModalSource, /30/);
  assert.match(bleModalSource, /Initialising analyser|Initializing analyser/);
  assert.match(bleModalSource, /setTimeout/);

  assert.match(jobsDetailSource, /Attached Documents/);
  assert.match(jobsDetailSource, /Attach Existing/);
  assert.match(jobsDetailSource, /Create New/);
  assert.match(jobsDetailSource, /Customer Details/);
  assert.match(jobsDetailSource, /Property Address/);
  assert.doesNotMatch(jobsDetailSource, /Create Attached Form/);
  assert.match(jobsDetailSource, /setPendingJobDocumentLink/);
  assert.match(jobsDetailSource, /job_id/);

  assert.match(formServiceSource, /job_id:\s*jobId \|\| null/);
  assert.match(formServiceSource, /consumePendingJobDocumentLink/);
  assert.ok(jobLinkServiceSource.length > 0, 'Expected a shared job document link helper');
});
