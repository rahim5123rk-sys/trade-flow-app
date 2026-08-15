import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const documentsPath = new URL('../app/(app)/(tabs)/documents/index.tsx', import.meta.url);

test('documents screen uses the shared blue white black amber palette and one icon accent colour', async () => {
  const source = await readFile(documentsPath, 'utf8');

  assert.match(
    source,
    /const DOCUMENTS_PALETTE = \{[\s\S]*primary: UI\.brand\.primary,[\s\S]*surface: UI\.text\.white,[\s\S]*ink: UI\.text\.title,[\s\S]*warning: UI\.status\.pending,[\s\S]*\};/,
  );
  assert.match(source, /const DOCUMENTS_ICON_COLOR = DOCUMENTS_PALETTE\.primary;/);

  assert.doesNotMatch(source, /#059669|#047857|#15803d/);
  assert.doesNotMatch(source, /#8B5CF6|#7C3AED/);
  assert.doesNotMatch(source, /UI\.brand\.danger/);
});