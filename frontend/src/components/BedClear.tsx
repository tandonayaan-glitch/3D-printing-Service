import { ArrowDownToLine, ArrowUpToLine, Eraser, X } from 'lucide-react';
import { useState } from 'react';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';
import { Callout, useCan } from './ui';

interface Status { allowed: boolean; dry_run_done: boolean; simulated: boolean }
type Style = 'short' | 'tall';

const STYLES = [
  ['short', 'Short clear', 'Models up to 30 mm', ArrowDownToLine],
  ['tall', 'Tall clear', 'Models 31 to 200 mm', ArrowUpToLine],
] as const;

/** The top-bar button and its panel for pushing a finished part off the bed. */
export function BedClear() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)} aria-label="Clear bed" title="Push the finished part off the bed">
        <Eraser size={14} aria-hidden /><span className="hidden sm:inline">Clear bed</span>
      </button>
      {open && <Panel close={() => setOpen(false)} />}
    </>
  );
}

function Panel({ close }: { close: () => void }) {
  const { live, act } = useStore();
  const can = useCan();
  const status = useData<Status>('/motion/eject', 3000);
  const [style, setStyle] = useState<Style>('short');
  const [height, setHeight] = useState('');
  const t = live.status?.telemetry;
  const mm = Number(height);
  const fits = style === 'short' ? mm >= 1 && mm <= 30 : mm > 30 && mm <= 200;
  const simulated = status.data?.simulated;
  const homed = !!t?.homed && t.homed.x && t.homed.y && t.homed.z;
  const bed = t?.bed_temp;
  const blocker = !live.status?.connected ? 'Connect to the printer first.'
    : t?.busy ? 'A print is running.'
      : !homed ? 'The printer is not homed. Do not home with a part on the bed; remove it by hand.'
        : !can('xyz_movement') ? 'This connection cannot move the printer.' : '';
  const cooling = bed != null && bed > 30;
  const run = (dry_run: boolean) => act('/motion/eject', { height: mm, style, dry_run },
    { success: dry_run ? 'Dry run started' : 'Clearing the bed', idempotent: true });

  return (
    <div className="fixed inset-0 z-40 grid place-items-center overflow-y-auto bg-black/50 p-3" role="dialog" aria-modal="true" aria-label="Clear the bed"
      onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div className="card my-auto w-full max-w-md space-y-3 text-[13px] shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Clear the bed</h2>
          <button className="btn-ghost btn-icon" aria-label="Close" autoFocus onClick={close}><X size={16} /></button>
        </div>
        <Callout tone="warning" title="Experimental: never tried on a real A1">
          The toolhead pushes the part off the front. A stuck or tall part can damage the printer, and the part falls. Stay and watch.
        </Callout>
        <div className="grid grid-cols-2 gap-2">
          {STYLES.map(([id, title, sub, Icon]) => (
            <button key={id} className={`${style === id ? 'btn-primary' : 'btn'} !h-16 flex-col !gap-0.5`} aria-pressed={style === id} onClick={() => setStyle(id)}>
              <Icon size={16} aria-hidden /><span>{title}</span><span className="text-[11px] font-normal opacity-70">{sub}</span>
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2">Height of your model
          <input className="field w-24 text-right" inputMode="decimal" aria-label="Model height in millimetres" value={height} onChange={(e) => setHeight(e.target.value)} /> mm
        </label>
        {height !== '' && !fits && <p className="text-warning">{style === 'short' ? 'Short clear takes 1 to 30 mm.' : 'Tall clear takes 31 to 200 mm.'}</p>}
        {blocker && <p className="text-warning">{blocker}</p>}
        {!blocker && cooling && <p className="text-warning">Bed is {Math.round(bed)} °C. Clearing waits until it is 30 °C or less; the dry run works now.</p>}
        <ul className="list-disc pl-5 text-muted">
          <li>Nothing within 20 mm of the back edge.</li>
          <li>Room in front for the part to fall.</li>
        </ul>
        <div className="flex flex-wrap gap-2">
          <button className="btn" disabled={!!blocker || !fits} onClick={() => run(true)}>Dry run (touches nothing)</button>
          <button className="btn-danger" disabled={!!blocker || !fits || cooling || (!simulated && !status.data?.allowed)} onClick={() => run(false)}>Clear the bed</button>
        </div>
        {status.data && !simulated && (
          <label className="flex items-start gap-2 border-t border-line pt-3">
            <input type="checkbox" className="mt-0.5" checked={status.data.allowed} disabled={!status.data.dry_run_done && !status.data.allowed}
              onChange={async (e) => { await act('/motion/eject', { allowed: e.target.checked }, { method: 'PUT' }); status.reload(); }} />
            <span>Allow clearing on my printer
              <span className="block text-xs text-muted">{status.data.dry_run_done ? 'Tick only if you watched the dry run and it stayed clear of everything.' : 'Unlocks after one dry run.'}</span></span>
          </label>
        )}
        {simulated && <p className="border-t border-line pt-3 text-xs text-muted">Simulator: nothing physical happens.</p>}
      </div>
    </div>
  );
}
