// Public API of @safetrace/diagnose: run every rule over a HAR file.
import type { Har } from '@safetrace/core';
import { buildContext } from './context.ts';
import { cookieDropped } from './rules/cookieDropped.ts';
import { cors } from './rules/cors.ts';
import { duplicates } from './rules/duplicates.ts';
import { expiredToken } from './rules/expiredToken.ts';
import { failures } from './rules/failures.ts';
import { largeResponse } from './rules/largeResponse.ts';
import { missingCache } from './rules/missingCache.ts';
import { mixedContent } from './rules/mixedContent.ts';
import { networkError } from './rules/networkError.ts';
import { rateLimited } from './rules/rateLimited.ts';
import { redirectLoop } from './rules/redirectLoop.ts';
import { serverError } from './rules/serverError.ts';
import { slow } from './rules/slow.ts';
import type { Finding, Rule } from './types.ts';

export type { Finding, Severity } from './types.ts';
export { renderReport, type ReportInput } from './report.ts';

export const RULES: Rule[] = [
  expiredToken, cors, redirectLoop, rateLimited, cookieDropped, mixedContent, slow, failures, largeResponse, missingCache, serverError,
  duplicates, networkError,
];

const ORDER = { error: 0, warning: 1, info: 2 } as const;

export function diagnose(har: Har): Finding[] {
  const ctx = buildContext(har);
  return RULES.flatMap((rule) => rule(ctx)).sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
}

/** Identity of a finding for before/after comparison: which rule fired on which requests. */
export function findingKey(f: Finding): string {
  return `${f.rule}:${[...f.evidence].sort((a, b) => a - b).join(',')}`;
}

/** True if both lists contain exactly the same rules with exactly the same evidence. */
export function sameDiagnosis(a: Finding[], b: Finding[]): boolean {
  const ka = a.map(findingKey).sort();
  const kb = b.map(findingKey).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i]);
}
