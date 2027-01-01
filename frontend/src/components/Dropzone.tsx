import { DragEvent, ReactNode, useState } from 'react';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import type { LibraryFile } from '../lib/types';

/** Click or drop target that uploads sliced files one after another. */
export function Dropzone({ onUploaded, children, className = '', button = true }: {
  onUploaded: (file: LibraryFile) => void; children: (busy: boolean) => ReactNode; className?: string;
  /** false when the children already look like a button. */
  button?: boolean;
}) {
  const { toast } = useStore();
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const send = async (list: File[]) => {
    setBusy(true);
    for (const item of list) {
      const form = new FormData();
      form.append('file', item);
      try {
        const result = await api<{ file: LibraryFile; duplicate: boolean }>('POST', '/files', form);
        toast(result.duplicate ? `${item.name} was already in the library` : `${item.name} uploaded`, 'success');
        onUploaded(result.file);
      } catch (error) { toast(`${item.name}: ${(error as Error).message}`, 'error'); }
    }
    setBusy(false);
  };
  const drop = (event: DragEvent) => { event.preventDefault(); setOver(false); void send(Array.from(event.dataTransfer.files)); };
  return (
    <label onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}
      className={`block cursor-pointer rounded-[22px] border border-dashed text-center transition-colors focus-within:ring-2 focus-within:ring-accent hover:border-accent ${over ? 'border-accent bg-accent/5' : 'border-line-strong'} ${className}`}>
      {children(busy)}
      {button && <span className={`btn-primary mb-6 inline-flex ${busy ? 'opacity-50' : ''}`}>Upload file</span>}
      <input type="file" accept=".3mf" multiple className="sr-only" aria-label="Upload sliced files" onChange={(e) => { void send(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
    </label>
  );
}
