import { Disconnected, Page } from '../components/ui';
import AmsPanel from '../studio/AmsPanel';

export default function Ams() {
  return (
    <Page title="AMS lite" description="Choose colours, load and unload, and set how the AMS behaves.">
      <Disconnected />
      <AmsPanel />
    </Page>
  );
}
