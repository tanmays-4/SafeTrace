import type { Har, HarEntry } from '@safetrace/core';

export type Severity = 'error' | 'warning' | 'info';

/** One diagnosis: what is wrong, which requests prove it, and what to do next. */
export interface Finding {
  rule: string; // stable id, e.g. "expired-token"
  title: string;
  severity: Severity;
  summary: string;
  evidence: number[]; // indexes into log.entries, in time order
  nextStep: string;
}

/** An entry plus derived values every rule needs. */
export interface Row {
  index: number;
  entry: HarEntry;
  start: number; // ms epoch
  end: number;
  url: URL | null;
  status: number;
}

export interface Context {
  har: Har;
  rows: Row[]; // sorted by start time
}

export type Rule = (ctx: Context) => Finding[];
