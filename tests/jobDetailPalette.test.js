import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const jobsDetailPath = new URL('../app/(app)/(tabs)/jobs/[id]/index.tsx', import.meta.url);

test('job detail standardises accents to a single four-colour palette', async () => {
  const source = await readFile(jobsDetailPath, 'utf8');

  assert.match(
    source,
    /const JOB_DETAIL_PALETTE = \{[\s\S]*primary: UI\.brand\.primary,[\s\S]*surface: UI\.text\.white,[\s\S]*ink: UI\.text\.title,[\s\S]*warning: UI\.status\.pending,[\s\S]*\};/,
  );

  assert.doesNotMatch(source, /UI\.status\.paid/);
  assert.doesNotMatch(source, /#2ECC71|#E74C3C|#FF9500|#1C3A2A|#3A1C1C|#3A2E1C/);
  assert.doesNotMatch(source, /rgba\(139,92,246|#8B5CF6/);
  assert.doesNotMatch(source, /rgba\(16,185,129|#10B981|#059669/);
});