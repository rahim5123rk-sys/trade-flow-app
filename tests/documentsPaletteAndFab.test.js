import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const documentsPath = new URL('../app/(app)/(tabs)/documents/index.tsx', import.meta.url);
const appLayoutPath = new URL('../app/(app)/_layout.tsx', import.meta.url);

test('documents screen uses a unified palette and the global action is centered in the tab bar', async () => {
  const [documentsSource, appLayoutSource] = await Promise.all([
    readFile(documentsPath, 'utf8'),
    readFile(appLayoutPath, 'utf8'),
  ]);

  assert.match(
    documentsSource,
    /const DOCUMENTS_PALETTE = \{[\s\S]*primary: UI\.brand\.primary,[\s\S]*surface: UI\.text\.white,[\s\S]*ink: UI\.text\.title,[\s\S]*warning: UI\.status\.pending,[\s\S]*\};/,
  );
  assert.doesNotMatch(documentsSource, /#15803d|#047857|#8B5CF6|#7C3AED|#B91C1C|#C2410C|#0066FF|rgba\(5,150,105|rgba\(139,92,246|rgba\(239,68,68/);

  assert.match(appLayoutSource, /globalFabWrap:\s*\{[\s\S]*left:\s*0,[\s\S]*right:\s*0,[\s\S]*alignItems:\s*'center'/);
  assert.match(appLayoutSource, /fabOverlay:\s*\{[\s\S]*left:\s*0,[\s\S]*right:\s*0,[\s\S]*alignItems:\s*'center'/);
  assert.doesNotMatch(appLayoutSource, /right:\s*20/);
});