// Key-name rules: what a header, cookie, query parameter or JSON field name tells us about its value.
import type { SecretType } from './types.ts';

/** Where a key/value pair was found. Affects a few rules (e.g. "code" is only an OAuth code in a URL). */
export type PairKind = 'header' | 'cookie' | 'query' | 'form' | 'json' | 'text';

export type KeyClass = SecretType | 'SAFE' | 'NEUTRAL';

const SENSITIVE_WORDS: Record<string, SecretType> = {
  password: 'PASSWORD', passwd: 'PASSWORD', pwd: 'PASSWORD', passphrase: 'PASSWORD', pass: 'PASSWORD',
  session: 'SESSION', sess: 'SESSION', sid: 'SESSION', sessid: 'SESSION', sessionid: 'SESSION',
  phpsessid: 'SESSION', jsessionid: 'SESSION', remember: 'SESSION',
  token: 'TOKEN', csrf: 'TOKEN', xsrf: 'TOKEN', auth: 'TOKEN', jwt: 'TOKEN', credential: 'TOKEN',
  credentials: 'TOKEN', signature: 'TOKEN', sig: 'TOKEN', otp: 'TOKEN', bearer: 'TOKEN', csrftoken: 'TOKEN',
  authorization: 'AUTH',
  secret: 'SECRET', apikey: 'API_KEY', accesskey: 'API_KEY', secretkey: 'API_KEY', privatekey: 'API_KEY',
  email: 'EMAIL', phone: 'PHONE', mobile: 'PHONE', tel: 'PHONE', telephone: 'PHONE', msisdn: 'PHONE',
  cardnumber: 'CARD', ccnumber: 'CARD', ccnum: 'CARD', pan: 'CARD',
};

/** Two-word names like api_key or access-key. */
const KEY_PAIRS = new Set(['api', 'access', 'secret', 'private', 'client', 'auth', 'subscription']);

/** Whole names that carry OAuth / SSO material when they appear in a URL or form. */
const OAUTH_NAMES = new Set(['code', 'access_token', 'refresh_token', 'id_token', 'oauth_token', 'oauth_verifier', 'samlresponse', 'assertion', 'client_secret']);

/** Words saying the value is metadata about a secret, not the secret ("token_type", "expires_in"). */
const META_WORDS = new Set([
  'type', 'expires', 'expiry', 'exp', 'in', 'ttl', 'length', 'len', 'url', 'uri', 'endpoint', 'name', 'enabled',
  'required', 'status', 'timeout', 'max', 'min', 'count', 'at', 'policy', 'strength', 'hint', 'label', 'field',
  'header', 'storage', 'mode', 'method', 'provider', 'scheme', 'kind', 'format', 'path', 'domain',
]);

/** Words for values that are ids or hashes by design; these are never flagged on entropy alone. */
const SAFE_WORDS = new Set([
  'id', 'ids', 'uuid', 'guid', 'hash', 'etag', 'build', 'version', 'ver', 'v', 'integrity', 'checksum', 'digest',
  'sha', 'sha1', 'sha256', 'sha384', 'md5', 'trace', 'traceparent', 'tracestate', 'span', 'request', 'correlation',
  'cache', 'commit', 'rev', 'revision', 'nonce', 'asset', 'chunk', 'bundle', 'fingerprint', 'locale', 'lang',
  'ray', 'cf', 'amz', 'etag', 'vary', 'date', 'modified', 'cachekey',
]);

/** Splits "accessToken", "x-api-key", "PHPSESSID" into lower-case words. */
export function keyWords(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export function classifyKey(key: string, kind: PairKind): KeyClass {
  const lower = key.toLowerCase();
  const words = keyWords(key);
  if ((kind === 'query' || kind === 'form') && OAUTH_NAMES.has(lower)) return 'OAUTH';
  if (words.some((w) => META_WORDS.has(w))) return 'NEUTRAL';
  if (words.includes('key') && words.some((w) => KEY_PAIRS.has(w))) return 'API_KEY';
  if (words.length === 1 && words[0] === 'key' && (kind === 'header' || kind === 'query')) return 'API_KEY';
  for (const w of words) {
    const t = SENSITIVE_WORDS[w];
    if (t) return t;
  }
  // Squashed names such as "authtoken" or "sessiontoken".
  if (/(token|secret|passw|sessid|apikey)/.test(lower.replace(/[^a-z]/g, ''))) {
    return lower.includes('passw') ? 'PASSWORD' : lower.includes('sess') ? 'SESSION' : lower.includes('apikey') ? 'API_KEY' : 'TOKEN';
  }
  if (words.some((w) => SAFE_WORDS.has(w))) return 'SAFE';
  return 'NEUTRAL';
}

/** Header names that never hold secrets even though their values can look random. */
export const SAFE_HEADERS = new Set([
  'content-security-policy', 'content-security-policy-report-only', 'report-to', 'nel', 'server-timing',
  'accept', 'accept-encoding', 'accept-language', 'user-agent', 'content-type', 'content-length', 'host',
  'sec-ch-ua', 'sec-ch-ua-platform', 'sec-ch-ua-mobile', 'link', 'alt-svc', 'strict-transport-security',
]);
