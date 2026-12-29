// Detection pass: walks every part of a HAR file and records each secret it finds, with where and why.
// Nothing is changed here; sanitize.ts does the replacing afterwards.
import type { Har, HarEntry } from './har.ts';
import { decodeBase64Text, isBase64Candidate } from './encoding.ts';
import { looksRandom } from './entropy.ts';
import { isJwt } from './jwt.ts';
import { classifyKey, SAFE_HEADERS, type PairKind } from './names.ts';
import { scanFormats, scanTextKeyValues } from './patterns.ts';
import type { Detection, SecretType } from './types.ts';

/** Secrets shorter than this are ignored: replacing a 4-character string everywhere would wreck the file. */
export const MIN_SECRET_LENGTH = 6;
/** Base64 blobs we try to decode. Bigger ones are bodies, handled through content.encoding. */
const MAX_BASE64_PROBE = 100_000;
/** JSON bigger than this inside a string is scanned as text instead of parsed. */
const MAX_NESTED_JSON = 20_000_000;
const LABEL = /^<[A-Z_]+_\d+>$/;

const TEXTUAL_MIME = /(json|text|javascript|xml|html|x-www-form-urlencoded|graphql|csv)/i;

/** A base64 string whose decoded text contained secrets; it gets re-encoded after replacement. */
export interface Base64Container {
  encoded: string;
  decoded: string;
}

export interface DetectionResult {
  detections: Detection[];
  containers: Base64Container[];
}

class Collector {
  detections: Detection[] = [];
  containers: Base64Container[] = [];
  entry = -1;

  add(value: string, type: SecretType, reason: string, where: string): void {
    const v = value.trim();
    if (v.length < MIN_SECRET_LENGTH || LABEL.test(v)) return;
    this.detections.push({ value: v, type: refineType(v, type), reason, entry: this.entry, where });
  }
}

/** A value under a sensitive name may still be a JWT or a vendor key; use the more specific type. */
function refineType(value: string, type: SecretType): SecretType {
  if (type === 'EMAIL' || type === 'PHONE' || type === 'CARD') return type;
  if (isJwt(value)) return 'JWT';
  const formats = scanFormats(value);
  if (formats.length === 1 && formats[0]!.value === value && formats[0]!.type === 'API_KEY') return 'API_KEY';
  return type;
}

/** Is this value plausible as the secret its key name promises? Filters "Bearer", "true", dates in prose... */
function plausible(value: string, type: SecretType, kind: PairKind = 'json'): boolean {
  const v = value.trim();
  if (v.length < MIN_SECRET_LENGTH) return false;
  switch (type) {
    case 'PASSWORD':
      // In a form or JSON body a password can be anything; in free text "password" is often an enum or label.
      if (kind !== 'text') return true;
      return /\d/.test(v) && !/\s/.test(v);
    case 'EMAIL':
      return /@/.test(v);
    case 'PHONE': {
      const digits = v.replace(/\D/g, '');
      return digits.length >= 7 && digits.length <= 15 && !/[a-z]/i.test(v);
    }
    case 'CARD':
      return /^[\d -]{13,23}$/.test(v);
    default:
      if (/\s/.test(v)) return false;
      if (/^(true|false|null|undefined|none)$/i.test(v)) return false;
      // Machine-made credentials short enough to be words contain digits; "same-origin" or "include" do not.
      if (!/\d/.test(v) && v.length < 20) return false;
      if (/^\d+$/.test(v) && v.length < 10) return false; // a small number
      if (v.includes('://')) return false;
      return true;
  }
}

function where(prefix: string, name: string): string {
  return `${prefix} ${name}`.trim();
}

/** Free text (HTML, scripts, URL paths): format-based detectors and quoted key/value pairs only. */
function inspectText(text: string, place: string, c: Collector, depth = 0): void {
  for (const hit of scanFormats(text)) c.add(hit.value, hit.type, hit.reason, place);
  if (text.length < 6) return;
  for (const { key, value } of scanTextKeyValues(text)) {
    const cls = classifyKey(key, 'text');
    if (cls !== 'SAFE' && cls !== 'NEUTRAL' && plausible(value, cls, 'text')) c.add(value, cls, `"${key}" in text`, where(place, key));
  }
  // Base64 inside text (data attributes, inline config). Decoded text is inspected one level deeper.
  if (depth < 2) {
    const tokens = text.match(/[A-Za-z0-9+/_-]{16,}={0,2}/g) ?? [];
    for (const t of tokens) probeBase64(t, place, c, depth + 1);
  }
}

/**
 * If `token` is base64 text, inspect what is inside and remember it as a container.
 * Returns true when it decoded to text.
 */
