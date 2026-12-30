import { Box, Palette, Paintbrush, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Page } from '../components/ui';
import AmsPanel from '../studio/AmsPanel';
import PaintTool from '../studio/PaintTool';
import PrintPreview from '../studio/PrintPreview';

const TABS: [string, LucideIcon, () => React.JSX.Element][] = [['AMS lite', Palette, AmsPanel], ['Print preview', Box, PrintPreview], ['Paint tool', Paintbrush, PaintTool]];

export default function ColorStudio() {
  const [tab, setTab] = useState(0);
  const Current = TABS[tab][2];
  return (
    <Page title="Colour Studio">
      <div className="inline-flex flex-wrap gap-1 rounded-2xl border border-line bg-panel p-1" role="tablist">
        {TABS.map(([label, Icon], i) => (
          <button key={label} role="tab" aria-selected={tab === i} onClick={() => setTab(i)}
            className={`flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${tab === i ? 'bg-accent/15 text-accent' : 'text-muted hover:text-ink'}`}>
            <Icon size={16} aria-hidden />{label}
          </button>
        ))}
      </div>
      <Current />
    </Page>
  );
}
