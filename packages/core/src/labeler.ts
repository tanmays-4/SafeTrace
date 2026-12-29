// Gives each distinct secret a readable label. A counter per type, never a hash:
// a hash of a low-entropy secret (a phone number, a short password) could be reversed by guessing.
import type { SecretType } from './types.ts';

export class Labeler {
  private counters = new Map<SecretType, number>();

  next(type: SecretType): string {
    const n = (this.counters.get(type) ?? 0) + 1;
    this.counters.set(type, n);
    return `<${type}_${n}>`;
  }
}

export const LABEL_PATTERN = /<([A-Z_]+)_(\d+)>/g;

export function isLabel(value: string): boolean {
  return /^<[A-Z_]+_\d+>$/.test(value);
}
