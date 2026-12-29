import type { Finding } from '@safetrace/diagnose';
import type { RowView } from '../protocol.ts';

export function Findings({ findings, rows, onSelect }: { findings: Finding[]; rows: RowView[]; onSelect: (ev: number[]) => void }) {
  return (
    <section>
      <h2>Diagnosis</h2>
      {findings.length === 0 && <p>No problems found by the rules.</p>}
      <ol className="findings">
        {findings.map((f) => (
          <li key={f.rule} className={f.severity}>
            <button type="button" className="link" onClick={() => onSelect(f.evidence)}>
              <span className="sev">{f.severity}</span> {f.title}
            </button>
            <p>{f.summary}</p>
            <p className="evidence">
              Evidence: {f.evidence.slice(0, 8).map((i) => `#${i} ${rows[i]?.method ?? ''} ${rows[i]?.status ?? ''}`).join(' · ')}
              {f.evidence.length > 8 ? ` · +${f.evidence.length - 8} more` : ''}
            </p>
            <p className="next">Next step: {f.nextStep}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
