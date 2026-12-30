import { FileUp, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Dropzone } from '../components/Dropzone';
import { PlateCard } from '../components/PlateCard';
import { Card, Page, PlateBanner, Unavailable } from '../components/ui';
import type { LibraryFile } from '../lib/types';

export default function Upload() {
  const [uploaded, setUploaded] = useState<LibraryFile[]>([]);
  return (
    <Page title="Prepare / Upload" description="Add sliced files, check them, then print or queue." actions={<Link className="btn" to="/library">Open library</Link>}>
      <PlateBanner />
      <Unavailable names={['file_upload', 'print_start']} />
      <Dropzone onUploaded={(file) => setUploaded((all) => [file, ...all.filter((f) => f.id !== file.id)])}>
        {(busy) => (
          <div className="py-10">
            {busy ? <LoaderCircle size={28} className="mx-auto animate-spin text-accent" aria-hidden /> : <FileUp size={28} className="mx-auto text-muted" aria-hidden />}
            <div className="mt-3 font-semibold">{busy ? 'Reading file…' : 'Drop sliced .gcode.3mf files here, or click to choose'}</div>
            <p className="mt-1 text-[13px] text-muted">In Bambu Studio or OrcaSlicer: slice, then “Export plate sliced file”. The file is stored and sent unmodified.</p>
          </div>
        )}
      </Dropzone>
      {uploaded.map((file) => (
        <Card key={file.id} title={file.name}>
          <div className="grid gap-3 2xl:grid-cols-2">{file.meta.plates.map((p) => <PlateCard key={p.index} file={file} plate={p} />)}</div>
        </Card>
      ))}
    </Page>
  );
}
