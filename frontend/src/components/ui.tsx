import { ReactNode, useState } from 'react';
import { useStore } from '../lib/store';

export function Card({ title, actions, children, className = '' }: {
  title?: string; actions?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
          <div className="flex flex-wrap gap-2">{actions}</div>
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
      <div className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">{value}</div>
      {sub && <div className="break-words text-xs text-muted">{sub}</div>}
    </div>
  );
}

export const Page = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="mx-auto w-full space-y-5">
    <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
    {children}
  </div>
);

export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="py-6 text-center text-sm text-muted">{children}</p>
);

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
    <div className="card !border-amber-500 text-sm">
      <b>Not available through {status.via.name}:</b>
      <ul className="list-disc pl-5">{reasons.map((r) => <li key={r}>{r}</li>)}</ul>
    </div>
  );
}

export function PlateBanner() {
  const { live, act } = useStore();
  const status = live.status;
  if (!status?.connected || status.telemetry.busy || live.plate_clear) return null;
  return (
    <div className="card flex flex-wrap items-center justify-between gap-3 !border-amber-500">
      <div>
        <div className="font-semibold">Build plate not confirmed clear</div>
        <p className="text-sm text-muted">
          Remove any printed part, then confirm. If the queue is running, confirming starts the next job.
        </p>
      </div>
      <button className="btn-primary" onClick={() => act('/plate/clear', {}, { success: 'Plate confirmed clear' })}>
        I checked: the plate is clear
      </button>
    </div>
  );
}

export function Progress({ percent }: { percent: number }) {
  return (
    <div className="h-2.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.min(100, Math.max(0, percent))}%`, background: 'linear-gradient(90deg, var(--accent), var(--accent-2))' }} />
    </div>
  );
}

export function CameraView({ fill = false }: { fill?: boolean }) {
  const { live } = useStore();
  const [on, setOn] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  if (!live.status?.configured) return <Empty>No printer configured.</Empty>;
  const capability = live.status.capabilities.camera;
  if (live.status.connected && capability && !capability.available) return <Empty>{capability.reason}</Empty>;
  return (
    <div className={fill ? 'flex h-full min-h-0 flex-col' : ''}>
      <div className={`relative grid ${fill ? 'aspect-video xl:aspect-auto xl:min-h-0 xl:flex-1' : 'aspect-video'} place-items-center overflow-hidden rounded-xl border border-line bg-black`}>
        {on && !failed ? (
          <img key={attempt} src={(window as { __CAMERA__?: string }).__CAMERA__ ?? `/api/camera/stream?n=${attempt}`} alt="Printer camera"
            className="absolute inset-0 h-full w-full object-contain" onError={() => setFailed(true)} />
        ) : (
          <span className="text-sm text-gray-300">{failed ? 'Camera stream unavailable' : 'Camera off'}</span>
        )}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted">
        <span>{live.status.simulated ? 'Simulated image' : 'About one frame per second'}</span>
        <span className="flex gap-2">
          <button className="btn" onClick={() => { setFailed(false); setOn(true); setAttempt((n) => n + 1); }}>Reconnect</button>
          <button className="btn" onClick={() => setOn(!on)}>{on ? 'Stop' : 'Start'}</button>
        </span>
      </div>
    </div>
  );
}

/** Circular progress with the percentage in the middle. */
export function Ring({ percent, label }: { percent: number; label: string }) {
  const clamped = Math.min(100, Math.max(0, percent));
  return (
    <div className="relative grid h-32 w-32 shrink-0 place-items-center" role="img" aria-label={`${label} ${clamped}%`}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r="52" fill="none" stroke="var(--line)" strokeWidth="10" />
        <circle cx="60" cy="60" r="52" fill="none" stroke="var(--accent)" opacity={clamped ? 1 : 0} strokeWidth="10" strokeLinecap="round"
          strokeDasharray={`${(clamped / 100) * 326.7} 326.7`} className="transition-all duration-700" />
      </svg>
      <div className="absolute text-center">
        <div className="text-2xl font-bold tabular-nums">{Math.floor(clamped)}%</div>
        <div className="label">{label}</div>
      </div>
    </div>
  );
}
