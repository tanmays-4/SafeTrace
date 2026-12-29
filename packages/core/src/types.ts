// The kinds of secret SafeTrace knows. Each becomes the prefix of a label, e.g. <SESSION_1>.
export const SECRET_TYPES = [
  'AUTH', // Authorization header credentials
  'SESSION', // session cookies and ids
  'COOKIE', // other cookie values that look random
  'JWT', // JSON Web Tokens
  'API_KEY', // vendor API keys with a known prefix, or values under api-key names
  'OAUTH', // OAuth codes and tokens in URLs
  'TOKEN', // CSRF tokens, signatures, generic *token* fields
  'PASSWORD',
  'SECRET', // high-entropy values with no better name, private keys
  'EMAIL',
  'PHONE',
  'CARD', // payment card numbers that pass the Luhn check
] as const;

export type SecretType = (typeof SECRET_TYPES)[number];

/** One place a secret was found. */
export interface Detection {
  value: string;
  type: SecretType;
  reason: string;
  entry: number; // index in log.entries, -1 for fields outside entries
  where: string; // human description, e.g. "request header Authorization"
}
