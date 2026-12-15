import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';

/**
 * Clash Display in the app.
 *
 * React Native does not warn when a fontFamily does not resolve — the text
 * renders in the system face and looks almost right, which is exactly the kind
 * of wrong that survives review. So the name every screen asks for is checked
 * against the font the app actually loads, and that against the file on disk.
 */
const root = join(__dirname, '..');

/** PostScript name (nameID 6) from an OpenType `name` table. */
function postScriptName(file: string): string {
  const buf = readFileSync(file);
  const tables = buf.readUInt16BE(4);
  let nameOffset = 0;
  for (let i = 0; i < tables; i++) {
    const rec = 12 + i * 16;
    if (buf.toString('ascii', rec, rec + 4) === 'name') {
      nameOffset = buf.readUInt32BE(rec + 8);
      break;
    }
  }
  const count = buf.readUInt16BE(nameOffset + 2);
  const storage = nameOffset + buf.readUInt16BE(nameOffset + 4);
  for (let i = 0; i < count; i++) {
    const rec = nameOffset + 6 + i * 12;
    if (buf.readUInt16BE(rec + 6) !== 6) continue;
    const platform = buf.readUInt16BE(rec);
    const len = buf.readUInt16BE(rec + 8);
    const off = buf.readUInt16BE(rec + 10);
    const raw = buf.subarray(storage + off, storage + off + len);
    return platform === 3
      ? Buffer.from(raw).swap16().toString('utf16le')
      : raw.toString('latin1');
  }
  return '';
}

function screens(): string[] {
  const walk = (dir: string): string[] =>
    readdirSync(dir, {withFileTypes: true}).flatMap(e =>
      e.isDirectory() ? walk(join(dir, e.name))
        : e.name.endsWith('.tsx') ? [join(dir, e.name)] : []);
  return walk(join(root, 'app'));
}

test('the app registers the font it asks for', () => {
  const layout = readFileSync(join(root, 'app', '_layout.tsx'), 'utf8');
  const registered = [...layout.matchAll(/'([^']+)':\s*require\('([^']+\.otf)'\)/g)];
  assert.ok(registered.length > 0, '_layout.tsx loads no fonts');

  for (const [, name, path] of registered) {
    const file = join(root, 'app', path);
    assert.ok(existsSync(file), `${path} is registered but not on disk`);
    assert.equal(name, postScriptName(file),
                 `loaded as "${name}" but the font's PostScript name is "${postScriptName(file)}"`);
  }
});

test('every fontFamily a screen asks for is one the app loaded', () => {
  const layout = readFileSync(join(root, 'app', '_layout.tsx'), 'utf8');
  const loaded = new Set(
    [...layout.matchAll(/'([^']+)':\s*require\('[^']+\.otf'\)/g)].map(m => m[1]));

  for (const file of screens()) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/fontFamily: '([^']+)'/g)) {
      const family = match[1];
      // System stacks and platform defaults are not ours to load.
      if (/^(System|Menlo|Courier|Helvetica|monospace|-apple-system)/i.test(family)) continue;
      assert.ok(loaded.has(family),
                `${file.replace(root + '/', '')} asks for "${family}", which the app never loads`);
    }
  }
});

test('nothing pairs a weight with the custom face', () => {
  // Clash ships one weight. Declaring another alongside it either synthesises
  // a bold or drops the whole declaration back to the system font.
  for (const file of screens()) {
    const source = readFileSync(file, 'utf8');
    for (const line of source.split('\n')) {
      if (line.includes("fontFamily: 'ClashDisplay") && /fontWeight:/.test(line)) {
        assert.fail(`${file.replace(root + '/', '')}: ${line.trim()}`);
      }
    }
  }
});
