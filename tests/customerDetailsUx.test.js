import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const customerSelectorPath = new URL('../components/CustomerSelector.tsx', import.meta.url);
const customerAddressFormPath = new URL('../components/CustomerAddressForm.tsx', import.meta.url);
const siteAddressSelectorPath = new URL('../components/forms/SiteAddressSelector.tsx', import.meta.url);
const customerAddPath = new URL('../app/(app)/customers/add.tsx', import.meta.url);
const customerDetailPath = new URL('../app/(app)/customers/[id].tsx', import.meta.url);
const jobCreatePath = new URL('../app/(app)/(tabs)/jobs/create.tsx', import.meta.url);
const cp12Path = new URL('../app/(app)/cp12/index.tsx', import.meta.url);
const serviceRecordPath = new URL('../app/(app)/forms/service-record/index.tsx', import.meta.url);
const commissioningPath = new URL('../app/(app)/forms/commissioning/index.tsx', import.meta.url);
const decommissioningPath = new URL('../app/(app)/forms/decommissioning/index.tsx', import.meta.url);
const installationPath = new URL('../app/(app)/forms/installation/index.tsx', import.meta.url);
const breakdownPath = new URL('../app/(app)/forms/breakdown/index.tsx', import.meta.url);
const warningNoticePath = new URL('../app/(app)/forms/warning-notice/index.tsx', import.meta.url);

test('customer entry no longer forces address fields and clearly separates customer from siteaddress tenant details', async () => {
  const [
    customerSelectorSource,
    customerAddressFormSource,
    siteAddressSelectorSource,
    customerAddSource,
    customerDetailSource,
    jobCreateSource,
    cp12Source,
    serviceRecordSource,
    commissioningSource,
    decommissioningSource,
    installationSource,
    breakdownSource,
    warningNoticeSource,
  ] = await Promise.all([
    readFile(customerSelectorPath, 'utf8'),
    readFile(customerAddressFormPath, 'utf8'),
    readFile(siteAddressSelectorPath, 'utf8'),
    readFile(customerAddPath, 'utf8'),
    readFile(customerDetailPath, 'utf8'),
    readFile(jobCreatePath, 'utf8'),
    readFile(cp12Path, 'utf8'),
    readFile(serviceRecordPath, 'utf8'),
    readFile(commissioningPath, 'utf8'),
    readFile(decommissioningPath, 'utf8'),
    readFile(installationPath, 'utf8'),
    readFile(breakdownPath, 'utf8'),
    readFile(warningNoticePath, 'utf8'),
  ]);

  assert.match(customerSelectorSource, /Customer \/ Landlord Details/);
  assert.match(customerSelectorSource, /SiteAddress \/ Tenant/);
  assert.match(customerSelectorSource, /Same as customer \/ landlord/);
  assert.doesNotMatch(customerSelectorSource, /Job \/ Site Address/);
  assert.doesNotMatch(customerSelectorSource, /Either Name or Company, Address, and Post Code are required\./);
  assert.doesNotMatch(customerSelectorSource, /Contact Name \*/);
  assert.doesNotMatch(customerSelectorSource, /Address Line 1 \*/);
  assert.doesNotMatch(customerSelectorSource, /Post Code \*/);

  assert.doesNotMatch(customerAddressFormSource, /required\s*\n/);
  assert.doesNotMatch(customerAddressFormSource, /required\s+placeholder=/);

  assert.match(siteAddressSelectorSource, /SiteAddress \/ Tenant/);
  assert.match(siteAddressSelectorSource, /Use customer \/ landlord address/);
  assert.doesNotMatch(siteAddressSelectorSource, /Line 1, city and postcode are required\./);
  assert.doesNotMatch(siteAddressSelectorSource, /Input label="Address Line 1" required/);
  assert.doesNotMatch(siteAddressSelectorSource, /Input label="City \/ Town" required/);
  assert.doesNotMatch(siteAddressSelectorSource, /Input label="Postcode" required/);

  assert.doesNotMatch(customerAddSource, /Address Line 1 and Post Code are required\./);
  assert.doesNotMatch(customerAddSource, /Contact Name \*/);
  assert.doesNotMatch(customerAddSource, /Address Line 1 \*/);
  assert.doesNotMatch(customerAddSource, /Post Code \*/);

  assert.doesNotMatch(customerDetailSource, /Name, Address, and Post Code are required\./);

  assert.doesNotMatch(jobCreateSource, /Address Line 1 and Post Code are required in Full Mode\./);
  assert.match(jobCreateSource, /Customer Name or Company Name is required\.|Either Contact Name or Company Name is required\./);

  for (const source of [
    cp12Source,
    serviceRecordSource,
    commissioningSource,
    decommissioningSource,
    installationSource,
    breakdownSource,
    warningNoticeSource,
  ]) {
    assert.doesNotMatch(source, /Address Line 1, City and Postcode are required\./);
  }
});