// Scores one file: which planted secrets survived cleaning, how many redactions were false alarms,
// whether the diagnosis stayed the same, and which injected faults the rules found.
import { findLeaks, sanitize, textVariants, base64Fragments, decodeBase64Text, type Har, type Redaction } from '@safetrace/core';
import { diagnose, sameDiagnosis, type Finding } from '@safetrace/diagnose';
import type { Planted } from './plant.ts';
import { FAILING_FAULTS, type Fault } from './generate.ts';

export interface FileScore {
  planted: { type: string; place: string; encoding: string; caught: boolean }[];
  redactions: number;
  falseAlarms: number; // redactions that match no planted secret (only meaningful when every secret is planted)
  same: boolean;
  leakCheckOk: boolean;
  findingsBefore: Finding[];
  faults?: { fault: Fault; found: boolean }[];
  unexpectedFindings?: string[];
}

/** A redaction is "about" a planted secret if one contains the other in any encoding. */
function overlaps(r: Redaction, p: Planted): boolean {
  const o = r.original;
  if (o.includes(p.value) || p.value.includes(o)) return true;
  if (textVariants(p.value).some((v) => o.includes(v))) return true;
  if (base64Fragments(p.value).some((f) => o.includes(f))) return true;
  const decoded = decodeBase64Text(o);
  return decoded !== null && decoded.includes(p.value);
}

export function scoreFile(har: Har, planted: Planted[], faults?: Fault[]): FileScore {
  const findingsBefore = diagnose(har);
  const result = sanitize(har);
  const findingsAfter = diagnose(result.clean);
  const plantedScores = planted.map((p) => ({
    type: p.type, place: p.place, encoding: p.encoding,
    caught: findLeaks(result.clean, [{ label: 'planted', value: p.value }]).length === 0,
  }));
  const falseAlarms = result.redactions.filter((r) => !planted.some((p) => overlaps(r, p))).length;
  const score: FileScore = {
    planted: plantedScores, redactions: result.redactions.length, falseAlarms,
    same: sameDiagnosis(findingsBefore, findingsAfter), leakCheckOk: result.ok, findingsBefore,
  };
  if (faults) {
    const rules = new Set(findingsBefore.map((f) => f.rule));
    score.faults = faults.map((fault) => ({ fault, found: rules.has(fault) }));
    const allowed = new Set<string>(faults);
    if (faults.some((f) => FAILING_FAULTS.has(f))) allowed.add('first-failure').add('knock-on-failures');
    score.unexpectedFindings = [...rules].filter((r) => !allowed.has(r));
  }
  return score;
}
