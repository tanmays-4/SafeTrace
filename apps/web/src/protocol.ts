// Messages between the page and the worker. The page never touches the original file's contents
// beyond handing the File object over; parsing and cleaning happen off the main thread.
import type { JwtFacts, SecretType } from '@safetrace/core';
import type { Finding } from '@safetrace/diagnose';

export type ToWorker =
  | { type: 'open'; file: File }
  | { type: 'sample' }
  | { type: 'update'; keep: string[] }
  | { type: 'export' };

export interface RowView {
  index: number;
  method: string;
  url: string; // from the CLEAN file
  status: number;
  start: number; // ms from first request
  time: number;
  size: number;
  mime: string;
}

export interface RedactionView {
  label: string;
  type: SecretType;
  length: number;
  occurrences: number;
  reason: string;
  where: string;
  entry: number;
  kept: boolean;
  jwt?: JwtFacts;
  original: string; // shown masked by default; stays in this tab
}

export interface View {
  fileName: string;
  sizeBytes: number;
  rows: RowView[];
  totalRows: number;
  findings: Finding[];
  findingsBefore: number;
  same: boolean;
  redactions: RedactionView[];
  leakCount: number;
  ok: boolean;
  millis: number;
}

export type FromWorker =
  | { type: 'progress'; message: string }
  | { type: 'view'; view: View }
  | { type: 'error'; message: string }
  | { type: 'export'; har: Blob; report: Blob; baseName: string };
