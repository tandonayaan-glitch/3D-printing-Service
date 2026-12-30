import { DragEvent, useState } from 'react';
import { Card, Empty, Page, PlateBanner, Unavailable, useCan } from '../components/ui';
import { api } from '../lib/api';
import { duration, value, when } from '../lib/format';
import { useStore } from '../lib/store';
import { matchSlots } from '../studio/match';
import { useData } from '../lib/useData';
import type { LibraryFile, Plate } from '../lib/types';

interface Listing { files: LibraryFile[]; folders: { id: number; name: string }[] }

function PlateCard({ file, plate }: { file: LibraryFile; plate: Plate }) {
  const { live, act } = useStore();
  const t = live.status?.telemetry;
  const [options, setOptions] = useState({ bed_levelling: true, flow_cali: false, vibration_cali: false, timelapse: false, use_ams: false, accept_warnings: false });
  const [chosenMapping, setMapping] = useState<Record<number, number>>({});
  const amsSlots = t?.trays.filter((x) => x.id !== 254) ?? [];
  // Start from the slot with the same material and closest colour.
  const mapping: Record<number, number> = { ...matchSlots(plate.filaments, amsSlots), ...chosenMapping };
  const [copies, setCopies] = useState('1');
  const [forever, setForever] = useState(false);
  const slots = amsSlots;
  const highest = Math.max(1, ...plate.filaments.map((f) => f.id));
  const payload = () => ({
    ...options,
    ams_mapping: options.use_ams ? Array.from({ length: highest }, (_, i) => mapping[i + 1] ?? -1) : [],
  });
  const blocked = plate.errors.length > 0;
  const can = useCan();

  return (
    <div className="flex flex-col gap-4 border-t border-line pt-4 sm:flex-row">
      <div className="grid h-36 w-36 shrink-0 place-items-center overflow-hidden rounded-lg border border-line bg-field">
        {plate.thumbnail
          ? <img src={`/api/files/${file.id}/plates/${plate.index}/thumbnail`} alt={`Plate ${plate.index} preview`} className="h-full w-full object-contain" />
          : <span className="text-xs text-muted">No preview</span>}
      </div>
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-semibold">Plate {plate.index}</div>
        <div className="text-muted">
          {duration(plate.print_seconds)} · {value(plate.weight_g, ' g')} · {value(plate.layers)} layers of {value(plate.layer_height, ' mm')} · {value(plate.nozzle_diameter, ' mm nozzle')}
        </div>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {plate.filaments.map((f) => (
            <span key={f.id} className="chip"><i className="h-2.5 w-2.5 rounded-full" style={{ background: f.color ?? 'transparent' }} />{f.material ?? '?'}{f.used_g !== null && ` · ${f.used_g} g`}</span>
          ))}
        </div>
        {plate.objects.length > 0 && <div className="mt-1 truncate text-xs text-muted">{plate.objects.map((o) => o.name).join(', ')}</div>}
        {plate.errors.map((e) => <p key={e} className="mt-1 text-red-500">✕ {e}</p>)}
        {plate.warnings.map((w) => <p key={w} className="mt-1 text-amber-600 dark:text-amber-400">! {w}</p>)}
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {([['bed_levelling', 'Bed levelling'], ['flow_cali', 'Flow calibration'], ['vibration_cali', 'Vibration calibration'], ['timelapse', 'Timelapse'], ['use_ams', 'Use AMS'], ['accept_warnings', 'Queue may accept warnings']] as const)
            .filter(([k]) => k !== 'use_ams' || slots.length > 0).map(([key, label]) => (
              <label key={key} className="flex items-center gap-1.5"><input type="checkbox" checked={options[key]} onChange={(e) => setOptions({ ...options, [key]: e.target.checked })} />{label}</label>
            ))}
        </div>
        {options.use_ams && plate.filaments.map((f) => (
          <label key={f.id} className="mt-1 flex items-center gap-2">Filament {f.id} ({f.material}) →
            <select className="field" value={mapping[f.id] ?? -1} onChange={(e) => setMapping({ ...mapping, [f.id]: Number(e.target.value) })}>
              <option value={-1}>choose slot</option>
              {slots.map((s) => <option key={s.id} value={s.id}>{s.label}: {s.material ?? 'unknown'}</option>)}
            </select>
          </label>
        ))}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button className="btn-primary" disabled={blocked || !can('print_start') || !can('file_upload') || t?.busy || !!live.transfer}
            onClick={() => act('/print/start', { file_id: file.id, plate: plate.index, options: payload(), plate_confirmed: false, accept_warnings: false }, { confirmKey: 'print', success: 'Print sent to printer' })}>
            {file.print_count ? 'Print again' : 'Print now'}
          </button>
          <span className="ml-2">Copies</span>
          <input className="field w-20 text-right" inputMode="numeric" value={forever ? '∞' : copies} disabled={forever} aria-label="Copies" onChange={(e) => setCopies(e.target.value)} />
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={forever} onChange={(e) => setForever(e.target.checked)} />Repeat forever</label>
          <button className="btn" disabled={blocked} onClick={() => act('/queue', { file_id: file.id, plate: plate.index, copies: forever ? null : Number(copies), options: payload() }, { success: 'Added to queue' })}>Add to queue</button>
        </div>
      </div>
    </div>
  );
}

