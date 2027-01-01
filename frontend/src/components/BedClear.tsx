import { ArrowDownToLine, ArrowUpToLine, CircleHelp, Eraser, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { hitPlan } from '../lib/clear';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';
import { HitDiagram } from './HitDiagram';
import { Callout, useCan } from './ui';

interface Status { allowed: boolean; dry_run_done: boolean; simulated: boolean; last_print?: { name: string; height: number; area: { x_from: number; x_to: number; y_to: number } | null } | null }
type Style = 'short' | 'tall' | 'unsure';

const STYLES = [
  ['short', 'Short clear', 'Models up to 30 mm', ArrowDownToLine],
  ['tall', 'Tall clear', 'Models 31 to 200 mm', ArrowUpToLine],
  ['unsure', 'Not sure', 'Height unknown', CircleHelp],
] as const;

/** The top-bar button and its panel for pushing a finished part off the bed. */
export function BedClear({ start, label = 'Clear bed' }: { start?: Style; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)} aria-label={label} title="Push the finished part off the bed">
        <Eraser size={14} aria-hidden /><span className={start || label !== 'Clear bed' ? '' : 'hidden sm:inline'}>{label}</span>
      </button>
      {/* On the body: inside the top bar it would sit under the phone's tab bar. */}
      {open && createPortal(<Panel start={start} close={() => setOpen(false)} />, document.body)}
    </>
  );
}

