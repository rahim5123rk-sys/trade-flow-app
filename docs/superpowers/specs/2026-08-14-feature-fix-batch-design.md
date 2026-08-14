# GasPilot — Feature + Fix Batch (Aug 2026)

**Date:** 2026-08-14
**Status:** Approved design → implementation planning
**Release vehicle:** New App Store build (native modules added). Bump `buildNumber` only; do **not** change app.json `version`.

## Overview

Nine workstreams in one plan. Ordering: bug fixes and OTA-able features first; the one native-rebuild item (serial scanner) staged last so a single new build carries it.

| # | Workstream | Delivery | Native rebuild? |
|---|-----------|----------|-----------------|
| 5 | Site-address overwrite bug fix | OTA | No |
| 9 | Per-screen search fixes | OTA | No |
| 2 | Unified "Preview PDF" on form screens | OTA | No |
| 3 | Overdue-invoice email with preview | OTA | No |
| 4 | Overdue local notification | OTA | No |
| 6 | Jobs tab two-tap expand + sort | OTA | No |
| 8 | Worker UI visual restyle | OTA | No |
| 7 | New-job push notification (both directions) | OTA (edge fn deploy) | No |
| 1 | Serial-number scanner (barcode + OCR) | New build | **Yes** |

---

## 1. Serial-number scanner (barcode + OCR fallback)

**Goal:** A scan button to the right of every "Serial number" field that captures the appliance serial via camera.

**Component:** `components/SerialScanButton.tsx` — icon button + camera modal.
- Primary: live barcode/QR/data-matrix scan via `expo-camera` (`CameraView` with `barcodeScannerSettings`).
- Fallback: "No barcode? Snap the plate" → capture still → on-device OCR (ML Kit text recognition module) → present detected candidate strings, user taps the serial.
- On result: calls `onResult(value: string)`; parent wires to its `updateField('serialNumber', value)`.

**Placement (right of each serial Input):** CP12 `appliances.tsx`, service-record `service.tsx`, commissioning (`details.tsx`/`commissioning.tsx`), decommissioning `decommission.tsx`, warning-notice `hazard.tsx`, breakdown `details.tsx`, installation (`installation.tsx`/`details.tsx`). Serial fields currently use both `Input` and `FormInput`; the button sits in the existing `row`/flex layout beside the field.

**Dependencies (new):** `expo-camera`, an ML Kit text-recognition module (e.g. `@react-native-ml-kit/text-recognition`). Add camera usage-description strings to `app.json` (`NSCameraUsageDescription`). Requires a native EAS build.

**Permissions & errors:** request camera permission on first open; if denied, show a message with a settings deep-link. OCR "no text found" → let user retry or type manually.

---

## 2. Unified "Preview PDF" before save/send

**Goal:** View the document PDF from the current, unsaved form state on every create/edit screen.

**Helper:** `previewDocumentPdf(kind, formState)` in `src/services/` — builds HTML from the in-memory form (invoices/quotes via `DocumentGenerator`; gas forms via each `build*LockedPayload()` → `buildHtml()`), prints to a temp file with `expo-print`, opens it (viewer/share). **Does not persist a document** and does not consume a reference counter.

**UI:** A "Preview PDF" button added consistently to `invoice.tsx`, `quote.tsx`, and each gas-form review/sign screen, near the existing Save/Send actions.

**Note:** Preview must not call `getNext*Reference()` (no counter burn). Use a placeholder reference (e.g. the already-reserved ref if present, else `PREVIEW`).

---

## 3. Overdue-invoice email with preview

**Goal:** On an invoice, send an overdue reminder and see the exact wording first.

**Where:** Invoice detail screen (`app/(app)/(tabs)/documents/[id].tsx`), shown when the doc is an invoice past `expiry_date` and not `Paid`.

**Flow:** "Send overdue reminder" → **preview modal** rendering the composed subject + body (branded template, new `Overdue reminder` variant that states amount due, invoice ref, original due date, days overdue). Editable recipient list (reuse `EmailRecipientsList`). Send via existing `send-email` edge function through `sendCp12CertificateEmail` (generic sender; pass `formLabel: 'Overdue reminder'`).

**Template:** add an overdue variant to the email HTML builder in `src/services/email.ts` (or the edge function template) keyed off `formLabel`.

---

## 4. Overdue local notification

**Goal:** Get notified on this phone once an invoice's payment period elapses.

**Mechanism:** When an invoice is saved/sent with a `dueDate`, schedule a local notification (`Notifications.scheduleNotificationAsync`) for the day after `expiry_date`: "Invoice INV-000X to {customer} is overdue." Store the scheduled id keyed by document id so it can be cancelled.

