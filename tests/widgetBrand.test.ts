import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';

/**
 * The font and the mark.
 *
 * `Font.custom("Name", size:)` does not throw when the font is missing. SwiftUI
 * quietly substitutes the system face, so a widget with the font left out of
 * the extension bundle, or named by its family instead of its PostScript name,
 * builds and runs and simply looks wrong — and looks wrong only on a device,
 * where nobody is reading the diff.
 */
const widgets = join(__dirname, '..', 'targets', 'widgets');
const read = (...p: string[]) => readFileSync(join(widgets, ...p), 'utf8');

/** The PostScript name (nameID 6) out of an OpenType `name` table. */
function postScriptName(file: string): string {
  const buf = readFileSync(file);
  const numTables = buf.readUInt16BE(4);
  let nameOffset = 0;
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    if (buf.toString('ascii', rec, rec + 4) === 'name') {
      nameOffset = buf.readUInt32BE(rec + 8);
      break;
    }
  }
  assert.notEqual(nameOffset, 0, 'the font has no name table');

  const count = buf.readUInt16BE(nameOffset + 2);
  const storage = nameOffset + buf.readUInt16BE(nameOffset + 4);
  for (let i = 0; i < count; i++) {
    const rec = nameOffset + 6 + i * 12;
    const platformId = buf.readUInt16BE(rec);
    const nameId = buf.readUInt16BE(rec + 6);
    const length = buf.readUInt16BE(rec + 8);
    const offset = buf.readUInt16BE(rec + 10);
    if (nameId !== 6) continue;
    const raw = buf.subarray(storage + offset, storage + offset + length);
    // Platform 3 (Windows) stores UTF-16BE; Node only decodes little-endian,
    // hence the byte swap. Platform 1 (Mac) is single-byte.
    return platformId === 3
      ? Buffer.from(raw).swap16().toString('utf16le')
      : raw.toString('latin1');
  }
  return '';
}

test('the font ships inside the extension, not just the app', () => {
  // The app bundle and the extension bundle are separate. The app registering
  // this font in its own Info.plist does nothing for the widget.
  assert.ok(existsSync(join(widgets, 'ClashDisplay-Semibold.otf')),
            'ClashDisplay-Semibold.otf is not in targets/widgets');
});

test('Info.plist registers it, with the filename that is actually there', () => {
  const plist = read('Info.plist');
  const declared = [...plist.matchAll(/<string>([^<]+\.otf)<\/string>/g)].map(m => m[1]);
  assert.ok(declared.length > 0, 'UIAppFonts lists no font');

  for (const name of declared) {
    assert.ok(existsSync(join(widgets, name)), `Info.plist lists ${name}, which is not there`);
  }
});

test('Swift asks for the PostScript name, not the family name', () => {
  // "Clash Display Semibold" is the family; "ClashDisplay-Semibold" is what
  // Font.custom needs. Getting this wrong is the single most common custom
  // font bug, and it fails silently.
  const asked = /\.custom\("([^"]+)"/.exec(read('Brand.swift'));
  assert.ok(asked, 'Brand.swift does not load a custom font');

  const actual = postScriptName(join(widgets, 'ClashDisplay-Semibold.otf'));
  assert.equal(asked![1], actual,
               `Swift asks for "${asked![1]}" but the font's PostScript name is "${actual}"`);
});

test('the mark is a real imageset whose files exist', () => {
  const dir = join(widgets, 'Assets.xcassets', 'Wordmark.imageset');
  assert.ok(existsSync(dir), 'no Wordmark.imageset');

  const contents = JSON.parse(readFileSync(join(dir, 'Contents.json'), 'utf8'));
  const files: string[] = contents.images.map((i: {filename: string}) => i.filename);
  assert.equal(files.length, 3, 'expected 1x/2x/3x');

  const present = readdirSync(dir);
  for (const f of files) {
    assert.ok(present.includes(f), `Contents.json names ${f}, which is missing`);
  }
});

test('Swift asks for the imageset that exists', () => {
  const named = /Image\("([^"]+)"\)/.exec(read('Brand.swift'));
  assert.ok(named, 'Mark loads no image');
  assert.ok(existsSync(join(widgets, 'Assets.xcassets', `${named![1]}.imageset`)),
            `Brand.swift loads "${named![1]}" but there is no such imageset`);
});

test('the Gas Safe Register mark is nowhere near a widget', () => {
  // gaslogo.png is the Gas Safe Register's trademark, not GasPilot's. Putting
  // it on a widget would imply an endorsement that does not exist.
  for (const file of readdirSync(widgets).filter(f => f.endsWith('.swift'))) {
    assert.ok(!/gaslogo|gassafe|GasSafe/i.test(read(file)),
              `${file} references the Gas Safe Register logo`);
  }
});

test('the Lock Screen families stay on system fonts', () => {
  // Accessory widgets render through a tint filter that flattens colour and
  // thins strokes. Clash at 11pt and a gradient droplet both lose there.
  const source = read('NextJobWidget.swift');
  const start = source.indexOf('struct NextJobInline');
  const end = source.indexOf('// MARK: - Entry');
  assert.ok(start > 0 && end > start);

  const accessory = source.slice(start, end);
  assert.ok(!accessory.includes('.clash('), 'an accessory view uses Clash');
  assert.ok(!accessory.includes('Mark('), 'an accessory view draws the mark');
});

test('nothing that ticks every second is set in Clash', () => {
  // Clash has proportional digits — nine widths, no tnum — so a per-second
  // countdown set in it jumps sideways on every tick.
  for (const file of ['TightnessActivity.swift', 'NextJobWidget.swift']) {
    const source = read(file);
    for (const line of source.split('\n')) {
      if (line.includes('timerInterval') && line.includes('.clash(')) {
        assert.fail(`${file}: a ticking timer is set in Clash — ${line.trim()}`);
      }
    }
    // Every timerInterval view should be followed by a monospacedDigit or be a
    // progress bar, which has no digits at all.
    const ticking = source.split('\n').filter(l => l.includes('Text(timerInterval'));
    for (const line of ticking) {
      const idx = source.indexOf(line);
      const after = source.slice(idx, idx + 400);
      assert.ok(after.includes('monospacedDigit'),
                `${file}: ${line.trim()} is not monospaced`);
    }
  }
});

test('the Lock Screen circle never shows a bare zero', () => {
  // A "0" in a widget called Next job reads as "no next job", which is wrong
  // the moment tomorrow is booked. It showed a count of today's remaining
  // jobs; it now shows when the next one is.
  const circular = read('NextJobWidget.swift')
    .split('struct NextJobCircular')[1]
    .split('struct NextJobRectangular')[0];

  assert.ok(!circular.includes('remainingToday'),
            'the circle is back to counting jobs, which reads as 0 on a finished day');
  assert.ok(circular.includes('nextJob'), 'the circle should speak about the next job');
});

test('the widgets are named the way someone would search for them', () => {
  // The gallery is a search field. "Start something" was unfindable by anyone
  // looking for the thing that creates a form.
  const names = ['NextJobWidget.swift', 'NewCertificateWidget.swift']
    .map(f => /configurationDisplayName\("([^"]+)"\)/.exec(read(f))?.[1]);

  assert.deepEqual(names, ['Next job', 'Create']);
  for (const n of names) {
    assert.ok(n && n.length <= 12, `"${n}" will truncate in the widget gallery`);
  }
});