function Panel({ start, close }: { start?: Style; close: () => void }) {
  const { live, act, confirm } = useStore();
  const can = useCan();
  const status = useData<Status>('/motion/eject', 3000);
  // Empty means: use the last print's height, and pick the style from it.
  const [chosen, setStyle] = useState<Style | null>(start ?? null);
  const [typed, setHeight] = useState<string | null>(null);
  const [hit, setHit] = useState('');
  const [waiting, setWaiting] = useState<Record<string, unknown> | null>(null);
  const t = live.status?.telemetry;
  const last = status.data?.last_print;
  const height = typed ?? (last ? String(last.height) : '');
  const mm = Number(height);
  const style: Style = chosen ?? (mm > 30 ? 'tall' : 'short');
  const unsure = style === 'unsure';
  const sized = unsure || (style === 'short' ? mm >= 1 && mm <= 30 : mm > 30 && mm <= 200);
  const hitAt = style === 'tall' && hit.trim() !== '' ? Number(hit) : null;
  const fits = sized && (style !== 'tall' || hitPlan(mm, hitAt).ok);
  const simulated = status.data?.simulated;
  const homed = !!t?.homed && t.homed.x && t.homed.y && t.homed.z;
  const bed = t?.bed_temp;
  const blocker = !live.status?.connected ? 'Connect to the printer first.'
    : t?.busy ? 'A print is running.'
      : !homed ? 'The printer is not homed. Do not home with a part on the bed; remove it by hand.'
        : !can('xyz_movement') ? 'This connection cannot move the printer.' : '';
  const cooling = bed != null && bed > 30;
  const area = !unsure && typed === null ? last?.area ?? null : null;
  const job = () => ({ height: unsure ? 0 : mm, style, hit: hitAt, use_position: !!area });
  const part = unsure ? 'sweep the whole bed' : `knock the ${mm} mm part off`;
  const run = (dry_run: boolean, wanted: Record<string, unknown> = job()) => act('/motion/eject', { ...wanted, dry_run },
    { success: dry_run ? 'Dry run started' : 'Clearing the bed', idempotent: true });
  const coolThenClear = async () => {
    if (!(await confirm(`Cool the bed to 30 °C, then ${part} without asking again? Keep this window open and stay with the printer. Nothing may be in the back 20 mm.`))) return;
    if (t?.bed_target && !(await act('/control/bed', { value: 0 }, { idempotent: true }))) return;
    setWaiting(job());
  };
  // No confirm flag: the server asks first and says that cooling is skipped.
  const skipCooling = async () => {
    const wanted = waiting ?? job();
    setWaiting(null);
    await run(false, { ...wanted, skip_cooling: true });
  };
  // Closing the window unmounts this and so cancels the wait.
  const sent = useRef<object>(null);
  useEffect(() => {
    if (!waiting || bed == null || bed > 30 || sent.current === waiting) return;
    sent.current = waiting;  // one attempt per request
    void act('/motion/eject', { ...waiting, dry_run: false, confirm: true }, { success: 'Bed is cool; clearing', idempotent: true })
      .then(() => setWaiting(null));
  }, [waiting, bed, act]);

  return (
    <div className="fixed inset-0 z-40 grid place-items-center overflow-y-auto bg-black/50 p-3" role="dialog" aria-modal="true" aria-label="Clear the bed"
      onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div className="card my-auto w-full max-w-md space-y-3 text-[13px] shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Clear the bed</h2>
          <button className="btn-ghost btn-icon" aria-label="Close" autoFocus onClick={close}><X size={16} /></button>
        </div>
        <Callout tone="warning" title="Experimental: never tried on a real A1">
          {style === 'tall' ? 'The X rail knocks the part over near its top.' : unsure ? 'The toolhead sweeps the whole bed, low and slowly.' : 'The toolhead pushes the part off the front.'} A stuck part can damage the printer, and the part falls. Stay and watch.
        </Callout>
        <div className="grid grid-cols-3 gap-2">
          {STYLES.map(([id, title, sub, Icon]) => (
            <button key={id} className={`${style === id ? 'btn-primary' : 'btn'} !h-16 flex-col !gap-0.5`} aria-pressed={style === id} onClick={() => setStyle(id)} disabled={!!waiting}>
              <Icon size={16} aria-hidden /><span>{title}</span><span className="text-[11px] font-normal opacity-70">{sub}</span>
            </button>
          ))}
        </div>
        {unsure ? (
          <p className="text-xs text-muted">No height needed. It rises to Z 245, goes to X 0 · Y 255, then sweeps front-ward in lanes with the nozzle 2 mm above the plate. If the part may be over 30 mm, use Tall clear instead.</p>
        ) : (
          <>
            <label className="flex items-center gap-2">Height of your model
              <input className="field w-24 text-right" inputMode="decimal" aria-label="Model height in millimetres" value={height} onChange={(e) => { setHeight(e.target.value); setHit(''); }} /> mm
            </label>
            {last && typed === null && <p className="text-xs text-muted">Taken from your last print, {last.name}. Type over it for your own height.</p>}
            {typed !== null && last && <button className="btn-ghost !h-6 !px-2 !text-xs" onClick={() => setHeight(null)}>Use last print ({last.height} mm)</button>}
          </>
        )}
        {style === 'tall' && sized && (
          <>
            <HitDiagram height={mm} custom={hitAt} />
            <label className="flex flex-wrap items-center gap-2">Use a different hit height
              <input className="field w-24 text-right" inputMode="decimal" aria-label="Height the rail hits at" placeholder={`${hitPlan(mm).hit}`} value={hit} onChange={(e) => setHit(e.target.value)} /> mm
              <span className="basis-full text-xs text-muted">Leave empty to use the calculated one. Only parts reaching more than 60 mm back from the front edge can be hit.</span>
            </label>
          </>
        )}
        {style === 'short' && sized && <p className="text-xs text-muted">{area
          ? `The toolhead goes to the part, around X ${Math.round((area.x_from + area.x_to) / 2)}, and pushes from the back to the front.`
          : 'Position unknown, so the toolhead sweeps the whole width from back to front.'}</p>}
        {!unsure && height !== '' && !sized && <p className="text-warning">{style === 'short' ? 'Short clear takes 1 to 30 mm.' : 'Tall clear takes 31 to 200 mm.'}</p>}
        {blocker && <p className="text-warning">{blocker}</p>}
        {!blocker && cooling && !waiting && <p className="text-warning">Bed is {Math.round(bed)} °C. It is cooled to 30 °C before anything is pushed, unless you skip that; the dry run works now.</p>}
        {waiting && (
          <div className="tile flex items-center justify-between gap-2" role="status">
            <span>Cooling: {bed == null ? '—' : Math.round(bed)} °C → 30 °C, then it clears.</span>
            <button className="btn" onClick={() => setWaiting(null)}>Cancel</button>
          </div>
        )}
        <ul className="list-disc pl-5 text-muted">
          <li>Nothing within 20 mm of the back edge.</li>
          <li>Room in front for the part to fall.</li>
        </ul>
        <div className="flex flex-wrap gap-2">
          <button className="btn" disabled={!!blocker || !fits || !!waiting} onClick={() => run(true)}>Dry run (touches nothing)</button>
          <button className="btn-danger" disabled={!!blocker || !fits || !!waiting || (!simulated && !status.data?.allowed)}
            onClick={() => (cooling ? void coolThenClear() : void run(false))}>{cooling ? 'Cool, then clear' : 'Clear the bed'}</button>
          {cooling && <button className="btn" disabled={!!blocker || !fits || (!simulated && !status.data?.allowed)} onClick={() => void skipCooling()}>Skip cooling</button>}
        </div>
        {status.data && !simulated && (
          <label className="flex items-start gap-2 border-t border-line pt-3">
            <input type="checkbox" className="mt-0.5" checked={status.data.allowed} disabled={!status.data.dry_run_done && !status.data.allowed}
              onChange={async (e) => { await act('/motion/eject', { allowed: e.target.checked }, { method: 'PUT' }); status.reload(); }} />
            <span>Allow clearing on my printer
              <span className="block text-xs text-muted">{status.data.dry_run_done ? 'Tick only if you watched the dry run and it stayed clear of everything.' : 'Unlocks after one dry run.'}</span></span>
          </label>
        )}
        {!live.plate_clear && !t?.busy && (
          <button className="btn w-full" disabled={!!waiting} onClick={() => act('/plate/clear', {}, { success: 'Plate confirmed clear' })}>
            I looked: the part is off. Start the next print
          </button>
        )}
        {simulated && <p className="border-t border-line pt-3 text-xs text-muted">Simulator: nothing physical happens.</p>}
      </div>
    </div>
  );
}
