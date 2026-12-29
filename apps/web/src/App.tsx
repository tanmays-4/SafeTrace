// Top-level page: drop zone, then summary, diagnosis, waterfall and the hidden-values table.
import { useEffect, useRef, useState } from 'react';
import type { FromWorker, ToWorker, View } from './protocol.ts';
import { DropZone } from './components/DropZone.tsx';
import { Summary } from './components/Summary.tsx';
import { Findings } from './components/Findings.tsx';
import { Waterfall } from './components/Waterfall.tsx';
import { Redactions } from './components/Redactions.tsx';

function saveBlob(blob: Blob, name: string): void {
  // A blob: URL is local memory, not a network request, so it is allowed under connect-src 'none'.
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function App() {
  const worker = useRef<Worker | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<number[]>([]);
  const pendingDownload = useRef<'har' | 'report' | null>(null);

  useEffect(() => {
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (event: MessageEvent<FromWorker>) => {
      const msg = event.data;
      if (msg.type === 'progress') setBusy(msg.message);
      else if (msg.type === 'error') {
        setBusy(null);
        setError(msg.message);
      } else if (msg.type === 'view') {
        setBusy(null);
        setError(null);
        setView(msg.view);
      } else if (msg.type === 'export') {
        setBusy(null);
        if (pendingDownload.current === 'har') saveBlob(msg.har, `${msg.baseName}.clean.har`);
        if (pendingDownload.current === 'report') saveBlob(msg.report, `${msg.baseName}.report.html`);
        pendingDownload.current = null;
      }
    };
    worker.current = w;
    return () => w.terminate();
  }, []);

  const send = (msg: ToWorker, label: string) => {
    setBusy(label);
    setError(null);
    worker.current?.postMessage(msg);
  };

  const toggleKeep = (label: string) => {
    if (!view) return;
    const keep = view.redactions.filter((r) => (r.label === label ? !r.kept : r.kept)).map((r) => r.label);
    send({ type: 'update', keep }, 'Re-cleaning…');
  };

  const download = (what: 'har' | 'report') => {
    pendingDownload.current = what;
    send({ type: 'export' }, 'Preparing download…');
  };

  return (
    <main>
      <header>
        <h1>SafeTrace</h1>
        <p>Remove secrets from a HAR file and still find the bug. Your file never leaves this computer: the page is not allowed to connect anywhere.</p>
      </header>
      <DropZone
        onFile={(file) => send({ type: 'open', file }, `Opening ${file.name}…`)}
        onSample={() => send({ type: 'sample' }, 'Building sample…')}
      />
      {busy && <p className="status" role="status">{busy}</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {view && (
        <>
          <Summary view={view} onDownload={download} disabled={Boolean(busy)} />
          <Findings findings={view.findings} rows={view.rows} onSelect={setHighlight} />
          <Waterfall rows={view.rows} total={view.totalRows} highlight={highlight} />
          <Redactions redactions={view.redactions} onToggle={toggleKeep} disabled={Boolean(busy)} />
        </>
      )}
    </main>
  );
}
