// Small helpers to build HAR entries in code (sample file, tests, benchmark generator).
import type { Har, HarEntry, HarNameValue } from './har.ts';

export interface EntrySpec {
  url: string;
  method?: string;
  status?: number;
  start: number; // ms since the recording began
  reqHeaders?: Record<string, string> | [string, string][];
  resHeaders?: Record<string, string> | [string, string][];
  reqBody?: { mimeType: string; text: string };
  resBody?: { mimeType: string; text: string; encoding?: string; size?: number };
  timings?: { dns?: number; connect?: number; ssl?: number; send?: number; wait?: number; receive?: number };
  error?: string;
}

function pairs(h: EntrySpec['reqHeaders']): HarNameValue[] {
  if (!h) return [];
  const list = Array.isArray(h) ? h : Object.entries(h);
  return list.map(([name, value]) => ({ name, value }));
}

export function buildEntry(spec: EntrySpec, origin: number): HarEntry {
  const t = { dns: 0, connect: 0, ssl: 0, send: 1, wait: 40, receive: 5, ...spec.timings };
  const total = t.dns + t.connect + t.ssl + t.send + t.wait + t.receive;
  let queryString: HarNameValue[] = [];
  try {
    queryString = [...new URL(spec.url).searchParams].map(([name, value]) => ({ name, value }));
  } catch {
    /* relative or odd URL: leave empty */
  }
  const resHeaders = pairs(spec.resHeaders);
  const body = spec.resBody;
  return {
    startedDateTime: new Date(origin + spec.start).toISOString(),
    time: total,
    request: {
      method: spec.method ?? 'GET',
      url: spec.url,
      httpVersion: 'HTTP/1.1',
      headers: pairs(spec.reqHeaders),
      queryString,
      cookies: [],
      headersSize: -1,
      bodySize: spec.reqBody ? spec.reqBody.text.length : 0,
      ...(spec.reqBody ? { postData: { mimeType: spec.reqBody.mimeType, text: spec.reqBody.text } } : {}),
    },
    response: {
      status: spec.status ?? 200,
      statusText: '',
      httpVersion: 'HTTP/1.1',
      headers: resHeaders,
      cookies: [],
      content: {
        size: body?.size ?? body?.text.length ?? 0,
        mimeType: body?.mimeType ?? 'text/plain',
        ...(body ? { text: body.text } : {}),
        ...(body?.encoding ? { encoding: body.encoding } : {}),
      },
      redirectURL: resHeaders.find((h) => h.name.toLowerCase() === 'location')?.value ?? '',
      headersSize: -1,
      bodySize: body?.size ?? body?.text.length ?? 0,
      ...(spec.error ? { _error: spec.error } : {}),
    },
    timings: { blocked: 0, ...t },
  };
}

export function buildHar(specs: EntrySpec[], origin = Date.UTC(2026, 0, 15, 9, 0, 0), title = 'Recorded page'): Har {
  const sorted = [...specs].sort((a, b) => a.start - b.start);
  return {
    log: {
      version: '1.2',
      creator: { name: 'SafeTrace builder', version: '0.1.0' },
      pages: [{ id: 'page_1', title, startedDateTime: new Date(origin).toISOString() }],
      entries: sorted.map((s) => ({ ...buildEntry(s, origin), pageref: 'page_1' })),
    },
  };
}
