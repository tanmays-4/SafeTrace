import { useState } from 'react';

export function DropZone({ onFile, onSample }: { onFile: (f: File) => void; onSample: () => void }) {
  const [over, setOver] = useState(false);
  return (
    <section
      className={over ? 'drop over' : 'drop'}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const file = e.dataTransfer.files[0];
        if (file) onFile(file);
      }}
    >
      <p>Drop a .har file here, or</p>
      <label className="button">
        Choose file
        <input
          type="file"
          accept=".har,application/json"
          data-testid="file-input"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onFile(file);
            e.target.value = '';
          }}
        />
      </label>
      <button type="button" onClick={onSample}>Try the sample</button>
    </section>
  );
}
