import { lazy, Suspense, useState } from 'react';
import type { PreviewState } from '../lib/playback';
import type { Telemetry, Tray } from '../lib/types';
import { AmsUnit } from './AmsLite';
import { PrinterArt } from './PrinterArt';

const Scene = lazy(() => import('./Printer3DScene'));

export interface Printer3DProps {
  t?: Telemetry | null;
  online: boolean;
  /** 'ams' draws the spool holder alone. */
  view?: 'printer' | 'ams';
  onPick?: (tray: Tray) => void;
  preview?: PreviewState | null;
  className?: string;
}

/** The 3D model, or the flat drawing where the browser cannot do WebGL. */
export function Printer3D(props: Printer3DProps) {
  const [failed, setFailed] = useState(false);
  const flat = props.view === 'ams'
    ? (
      <svg viewBox="-110 -108 220 244" className={props.className} role="img" aria-label="AMS lite">
        <AmsUnit x={0} y={0} trays={props.t?.trays ?? []} active={props.t?.active_tray ?? null} onPick={props.onPick} />
      </svg>
    )
    : <PrinterArt t={props.t} online={props.online} className={props.className} />;
  if (failed) return flat;
  return <Suspense fallback={flat}><Scene {...props} onFail={() => setFailed(true)} /></Suspense>;
}
