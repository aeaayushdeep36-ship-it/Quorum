// C0/C1 controls, line/paragraph separators, bidi controls, zero-width and invisible format
// characters, and the Unicode tag block (used for invisible prompt-injection payloads).
const UNSAFE_CHARS =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: this regex exists to strip control characters
  /[\u0000-\u001F\u007F-\u009F\u180E\u200B-\u200F\u2028\u2029\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu;
const WHITESPACE_CONTROLS = /[\t\r\n]+/g;

/** Strips control, bidi and zero-width characters; tabs and newlines become one space. */
export function sanitizeText(input: string): string {
  return input.replace(WHITESPACE_CONTROLS, ' ').replace(UNSAFE_CHARS, '').trim();
}

/** Escapes `&`, `<` and `>` so untrusted text cannot close or open prompt delimiter tags. */
export function escapeForPrompt(input: string): string {
  return input.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Small stable 32-bit FNV-1a hash, hex encoded. Not cryptographic. */
export function fnv1a(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}
