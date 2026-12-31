import { Pause, Play, RotateCcw, SkipForward } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { advance, SPEEDS, type PreviewState, type Toolpath } from '../lib/playback';
import { useStore } from '../lib/store';
import type { LibraryFile } from '../lib/types';
import { useData } from '../lib/useData';

/** Choose a print and scrub through it on the 3D model. It only reads files. */
export function PrintPlayer({ onChange }: { onChange: (preview: PreviewState | null) => void }) {
  const { toast } = useStore();
  const files = useData<{ files: LibraryFile[] }>('/files');
  const options = files.data?.files.flatMap((f) => f.meta.plates.map((p) => ({ key: `${f.id}:${p.index}`, file: f, plate: p }))) ?? [];
  const [choice, setChoice] = useState('');
  const [path, setPath] = useState<Toolpath | null>(null);
  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const wanted = useRef('');
  const chosen = options.find((o) => o.key === choice);
  const ready = choice === 'sample' || (!!chosen && !!path);

  const pick = (key: string) => {
    wanted.current = key;
    setChoice(key);
    setPath(null);
    setProgress(0);
    setPlaying(key !== '');
    const option = options.find((o) => o.key === key);
    if (!option) return;
    api<Toolpath>('GET', `/files/${option.file.id}/plates/${option.plate.index}/toolpath`)
      .then((found) => { if (wanted.current === key) setPath(found); })
      .catch((e: Error) => toast(e.message, 'error'));
  };

  useEffect(() => {
    if (!playing || !ready) return;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const seconds = (now - last) / 1000;
      last = now;
      setProgress((p) => advance(p, seconds, speed));
    }, 50);
    return () => window.clearInterval(timer);
  }, [playing, ready, speed]);
  if (playing && progress >= 1) setPlaying(false);

  const colours = JSON.stringify(Object.fromEntries((chosen?.plate.filaments ?? []).map((f) => [f.id, f.color ?? '#10b981'])));
  useEffect(() => {
    onChange(ready ? { id: choice, path, progress, colours: JSON.parse(colours) as Record<number, string> } : null);
  }, [ready, choice, path, progress, colours, onChange]);

  return (
    <div className="mt-2 w-full max-w-md space-y-2">
      <select className="field w-full" aria-label="3D view" value={choice} onChange={(e) => pick(e.target.value)}>
        <option value="">Live view</option>
        <option value="sample">Preview: sample vase</option>
        {options.map((o) => <option key={o.key} value={o.key}>Preview: {o.file.name} · plate {o.plate.index}</option>)}
      </select>
      {choice && !ready && <p className="text-xs text-muted">Reading the print…</p>}
      {ready && (
        <>
          <div className="flex items-center gap-2">
            <button className="btn btn-icon" aria-label={playing ? 'Pause preview' : 'Play preview'} title={playing ? 'Pause' : 'Play'}
              onClick={() => { if (progress >= 1) setProgress(0); setPlaying(!playing); }}>
              {playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
            </button>
            <input type="range" className="slider min-w-0 flex-1" aria-label="Preview progress" min={0} max={100} step={0.5} value={progress * 100}
              style={{ ['--fill' as string]: `${progress * 100}%` }} onChange={(e) => { setPlaying(false); setProgress(Number(e.target.value) / 100); }} />
            <span className="w-10 text-right text-xs font-semibold tabular-nums">{Math.round(progress * 100)}%</span>
          </div>
          <div className="flex items-center gap-2">
            <select className="field" aria-label="Preview speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
              {SPEEDS.map((s) => <option key={s} value={s}>{s}× speed</option>)}
            </select>
            <button className="btn btn-icon" aria-label="Start preview again" title="Start again" onClick={() => { setProgress(0); setPlaying(true); }}><RotateCcw size={14} aria-hidden /></button>
            <button className="btn btn-icon" aria-label="Show finished print" title="Skip to the end" onClick={() => { setPlaying(false); setProgress(1); }}><SkipForward size={14} aria-hidden /></button>
            <span className="ml-auto text-xs text-muted">Preview only; the printer is not touched.</span>
          </div>
        </>
      )}
    </div>
  );
}