function probeBase64(token: string, place: string, c: Collector, depth: number): boolean {
  if (token.length > MAX_BASE64_PROBE || !isBase64Candidate(token, 16)) return false;
  const decoded = decodeBase64Text(token);
  if (!decoded) return false;
  const before = c.detections.length;
  inspectStructured(decoded, `${place} (base64)`, c, depth);
  inspectText(decoded, `${place} (base64)`, c, depth);
  // A bare random token, base64-encoded, is judged on its decoded form.
  if (c.detections.length === before && looksRandom(decoded, 20)) c.add(decoded, 'SECRET', 'high-entropy value (base64)', place);
  if (c.detections.length > before) c.containers.push({ encoded: token, decoded });
  return true;
}

function decodePercent(s: string): string {
  if (!/%[0-9A-Fa-f]{2}/.test(s)) return s;
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Values that are themselves JSON, base64 or a URL-encoded form get unpacked. */
function inspectStructured(value: string, place: string, c: Collector, depth: number): void {
  if (depth > 3) return;
  const t = value.trim();
  if ((t.startsWith('{') || t.startsWith('[')) && t.length < MAX_NESTED_JSON) {
    try {
      walkJson(JSON.parse(t), '', place, c, depth + 1);
      return;
    } catch {
      /* not JSON after all */
    }
  }
  if (t.includes('=') && t.includes('&') && !/\s/.test(t)) {
    for (const [k, v] of new URLSearchParams(t)) inspectPair(k, v, 'form', place, c, depth + 1);
  }
}

function walkJson(node: unknown, key: string, place: string, c: Collector, depth: number): void {
  if (typeof node === 'string') {
    inspectPair(key, node, 'json', place, c, depth);
  } else if (typeof node === 'number' && key) {
    const cls = classifyKey(key, 'json');
    if (cls === 'PHONE' || cls === 'CARD') inspectPair(key, String(node), 'json', place, c, depth);
  } else if (Array.isArray(node)) {
    for (const item of node) walkJson(item, key, place, c, depth);
  } else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) walkJson(v, k, place, c, depth);
  }
}

/** The core rule: a value judged by its key name first, then by its format, then by its randomness. */
function inspectPair(key: string, rawValue: string, kind: PairKind, place: string, c: Collector, depth = 0): void {
  // Values may still carry %XX escapes (cookies, HAR queryString). Decode once; '+' is left alone
  // because URLSearchParams has already turned form '+' into spaces where that applies.
  const value = decodePercent(rawValue);
  const here = where(place, key);
  const cls = classifyKey(key, kind);
  if (cls !== 'SAFE' && cls !== 'NEUTRAL' && plausible(value, cls, kind)) {
    // A cookie whose name says "session" or "secret" is a session cookie; other names keep their own type.
    const type = kind === 'cookie' && (cls === 'SESSION' || cls === 'SECRET') ? 'SESSION' : cls;
    c.add(value, type, `name "${key}"`, here);
    return; // the whole value is hidden, so nothing inside it can leak
  }
  inspectStructured(value, here, c, depth);
  // Base64 that decodes to text is judged by what is inside it (a pagination cursor is not a secret).
  const isBase64Text = depth < 3 && probeBase64(value.trim(), here, c, depth + 1);
  for (const hit of scanFormats(value)) c.add(hit.value, hit.type, hit.reason, here);
  // Cookies are credentials by nature, so even "safe" names (cart_id, locale) get the randomness check.
  const entropyApplies = kind === 'cookie' || (cls !== 'SAFE' && kind !== 'text');
  if (!isBase64Text && entropyApplies && looksRandom(value, kind === 'cookie' ? 16 : 20)) {
    c.add(value, kind === 'cookie' ? 'COOKIE' : 'SECRET', 'high-entropy value', here);
  }
}

function inspectUrl(url: string, place: string, c: Collector): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    inspectText(url, place, c);
    return;
  }
  for (const [k, v] of parsed.searchParams) inspectPair(k, v, 'query', `${place} query`, c);
  // Implicit-flow OAuth puts tokens in the fragment: #access_token=...
  const hash = parsed.hash.slice(1);
  if (hash.includes('=')) for (const [k, v] of new URLSearchParams(hash)) inspectPair(k, v, 'query', `${place} fragment`, c);
  if (parsed.username || parsed.password) c.add(parsed.password || parsed.username, 'PASSWORD', 'credentials in URL', place);
  const path = decodePercent(parsed.pathname);
  inspectText(path, `${place} path`, c);
  // Tokens in paths (/reset/<token>). Longer minimum than in key/value pairs: build ids live in paths too.
  for (const segment of path.split('/')) {
    if (looksRandom(segment, 24)) c.add(segment, 'SECRET', 'high-entropy path segment', `${place} path`);
  }
}

