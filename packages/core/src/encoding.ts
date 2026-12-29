// Text <-> base64 and URL-encoding helpers that work the same in Node, browsers and workers.

const encoder = new TextEncoder();
const strictDecoder = new TextDecoder('utf-8', { fatal: true });

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  // Chunked so very large bodies do not overflow the argument limit of fromCharCode.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function toBase64(text: string, style: Base64Style = { urlSafe: false, padded: true }): string {
  let out = bytesToBase64(encoder.encode(text));
  if (style.urlSafe) out = out.replace(/\+/g, '-').replace(/\//g, '_');
  if (!style.padded) out = out.replace(/=+$/, '');
  return out;
}

export function base64ToBytes(b64: string): Uint8Array | null {
  let s = b64.trim().replace(/-/g, '+').replace(/_/g, '/');
  if (s.length % 4 === 1) return null;
  while (s.length % 4 !== 0) s += '=';
  try {
    const binary = atob(s);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export interface Base64Style {
  urlSafe: boolean;
  padded: boolean;
}

export function base64StyleOf(s: string): Base64Style {
  return { urlSafe: /[-_]/.test(s), padded: s.endsWith('=') };
}

const B64_STD = /^[A-Za-z0-9+/]+={0,2}$/;
const B64_URL = /^[A-Za-z0-9_-]+={0,2}$/;

/** Cheap shape test before we try to decode. */
export function isBase64Candidate(s: string, minLength = 12): boolean {
  return s.length >= minLength && s.length % 4 !== 1 && (B64_STD.test(s) || B64_URL.test(s));
}

/** Share of characters that are printable text (plus tab and newlines). */
export function printableRatio(s: string): number {
  if (s.length === 0) return 0;
  let ok = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 9 || c === 10 || c === 13 || (c >= 32 && c !== 127 && c !== 0xfffd)) ok++;
  }
  return ok / s.length;
}

/** Fast reject: base64 of text starts with printable ASCII bytes; identifiers like "addEventListener" do not. */
function startsLikeText(s: string): boolean {
  try {
    const head = atob(s.slice(0, 8).replace(/-/g, '+').replace(/_/g, '/'));
    for (let i = 0; i < head.length; i++) {
      const c = head.charCodeAt(i);
      if (!(c === 9 || c === 10 || c === 13 || (c >= 32 && c < 127))) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Decode base64 only if the result is clearly text; random bytes return null. */
export function decodeBase64Text(s: string): string | null {
  if (s.length >= 8 && !startsLikeText(s)) return null;
  const bytes = base64ToBytes(s);
  if (!bytes || bytes.length < 4) return null;
  let text: string;
  try {
    text = strictDecoder.decode(bytes);
  } catch {
    return null;
  }
  return printableRatio(text) >= 0.95 ? text : null;
}

export function safeDecodeURIComponent(s: string): string {
  if (!s.includes('%') && !s.includes('+')) return s;
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
}

/**
 * Every way a value is commonly written inside a URL, form body or JSON text.
 * The same transforms are applied to a replacement, so an encoded secret gets an equally encoded label.
 */
export const TEXT_TRANSFORMS: ((s: string) => string)[] = [
  (s) => s,
  (s) => encodeURIComponent(s),
  (s) => encodeURIComponent(s).replace(/%[0-9A-F]{2}/g, (m) => m.toLowerCase()),
  (s) => encodeURIComponent(s).replace(/%20/g, '+'),
  (s) => encodeURI(s),
  // PHP and some JSON encoders escape forward slashes.
  (s) => s.replace(/\//g, '\\/'),
];

/** Used both to replace a secret and to prove afterwards that it is gone. */
export function textVariants(value: string): string[] {
  return [...new Set(TEXT_TRANSFORMS.map((f) => f(value)))];
}

/**
 * Pieces of base64 text that must appear if `value` was base64-encoded anywhere,
 * even in the middle of a larger blob (3 possible byte alignments, both alphabets).
 */
export function base64Fragments(value: string): string[] {
  const bytes = encoder.encode(value);
  const out = new Set<string>();
  for (let offset = 0; offset < 3; offset++) {
    const padded = new Uint8Array(offset + bytes.length);
    padded.set(bytes, offset);
    const b64 = bytesToBase64(padded).replace(/=+$/, '');
    // Characters fully determined by the value's own bits.
    const first = Math.ceil((offset * 8) / 6);
    const last = Math.floor(((offset + bytes.length) * 8) / 6);
    const core = b64.slice(first, last);
    if (core.length >= 8) {
      out.add(core);
      out.add(core.replace(/\+/g, '-').replace(/\//g, '_'));
    }
  }
  return [...out];
}
