import type { RowView } from '../protocol.ts';

/** One line per request; the bar shows when it started and how long it took. */
export function Waterfall({ rows, total, highlight }: { rows: RowView[]; total: number; highlight: number[] }) {
  const end = Math.max(1, ...rows.map((r) => r.start + r.time));
  const marked = new Set(highlight);
  return (
    <section>
      <h2>Requests</h2>
      {total > rows.length && <p>Showing the first {rows.length} of {total} requests.</p>}
      <div className="waterfall" role="table">
        {rows.map((r) => (
          <div key={r.index} role="row" className={`row${marked.has(r.index) ? ' marked' : ''}${r.status === 0 || r.status >= 400 ? ' failed' : ''}`}>
            <span className="idx">#{r.index}</span>
            <span className="method">{r.method}</span>
            <span className="code">{r.status}</span>
            <span className="url" title={r.url}>{r.url}</span>
            <span className="track">
              <span className="bar" style={{ left: `${(r.start / end) * 100}%`, width: `${Math.max(0.3, (r.time / end) * 100)}%` }} />
            </span>
            <span className="ms">{Math.round(r.time)} ms</span>
          </div>
        ))}
      </div>
    </section>
  );
}
