// A request carried a JWT whose "exp" time had already passed when the request was sent.
import { credentialsOf, jwtFacts, resHeader } from '../context.ts';
import type { Rule } from '../types.ts';

export const expiredToken: Rule = ({ har, rows }) => {
  const evidence: number[] = [];
  let worstMinutes = 0;
  for (const row of rows) {
    let hit = false;
    for (const cred of credentialsOf(row.entry)) {
      const exp = jwtFacts(cred, har)?.exp;
      if (exp !== undefined && exp * 1000 < row.start) {
        hit = true;
        worstMinutes = Math.max(worstMinutes, Math.round((row.start - exp * 1000) / 60000));
      }
    }
    // Servers often say so even when the token is opaque.
    const challenge = resHeader(row.entry, 'www-authenticate') ?? '';
    if (row.status === 401 && /invalid_token|expired/i.test(challenge)) hit = true;
    if (hit) evidence.push(row.index);
  }
  if (evidence.length === 0) return [];
  return [{
    rule: 'expired-token',
    title: 'Expired token sent',
    severity: 'error',
    summary: `${evidence.length} request(s) were sent with an expired token` + (worstMinutes ? ` (expired up to ${worstMinutes} min before the request).` : '.'),
    evidence,
    nextStep: 'Check the client refreshes the access token before "exp" (or on the first 401) and retries the request once.',
  }];
};
