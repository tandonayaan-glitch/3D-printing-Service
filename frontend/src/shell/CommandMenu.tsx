import { CornerDownLeft, Search, SunMoon, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toggleTheme } from '../lib/theme';
import { ITEMS } from './nav';

interface Entry { label: string; words: string; icon: LucideIcon; run: () => void }

/** Ctrl/Cmd+K: jump to any page. It never sends anything to the printer. */
export function CommandMenu({ open, close }: { open: boolean; close: () => void }) {
  return open ? <Menu close={close} /> : null;
}

function Menu({ close }: { close: () => void }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const entries: Entry[] = [
    ...ITEMS.map((i) => ({ label: i.label, words: i.words ?? '', icon: i.icon, run: () => void navigate(i.path) })),
    { label: 'Toggle light / dark', words: 'theme appearance', icon: SunMoon, run: toggleTheme },
  ];
  const found = entries.filter((e) => `${e.label} ${e.words}`.toLowerCase().includes(query.trim().toLowerCase()));
  useEffect(() => input.current?.focus(), []);
  const choose = (entry?: Entry) => { if (entry) { entry.run(); close(); } };
  return (
    <div className="fixed inset-0 z-50 bg-black/40 p-4 pt-[12vh]" onMouseDown={close}>
      <div className="popover mx-auto w-full max-w-lg overflow-hidden" role="dialog" aria-modal="true" aria-label="Command menu" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search size={16} className="text-muted" aria-hidden />
          <input ref={input} className="h-11 flex-1 bg-transparent text-sm outline-none" placeholder="Go to…" aria-label="Search pages" value={query}
            onChange={(e) => { setQuery(e.target.value); setIndex(0); }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') close();
              else if (e.key === 'Enter') choose(found[index]);
              else if (e.key === 'ArrowDown') { e.preventDefault(); setIndex(Math.min(found.length - 1, index + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex(Math.max(0, index - 1)); }
            }} />
          <kbd className="chip text-muted">esc</kbd>
        </div>
        <ul className="max-h-80 overflow-y-auto p-1">
          {found.map((e, i) => (
            <li key={e.label}>
              <button className={`flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] ${i === index ? 'bg-panel-2' : ''}`}
                onMouseEnter={() => setIndex(i)} onClick={() => choose(e)}>
                <e.icon size={15} className="text-muted" aria-hidden />{e.label}
                {i === index && <CornerDownLeft size={13} className="ml-auto text-muted" aria-hidden />}
              </button>
            </li>
          ))}
          {!found.length && <li className="px-3 py-6 text-center text-[13px] text-muted">Nothing matches.</li>}
        </ul>
      </div>
    </div>
  );
}
