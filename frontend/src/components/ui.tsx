import { BedClear } from './BedClear';
import { AlertTriangle, CircleAlert, CircleCheck, Info, VideoOff, type LucideIcon } from 'lucide-react';
import { ReactNode, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useStore } from '../lib/store';
import { hueOf, ITEMS } from '../shell/nav';

export type Tone = 'neutral' | 'accent' | 'good' | 'warning' | 'critical';

export function Page({ title, description, actions, children, className = '' }: {
  title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string;
}) {
  const { pathname } = useLocation();
  const Icon = ITEMS.find((i) => i.path === pathname)?.icon;
  return (
    <div className={`page-enter mx-auto w-full max-w-[1600px] space-y-4 ${className}`} style={{ ['--hue' as string]: hueOf(pathname) }}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {Icon && <span className="hue-tile hidden h-11 w-11 shrink-0 sm:grid"><Icon size={21} aria-hidden /></span>}
          <div className="min-w-0">
            <h1 className="text-[19px] sm:text-[22px] font-semibold leading-7 tracking-[-0.02em]">{title}</h1>
            {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
          </div>
        </div>
        {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  );
}

export function Card({ title, icon: Icon, actions, children, className = '', description }: {
  title?: ReactNode; icon?: LucideIcon; actions?: ReactNode; children: ReactNode; className?: string; description?: ReactNode;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="mb-3 flex min-h-8 flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-[13px] font-semibold">{Icon && <span className="hue-tile h-6 w-6 shrink-0 !rounded-lg"><Icon size={13} aria-hidden /></span>}{title}</h2>
            {description && <p className="text-xs text-muted">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="label">{label}</div>
      <div className="mt-0.5 text-xl font-semibold tracking-[-0.02em] tabular-nums">{value}</div>
      {sub && <div className="break-words text-xs text-muted">{sub}</div>}
    </div>
  );
}

const TONES: Record<Tone, string> = {
  neutral: 'border-line text-muted', accent: 'border-accent/40 bg-accent/10 text-accent',
  good: 'border-good/40 bg-good/10 text-good', warning: 'border-warning/40 bg-warning/10 text-warning',
  critical: 'border-critical/40 bg-critical/10 text-critical',
};
export const Badge = ({ tone = 'neutral', children, className = '' }: { tone?: Tone; children: ReactNode; className?: string }) => (
  <span className={`chip ${TONES[tone]} ${className}`}>{children}</span>
);

const CALLOUT: Record<Exclude<Tone, 'neutral'>, [LucideIcon, string]> = {
  accent: [Info, 'text-accent'], good: [CircleCheck, 'text-good'], warning: [AlertTriangle, 'text-warning'], critical: [CircleAlert, 'text-critical'],
};
/** An inline notice with an icon, so meaning never rests on colour alone. */
export function Callout({ tone = 'accent', title, children, actions }: { tone?: Exclude<Tone, 'neutral'>; title?: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  const [Icon, color] = CALLOUT[tone];
  return (
    <div className="card flex flex-wrap items-start gap-3 !py-3" role={tone === 'critical' ? 'alert' : undefined}>
      <Icon size={18} className={`mt-0.5 shrink-0 ${color}`} aria-hidden />
      <div className="min-w-[14rem] flex-1 text-[13px]">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className="text-muted">{children}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Empty({ icon: Icon, title, children, action }: { icon?: LucideIcon; title?: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
      {Icon && <span className="grid h-10 w-10 place-items-center rounded-lg border border-line bg-panel-2 text-muted"><Icon size={20} aria-hidden /></span>}
      {title && <div className="font-medium">{title}</div>}
      {children && <p className="max-w-sm text-[13px] text-muted">{children}</p>}
      {action && <div className="mt-1 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export const Skeleton = ({ className = 'h-24' }: { className?: string }) => <div className={`skeleton ${className}`} aria-busy="true" aria-label="Loading" />;

export function Segmented<T extends string | number>({ options, value, onChange, label }: {
  options: readonly (readonly [T, ReactNode])[]; value: T; onChange: (value: T) => void; label: string;
}) {
  return (
    <div className="inline-flex max-w-full gap-0.5 overflow-x-auto rounded-full border border-line bg-panel-2 p-0.5" role="tablist" aria-label={label}>
      {options.map(([key, text]) => (
        <button key={String(key)} type="button" role="tab" aria-selected={value === key} onClick={() => onChange(key)}
          className={`flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-medium transition-colors ${value === key ? 'bg-panel text-ink shadow-sm' : 'text-muted hover:text-ink'}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (value: boolean) => void; label: string; description?: string; disabled?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-1.5">
      <span className="min-w-0"><span className="block text-[13px] font-medium">{label}</span>{description && <span className="block text-xs text-muted">{description}</span>}</span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden className={`mt-0.5 h-5 w-9 shrink-0 rounded-full p-0.5 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-accent ${checked ? 'bg-accent' : 'bg-line-strong'}`}>
        <span className={`block h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-4' : ''}`} />
      </span>
    </label>
  );
}

/** Whether the current connection method supports a feature. */
export function useCan() {
  const { live } = useStore();
  return (name: string) => !!live.status?.connected && live.status.capabilities[name]?.available !== false;
}

/** Says why features are missing on this connection; renders nothing otherwise. */
export function Unavailable({ names }: { names: string[] }) {
  const { live } = useStore();
  const status = live.status;
  if (!status?.connected) return null;
  const reasons = [...new Set(names.map((n) => status.capabilities[n]).filter((c) => c && !c.available).map((c) => c.reason))];
  if (!reasons.length) return null;
  return (
    <Callout tone="warning" title={`Not available through ${status.via.name}`}>
      <ul className="list-disc pl-4">{reasons.map((r) => <li key={r}>{r}</li>)}</ul>
    </Callout>
  );
}

/** Explains why controls are greyed out. */
export function Disconnected() {
  const { live } = useStore();
  if (!live.status || live.status.connected) return null;
  return <Callout tone="warning" title="Printer not connected">Controls are disabled until the printer (or the simulator) is connected.</Callout>;
}

export function PlateBanner() {
  const { live, act } = useStore();
  const status = live.status;
  if (!status?.connected || status.telemetry.busy || live.plate_clear) return null;
  return (
    <Callout tone="warning" title="Build plate not confirmed clear"
      actions={<>
        <BedClear start="unsure" label="Not sure: clear the bed" />
        <button className="btn-primary" onClick={() => act('/plate/clear', {}, { success: 'Plate confirmed clear' })}>I checked: the plate is clear</button>
      </>}>
      Remove any printed part, then confirm. If the queue is running, confirming starts the next job.
    </Callout>
  );
}

export function Progress({ percent, label = 'Progress' }: { percent: number; label?: string }) {
  const clamped = Math.min(100, Math.max(0, percent));
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-label={label} aria-valuenow={clamped} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function CameraView({ fill = false }: { fill?: boolean }) {
  const { live } = useStore();
  const [on, setOn] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState<number | null>(null);
  const status = live.status;
  const capability = status?.capabilities.camera;
  const why = !status?.configured ? 'No printer configured.' : !status.connected ? 'Camera offline: the printer is not connected.'
    : capability && !capability.available ? capability.reason : null;
  if (why) return <Empty icon={VideoOff}>{why}</Empty>;
  const broken = failed === attempt;
  return (
    <div className={fill ? 'flex h-full min-h-0 flex-col' : ''}>
      <div className={`relative grid place-items-center overflow-hidden rounded-lg bg-black ${fill ? 'aspect-video xl:aspect-auto xl:min-h-40 xl:flex-1' : 'aspect-video'}`}>
        {on && !broken ? (
          <img key={attempt} src={(window as { demoCameraImage?: string }).demoCameraImage ?? `/api/camera/stream?n=${attempt}`} alt="Printer camera"
            className="absolute inset-0 h-full w-full object-contain" onError={() => setFailed(attempt)} />
        ) : (
          <span className="flex flex-col items-center gap-2 text-xs text-zinc-400"><VideoOff size={20} aria-hidden />{broken ? 'Camera stream unavailable' : 'Camera off'}</span>
        )}
        {status!.simulated && on && !broken && <span className="absolute left-2 top-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300">Simulated placeholder</span>}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted">
        <span>{status!.simulated ? 'A still image, not a camera' : 'About one frame per second'}</span>
        <span className="flex gap-1.5">
          <button className="btn-ghost !h-7" onClick={() => { setOn(true); setAttempt((n) => n + 1); }}>Reconnect</button>
          <button className="btn-ghost !h-7" onClick={() => setOn(!on)}>{on ? 'Stop' : 'Start'}</button>
        </span>
      </div>
    </div>
  );
}
