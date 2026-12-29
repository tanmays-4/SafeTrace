// Decides whether a string "looks random", i.e. could be a machine-made secret.

export function shannonEntropy(s: string): number {
  const counts = new Map<string, number>();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let bits = 0;
  for (const n of counts.values()) {
    const p = n / s.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}

const TOKEN_CHARS = /^[A-Za-z0-9+/=_\-.~%:]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX = /^[0-9a-f]+$/i;

/**
 * True for values like "q8Zt3LxP0vN7aR2mK9sB": long, token-shaped, mixed character classes, high entropy.
 * UUIDs and plain hex (asset hashes, ETags, trace ids) are left alone here; they are only treated as
 * secrets when their key name says so.
 */
export function looksRandom(value: string, minLength = 20): boolean {
  const v = value.trim();
  if (v.length < minLength || v.length > 1024) return false;
  if (!TOKEN_CHARS.test(v)) return false;
  if (UUID.test(v) || HEX.test(v)) return false;
  if (v.includes('://')) return false;
  const hasUpper = /[A-Z]/.test(v);
  const hasLower = /[a-z]/.test(v);
  const hasDigit = /[0-9]/.test(v);
  if (!(hasUpper && hasLower && hasDigit)) return false;
  // Dotted version strings or file names ("app.Main2.chunk.js") are not secrets.
  if (/\.(js|css|png|jpe?g|svg|gif|webp|woff2?|json|html?)$/i.test(v)) return false;
  return shannonEntropy(v) >= 3.5;
}
