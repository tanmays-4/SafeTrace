// Format-based detectors: things that are secrets no matter where they appear.
import { JWT_PATTERN, parseJwt } from './jwt.ts';
import { luhnValid, plausibleCardPrefix } from './luhn.ts';
import type { SecretType } from './types.ts';

export interface FormatHit {
  value: string;
  type: SecretType;
  reason: string;
}

/** Vendor API keys with documented prefixes. Publishable keys (Stripe pk_) are public by design, so skipped. */
const API_KEY_PATTERNS: { name: string; re: RegExp }[] = [
  { name: 'AWS access key id', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { name: 'GitHub token', re: /\bgh[pousr]_[A-Za-z0-9]{36,255}\b/g },
  { name: 'GitHub fine-grained token', re: /\bgithub_pat_[A-Za-z0-9_]{50,255}\b/g },
  { name: 'Stripe secret key', re: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,247}\b/g },
  { name: 'Slack token', re: /\bxox[abposr]-[A-Za-z0-9-]{10,250}\b/g },
  { name: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/g },
  { name: 'GitLab token', re: /\bglpat-[A-Za-z0-9_-]{20,}\b/g },
  { name: 'OpenAI/Anthropic style key', re: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{32,}\b/g },
  { name: 'SendGrid key', re: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g },
  { name: 'npm token', re: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { name: 'Hugging Face token', re: /\bhf_[A-Za-z0-9]{30,}\b/g },
];

const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]{20,}?-----END [A-Z ]*PRIVATE KEY-----/g;

// Emails, but not image names like "logo@2x.png". Matched around each "@" (a regex scanning
// every position for a 64-character local part was the slowest step on real files).
const EMAIL_LOCAL = /[A-Za-z0-9._%+-]{1,64}$/;
const EMAIL_DOMAIN = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}\b/;

function scanEmails(text: string, out: FormatHit[]): void {
  for (let at = text.indexOf('@'); at !== -1; at = text.indexOf('@', at + 1)) {
    const local = EMAIL_LOCAL.exec(text.slice(Math.max(0, at - 64), at));
    const domain = EMAIL_DOMAIN.exec(text.slice(at + 1, at + 256));
    if (!local || !domain) continue;
    const tld = domain[0].slice(domain[0].lastIndexOf('.') + 1).toLowerCase();
    if (!FILE_TLDS.has(tld)) out.push({ value: `${local[0]}@${domain[0]}`, type: 'EMAIL', reason: 'email address' });
  }
}
const FILE_TLDS = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'js', 'css', 'ico', 'avif', 'mjs', 'map', 'woff', 'woff2']);

// Phone numbers only when written like phone numbers: +E.164, or 3-3-4 groups with separators.
const PHONE = /(?<![\w.+-])(?:\+\d{1,3}[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]\d{3}[ .-]\d{4}(?![\w.-])|(?<![\w+])\+\d{10,14}(?!\w)/g;

// Card numbers as people write them: 4-4-4-4 groups, Amex 4-6-5, or 15-19 plain digits.
// Must stand alone (not inside a hex hash or a UUID).
const CARD = /(?<![\w-])(?:\d{4}[ -]\d{4}[ -]\d{4}[ -]\d{1,7}|\d{4}[ -]\d{6}[ -]\d{5}|\d{15,19})(?![\w-])/g;

function collect(re: RegExp, text: string, fn: (m: string) => FormatHit | null, out: FormatHit[]): void {
  re.lastIndex = 0;
  for (const m of text.matchAll(re)) {
    const hit = fn(m[0]);
    if (hit) out.push(hit);
  }
}

/** Every format-based secret in a piece of text. */
export function scanFormats(text: string): FormatHit[] {
  const out: FormatHit[] = [];
  if (text.length < 6) return out;
  if (text.includes('eyJ')) {
    collect(JWT_PATTERN, text, (m) => (parseJwt(m) ? { value: m, type: 'JWT', reason: 'JWT format' } : null), out);
  }
  for (const { name, re } of API_KEY_PATTERNS) {
    collect(re, text, (m) => ({ value: m, type: 'API_KEY', reason: name }), out);
  }
  if (text.includes('PRIVATE KEY')) collect(PRIVATE_KEY, text, (m) => ({ value: m, type: 'SECRET', reason: 'private key' }), out);
  if (text.includes('@')) scanEmails(text, out);
  collect(PHONE, text, (m) => {
    const digits = m.replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 15 ? { value: m, type: 'PHONE', reason: 'phone number' } : null;
  }, out);
  collect(CARD, text, (m) => {
    const digits = m.replace(/\D/g, '');
    if (digits.length < 13 || digits.length > 19) return null;
    return luhnValid(digits) && plausibleCardPrefix(digits) ? { value: m, type: 'CARD', reason: 'card number (Luhn)' } : null;
  }, out);
  return out;
}

/**
 * Finds `"apiKey": "..."` or `password='...'` written inside free text such as inline scripts.
 * Anchored on sensitive words so we do not try a regex at every position of a large script.
 */
const SENSITIVE_HINT = /pass|pwd|token|secret|key|auth|sess|sid|csrf|xsrf|sig|credential|bearer|otp|email|phone|card/gi;
const AFTER_KEY = /["']?\s*[:=]\s*["']([^"'\s]{6,500})["']/y;
const IDENT = /[A-Za-z0-9_.-]/;

export function scanTextKeyValues(text: string): { key: string; value: string }[] {
  const out: { key: string; value: string }[] = [];
  let lastEnd = -1;
  SENSITIVE_HINT.lastIndex = 0;
  for (const m of text.matchAll(SENSITIVE_HINT)) {
    let start = m.index;
    let end = m.index + m[0].length;
    if (end <= lastEnd) continue;
    while (start > 0 && end - start < 41 && IDENT.test(text[start - 1]!)) start--;
    while (end < text.length && end - start < 41 && IDENT.test(text[end]!)) end++;
    lastEnd = end;
    if (!/^[A-Za-z]/.test(text[start]!)) continue;
    AFTER_KEY.lastIndex = end;
    const v = AFTER_KEY.exec(text);
    if (v?.[1]) out.push({ key: text.slice(start, end), value: v[1] });
  }
  return out;
}
