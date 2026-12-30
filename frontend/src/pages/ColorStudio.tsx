import { Box, Paintbrush, Palette } from 'lucide-react';
import { useState } from 'react';
import { Page, Segmented } from '../components/ui';
import AmsPanel from '../studio/AmsPanel';
import PaintTool from '../studio/PaintTool';
import PrintPreview from '../studio/PrintPreview';

type Tab = 'paint' | 'preview' | 'ams';

export default function ColorStudio() {
  const [tab, setTab] = useState<Tab>('paint');
  return (
    <Page title="Colour Studio" description="Paint models, preview sliced plates and set up the AMS lite." actions={
      <Segmented label="Workspace" value={tab} onChange={setTab} options={[
        ['paint', <><Paintbrush size={14} aria-hidden />Paint tool</>],
        ['preview', <><Box size={14} aria-hidden />Print preview</>],
        ['ams', <><Palette size={14} aria-hidden />AMS lite</>],
      ]} />}>
      {tab === 'paint' && <PaintTool />}
      {tab === 'preview' && <PrintPreview />}
      {tab === 'ams' && <AmsPanel />}
    </Page>
  );
}
