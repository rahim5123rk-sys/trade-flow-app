import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const dashboardPath = new URL('../app/(app)/(tabs)/dashboard.tsx', import.meta.url);
const jobsDetailPath = new URL('../app/(app)/(tabs)/jobs/[id]/index.tsx', import.meta.url);
const jobPartsPath = new URL('../components/JobPartsSection.tsx', import.meta.url);
const certificatesHubPath = new URL('../app/(app)/forms/index.tsx', import.meta.url);
const documentsHubPath = new URL('../app/(app)/(tabs)/documents/index.tsx', import.meta.url);
const subscriptionPath = new URL('../app/(app)/settings/subscription.tsx', import.meta.url);

test('job detail and dashboard include the requested compact UX upgrades', async () => {
  const [dashboardSource, jobsDetailSource, jobPartsSource, certificatesHubSource, documentsHubSource, subscriptionSource] = await Promise.all([
    readFile(dashboardPath, 'utf8'),
    readFile(jobsDetailPath, 'utf8'),
    readFile(jobPartsPath, 'utf8'),
    readFile(certificatesHubPath, 'utf8'),
    readFile(documentsHubPath, 'utf8'),
    readFile(subscriptionPath, 'utf8'),
  ]);

  assert.match(jobsDetailSource, /KeyboardAvoidingView/);
  assert.match(jobsDetailSource, /keyboardShouldPersistTaps="handled"/);
  assert.match(jobsDetailSource, /automaticallyAdjustKeyboardInsets/);
  assert.match(jobPartsSource, /onFocus=|onSubmitEditing=/);

  assert.match(jobsDetailSource, /from\('customers'\)/);
  assert.match(jobsDetailSource, /customerDetails|resolvedCustomer/);
  assert.match(jobsDetailSource, /Customer Details/);
  assert.match(jobsDetailSource, /Property Address/);
  assert.match(jobsDetailSource, /Create New/);
  assert.doesNotMatch(jobsDetailSource, /Create Attached Form/);
  assert.doesNotMatch(jobsDetailSource, /All Forms/);

  assert.match(dashboardSource, /onLongPress=/);
  assert.match(dashboardSource, /Reschedule/);
  assert.match(dashboardSource, /DateTimePicker/);
  assert.match(dashboardSource, /scheduled_date:/);
  assert.match(dashboardSource, /jobBody:\s*\{flex:\s*1, paddingVertical:\s*16, paddingHorizontal:\s*16\}/);
  assert.doesNotMatch(dashboardSource, /attached forms/);

  assert.match(certificatesHubSource, /Gas Certificates|Certificates/);
  assert.doesNotMatch(certificatesHubSource, /All Gas Forms/);
  assert.doesNotMatch(certificatesHubSource, /Gas Forms/);

  assert.match(documentsHubSource, /View Certificates/);
  assert.match(documentsHubSource, /New Certificate/);
  assert.doesNotMatch(documentsHubSource, /New Gas Form/);
  assert.doesNotMatch(documentsHubSource, /gas forms/);

  assert.doesNotMatch(subscriptionSource, /gas forms/);
  assert.match(subscriptionSource, /certificates/);
});