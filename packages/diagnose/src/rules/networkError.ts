// Requests that never got a response for a reason other than CORS: DNS failure, refused connection,
// blocked by an extension or ad blocker, cancelled.
import { reqHeader } from '../context.ts';
import type { Rule } from '../types.ts';

const NETWORK_ERRORS = /ERR_(NAME_NOT_RESOLVED|CONNECTION_REFUSED|CONNECTION_RESET|CONNECTION_TIMED_OUT|TIMED_OUT|BLOCKED_BY_CLIENT|INTERNET_DISCONNECTED|ADDRESS_UNREACHABLE|CERT_[A-Z_]+|SSL_[A-Z_]+)/;

export const networkError: Rule = ({ rows }) => {
  const hits = rows.filter((r) => r.status === 0 && NETWORK_ERRORS.test(String(r.entry.response._error ?? '')) && !reqHeader(r.entry, 'origin'));
  if (hits.length === 0) return [];
  const kinds = [...new Set(hits.map((r) => NETWORK_ERRORS.exec(String(r.entry.response._error))![0]))];
  return [{
    rule: 'network-error',
    title: 'Request failed before reaching the server',
    severity: 'error',
    summary: `${hits.length} request(s) got no response: ${kinds.join(', ')}.`,
    evidence: hits.map((r) => r.index),
    nextStep: 'ERR_BLOCKED_BY_CLIENT means an extension or ad blocker; NAME_NOT_RESOLVED / CONNECTION_* point to DNS, firewall or the server being down; CERT_* / SSL_* to the TLS certificate.',
  }];
};
