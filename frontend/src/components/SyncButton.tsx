import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useStore } from '../lib/store';

/** Ask the printer for everything again: spools, nozzle, temperatures, firmware. */
export function SyncButton() {
  const { live, act } = useStore();
  const [busy, setBusy] = useState(false);
  return (
    <button className="btn" disabled={busy || !live.status?.connected} title="Ask the printer for spools, nozzle and status again" aria-label="Sync with printer"
      onClick={async () => { setBusy(true); await act('/printer/sync'); setBusy(false); }}>
      <RefreshCw size={14} className={busy ? 'animate-spin' : ''} aria-hidden /><span className="hidden sm:inline">Sync</span>
    </button>
  );
}
