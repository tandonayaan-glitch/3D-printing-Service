import { CircleDot, Plus } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { PrinterLayout } from '../components/PrinterSide';
import { Badge, Card, Empty, Page } from '../components/ui';
import { when } from '../lib/format';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';

interface Nozzle { id: number; diameter: number; material: string; label: string; installed_at: number | null; active: number; print_seconds: number; filament_g: number; notes: string }
interface Data { items: Nozzle[]; reported: { diameter: number | null; material: string | null } }

export default function Nozzles() {
  const { act, confirm } = useStore();
  const { data, reload } = useData<Data>('/nozzles', 10000);
  const [form, setForm] = useState({ diameter: '0.4', material: 'stainless_steel', label: '', notes: '' });
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (await act('/nozzles', { ...form, diameter: Number(form.diameter) })) {
      setForm({ ...form, label: '', notes: '' });
      reload();
    }
  };
  const activate = async (n: Nozzle) => {
    if (await confirm(`Have you physically fitted the ${n.diameter} mm nozzle? This only records the change.`)) {
      await act(`/nozzles/${n.id}/activate`);
      reload();
    }
  };
  return (
    <Page title="Nozzle Management" description="Your nozzles, their wear, and the size the printer reports.">
      <PrinterLayout>
        <Card title="Reported by printer" icon={CircleDot}>
          <p className="text-lg font-semibold">{data?.reported.diameter ? `${data.reported.diameter} mm ${data.reported.material?.replace('_', ' ') ?? ''}` : 'Not available (printer disconnected or not reporting).'}</p>
          <p className="mt-1 text-xs text-muted">When the printer reports a size, uploads are validated against it. Change it on the printer after swapping nozzles.</p>
        </Card>
        <Card title="Your nozzles">
          {data?.items.length ? (
            <ul className="divide-rows">
              {data.items.map((n) => (
                <li key={n.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 text-[13px]">
                  <span className="grid h-11 w-11 place-items-center rounded-lg bg-panel-2 text-sm font-semibold tabular-nums">{n.diameter}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 font-medium">{n.diameter} mm {n.material.replace('_', ' ')}{!!n.active && <Badge tone="good">Installed</Badge>}</span>
                    <span className="block text-xs text-muted">{n.label && `${n.label} · `}{(n.print_seconds / 3600).toFixed(1)} h · {n.filament_g.toFixed(0)} g · fitted {when(n.installed_at)}</span>
                    {n.notes && <span className="block text-xs text-muted">{n.notes}</span>}
                  </span>
                  <button className="btn" disabled={!!n.active} onClick={() => activate(n)}>Mark installed</button>
                  <button className="btn-danger" onClick={async () => { if (await confirm(`Retire the ${n.diameter} mm nozzle?`)) { await act(`/nozzles/${n.id}`, {}, { method: 'DELETE' }); reload(); } }}>Retire</button>
                </li>
              ))}
            </ul>
          ) : <Empty icon={CircleDot} title="No nozzles recorded">Add the nozzle in your printer to track its hours.</Empty>}
        </Card>
        <Card title="Add nozzle">
          <form onSubmit={add} className="flex flex-wrap items-end gap-2 text-xs text-muted">
            <label>Diameter<select className="field block text-ink" value={form.diameter} onChange={(e) => setForm({ ...form, diameter: e.target.value })}>{['0.2', '0.4', '0.6', '0.8'].map((d) => <option key={d} value={d}>{d} mm</option>)}</select></label>
            <label>Material<select className="field block text-ink" value={form.material} onChange={(e) => setForm({ ...form, material: e.target.value })}><option value="stainless_steel">Stainless steel</option><option value="hardened_steel">Hardened steel</option></select></label>
            <label>Label<input className="field block text-ink" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} /></label>
            <label className="min-w-40 flex-1">Notes<input className="field block w-full text-ink" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
            <button className="btn-primary"><Plus size={14} aria-hidden />Add</button>
          </form>
        </Card>
      </PrinterLayout>
    </Page>
  );
}
