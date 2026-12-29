// Minimal HAR 1.2 types: only the fields SafeTrace reads or writes.
// Spec: http://www.softwareishard.com/blog/har-12-spec/

export interface HarNameValue {
  name: string;
  value: string;
  [extra: string]: unknown;
}

export interface HarCookie extends HarNameValue {
  path?: string;
  domain?: string;
  expires?: string | null;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: string;
}

export interface HarPostData {
  mimeType?: string;
  text?: string;
  params?: { name: string; value?: string; [extra: string]: unknown }[];
  [extra: string]: unknown;
}

export interface HarRequest {
  method: string;
  url: string;
  httpVersion?: string;
  headers: HarNameValue[];
  queryString?: HarNameValue[];
  cookies?: HarCookie[];
  postData?: HarPostData;
  headersSize?: number;
  bodySize?: number;
  [extra: string]: unknown;
}

export interface HarContent {
  size?: number;
  mimeType?: string;
  text?: string;
  encoding?: string;
  [extra: string]: unknown;
}

export interface HarResponse {
  status: number;
  statusText?: string;
  httpVersion?: string;
  headers: HarNameValue[];
  cookies?: HarCookie[];
  content: HarContent;
  redirectURL?: string;
  headersSize?: number;
  bodySize?: number;
  _error?: string | null;
  [extra: string]: unknown;
}

export interface HarTimings {
  blocked?: number;
  dns?: number;
  connect?: number;
  ssl?: number;
  send?: number;
  wait?: number;
  receive?: number;
  [extra: string]: unknown;
}

export interface HarEntry {
  startedDateTime: string;
  time: number;
  request: HarRequest;
  response: HarResponse;
  timings?: HarTimings;
  pageref?: string;
  serverIPAddress?: string;
  [extra: string]: unknown;
}

export interface HarPage {
  id: string;
  title?: string;
  startedDateTime?: string;
  [extra: string]: unknown;
}

/** Facts SafeTrace leaves in the clean file so a reader (or the diagnosis) can still reason about a hidden value. */
export interface RedactionFacts {
  label: string;
  type: string;
  length: number;
  jwt?: JwtFacts;
}

export interface JwtFacts {
  alg?: string;
  exp?: number;
  iat?: number;
}

export interface Har {
  log: {
    version?: string;
    creator?: { name: string; version: string };
    pages?: HarPage[];
    entries: HarEntry[];
    _safetrace?: { version: string; redactions: RedactionFacts[] };
    [extra: string]: unknown;
  };
}

export class HarParseError extends Error {}

/** Parse and lightly validate a HAR file. Throws HarParseError with a readable message. */
export function parseHar(text: string): Har {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new HarParseError(`Not valid JSON: ${(err as Error).message}`);
  }
  const log = (data as { log?: unknown } | null)?.log as { entries?: unknown } | undefined;
  if (!log || typeof log !== 'object') throw new HarParseError('Missing "log" object: this is not a HAR file.');
  if (!Array.isArray(log.entries)) throw new HarParseError('Missing "log.entries" array: this is not a HAR file.');
  for (const [i, e] of (log.entries as unknown[]).entries()) {
    const entry = e as Partial<HarEntry> | null;
    if (!entry?.request || !entry.response) throw new HarParseError(`Entry ${i} has no request or response.`);
    entry.request.headers ??= [];
    entry.response.headers ??= [];
    entry.response.content ??= {};
  }
  return data as Har;
}

/** Header lookup, case-insensitive. Returns every value (Set-Cookie can repeat). */
export function headerValues(headers: HarNameValue[] | undefined, name: string): string[] {
  const lower = name.toLowerCase();
  return (headers ?? []).filter((h) => h.name.toLowerCase() === lower).map((h) => String(h.value));
}

export function headerValue(headers: HarNameValue[] | undefined, name: string): string | undefined {
  return headerValues(headers, name)[0];
}