export function Upload() {
  const { toast } = useStore();
  const [uploaded, setUploaded] = useState<LibraryFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const send = async (list: FileList | null) => {
    setBusy(true);
    for (const item of Array.from(list ?? [])) {
      const form = new FormData();
      form.append('file', item);
      try {
        const result = await api<{ file: LibraryFile; duplicate: boolean }>('POST', '/files', form);
        toast(result.duplicate ? `${item.name} was already in the library` : `${item.name} uploaded`, 'success');
        setUploaded((all) => [result.file, ...all.filter((f) => f.id !== result.file.id)]);
      } catch (error) { toast(`${item.name}: ${(error as Error).message}`, 'error'); }
    }
    setBusy(false);
  };
  const drop = (event: DragEvent) => { event.preventDefault(); setOver(false); send(event.dataTransfer.files); };
  return (
    <Page title="Prepare / Upload">
      <PlateBanner />
      <Unavailable names={['file_upload', 'print_start']} />
      <label onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}
        className={`card block cursor-pointer !border-2 !border-dashed py-20 text-center transition hover:!border-accent ${over ? '!border-accent' : ''}`}>
        <div className="font-semibold">{busy ? 'Reading file…' : 'Drop sliced .gcode.3mf files here, or click to choose'}</div>
        <p className="mt-1 text-sm text-muted">In Bambu Studio or OrcaSlicer: slice, then “Export plate sliced file”. The file is stored and sent unmodified.</p>
        <input type="file" accept=".3mf" multiple className="sr-only" onChange={(e) => { send(e.target.files); e.target.value = ''; }} />
      </label>
      {uploaded.map((file) => (
        <Card key={file.id} title={file.name}>
          <div className="space-y-4">{file.meta.plates.map((p) => <PlateCard key={p.index} file={file} plate={p} />)}</div>
        </Card>
      ))}
    </Page>
  );
}

