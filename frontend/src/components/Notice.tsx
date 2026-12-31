import { Check, Info } from 'lucide-react';
import { useStore } from '../lib/store';

/** One quiet confirmation: in the empty part of the top bar, or above the tabs on a phone. */
export function Notice() {
  const { notice } = useStore();
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-16 z-40 flex justify-center px-3 lg:static lg:min-w-0 lg:flex-1">
      {notice && (
        <span className="chip !h-8 max-w-full bg-panel shadow-lg lg:shadow-none" title={notice.message}>
          {notice.level === 'success' ? <Check size={14} className="shrink-0 text-good" aria-hidden /> : <Info size={14} className="shrink-0 text-accent" aria-hidden />}
          <span className="truncate">{notice.message}</span>
          {notice.count > 1 && <b className="tabular-nums">×{notice.count}</b>}
        </span>
      )}
    </div>
  );
}
