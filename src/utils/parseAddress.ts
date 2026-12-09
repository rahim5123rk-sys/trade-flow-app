// Split a comma-joined address back into fields.
//
// Addresses are stored joined — "12 Baker Street, Flat 2, London, NW1 6XE" —
// in the gas forms' locked payloads and in customer_snapshot.address, so
// anything that needs them as fields has to split them again. The PDF
// generators have always done this; the invoice screen now does too, when
// raising an invoice from a certificate.
//
// It lives here rather than in services/pdf/shared.ts, which this was lifted
// out of verbatim, because that module imports expo-asset: a native dependency
// no caller of a string-splitting function should have to take on, and one
// that cannot load under the test runner. shared.ts re-exports this, so there
// is still exactly one definition and the invoice's property address is split
// the same way the certificate's was printed.

export function parseAddress(address: string): {
  line1: string;
  line2: string;
  city: string;
  postcode: string;
} {
  const parts = (address || '').split(',').map((s) => s.trim()).filter(Boolean);
  const line1 = parts[0] || address || '';
  let line2 = '';
  let city = '';
  let postcode = '';

  if (parts.length >= 4) {
    line2 = parts.slice(1, -2).join(', ');
    city = parts[parts.length - 2] || '';
    postcode = parts[parts.length - 1] || '';
  } else if (parts.length === 3) {
    city = parts[1] || '';
    postcode = parts[2] || '';
  } else if (parts.length === 2) {
    postcode = parts[1] || '';
  }

  return { line1, line2, city, postcode };
}