**Lifecycle:** reschedule if the due date changes on edit; cancel when the invoice becomes `Paid` or is deleted. Add helpers alongside existing `scheduleJobReminders` / `cancelScheduledJobReminders` in `src/services/notifications.ts`.

**Scope:** local, this device only (matches "on my phone"). Server cron is a future option, out of scope here.

---

## 5. Site-address overwrite bug fix (real bug)

**Symptom:** After saving an invoice/quote, the site address reverts to the customer's (landlord's) billing address.

**Root causes (confirmed in code):**
1. `components/customerUtils.ts` `prefillFromJob()` hard-codes `sameAsBilling: true` and copies the billing address into the `jobAddress*` fields — discarding any distinct site address on the job.
2. `app/(app)/invoice.tsx` (and `quote.tsx`) edit-reload derive `sameAsBilling: !(jobAddr?.address_line_1)` — a saved site address missing line 1 silently reverts to billing.
3. On save, `getJobAddress()` returns the billing address whenever `sameAsBilling` is true, so the billing (landlord) address is written into `documents.job_address`.

**Fix:**
- `prefillFromJob`: set `sameAsBilling` based on whether the job actually has a distinct site address; populate `jobAddress*` from the real site address when present rather than always mirroring billing.
- Edit-reload: infer `sameAsBilling` from the saved intent, not merely presence of line 1; preserve the user's explicitly-entered site address.
- Ensure re-selecting a customer does not clobber an explicitly-set site address.

**Testing:** regression test in `tests/` covering: create invoice with distinct site address → save → reload → site address preserved (not billing); "same as billing" toggle round-trips correctly.

---

## 6. Jobs tab: two-tap expand + sort filter

**Where:** `app/(app)/(tabs)/jobs/index.tsx`, job card component(s) (`JobCard.tsx` / `SwipeableJobCard.tsx`).

**Two-tap:**
- First tap → expand inline: customer, address, scheduled date, status (key details).
- Second tap (on an expanded card) → navigate to full job view (`/(app)/jobs/[id]`).
- Track expanded card id in list state; collapse others on expand (accordion) — confirm during impl.

**Sort control** at top of the list:
- Options: **Scheduled date (default)**, Date created, Status, Customer name — each ascending/descending.
- Client-side sort over the already-loaded jobs list; persists within the session.

---

## 7. New-job push notification (both directions)

**Goal:** Assigned worker gets "New job assigned"; company admins get "New job added by {name}".

**Mechanism:** Supabase edge function `notify-new-job`, invoked client-side after a successful job insert (same pattern as `xero-push-invoice`). Function resolves recipients (assigned worker + company admins), looks up their Expo push tokens, and sends via push (existing `sendPushNotification` / Expo push API).

**Push tokens:** verify each profile stores its Expo push token (from `registerForPushNotifications`). If not persisted to `profiles`, add a column + write-on-register step.

**Guards:** don't notify the creator about their own action redundantly; skip if no token.

---

## 8. Worker UI visual restyle (visual only)

**Goal:** Bring worker-visible screens in line with the admin look — tab-bar style, icon colours, cards, spacing, dark-mode tokens.

**Approach:** Audit worker-role rendering paths (screens branch on `role === 'worker'`: dashboard, jobs, calendar, settings, job detail/edit, `SwipeableJobCard`). Align styling to admin equivalents using existing theme tokens (`theme.*`, `UI.*`). **No change to worker permissions or which tabs/features are accessible.**

**Deliverable:** an inventory of inconsistencies found + the applied restyle. Purely presentational; no behavioural/permission changes.

---

## 9. Per-screen search fixes

**Goal:** Every existing search bar reliably filters its list.

**Screens:** jobs (`jobs/index.tsx`), customers (`customers/index.tsx`), documents (`documents/index.tsx`), notes (`notes/index.tsx`), fault-finder (`toolbox/fault-finder/index.tsx`), `CustomerSelector`, `CustomerPickerModal`, `SiteAddressPicker`, `SiteAddressSelector`.

**Approach:** audit each; fix common defects (case sensitivity, filtering a single field vs all relevant fields, filtering a stale/derived list). Normalise to case-insensitive matching across the relevant fields (name, ref/number, address, customer). No new global search.

---

## Cross-cutting notes

- **Release:** all OTA-able items can go via `eas update`; the serial scanner (#1) requires a new native build. Bundle #1 into the same build. Bump `buildNumber` only.
- **Theming:** follow `useAppTheme()` token patterns; support light + dark.
- **Testing:** unit/regression test for the address bug (#5); manual verification for camera/OCR, notifications, and push (device-only).

## Out of scope

- Server-side scheduler for overdue notifications (local only for now).
- Global universal search across entities.
- Any change to worker permissions or subscription gating.
