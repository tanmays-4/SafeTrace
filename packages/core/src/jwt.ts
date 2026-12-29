// Reads the public parts of a JSON Web Token (header and payload) without verifying it.
import type { JwtFacts } from './har.ts';
import { decodeBase64Text } from './encoding.ts';

export const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g;

/** Returns alg/exp/iat if `token` is a well-formed JWT, otherwise null. */
export function parseJwt(token: string): JwtFacts | null {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1]) return null;
  const headerText = decodeBase64Text(parts[0]);
  const payloadText = decodeBase64Text(parts[1]);
  if (!headerText || !payloadText) return null;
  try {
    const header = JSON.parse(headerText) as Record<string, unknown>;
    const payload = JSON.parse(payloadText) as Record<string, unknown>;
    if (typeof header !== 'object' || header === null || typeof payload !== 'object' || payload === null) return null;
    const facts: JwtFacts = {};
    if (typeof header.alg === 'string') facts.alg = header.alg;
    if (typeof payload.exp === 'number') facts.exp = payload.exp;
    if (typeof payload.iat === 'number') facts.iat = payload.iat;
    return facts;
  } catch {
    return null;
  }
}

export function isJwt(value: string): boolean {
  return /^eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/.test(value) && parseJwt(value) !== null;
}
