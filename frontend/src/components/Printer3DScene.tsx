import { useEffect, useRef } from 'react';
import type { Printer3DProps } from './Printer3D';
import { createPrinter, type PrinterModel } from './printerModel';

export default function Printer3DScene({ onFail, ...props }: Printer3DProps & { onFail: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const model = useRef<PrinterModel | null>(null);
  const latest = useRef(props);
  

  useEffect(() => { latest.current = props; });

  useEffect(() => {
    try {
      model.current = createPrinter(host.current!, latest.current.view ?? 'printer', (slot) => {
        const { t, onPick } = latest.current;
        const tray = t?.trays.filter((x) => x.id !== 254)[slot];
        if (tray) onPick?.(tray);
      });
    } catch {
      onFail();
      return;
    }
    return () => { model.current?.dispose(); model.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { model.current?.update(props.t ?? null, props.online); });
  useEffect(() => { model.current?.preview(props.preview ?? null); }, [props.preview]);

  const state = props.online ? props.t?.gcode_state ?? 'state unknown' : 'offline';
  return (
    <div ref={host} role="img" aria-label={props.view === 'ams' ? 'AMS lite, 3D view' : `Printer, ${state}, 3D view`}
      title="Drag to turn" className={`aspect-[5/4] cursor-grab active:cursor-grabbing ${props.online || props.preview ? '' : 'opacity-60'} ${props.className ?? ''}`} />
  );
}