function inspectCookiePair(pair: string, place: string, c: Collector): void {
  const eq = pair.indexOf('=');
  if (eq <= 0) return;
  inspectPair(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim(), 'cookie', place, c);
}

function inspectHeader(name: string, value: string, side: string, c: Collector): void {
  const lower = name.toLowerCase();
  const place = `${side} header ${name}`;
  if (lower === 'cookie') {
    for (const pair of value.split(';')) inspectCookiePair(pair, `${side} cookie`, c);
  } else if (lower === 'set-cookie') {
    for (const line of value.split('\n')) inspectCookiePair(line.split(';')[0] ?? '', `${side} set-cookie`, c);
  } else if (lower === 'authorization' || lower === 'proxy-authorization') {
    const m = /^(\w+)\s+(.+)$/s.exec(value.trim());
    const credential = m ? m[2]! : value;
    c.add(credential, 'AUTH', `${name} header`, place);
  } else if (lower === 'location' || lower === 'referer' || lower === 'origin' || lower === 'content-location') {
    inspectUrl(value, place, c);
  } else if (SAFE_HEADERS.has(lower)) {
    for (const hit of scanFormats(value)) c.add(hit.value, hit.type, hit.reason, place);
  } else {
    inspectPair(name, value, 'header', side + ' header', c);
  }
}

function inspectBody(text: string, mimeType: string, place: string, c: Collector): void {
  const mime = mimeType.toLowerCase();
  const trimmed = text.trimStart();
  if (mime.includes('json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      walkJson(JSON.parse(text), '', place, c, 0);
      return;
    } catch {
      /* fall through to text */
    }
  }
  if (mime.includes('x-www-form-urlencoded')) {
    for (const [k, v] of new URLSearchParams(text)) inspectPair(k, v, 'form', place, c);
    return;
  }
  if (mime.includes('multipart/form-data')) {
    const part = /name="([^"]+)"(?:[^\r\n]*)\r?\n(?:[^\r\n]+\r?\n)*\r?\n([\s\S]*?)\r?\n--/g;
    for (const m of text.matchAll(part)) inspectPair(m[1]!, m[2]!, 'form', place, c);
    return;
  }
  inspectText(text, place, c);
}

function inspectEntry(e: HarEntry, c: Collector): void {
  const req = e.request;
  const res = e.response;
  inspectUrl(req.url, 'request url', c);
  for (const h of req.headers) inspectHeader(h.name, String(h.value), 'request', c);
  for (const ck of req.cookies ?? []) inspectPair(ck.name, String(ck.value), 'cookie', 'request cookie', c);
  // queryString is usually a copy of the URL's query; inspected anyway in case they differ.
  for (const q of req.queryString ?? []) inspectPair(q.name, String(q.value), 'query', 'request query', c);
  if (req.postData) {
    if (req.postData.text) inspectBody(req.postData.text, req.postData.mimeType ?? '', 'request body', c);
    for (const p of req.postData.params ?? []) inspectPair(p.name, String(p.value ?? ''), 'form', 'request form', c);
  }
  for (const h of res.headers) inspectHeader(h.name, String(h.value), 'response', c);
  for (const ck of res.cookies ?? []) inspectPair(ck.name, String(ck.value), 'cookie', 'response cookie', c);
  if (res.redirectURL) inspectUrl(res.redirectURL, 'response redirectURL', c);
  const content = res.content;
  if (content.text) {
    const mime = content.mimeType ?? '';
    if (content.encoding === 'base64') {
      if (TEXTUAL_MIME.test(mime)) {
        const decoded = decodeBase64Text(content.text);
        if (decoded) inspectBody(decoded, mime, 'response body (base64)', c);
      }
    } else {
      inspectBody(content.text, mime, 'response body', c);
    }
  }
}

/** Strings outside request/response (page titles, initiator stacks, comments): format detectors only. */
function inspectLooseStrings(node: unknown, place: string, c: Collector, depth = 0): void {
  if (depth > 12) return;
  if (typeof node === 'string') {
    if (node.length >= 6) inspectText(node, place, c, 2);
  } else if (Array.isArray(node)) {
    for (const item of node) inspectLooseStrings(item, place, c, depth + 1);
  } else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) inspectLooseStrings(v, `${place}.${k}`, c, depth + 1);
  }
}

export function detectSecrets(har: Har): DetectionResult {
  const c = new Collector();
  har.log.entries.forEach((entry, index) => {
    c.entry = index;
    inspectEntry(entry, c);
    const rest = Object.fromEntries(
      Object.entries(entry).filter(([k]) => k !== 'request' && k !== 'response' && k !== 'timings'),
    );
    inspectLooseStrings(rest, 'entry', c);
  });
  c.entry = -1;
  inspectLooseStrings(har.log.pages ?? [], 'pages', c);
  return { detections: c.detections, containers: c.containers };
}
