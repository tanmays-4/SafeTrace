import type { View } from '../protocol.ts';

export function Summary({ view, onDownload, disabled }: { view: View; onDownload: (w: 'har' | 'report') => void; disabled: boolean }) {
  const hidden = view.redactions.filter((r) => !r.kept).length;
  return (
    <section className="summary">
      <h2>{view.fileName}</h2>
      <ul className="facts">
        <li><b>{view.totalRows}</b> requests</li>
        <li><b>{hidden}</b> secrets hidden</li>
        <li data-testid="leak-status">Leak check: <b>{view.ok ? 'passed' : `FAILED (${view.leakCount})`}</b></li>
        <li data-testid="same-status">Diagnosis before/after: <b>{view.same ? 'identical' : 'different'}</b></li>
        <li>{(view.sizeBytes / 1e6).toFixed(1)} MB in {view.millis} ms</li>
      </ul>
      <div className="actions">
        <button type="button" onClick={() => onDownload('har')} disabled={disabled || !view.ok} data-testid="download-har">Download clean HAR</button>
        <button type="button" onClick={() => onDownload('report')} disabled={disabled || !view.ok} data-testid="download-report">Download report</button>
        {!view.ok && <span className="alert">Download blocked: a secret is still in the output.</span>}
      </div>
    </section>
  );
}