export default function Library() {
  const { act, confirm } = useStore();
  const { data, reload } = useData<Listing>('/files');
  const [search, setSearch] = useState('');
  const [folder, setFolder] = useState('all');
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState<number | null>(null);
  const [newFolder, setNewFolder] = useState('');
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);

  const files = data?.files.filter((f) => {
    const materials = f.meta.plates.flatMap((p) => p.filaments.map((x) => x.material ?? ''));
    const text = `${f.name} ${materials.join(' ')} ${f.meta.plates.flatMap((p) => p.objects.map((o) => o.name)).join(' ')}`.toLowerCase();
    return text.includes(search.toLowerCase())
      && (folder === 'all' || String(f.folder_id ?? '') === folder)
      && (filter === 'all' || (filter === 'never' ? !f.print_count : filter === 'failed' ? f.printed_failed > 0 : f.printed_ok > 0));
  });

  return (
    <Page title="Library">
      <div className="card flex flex-wrap items-center gap-2 text-sm">
        <input className="field flex-1" placeholder="Search name, material or object" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="field" value={folder} onChange={(e) => setFolder(e.target.value)} aria-label="Folder">
          <option value="all">All folders</option><option value="">Unfiled</option>
          {data?.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        <select className="field" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter">
          <option value="all">Any history</option><option value="never">Never printed</option><option value="ok">Printed successfully</option><option value="failed">Has failures</option>
        </select>
        <input className="field w-36" placeholder="New folder" value={newFolder} onChange={(e) => setNewFolder(e.target.value)} />
        <button className="btn" disabled={!newFolder.trim()} onClick={async () => { if (await act('/folders', { name: newFolder })) { setNewFolder(''); reload(); } }}>Create</button>
        {folder !== 'all' && folder !== '' && (
          <button className="btn-danger" onClick={async () => { if (await confirm('Delete this folder? Files stay in the library.')) { await act(`/folders/${folder}`, {}, { method: 'DELETE' }); setFolder('all'); reload(); } }}>Delete folder</button>
        )}
      </div>
      {files?.length === 0 && <Empty>No files match.</Empty>}
      {files?.map((file) => {
        const first = file.meta.plates[0];
        return (
          <div key={file.id} className="card">
            <div className="flex flex-wrap items-center gap-3">
              <div className="grid h-16 w-16 place-items-center overflow-hidden rounded border border-line bg-field">
                {first.thumbnail && <img src={`/api/files/${file.id}/plates/${first.index}/thumbnail`} alt="" className="h-full w-full object-contain" />}
              </div>
              <div className="min-w-0 flex-1">
                {renaming?.id === file.id ? (
                  <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (await act(`/files/${file.id}`, { name: renaming.name }, { method: 'PATCH' })) { setRenaming(null); reload(); } }}>
                    <input className="field flex-1" autoFocus value={renaming.name} onChange={(e) => setRenaming({ id: file.id, name: e.target.value })} />
                    <button className="btn-primary">Save</button><button type="button" className="btn" onClick={() => setRenaming(null)}>Cancel</button>
                  </form>
                ) : <div className="truncate font-medium">{file.name}</div>}
                <div className="text-xs text-muted">
                  {when(file.uploaded_at)} · {file.meta.plates.length} plate(s) · {duration(first.print_seconds)} · {value(first.weight_g, ' g')} · {value(first.nozzle_diameter, ' mm')} / {value(first.layer_height, ' mm layers')}
                </div>
                <div className="text-xs">✓ {file.printed_ok} · ✕ {file.printed_failed}{(file.simulated_ok + file.simulated_failed > 0) && <span className="text-muted"> · simulated ✓ {file.simulated_ok} ✕ {file.simulated_failed}</span>}</div>
              </div>
              <button className="btn" onClick={() => setOpen(open === file.id ? null : file.id)}>{open === file.id ? 'Close' : 'Print / queue'}</button>
              <button className="btn" onClick={() => setRenaming({ id: file.id, name: file.name })}>Rename</button>
              <select className="field" aria-label="Move to folder" value={file.folder_id ?? ''} onChange={async (e) => { await act(`/files/${file.id}`, { folder_id: e.target.value ? Number(e.target.value) : null }, { method: 'PATCH' }); reload(); }}>
                <option value="">Unfiled</option>{data?.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
              <a className="btn" href={`/api/files/${file.id}/download`}>Download</a>
              <button className="btn-danger" onClick={async () => { if (await confirm(`Delete ${file.name} from the library?`)) { await act(`/files/${file.id}`, {}, { method: 'DELETE' }); reload(); } }}>Delete</button>
            </div>
            {open === file.id && <div className="mt-4 space-y-4">{file.meta.plates.map((p) => <PlateCard key={p.index} file={file} plate={p} />)}</div>}
          </div>
        );
      })}
    </Page>
  );
}
