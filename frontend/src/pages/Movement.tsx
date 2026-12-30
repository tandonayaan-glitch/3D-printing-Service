import { useState } from 'react';
import { Card, Empty, Page, PlateBanner, Unavailable, useCan } from '../components/ui';
import { when } from '../lib/format';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';

type Axis = 'x' | 'y' | 'z';
const STEPS = [0.1, 0.5, 1, 5, 10, 25, 50];

export default function Movement() {
  const { live, act, toast } = useStore();
  const t = live.status?.telemetry;
  const history = useData<{ items: { id: number; ts: number; action: string; status: string }[] }>('/motion/history', 3000);
  const [step, setStep] = useState('1');
  const [feed, setFeed] = useState({ xy: '3000', z: '600' });
  const [relative, setRelative] = useState<Record<Axis, string>>({ x: '', y: '', z: '' });
  const [absolute, setAbsolute] = useState<Record<Axis, string>>({ x: '', y: '', z: '' });
  const busy = live.motion_busy > 0;
  const can = useCan();
  const blocked = !can('xyz_movement') || !!t?.busy || busy;
  const homed = t?.homed;
  const allHomed = !!homed && homed.x && homed.y && homed.z;

  const parse = (text: string) => (text.trim() === '' || !Number.isFinite(Number(text)) ? null : Number(text));
  const jog = async (axis: Axis, distance: number) => {
    await act('/motion/jog', { axis, distance, feed: Number(axis === 'z' ? feed.z : feed.xy) }, { idempotent: true });
    history.reload();
  };
  const jogStep = (axis: Axis, sign: number) => {
    const size = parse(step);
    if (size === null || size <= 0) return toast('Enter a valid increment', 'error');
    return jog(axis, sign * size);
  };
  const home = async (axes: string) => { await act('/motion/home', { axes }, { idempotent: true }); history.reload(); };

  const pad = (label: string, axis: Axis, sign: number, hint: string) => (
    <button className="btn h-16 flex-col !gap-0" disabled={blocked} onClick={() => jogStep(axis, sign)} title={hint}>
      <b>{label}</b><span className="text-[11px] text-muted">{hint}</span>
    </button>
  );

  return (
    <Page title="XYZ Movement">
      <PlateBanner />
      <Unavailable names={['xyz_movement']} />
      {t?.busy && <div className="card !border-amber-500 text-sm">Jogging is disabled during a print.</div>}
      <div className="card flex flex-wrap items-center gap-3 text-sm">
        <span className="label">Homing</span>
        {(['x', 'y', 'z'] as Axis[]).map((a) => (
          <span key={a} className={`chip ${homed?.[a] ? '!border-green-500' : ''}`}>{a.toUpperCase()}: {homed ? (homed[a] ? 'homed' : 'not homed') : 'unknown'}</span>
        ))}
        <span className="text-muted">The A1 does not report its position, so none is shown.</span>
        <span className="ml-auto font-medium">{busy ? `Moving… ${live.motion_busy.toFixed(1)} s` : 'Ready'}</span>
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Jog">
          <div className="label mb-1">Increment (mm)</div>
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {STEPS.map((s) => <button key={s} className={Number(step) === s ? 'btn-primary' : 'btn'} onClick={() => setStep(String(s))}>{s}</button>)}
            <input className="field w-20" inputMode="decimal" aria-label="Custom increment in millimetres" value={step} onChange={(e) => setStep(e.target.value)} />
          </div>
          <div className="flex gap-4">
            <div className="grid flex-1 grid-cols-3 gap-2">
              <span />{pad('Y +', 'y', 1, 'bed forward')}<span />
              {pad('← X', 'x', -1, 'head left')}
              <button className="btn h-16" disabled={blocked} onClick={() => home('')}>⌂ All</button>
              {pad('X →', 'x', 1, 'head right')}
              <span />{pad('Y −', 'y', -1, 'bed back')}<span />
            </div>
            <div className="grid w-24 gap-2">
              {pad('Z ↑', 'z', 1, 'head up')}
              <button className="btn h-16" disabled={blocked} onClick={() => home('Z')}>⌂ Z</button>
              {pad('Z ↓', 'z', -1, 'head down')}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn" disabled={blocked} onClick={() => home('X')}>Home X</button>
            <button className="btn" disabled={blocked} onClick={() => home('Y')}>Home Y</button>
            <button className="btn" disabled={blocked} onClick={() => home('Z')}>Home Z</button>
            <button className="btn-primary" disabled={blocked} onClick={() => home('')}>Home all</button>
          </div>
          <div className="mt-3 flex flex-wrap gap-3 text-sm">
            <label>X/Y speed <input className="field w-24" inputMode="numeric" value={feed.xy} onChange={(e) => setFeed({ ...feed, xy: e.target.value })} /> mm/min</label>
            <label>Z speed <input className="field w-20" inputMode="numeric" value={feed.z} onChange={(e) => setFeed({ ...feed, z: e.target.value })} /> mm/min</label>
          </div>
          <p className="mt-2 text-xs text-muted">A move already sent cannot be cancelled. Continuous (hold-to-move) jogging is deliberately not offered.</p>
        </Card>
        <div className="space-y-4">
          <Card title="Exact relative move">
            {(['x', 'y', 'z'] as Axis[]).map((a) => (
              <form key={a} className="mb-2 flex items-center gap-2" onSubmit={(e) => {
                e.preventDefault();
                const d = parse(relative[a]);
                if (d === null) return toast('Enter a distance', 'error');
                jog(a, d);
              }}>
                <span className="w-4 font-semibold">{a.toUpperCase()}</span>
                <input className="field w-0 min-w-0 flex-1 text-right" inputMode="decimal" placeholder="+10.50" aria-label={`${a} distance`}
                  value={relative[a]} onChange={(e) => setRelative({ ...relative, [a]: e.target.value })} />
                <span className="whitespace-nowrap text-sm text-muted">mm <span className="hidden 2xl:inline">(0.05–50)</span></span>
                <button className="btn" disabled={blocked}>Move</button>
              </form>
            ))}
          </Card>
          <Card title="Go to coordinates">
            <form onSubmit={async (e) => {
              e.preventDefault();
              await act('/motion/move', { x: parse(absolute.x), y: parse(absolute.y), z: parse(absolute.z), feed_xy: Number(feed.xy), feed_z: Number(feed.z) }, { idempotent: true });
              history.reload();
            }}>
              <div className="flex flex-wrap items-end gap-2">
                {(['x', 'y', 'z'] as Axis[]).map((a) => (
                  <label key={a} className="text-sm">{a.toUpperCase()} (mm)
                    <input className="field block w-24 text-right" inputMode="decimal" placeholder={a === 'z' ? '0.2–256' : '0–256'}
                      value={absolute[a]} onChange={(e) => setAbsolute({ ...absolute, [a]: e.target.value })} />
                  </label>
                ))}
                <button className="btn-primary" disabled={blocked || !allHomed}>Move</button>
              </div>
              <p className="mt-2 text-xs text-muted">{allHomed ? 'Leave a box empty to keep that axis. You will be asked to confirm.' : 'Home all axes first.'}</p>
            </form>
          </Card>
          <Card title="Movement history">
            {history.data?.items.length ? (
              <ul className="max-h-60 space-y-1 overflow-y-auto text-sm">
                {history.data.items.map((i) => (
                  <li key={i.id} className="flex justify-between gap-2">
                    <span>{i.action}</span><span className="text-muted">{i.status} · {when(i.ts)}</span>
                  </li>
                ))}
              </ul>
            ) : <Empty>No movements yet.</Empty>}
          </Card>
        </div>
      </div>
    </Page>
  );
}
