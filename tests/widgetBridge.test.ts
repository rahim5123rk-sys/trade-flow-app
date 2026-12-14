import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';

/**
 * The seams between the TypeScript and the native bridge.
 *
 * Every one of these is a string matched at runtime, by a different tool, with
 * no compiler in between — and the app asks for the module optionally, so a
 * mismatch is not an error. It is the widgets quietly doing nothing, which is
 * indistinguishable from the engineer not having added one.
 */
const module_ = join(__dirname, '..', 'modules', 'widget-bridge');
const read = (...p: string[]) => readFileSync(join(module_, ...p), 'utf8');

test('a podspec exists, or autolinking skips the module entirely', () => {
  // Expo looks for *.podspec in the module's top-level directories and drops
  // any module without one. No warning is printed.
  const dirs = readdirSync(module_, {withFileTypes: true})
    .filter(e => e.isDirectory())
    .map(e => e.name);

  const found = dirs.flatMap(dir =>
    readdirSync(join(module_, dir)).filter(f => f.endsWith('.podspec')).map(f => `${dir}/${f}`));

  assert.ok(found.length > 0, `no podspec in any of: ${dirs.join(', ')}`);
});

test('the podspec compiles the Swift beside it', () => {
  const podspec = read('ios', 'WidgetBridge.podspec');
  assert.match(podspec, /source_files\s*=\s*'\*\*\/\*\.\{[^}]*swift[^}]*\}'/);
  assert.match(podspec, /s\.dependency 'ExpoModulesCore'/);
  // The struct the app shares with the extension has to be in the compiled set.
  assert.ok(existsSync(join(module_, 'ios', 'TightnessAttributes.swift')));
});

test('the name TypeScript asks for is the name Swift registers', () => {
  const registered = /Name\("([^"]+)"\)/.exec(read('ios', 'WidgetBridgeModule.swift'));
  const requested = /requireOptionalNativeModule<[\s\S]*?>\('([^']+)'\)/
    .exec(read('index.ts'));

  assert.ok(registered, 'the Swift module registers no name');
  assert.ok(requested, 'index.ts does not request a native module');
  assert.equal(requested![1], registered![1]);
});

test('the class the config points at is the class that exists', () => {
  const config = JSON.parse(read('expo-module.config.json'));
  const declared: string[] = config.ios.modules;
  const source = read('ios', 'WidgetBridgeModule.swift');

  assert.ok(declared.length > 0);
  for (const name of declared) {
    assert.match(source, new RegExp(`class ${name}\\b`), `${name} is declared but not defined`);
  }
});

test('every native function the TypeScript calls is defined in Swift', () => {
  const swift = read('ios', 'WidgetBridgeModule.swift');
  const defined = new Set(
    [...swift.matchAll(/(?:Async)?Function\("([^"]+)"\)/g)].map(m => m[1]));

  const called = [...read('index.ts').matchAll(/native\.([A-Za-z]+)\(/g)].map(m => m[1]);
  assert.ok(called.length >= 5, `only ${called.length} native calls found`);

  for (const name of called) {
    assert.ok(defined.has(name), `index.ts calls ${name}, which the bridge does not define`);
  }
});

test('the App Group is the one the app and the widget both declare', () => {
  const group = 'group.com.reezy95.gaspilot';
  const app = JSON.parse(readFileSync(join(__dirname, '..', 'app.json'), 'utf8'));
  const entitlements = app.expo.ios.entitlements['com.apple.security.application-groups'];

  assert.ok(entitlements.includes(group), 'the app is not in the App Group');
  assert.match(read('ios', 'WidgetBridgeModule.swift'), new RegExp(group.replace(/\./g, '\\.')));

  const target = readFileSync(
    join(__dirname, '..', 'targets', 'widgets', 'expo-target.config.js'), 'utf8');
  assert.match(target, new RegExp(group.replace(/\./g, '\\.')),
               'the widget target is not in the App Group — it would read an empty container');

  const snapshot = readFileSync(
    join(__dirname, '..', 'targets', 'widgets', 'Snapshot.swift'), 'utf8');
  assert.match(snapshot, new RegExp(group.replace(/\./g, '\\.')));
});

test('both sides agree on the snapshot key', () => {
  const written = /SNAPSHOT_KEY = '([^']+)'/.exec(read('index.ts'));
  const readBack = /snapshotKey = "([^"]+)"/.exec(readFileSync(
    join(__dirname, '..', 'targets', 'widgets', 'Snapshot.swift'), 'utf8'));

  assert.ok(written && readBack);
  assert.equal(written![1], readBack![1]);
});

test('Live Activities are declared in the app config', () => {
  // Without this Info.plist key, Activity.request throws at runtime and the
  // Island never appears.
  const app = JSON.parse(readFileSync(join(__dirname, '..', 'app.json'), 'utf8'));
  assert.equal(app.expo.ios.infoPlist.NSSupportsLiveActivities, true);
});

test('EAS is told about the widget extension, and told the right things', () => {
  // EAS provisions an App ID and profile per extension target. If this block
  // is missing or its targetName does not match the Xcode target, the build
  // gets as far as signing and then fails — or worse, ships an extension
  // without the App Group, which reads an empty container.
  const app = JSON.parse(readFileSync(join(__dirname, '..', 'app.json'), 'utf8'));
  const extensions = app.expo.extra.eas.build?.experimental?.ios?.appExtensions;
  assert.ok(Array.isArray(extensions) && extensions.length === 1, 'no appExtensions declared');

  const [ext] = extensions;
  const target = readFileSync(
    join(__dirname, '..', 'targets', 'widgets', 'expo-target.config.js'), 'utf8');
  const name = /name:\s*'([^']+)'/.exec(target);

  assert.ok(name, 'the target has no name');
  assert.equal(ext.targetName, name![1], 'EAS names a target that does not exist');
  assert.notEqual(ext.targetName, 'GasPilot', 'the app target is already called GasPilot');
  assert.equal(ext.bundleIdentifier, `${app.expo.ios.bundleIdentifier}.widget`);
  assert.deepEqual(
    ext.entitlements['com.apple.security.application-groups'],
    app.expo.ios.entitlements['com.apple.security.application-groups'],
  );
});
