import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasRichMarkup,
  richTextToPlain,
  sanitizeRichText,
} from '../src/utils/sanitizeRichText';

// ─── Formatting that must survive ───────────────────────────

test('keeps bold, italic, underline', () => {
  assert.equal(
    sanitizeRichText('<b>Boiler</b> <i>service</i> <u>annual</u>'),
    '<b>Boiler</b> <i>service</i> <u>annual</u>',
  );
});

test('keeps list structure', () => {
  assert.equal(
    sanitizeRichText('<ul><li>Flue test</li><li>Gas rate</li></ul>'),
    '<ul><li>Flue test</li><li>Gas rate</li></ul>',
  );
});

test('keeps line breaks and blocks', () => {
  assert.equal(
    sanitizeRichText('<div>Line one</div><div>Line two</div>'),
    '<div>Line one</div><div>Line two</div>',
  );
});

// ─── Styling that must be stripped ──────────────────────────

test('strips inline styles but keeps the tag', () => {
  assert.equal(
    sanitizeRichText('<b style="font-family:Menlo;font-size:24px">Callout</b>'),
    '<b>Callout</b>',
  );
});

test('unwraps a styled span, keeping its text', () => {
  assert.equal(
    sanitizeRichText('<span style="font-weight:600;color:#f00">Replace pump</span>'),
    'Replace pump',
  );
});

test('unwraps font tags', () => {
  assert.equal(
    sanitizeRichText('<font face="Times" size="7" color="red">Parts</font>'),
    'Parts',
  );
});

test('strips class attributes from allowed tags', () => {
  assert.equal(
    sanitizeRichText('<p class="Apple-style-span" dir="ltr">Labour</p>'),
    '<p>Labour</p>',
  );
});

// This is the shape Apple Notes / Mail actually paste in, and the case that
// produced randomly-bold, wrong-font line items in the PDF.
test('normalises a realistic Apple Notes paste', () => {
  const pasted =
    '<meta charset="utf-8">' +
    '<span style="font-family: -apple-system; font-size: 17px; font-weight: 600;">' +
    'Supply and fit <b>Worcester 4000</b>' +
    '</span>';
  assert.equal(sanitizeRichText(pasted), 'Supply and fit <b>Worcester 4000</b>');
});

test('normalises a Word paste with nested spans and mso styling', () => {
  const pasted =
    '<p class="MsoNormal" style="margin:0cm;font-size:11.0pt;font-family:Calibri">' +
    '<span style="color:#1F497D">Strip and refit <strong>radiator valves</strong></span>' +
    '</p>';
  assert.equal(
    sanitizeRichText(pasted),
    '<p>Strip and refit <strong>radiator valves</strong></p>',
  );
});

// ─── Dangerous / malformed input ────────────────────────────

test('drops script tags with their contents', () => {
  assert.equal(
    sanitizeRichText('Before<script>alert(1)</script>After'),
    'BeforeAfter',
  );
});

test('drops style blocks with their contents', () => {
  assert.equal(
    sanitizeRichText('<style>.x{color:red}</style>Pipework'),
    'Pipework',
  );
});

test('escapes stray angle brackets in text', () => {
  assert.equal(
    sanitizeRichText('Pressure < 1 bar > minimum'),
    'Pressure &lt; 1 bar &gt; minimum',
  );
});

test('escapes a bare ampersand without double-encoding real entities', () => {
  assert.equal(
    sanitizeRichText('Parts &amp; labour, R&D'),
    'Parts &amp; labour, R&amp;D',
  );
});

// An unclosed <b> used to bleed bold into every following cell of the table.
test('closes unbalanced tags so bold cannot leak', () => {
  assert.equal(sanitizeRichText('<b>Unclosed bold'), '<b>Unclosed bold</b>');
});

test('discards a closing tag that was never opened', () => {
  assert.equal(sanitizeRichText('Plain</b> text'), 'Plain text');
});

test('unwinds tags left dangling inside a closer', () => {
  assert.equal(sanitizeRichText('<p><b>Mixed</p>'), '<p><b>Mixed</b></p>');
});

test('drops comments', () => {
  assert.equal(sanitizeRichText('A<!-- hidden -->B'), 'AB');
});

test('caps runaway nesting without throwing', () => {
  const deep = '<b>'.repeat(200) + 'x' + '</b>'.repeat(200);
  const out = sanitizeRichText(deep);
  assert.ok(out.includes('x'));
  assert.ok(!out.includes('<span'));
});

// ─── Tidy-up ────────────────────────────────────────────────

test('removes blocks left empty by unwrapping', () => {
  assert.equal(sanitizeRichText('<div></div><div>Real</div>'), '<div>Real</div>');
});

test('collapses nbsp runs and trailing breaks', () => {
  assert.equal(sanitizeRichText('Boiler&nbsp;&nbsp;service<br><br>'), 'Boiler service');
});

test('empty input stays empty', () => {
  assert.equal(sanitizeRichText(''), '');
  assert.equal(sanitizeRichText('<div><br></div>'), '');
});

// ─── Plain-text projection ──────────────────────────────────

test('richTextToPlain flattens markup to readable text', () => {
  assert.equal(
    richTextToPlain('<ul><li>Flue test</li><li>Gas rate</li></ul>'),
    'Flue test\nGas rate',
  );
});

test('richTextToPlain decodes entities', () => {
  assert.equal(richTextToPlain('Parts &amp; labour'), 'Parts & labour');
});

// ─── Markup detection (drives the plain-vs-rich render path) ─

test('hasRichMarkup distinguishes plain from rich', () => {
  assert.equal(hasRichMarkup('Just text'), false);
  assert.equal(hasRichMarkup('Has <b>bold</b>'), true);
  // A span alone is not rich - it unwraps to nothing but text.
  assert.equal(hasRichMarkup('<span style="x">text</span>'), false);
});
