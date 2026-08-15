import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

test('tabs layout uses a flat default tab bar (LiquidGlassTabBar kept as backup) with a centered FAB and bottom-anchored quick-actions menu', () => {
  const tabsLayoutPath = path.join(process.cwd(), 'app/(app)/(tabs)/_layout.tsx');
  const appLayoutPath = path.join(process.cwd(), 'app/(app)/_layout.tsx');
  const navPath = path.join(process.cwd(), 'components/LiquidGlassNav.tsx');

  const tabsSource = fs.readFileSync(tabsLayoutPath, 'utf8');
  const appLayoutSource = fs.readFileSync(appLayoutPath, 'utf8');
  const navSource = fs.readFileSync(navPath, 'utf8');

  // Tabs layout uses the standard expo-router <Tabs>, NOT the glass tab bar
  // (which is kept in the repo as a backup but not rendered) and NOT the
  // experimental NativeTabs.
  assert.match(tabsSource, /import\s+\{\s*Tabs\s*\}\s+from\s+'expo-router'/);
  assert.doesNotMatch(tabsSource, /tabBar=\{\(props\)\s*=>\s*<LiquidGlassTabBar/);
  assert.doesNotMatch(tabsSource, /unstable-native-tabs|NativeTabs\.Trigger/);

  // The flat bar must explicitly suppress shadow/elevation so it sits flush
  // against the bottom edge rather than floating with a glass shadow.
  assert.match(tabsSource, /elevation:\s*0/);
  assert.match(tabsSource, /shadowOpacity:\s*0/);

  // The LiquidGlassNav backup file is preserved (do not delete) for a quick
  // revert if needed.
  assert.match(navSource, /LiquidGlassTabBar/);

  // FAB itself stays centered.
  assert.match(appLayoutSource, /globalFabWrap:\s*\{[\s\S]*left:\s*0,[\s\S]*right:\s*0,[\s\S]*alignItems:\s*'center'/);
  assert.doesNotMatch(appLayoutSource, /globalFabWrap:\s*\{[\s\S]*right:\s*20/);

  // Quick-actions menu sits horizontally inset and anchors to the bottom of the screen.
  assert.match(appLayoutSource, /fabMenuContainer:\s*\{[\s\S]*left:\s*16,[\s\S]*right:\s*16,[\s\S]*justifyContent:\s*'flex-end'/);
  // Each action row is rendered via the new FabMenuItem component (icon chip + title + subtitle).
  assert.match(appLayoutSource, /function FabMenuItem\b/);
  assert.match(appLayoutSource, /fabRowIconChip:/);
  assert.match(appLayoutSource, /fabRowTitle:/);
  assert.match(appLayoutSource, /fabRowSub:/);
});
