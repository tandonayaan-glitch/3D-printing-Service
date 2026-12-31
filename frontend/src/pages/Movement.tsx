import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, House, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { DragPrinter, type Position } from '../components/DragPrinter';
import { PrinterDetails } from '../components/PrinterDetails';
import { PrinterLayout } from '../components/PrinterSide';
import { Badge, Callout, Card, Disconnected, Empty, Page, PlateBanner, Segmented, Unavailable, useCan } from '../components/ui';
import { when } from '../lib/format';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';

type Axis = 'x' | 'y' | 'z';
const STEPS = [0.1, 1, 5, 10, 25, 50, 100, 200];
const parse = (text: string) => (text.trim() === '' || !Number.isFinite(Number(text)) ? null : Number(text));

export default function Movement() {
  const { live, act, toast } = useStore();
  const t = live.status?.telemetry;
  const history = useData<{ items: { id: number; ts: number; action: string; status: string }[]; position: Position }>('/motion/history', 1500);
  const [step, setStep] = useState('1');
  const [feed, setFeed] = useState({ xy: '3000', z: '600' });
  const [relative, setRelative] = useState<Record<Axis, string>>({ x: '', y: '', z: '' });
  const [absolute, setAbsolute] = useState<Record<Axis, string>>({ x: '', y: '', z: '' });
  const busy = live.motion_busy > 0;
  const can = useCan();
  const blocked = !can('xyz_movement') || !!t?.busy || busy;
  const homed = t?.homed;
  const allHomed = !!homed && homed.x && homed.y && homed.z;

  const jog = async (axis: Axis, distance: number) => {
    const sent = await act('/motion/jog', { axis, distance, feed: Number(axis === 'z' ? feed.z : feed.xy) }, { idempotent: true });
    history.reload();
    return sent;
  };
  const jogStep = (axis: Axis, sign: number) => {
    const size = parse(step);
    if (size === null || size <= 0) return toast('Enter a valid increment', 'error');
    return jog(axis, sign * size);
  };
  const home = async (axes: string) => { await act('/motion/home', { axes }, { idempotent: true }); history.reload(); };

  const pad = (label: string, Icon: LucideIcon, axis: Axis, sign: number, hint: string, place = '') => (
    <button className={`btn !h-16 flex-col !gap-0.5 ${place}`} disabled={blocked} onClick={() => jogStep(axis, sign)} title={hint} aria-label={`${label}, ${hint}`}>
      <Icon size={17} aria-hidden /><span className="text-xs font-semibold">{label}</span><span className="text-[10px] font-normal text-muted">{hint}</span>
    </button>
  );
  const homeButton = (axes: string, label: string, place = '') => (
    <button className={`btn !h-16 flex-col !gap-0.5 ${place}`} disabled={blocked} onClick={() => home(axes)} aria-label={`${label} (pad)`}><House size={17} aria-hidden /><span className="text-xs">{label}</span></button>
  );

  return (
    <Page title="XYZ Movement" description="Jog, home and position the toolhead and bed."
      actions={<Badge tone={busy ? 'warning' : 'neutral'}>{busy ? `Moving… ${live.motion_busy.toFixed(1)} s` : 'Ready'}</Badge>}>
      <Disconnected />
      <PlateBanner />
      <Unavailable names={['xyz_movement']} />
      {t?.busy && <Callout tone="warning" title="Jogging is disabled during a print" />}
      <PrinterLayout>
        <div className="card flex flex-wrap items-center gap-2 !py-2.5 text-[13px]">
          <span className="label mr-1">Homing</span>
          {(['x', 'y', 'z'] as Axis[]).map((a) => <Badge key={a} tone={homed?.[a] ? 'good' : 'neutral'}>{a.toUpperCase()}: {homed ? (homed[a] ? 'homed' : 'not homed') : 'unknown'}</Badge>)}
          <span className="ml-auto text-xs text-muted">The A1 does not report its position; the drawing follows what A1 Studio sends.</span>
        </div>
        <DragPrinter disabled={blocked} move={jog} position={history.data?.position}
          home={async () => { await act('/motion/home-centre', {}, { idempotent: true }); history.reload(); }} />
        <Card title="Jog" actions={<Segmented label="Increment in millimetres" value={Number(step)} onChange={(v) => setStep(String(v))} options={STEPS.map((s) => [s, String(s)] as const)} />}>
          <div className="mx-auto flex max-w-md gap-3">
            <div className="grid flex-1 grid-cols-3 gap-1.5">
              {pad('Y +', ArrowUp, 'y', 1, 'bed forward', 'col-start-2')}
              {pad('X −', ArrowLeft, 'x', -1, 'head left', 'col-start-1 row-start-2')}
              {homeButton('', 'Home XYZ', 'col-start-2 row-start-2')}
              {pad('X +', ArrowRight, 'x', 1, 'head right', 'col-start-3 row-start-2')}
              {pad('Y −', ArrowDown, 'y', -1, 'bed back', 'col-start-2 row-start-3')}
            </div>
            <div className="grid w-24 gap-1.5">
              {pad('Z +', ArrowUp, 'z', 1, 'head up')}
              {homeButton('Z', 'Home Z')}
              {pad('Z −', ArrowDown, 'z', -1, 'head down')}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <div className="flex flex-wrap gap-1.5">
              {['X', 'Y', 'Z'].map((a) => <button key={a} className="btn" disabled={blocked} onClick={() => home(a)}>Home {a}</button>)}
              <button className="btn-primary" disabled={blocked} onClick={() => home('')}>Home all</button>
            </div>
            <div className="flex flex-wrap gap-3 text-xs text-muted">
              <label>X/Y speed <input className="field w-20 text-right" inputMode="numeric" value={feed.xy} onChange={(e) => setFeed({ ...feed, xy: e.target.value })} /> mm/min</label>
              <label>Z speed <input className="field w-16 text-right" inputMode="numeric" value={feed.z} onChange={(e) => setFeed({ ...feed, z: e.target.value })} /> mm/min</label>
              <label>Custom step <input className="field w-16 text-right" inputMode="decimal" aria-label="Custom increment in millimetres" value={step} onChange={(e) => setStep(e.target.value)} /> mm</label>
            </div>
          </div>
          <p className="mt-2 text-xs text-muted">A move already sent cannot be cancelled. Hold-to-move jogging is deliberately not offered.</p>
        </Card>
        <div className="grid gap-4 md:grid-cols-2">
          <Card title="Exact relative move" description="0.05 to 256 mm, inside the printer's travel">
            {(['x', 'y', 'z'] as Axis[]).map((a) => (
              <form key={a} className="mb-2 flex items-center gap-2" onSubmit={(e) => {
                e.preventDefault();
                const d = parse(relative[a]);
                if (d === null) return toast('Enter a distance', 'error');
                void jog(a, d);
              }}>
                <span className="w-4 text-[13px] font-semibold">{a.toUpperCase()}</span>
                <input className="field w-0 min-w-0 flex-1 text-right" inputMode="decimal" placeholder="+10.50" aria-label={`${a} distance`}
                  value={relative[a]} onChange={(e) => setRelative({ ...relative, [a]: e.target.value })} />
                <span className="text-xs text-muted">mm</span>
                <button className="btn" disabled={blocked}>Move</button>
              </form>
            ))}
          </Card>
          <Card title="Go to coordinates" description={allHomed ? 'Empty keeps that axis. You will be asked to confirm.' : 'Home all axes first.'}>
            <form onSubmit={async (e) => {
              e.preventDefault();
              await act('/motion/move', { x: parse(absolute.x), y: parse(absolute.y), z: parse(absolute.z), feed_xy: Number(feed.xy), feed_z: Number(feed.z) }, { idempotent: true });
              history.reload();
            }}>
              <div className="grid grid-cols-3 gap-2">
                {(['x', 'y', 'z'] as Axis[]).map((a) => (
                  <label key={a} className="text-xs text-muted">{a.toUpperCase()} (mm)
                    <input className="field block w-full text-right" inputMode="decimal" placeholder={a === 'z' ? '0.2–256' : '0–256'}
                      value={absolute[a]} onChange={(e) => setAbsolute({ ...absolute, [a]: e.target.value })} />
                  </label>
                ))}
              </div>
              <button className="btn-primary mt-2 w-full" disabled={blocked || !allHomed}>Move to position</button>
            </form>
          </Card>
        </div>
        <Card title="Movement history">
          {history.data?.items.length ? (
            <ul className="divide-rows max-h-56 overflow-y-auto text-[13px]">
              {history.data.items.map((i) => <li key={i.id} className="flex justify-between gap-2 py-1.5"><span>{i.action}</span><span className="text-xs text-muted">{i.status} · {when(i.ts)}</span></li>)}
            </ul>
          ) : <Empty>No movements yet.</Empty>}
        </Card>
        <PrinterDetails />
      </PrinterLayout>
    </Page>
  );
}
