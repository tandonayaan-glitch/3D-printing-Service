import { Minus, Plus, Star, X } from 'lucide-react';
import { CSSProperties, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';

/** A value, or a value with the name of what it is for. */
export type Preset = number | readonly [number, string];

interface Props {
  label: string; unit: string; min: number; max: number; step?: number;
  actual?: number | null; target?: number | null; defaultValue?: number;
  presets?: Preset[]; presetKind?: string; disabled?: boolean; hint?: string;
  onApply: (value: number) => Promise<unknown>;
}

/** Typed input, slider, steppers and presets for one numeric setting. */
export function NumberControl(props: Props) {
  const { label, unit, min, max, step = 1, actual, target, presets = [], presetKind, disabled, hint } = props;
  const { toast } = useStore();
  const [draft, setDraft] = useState(String(props.target ?? props.defaultValue ?? min));
  const edited = useRef(false);
  const saved = useData<{ id: number; kind: string; name: string; value: number }[]>('/presets');

  // Follow the printer until the user starts typing: its target, or for settings
  // without one (the fan) the reported value.
  const reported = target !== undefined ? target : actual;
  useEffect(() => {
    if (!edited.current && reported !== null && reported !== undefined) setDraft(String(reported));
  }, [reported]);

  const values = presets.map((p) => (typeof p === 'number' ? p : p[0]));
  const number = Number(draft);
  const decimals = String(step).split('.')[1]?.length ?? 0;
  const problem = draft.trim() === '' || !Number.isFinite(number) ? 'Enter a number'
    : number < min || number > max ? `Allowed: ${min}–${max} ${unit}`
    : Math.abs(number / step - Math.round(number / step)) > 1e-6 ? `Steps of ${step} ${unit}` : '';

  const set = (next: string) => { edited.current = true; setDraft(next); };
  const bump = (direction: number) =>
    set((Math.min(max, Math.max(min, (Number.isFinite(number) ? number : min) + direction * step))).toFixed(decimals));
  const apply = async () => {
    if (problem || disabled) return;
    await props.onApply(number);
    edited.current = false;
  };
  const savePreset = async () => {
    try {
      await api('POST', '/presets', { kind: presetKind, name: `${number} ${unit}`, value: number });
      saved.reload();
    } catch (error) { toast((error as Error).message, 'error'); }
  };

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-medium">{label}</span>
        {(actual !== undefined || target !== undefined) && (
          <span className="text-sm tabular-nums text-muted">
            {actual !== undefined && <>Actual <b className="text-ink">{actual ?? '—'}</b> </>}
            {target !== undefined && <>Target <b className="text-ink">{target ?? '—'}</b> </>}{unit}
          </span>
        )}
      </div>
      <div className="mt-3 mb-3">
        <input type="range" className="slider" min={min} max={max} step={step} aria-label={`${label} slider`}
          style={{ '--fill': `${Math.min(100, Math.max(0, (((Number.isFinite(number) ? number : min) - min) / (max - min)) * 100))}%` } as CSSProperties}
          value={Number.isFinite(number) ? number : min} disabled={disabled} onChange={(e) => set(e.target.value)} />
        <div className="flex justify-between text-[11px] tabular-nums text-muted"><span>{min} {unit}</span><span>{max} {unit}</span></div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn btn-icon" onClick={() => bump(-1)} disabled={disabled} aria-label={`Decrease ${label}`}><Minus size={14} /></button>
        <input className="field w-24 text-right tabular-nums" inputMode="decimal" aria-label={label} value={draft}
          disabled={disabled} onChange={(e) => set(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && apply()} />
        <span className="text-sm text-muted">{unit}</span>
        <button className="btn btn-icon" onClick={() => bump(1)} disabled={disabled} aria-label={`Increase ${label}`}><Plus size={14} /></button>
        <button className="btn-primary" onClick={apply} disabled={disabled || !!problem}>Apply</button>
        {props.defaultValue !== undefined && (
          <button className="btn" disabled={disabled} onClick={() => set(String(props.defaultValue))}>Reset</button>
        )}
      </div>
      {(problem || hint) && <p className={`mt-1 text-xs ${problem ? 'text-critical' : 'text-muted'}`}>{problem || hint}</p>}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {presets.map((p) => {
          const [v, name] = typeof p === 'number' ? [p, ''] : p;
          return <button key={v} className="chip" disabled={disabled} onClick={() => set(String(v))}>{name && <b>{name}</b>} {v} {unit}</button>;
        })}
        {presetKind && saved.data?.filter((p) => p.kind === presetKind && !values.includes(p.value)).map((p) => (
          <span key={p.id} className="chip">
            <button className="flex items-center gap-1" disabled={disabled} onClick={() => set(String(p.value))}><Star size={11} aria-hidden />{p.name}</button>
            <button aria-label={`Delete preset ${p.name}`} className="text-muted"
              onClick={() => api('DELETE', `/presets/${p.id}`).then(saved.reload)}><X size={11} /></button>
          </span>
        ))}
        {presetKind && !problem && !values.includes(number) && (
          <button className="chip text-muted" onClick={savePreset}><Plus size={11} aria-hidden />save preset</button>
        )}
      </div>
    </div>
  );
}
