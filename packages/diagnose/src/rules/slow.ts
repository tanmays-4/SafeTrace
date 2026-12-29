// Slow requests, split by where the time went: waiting for the server (TTFB) or moving bytes/setting up the connection.
import { shortUrl } from '../context.ts';
import type { Finding, Rule } from '../types.ts';

export const SLOW_MS = 1000;
const ms = (v: unknown) => (typeof v === 'number' && v > 0 ? v : 0);

export const slow: Rule = ({ rows }) => {
  const server: number[] = [];
  const network: number[] = [];
  let worstServer = '';
  let worstServerMs = 0;
  for (const row of rows) {
    const t = row.entry.timings ?? {};
    const wait = ms(t.wait);
    const net = ms(t.dns) + ms(t.connect) + ms(t.ssl) + ms(t.send) + ms(t.receive) + ms(t.blocked);
    const total = wait + net;
    if (total < SLOW_MS) continue;
    if (wait / total >= 0.6) {
      server.push(row.index);
      if (wait > worstServerMs) {
        worstServerMs = wait;
        worstServer = shortUrl(row);
      }
    } else if (net / total >= 0.6) {
      network.push(row.index);
    }
  }
  const out: Finding[] = [];
  if (server.length) {
    out.push({
      rule: 'slow-server',
      title: 'Slow server response',
      severity: 'warning',
      summary: `${server.length} request(s) spent most of their time waiting for the first byte; worst ${Math.round(worstServerMs)} ms on ${worstServer}.`,
      evidence: server,
      nextStep: 'The delay is on the server (time to first byte). Check server logs and slow queries for these endpoints.',
    });
  }
  if (network.length) {
    out.push({
      rule: 'slow-network',
      title: 'Slow network',
      severity: 'warning',
      summary: `${network.length} request(s) were slow because of DNS, connection setup or download time, not the server.`,
      evidence: network,
      nextStep: 'Check the client connection, response size and CDN; enable compression and connection reuse.',
    });
  }
  return out;
};
