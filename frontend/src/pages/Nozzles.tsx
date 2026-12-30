import { FormEvent, useState } from 'react';
import { Card, Empty, Page } from '../components/ui';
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
    <Page title="Nozzle Management">
      <Card title="Reported by printer">
        <p className="text-sm">{data?.reported.diameter ? `${data.reported.diameter} mm ${data.reported.material?.replace('_', ' ') ?? ''}` : 'Not available (printer disconnected or not reporting).'}</p>
        <p className="mt-1 text-xs text-muted">When the printer reports a size, uploads are validated against it. Change it on the printer after swapping nozzles.</p>
      </Card>
      <Card title="Your nozzles">
        {data?.items.length ? (
          <ul className="space-y-3">
            {data.items.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-lg font-semibold">{n.diameter} mm</span>
                <span>{n.material.replace('_', ' ')}</span>
                <span className="text-muted">{n.label}</span>
                <span className="w-full text-muted sm:ml-auto sm:w-auto">
                  {(n.print_seconds / 3600).toFixed(1)} h · {n.filament_g.toFixed(0)} g · fitted {when(n.installed_at)}
                </span>
                <button className={n.active ? 'btn-primary' : 'btn'} onClick={() => activate(n)}>{n.active ? 'Installed' : 'Mark installed'}</button>
                <button className="btn-danger" onClick={async () => { await act(`/nozzles/${n.id}`, {}, { method: 'DELETE' }); reload(); }}>Retire</button>
                {n.notes && <p className="w-full text-xs text-muted">{n.notes}</p>}
              </li>
            ))}
          </ul>
        ) : <Empty>No nozzles recorded yet.</Empty>}
      </Card>
      <Card title="Add nozzle">
        <form onSubmit={add} className="flex flex-wrap items-end gap-2 text-sm">
          <label>Diameter<select className="field block" value={form.diameter} onChange={(e) => setForm({ ...form, diameter: e.target.value })}>
            {['0.2', '0.4', '0.6', '0.8'].map((d) => <option key={d} value={d}>{d} mm</option>)}
          </select></label>
          <label>Material<select className="field block" value={form.material} onChange={(e) => setForm({ ...form, material: e.target.value })}>
            <option value="stainless_steel">Stainless steel</option><option value="hardened_steel">Hardened steel</option>
          </select></label>
          <label>Label<input className="field block" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} /></label>
          <label className="flex-1">Notes<input className="field block w-full" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
          <button className="btn-primary">Add</button>
        </form>
      </Card>
    </Page>
  );
}
