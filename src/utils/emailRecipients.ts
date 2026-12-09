// Who an email goes to.
//
// Pure, and separate from services/email.ts — which imports the Supabase
// client and the storage service — so the rules can be asserted. That module
// re-exports sanitizeRecipients, so its thirty-odd importers are unchanged and
// there is still one definition.

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Trimmed, lowercased, valid, deduplicated, in the order first seen. */
export function sanitizeRecipients(emails: string[]): string[] {
  const unique = new Set<string>();

  emails.forEach((email) => {
    const clean = (email || '').trim().toLowerCase();
    if (clean && EMAIL_REGEX.test(clean)) {
      unique.add(clean);
    }
  });

  return Array.from(unique);
}

export interface RecipientSplit {
  /** The document's own addresses: landlord, tenant, customer. */
  defaults: string[];
  /** Extra addresses saved against this document, minus any already default. */
  extras: string[];
}

/**
 * Split a document's recipients into its own addresses and the saved extras.
 *
 * The send-email modal shows these as two groups, and keeping them apart is
 * the whole point. They used to be concatenated into the defaults and the
 * extras list then reset to empty, so every time the modal opened it asked for
 * extra recipients afresh — while the addresses already saved on the document
 * sat visible on the screen behind it. Typing them again was the only way to
 * send to them, and that is the bug this function exists to prevent.
 *
 * An address that is already one of the document's own is not repeated as an
 * extra: listed twice it reads as a mistake, and removing one of the two
 * leaves the other behind.
 */
export function splitRecipients(
  ownAddresses: string[],
  savedExtras: string[],
): RecipientSplit {
  const defaults = sanitizeRecipients(ownAddresses);
  const extras = sanitizeRecipients(savedExtras)
    .filter(email => !defaults.includes(email));
  return {defaults, extras};
}
