import { Menu } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { hueOf, ITEMS } from './nav';

/** The phone and tablet taskbar: swipe it sideways. "More" stays at the end. */
const TABS: [string, string][] = [
  ['/', 'Home'], ['/screen', 'Screen'], ['/control', 'Controls'], ['/movement', 'Motion'], ['/ams', 'AMS'], ['/queue', 'Queue'],
  ['/live', 'Live'], ['/library', 'Files'], ['/filament', 'Filament'], ['/ams-options', 'AMS set'], ['/options', 'Print set'],
  ['/calibration', 'Calibrate'], ['/camera', 'Camera'], ['/network', 'Wi-Fi'], ['/readings', 'Details'], ['/colour', 'Studio'],
];

export function TabBar({ more }: { more: () => void }) {
  const { pathname } = useLocation();
  const strip = useRef<HTMLDivElement>(null);
  // Keep the tab of the open page in view.
  useEffect(() => { strip.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [pathname]);
  return (
    <nav aria-label="Quick" className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-panel lg:hidden">
      <div ref={strip} className="flex min-w-0 flex-1 snap-x overflow-x-auto [scrollbar-width:none]">
        {TABS.map(([to, label]) => {
          const Icon = ITEMS.find((i) => i.path === to)!.icon;
          return (
            <NavLink key={to} to={to} end className={({ isActive }) => `flex min-w-16 flex-1 snap-start flex-col items-center gap-1 px-1 py-2 text-[11px] font-medium ${isActive ? 'bg-panel-2 text-ink' : 'text-muted'}`}>
              <Icon size={20} aria-hidden style={{ color: hueOf(to) }} />{label}
            </NavLink>
          );
        })}
      </div>
      <button className="flex min-w-16 cursor-pointer flex-col items-center gap-1 border-l border-line py-2 text-[11px] font-medium text-muted" onClick={more}><Menu size={20} aria-hidden />More</button>
    </nav>
  );
}
