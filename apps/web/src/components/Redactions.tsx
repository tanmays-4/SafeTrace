import { useState } from 'react';
import type { RedactionView } from '../protocol.ts';

function mask(v: string): string {
  return v.length <= 8 ? '•'.repeat(v.length) : `${v.slice(0, 4)}${'•'.repeat(6)}${v.slice(-2)}`;
}

function facts(r: RedactionView): string {
  const parts = [`${r.length} chars`, `×${r.occurrences}`];
  if (r.jwt?.alg) parts.push(`alg ${r.jwt.alg}`);
  if (r.jwt?.exp) parts.push(`exp ${new Date(r.jwt.exp * 1000).toISOString().replace('.000', '')}`);
  return parts.join(' · ');
}

/** Before/after table. Unticking a row keeps that value (a false alarm) and re-cleans the file. */
export function Redactions({ redactions, onToggle, disabled }: { redactions: RedactionView[]; onToggle: (l: string) => void; disabled: boolean }) {
  const [reveal, setReveal] = useState(false);
  return (
    <section>
      <h2>What was hidden ({redactions.filter((r) => !r.kept).length} of {redactions.length})</h2>
      <label className="reveal">
        <input type="checkbox" checked={reveal} onChange={(e) => setReveal(e.target.checked)} /> Show original values (stays on this screen)
      </label>
      <table className="redactions">
        <thead>
          <tr><th>Hide</th><th>Where</th><th>Before</th><th>After</th><th>Safe facts</th><th>Why</th></tr>
        </thead>
        <tbody>
          {redactions.map((r) => (
            <tr key={r.label} className={r.kept ? 'kept' : ''}>
              <td>
                <input type="checkbox" checked={!r.kept} disabled={disabled} onChange={() => onToggle(r.label)} aria-label={`Hide ${r.label}`} />
              </td>
              <td>{r.entry >= 0 ? `#${r.entry} ` : ''}{r.where}</td>
              <td className="mono">{reveal ? r.original : mask(r.original)}</td>
              <td className="mono">{r.kept ? '(kept as is)' : r.label}</td>
              <td>{facts(r)}</td>
              <td>{r.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
