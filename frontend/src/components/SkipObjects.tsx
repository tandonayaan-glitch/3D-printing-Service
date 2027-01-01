import { useState } from 'react';
import { useStore } from '../lib/store';
import type { LibraryFile, PrintRecord } from '../lib/types';
import { useData } from '../lib/useData';
import { useCan } from './ui';

/** Leave out single objects of the running print, as Bambu Studio's skip button does. */
export function SkipObjects() {
  const { live } = useStore();
  const latest = useData<PrintRecord[]>('/history?limit=1', 10000).data?.[0];
  const busy = !!live.status?.telemetry.busy;
  if (!busy || !latest?.file_id) return <p className="text-xs text-muted">Available while a print from the library is running.</p>;
  return <Objects file={latest.file_id} plate={latest.plate ?? 1} />;
}

function Objects({ file, plate }: { file: number; plate: number }) {
  const { live, act } = useStore();
  const can = useCan();
  const record = useData<LibraryFile>(`/files/${file}`).data;
  const [chosen, setChosen] = useState<number[]>([]);
  const skipped = live.status?.telemetry.skipped_objects ?? [];
  const objects = record?.meta.plates.find((p) => p.index === plate)?.objects ?? [];
  if (!objects.length) return <p className="text-xs text-muted">This file names no separate objects.</p>;
  return (
    <div className="space-y-2 text-[13px]">
      {objects.map((o) => (
        <label key={o.id} className="flex items-center gap-2">
          <input type="checkbox" disabled={skipped.includes(o.id)} checked={skipped.includes(o.id) || chosen.includes(o.id)}
            onChange={(e) => setChosen(e.target.checked ? [...chosen, o.id] : chosen.filter((x) => x !== o.id))} />
          <span className="min-w-0 break-words">{o.name}{skipped.includes(o.id) && ' (skipped)'}</span>
        </label>
      ))}
      <button className="btn-danger" disabled={!can('print_control') || !chosen.length}
        onClick={async () => { if (await act('/control/skip-objects', { ids: chosen }, { success: 'Objects skipped', idempotent: true })) setChosen([]); }}>
        Skip chosen
      </button>
    </div>
  );
}
