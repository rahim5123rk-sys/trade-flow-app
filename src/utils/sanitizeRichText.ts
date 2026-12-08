/**
 * Sanitiser for rich-text line-item descriptions (invoices / quotes).
 *
 * The description editor (components/RichTextLineInput.tsx) is a WebView
 * contenteditable. Anything pasted into it from Notes / Mail / Safari / Word
 * arrives carrying the source's own inline styling —
 * `<span style="font-weight:600;font-family:Menlo;font-size:24px">`,
 * `<font face="Times">`, `class="Apple-style-span"` — and that HTML used to be
 * written straight into the PDF template. Result: random items rendering bold,
 * in the wrong face, or at the wrong size.
 *
 * This module reduces arbitrary HTML down to a small semantic whitelist and
 * strips **every** attribute, so the PDF stylesheet is the only thing that
 * decides how a description looks. Bold / italic / underline / lists survive
 * because they are expressed as tags; fonts, sizes and colours do not.
 *
 * It runs at render time rather than at save time, so descriptions already
 * stored with polluted markup are cleaned up on their next PDF too.
 *
 * Pure and dependency-free (no DOM) so it works in Node tests, and in the
 * React Native runtime. The editor does its own DOM-based equivalent for the
 * live paste UX; this is the authoritative pass.
 */

/** Tags whose meaning we keep. Everything else is unwrapped or dropped. */
const ALLOWED_TAGS = new Set([
  'b', 'strong',
  'i', 'em',
  'u',
  'ul', 'ol', 'li',
  'br',
  'p', 'div',
]);

/** Tags that never produce visible text and must be dropped with their content. */
const DROP_WITH_CONTENT = new Set([
  'script', 'style', 'head', 'title', 'meta', 'link', 'noscript', 'iframe', 'object',
]);

/** Tags that cannot have a closing partner. */
const VOID_TAGS = new Set(['br']);

/** Guard against pathological nesting from malformed paste payloads. */
const MAX_DEPTH = 20;

const TAG_RE = /<(\/)?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?(\/)?>/g;
const COMMENT_RE = /<!--[\s\S]*?-->/g;
const DOCTYPE_RE = /<![^>]*>/g;
/** A bare `&` that is not already the start of a character reference. */
const LOOSE_AMP_RE = /&(?!(?:[a-zA-Z][a-zA-Z0-9]{1,31}|#\d{1,7}|#[xX][0-9a-fA-F]{1,6});)/g;

/** Escape a text node. Leaves existing character references intact. */
function escapeTextNode(text: string): string {
  return text
    .replace(LOOSE_AMP_RE, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Reduce `html` to whitelisted tags with no attributes.
 *
 * Unrecognised tags are *unwrapped* (their text is kept) rather than dropped,
 * so pasting a `<span>`-wrapped paragraph or a table cell keeps the words.
 * Unbalanced tags are repaired: stray closers are discarded and anything left
 * open at the end is closed, which stops a truncated `<b>` from bleeding bold
 * into the rest of the PDF table.
 */
export function sanitizeRichText(html: string): string {
  if (!html) return '';

  // Strip comments and doctype/processing instructions up front so their
  // contents can never be mistaken for text.
  let input = String(html).replace(COMMENT_RE, '').replace(DOCTYPE_RE, '');

  // Drop non-rendering elements together with everything they contain.
  for (const tag of DROP_WITH_CONTENT) {
    input = input.replace(
      new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi'),
      '',
    );
    // ...and any unclosed remnant of the same element.
    input = input.replace(new RegExp(`<\\/?${tag}\\b[^>]*>`, 'gi'), '');
  }

  const out: string[] = [];
  const openStack: string[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  TAG_RE.lastIndex = 0;
  while ((match = TAG_RE.exec(input)) !== null) {
    const [raw, closingSlash, rawName, selfClosingSlash] = match;

    // Text between the previous tag and this one.
    if (match.index > cursor) {
      out.push(escapeTextNode(input.slice(cursor, match.index)));
    }
    cursor = match.index + raw.length;

    const name = rawName.toLowerCase();
    if (!ALLOWED_TAGS.has(name)) continue; // unwrap: keep text, drop the tag

    if (VOID_TAGS.has(name)) {
      out.push('<br>');
      continue;
    }

    if (closingSlash) {
      // Only honour a closer that matches something actually open, and unwind
      // any tags left dangling inside it.
      const at = openStack.lastIndexOf(name);
      if (at === -1) continue;
      while (openStack.length > at) {
        out.push(`</${openStack.pop()}>`);
      }
      continue;
    }

    // A self-closing non-void tag (`<div/>`) carries no content — skip it
    // rather than opening a node that will never be closed.
    if (selfClosingSlash) continue;
    if (openStack.length >= MAX_DEPTH) continue;

    openStack.push(name);
    out.push(`<${name}>`);
  }

  if (cursor < input.length) {
    out.push(escapeTextNode(input.slice(cursor)));
  }

  // Close anything still open.
  while (openStack.length) {
    out.push(`</${openStack.pop()}>`);
  }

  return collapseEmptyMarkup(out.join(''));
}

/**
 * Tidy the residue that unwrapping leaves behind: blocks that ended up with no
 * text, runs of non-breaking spaces, and trailing line breaks. Without this a
 * paste from Mail can contribute several empty `<div>`s that show up as blank
 * lines in the middle of an invoice.
 */
function collapseEmptyMarkup(html: string): string {
  let result = html;
  let previous: string;

  do {
    previous = result;
    result = result
      // <div></div>, <p>  </p>, <li><br></li> …
      .replace(/<(p|div|li|ul|ol|b|strong|i|em|u)>\s*(?:<br>|&nbsp;|\s)*<\/\1>/gi, '')
      // <div><br></div> used purely as a spacer at the very end
      .replace(/(?:<br>\s*)+$/gi, '');
  } while (result !== previous);

  return result
    .replace(/(&nbsp;)+/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Plain-text projection of a description, for previews, search and any
 * non-HTML surface (e.g. the Xero line-item payload, email subject lines).
 */
export function richTextToPlain(html: string): string {
  if (!html) return '';
  return String(html)
    .replace(COMMENT_RE, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:div|p|li|ul|ol)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/** True when the value still carries markup after sanitising. */
export function hasRichMarkup(html: string): boolean {
  return /<(?:b|strong|i|em|u|ul|ol|li|br|p|div)\b/i.test(html || '');
}
