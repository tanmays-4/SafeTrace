// Seeded random generator and fake-secret makers, used by the sample file, tests and the benchmark.
// Fake secrets are always made at run time and never stored in the repository: real-looking keys in
// committed files would trip GitHub's push protection.
import { toBase64 } from './encoding.ts';
import { luhnValid } from './luhn.ts';

/** mulberry32: tiny, fast, good enough for test data, and reproducible from a seed. */
export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng: Rng = {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)]!,
    chars: (alphabet, n) => {
      let s = '';
      for (let i = 0; i < n; i++) s += alphabet[Math.floor(next() * alphabet.length)];
      return s;
    },
    chance: (p) => next() < p,
  };
  return rng;
}

export interface Rng {
  next(): number;
  int(min: number, max: number): number;
  pick<T>(items: readonly T[]): T;
  chars(alphabet: string, n: number): string;
  chance(p: number): boolean;
}

const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DIGITS = '0123456789';
export const ALNUM = LOWER + UPPER + DIGITS;
const HEX = '0123456789abcdef';
const B64URL = ALNUM + '-_';

/** Random alphanumeric string that is guaranteed to mix upper, lower and digits. */
export function randomToken(rng: Rng, n: number): string {
  for (;;) {
    const s = rng.chars(ALNUM, n);
    if (/[a-z]/.test(s) && /[A-Z]/.test(s) && /\d/.test(s)) return s;
  }
}

export function fakeJwt(rng: Rng, opts: { exp: number; iat?: number; alg?: string }): string {
  const header = toBase64(JSON.stringify({ alg: opts.alg ?? 'HS256', typ: 'JWT' }), { urlSafe: true, padded: false });
  const payload = toBase64(
    JSON.stringify({ sub: `user_${rng.int(1000, 99999)}`, iat: opts.iat ?? opts.exp - 3600, exp: opts.exp, scope: 'read write' }),
    { urlSafe: true, padded: false },
  );
  return `${header}.${payload}.${rng.chars(B64URL, 43)}`;
}

export type ApiKeyKind = 'aws' | 'github' | 'stripe' | 'slack' | 'google' | 'openai' | 'gitlab' | 'sendgrid';

export function fakeApiKey(rng: Rng, kind: ApiKeyKind = rng.pick(['aws', 'github', 'stripe', 'slack', 'google', 'openai', 'gitlab', 'sendgrid'] as const)): string {
  switch (kind) {
    case 'aws': return 'AKIA' + rng.chars(UPPER + DIGITS, 16);
    case 'github': return 'ghp' + '_' + rng.chars(ALNUM, 36);
    case 'stripe': return 'sk' + '_live_' + rng.chars(ALNUM, 24);
    case 'slack': return 'xox' + 'b-' + rng.chars(DIGITS, 12) + '-' + rng.chars(DIGITS, 12) + '-' + rng.chars(ALNUM, 24);
    case 'google': return 'AI' + 'za' + rng.chars(ALNUM + '-_', 35);
    case 'openai': return 'sk' + '-proj-' + rng.chars(ALNUM, 40);
    case 'gitlab': return 'gl' + 'pat-' + rng.chars(ALNUM, 20);
    case 'sendgrid': return 'SG' + '.' + rng.chars(ALNUM, 22) + '.' + rng.chars(ALNUM, 43);
  }
}

export function fakeSession(rng: Rng): string {
  return randomToken(rng, rng.int(24, 40));
}

export function fakeCsrf(rng: Rng): string {
  return rng.chars(HEX, 40);
}

export function fakeGenericSecret(rng: Rng): string {
  return randomToken(rng, rng.int(24, 48));
}

export function fakeOAuthCode(rng: Rng): string {
  return randomToken(rng, rng.int(20, 40));
}

export function fakePassword(rng: Rng): string {
  const words = ['Maple', 'River', 'Tiger', 'Copper', 'Velvet', 'Orbit', 'Lantern', 'Harbor'];
  return rng.pick(words) + rng.pick(words).toLowerCase() + rng.chars(DIGITS, 2) + rng.pick(['!', '#', '$', '%', '&']);
}

const FIRST = ['alice', 'bob', 'carol', 'dev', 'emma', 'farid', 'grace', 'hiro', 'ines', 'jamal', 'kavya', 'liam'];
const LAST = ['smith', 'garcia', 'chen', 'patel', 'okafor', 'novak', 'silva', 'kim', 'rossi', 'mehta'];
const DOMAINS = ['mailbox.test', 'example.org', 'corp-mail.example', 'inbox.example.net'];

export function fakeEmail(rng: Rng): string {
  return `${rng.pick(FIRST)}.${rng.pick(LAST)}${rng.int(1, 99)}@${rng.pick(DOMAINS)}`;
}

export function fakePhone(rng: Rng): string {
  const a = rng.int(201, 989), b = rng.int(200, 999), c = rng.chars(DIGITS, 4);
  return rng.pick([`+1 ${a} ${b} ${c}`, `(${a}) ${b}-${c}`, `${a}-${b}-${c}`, `+44${rng.chars(DIGITS, 10)}`]);
}

/** A Luhn-valid card number with a real network prefix, sometimes grouped with spaces. */
export function fakeCard(rng: Rng): string {
  const prefix = rng.pick(['4', '51', '55', '2221', '37', '6011']);
  const length = prefix === '37' ? 15 : 16;
  let body = prefix + rng.chars(DIGITS, length - prefix.length - 1);
  for (let check = 0; check <= 9; check++) {
    if (luhnValid(body + check)) {
      body += check;
      break;
    }
  }
  return rng.chance(0.5) ? body.replace(/(\d{4})(?=\d)/g, '$1 ') : body;
}

// Harmless look-alikes: random-looking values that are NOT secrets.
export function fakeUuid(rng: Rng): string {
  const h = (n: number) => rng.chars(HEX, n);
  return `${h(8)}-${h(4)}-4${h(3)}-${rng.pick(['8', '9', 'a', 'b'])}${h(3)}-${h(12)}`;
}

export function fakeAssetHash(rng: Rng, n = rng.pick([8, 10, 20, 32, 40])): string {
  return rng.chars(HEX, n);
}

export function fakeBuildId(rng: Rng): string {
  return rng.chars(B64URL, 21);
}
