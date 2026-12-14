import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

/**
 * The Live Activity's wire format.
 *
 * ActivityKit matches the app's type against the widget extension's by name and
 * shape. They are separate targets, so each compiles its own copy of
 * TightnessAttributes — and a field added to one copy and not the other does
 * not fail to build. It fails at runtime, silently, by the Island simply never
 * appearing. Nothing in Swift catches that, so it is caught here.
 *
 * The same goes for the positional arguments across the bridge: `label` and
 * `detail` are both strings, so swapping them compiles, runs, and shows the
 * engineer the wrong words.
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

const WIDGET_COPY = 'targets/widgets/TightnessAttributes.swift';
const APP_COPY = 'modules/widget-bridge/ios/TightnessAttributes.swift';

/** `var name: Type` declarations, in source order. */
function swiftFields(source: string): string[] {
  return source
    .split('\n')
    .map(line => line.replace(/\/\/.*$/, '').trim())
    .map(line => /^(?:public\s+)?var\s+([A-Za-z0-9_]+)\s*:\s*([^={]+?)\s*$/.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .map(m => `${m[1]}: ${m[2]}`);
}

// ─── The two copies ─────────────────────────────────────────────

test('both copies of TightnessAttributes declare the same fields', () => {
  const widget = swiftFields(read(WIDGET_COPY));
  const app = swiftFields(read(APP_COPY));

  assert.ok(widget.length > 0, 'no fields parsed — has the struct been renamed?');
  assert.deepEqual(
    app, widget,
    'the app and widget copies of TightnessAttributes have drifted. ' +
    'ActivityKit will not error — the Dynamic Island will just never appear.',
  );
});

test('the two copies are the same file', () => {
  // Field parity is what ActivityKit cares about, but keeping the files
  // byte-identical is what makes the next person copy the whole thing across
  // rather than hand-editing one side.
  assert.equal(read(APP_COPY), read(WIDGET_COPY));
});

test('both copies say out loud that they are duplicated', () => {
  for (const path of [WIDGET_COPY, APP_COPY]) {
    const source = read(path);
    assert.match(source, /DUPLICATED ON PURPOSE/, `${path} lost its warning header`);
    assert.match(source, /tightnessAttributes\.test\.ts/, `${path} no longer points here`);
  }
});

// ─── The shape itself ───────────────────────────────────────────

test('ContentState carries the countdown as dates, not a remaining count', () => {
  // iOS ticks a timer from an end date without waking the app. A remaining
  // count would need an update every second, which the system throttles — the
  // clock would stall mid-test.
  const fields = swiftFields(read(WIDGET_COPY));
  assert.ok(fields.includes('startedAt: Date'), fields.join(', '));
  assert.ok(fields.includes('endsAt: Date'), fields.join(', '));
  assert.ok(
    !fields.some(f => /remaining|secondsLeft/i.test(f)),
    'a remaining-seconds field cannot stay accurate without per-second updates',
  );
});

test('the activity holds nothing that identifies a customer', () => {
  // A Live Activity renders on a locked phone, in front of whoever is stood
  // next to it. The job reference is as far as that goes.
  const fields = swiftFields(read(WIDGET_COPY));
  for (const field of fields) {
    assert.ok(
      !/customer|address|phone|postcode|email|name/i.test(field),
      `${field} would be readable on a locked screen`,
    );
  }
});

// ─── Across the bridge ──────────────────────────────────────────

/** Parameter names of a Swift closure, in declaration order. */
function swiftParams(source: string, fn: string): string[] {
  const start = source.indexOf(`"${fn}"`);
  assert.notEqual(start, -1, `${fn} is not defined in the bridge`);
  const open = source.indexOf('{ (', start);
  const close = source.indexOf(')', open);
  return source
    .slice(open + 3, close)
    .split(',')
    .map(part => part.split(':')[0].trim())
    .filter(Boolean);
}

/** Argument expressions of a call in the TypeScript bridge, in order. */
function tsArgs(source: string, fn: string): string[] {
  const start = source.indexOf(`native.${fn}(`);
  assert.notEqual(start, -1, `index.ts never calls ${fn}`);
  const open = source.indexOf('(', start);
  const close = source.indexOf(');', open);
  return source
    .slice(open + 1, close)
    .replace(/\/\/.*$/gm, '')
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);
}

test('the start call passes its arguments in the order the bridge declares them', () => {
  const swift = swiftParams(read('modules/widget-bridge/ios/WidgetBridgeModule.swift'),
                            'startTightnessActivity');
  const ts = tsArgs(read('modules/widget-bridge/index.ts'), 'startTightnessActivity');

  assert.equal(ts.length, swift.length,
               `bridge takes ${swift.length} arguments, index.ts passes ${ts.length}`);

  // Each argument is `state.<field>`, so the tail of the expression should be
  // the parameter it fills.
  swift.forEach((name, i) => {
    assert.match(ts[i], new RegExp(`\\b${name}$`),
                 `argument ${i} should be ${name}, got ${ts[i]}`);
  });
});

test('the update call matches too, and takes the activity id first', () => {
  const swift = swiftParams(read('modules/widget-bridge/ios/WidgetBridgeModule.swift'),
                            'updateTightnessActivity');
  const ts = tsArgs(read('modules/widget-bridge/index.ts'), 'updateTightnessActivity');

  assert.equal(swift[0], 'id');
  assert.match(ts[0], /\.id$/);
  assert.equal(ts.length, swift.length);
  swift.slice(1).forEach((name, i) => {
    assert.match(ts[i + 1], new RegExp(`\\b${name}$`),
                 `argument ${i + 1} should be ${name}, got ${ts[i + 1]}`);
  });
});

test('every ContentState field is actually filled from TypeScript', () => {
  const contentState = swiftFields(read(WIDGET_COPY)).map(f => f.split(':')[0]);
  const ts = tsArgs(read('modules/widget-bridge/index.ts'), 'startTightnessActivity').join(' ');

  for (const field of contentState) {
    assert.match(ts, new RegExp(`\\b${field}\\b`), `nothing passes ${field}`);
  }
});
