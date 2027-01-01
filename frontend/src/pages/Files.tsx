import { ArrowUpDown, Download, FolderPlus, LayoutGrid, List, LoaderCircle, Pencil, Search, Trash2, Upload, X, Library as LibraryIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Dropzone } from '../components/Dropzone';
import { PlateCard } from '../components/PlateCard';
import { Thumb } from '../components/Thumb';
import { Badge, Card, Empty, Page, Segmented, Skeleton } from '../components/ui';
import { duration, value, when } from '../lib/format';
import { useStore } from '../lib/store';
import { stored, write } from '../lib/theme';
import type { LibraryFile } from '../lib/types';
import { useData } from '../lib/useData';

interface Listing { files: LibraryFile[]; folders: { id: number; name: string }[] }

const SORTS = {
  newest: ['Newest', (a: LibraryFile, b: LibraryFile) => b.uploaded_at - a.uploaded_at],
  name: ['Name', (a: LibraryFile, b: LibraryFile) => a.name.localeCompare(b.name)],
  time: ['Print time', (a: LibraryFile, b: LibraryFile) => (a.meta.plates[0].print_seconds ?? 0) - (b.meta.plates[0].print_seconds ?? 0)],
  filament: ['Filament used', (a: LibraryFile, b: LibraryFile) => (a.meta.plates[0].weight_g ?? 0) - (b.meta.plates[0].weight_g ?? 0)],
  printed: ['Times printed', (a: LibraryFile, b: LibraryFile) => b.print_count - a.print_count],
} as const;

const materialsOf = (f: LibraryFile) => [...new Set(f.meta.plates.flatMap((p) => p.filaments.map((x) => x.material ?? '')).filter(Boolean))];
const colours = (f: LibraryFile) => f.meta.plates[0].filaments.map((x) => x.color);

function Meta({ file }: { file: LibraryFile }) {
  const first = file.meta.plates[0];
  return (
    <>
      <span>{duration(first.print_seconds)}</span><span>{value(first.weight_g, ' g')}</span><span>{value(first.nozzle_diameter, ' mm')}</span>
      <span>{materialsOf(file).join(' + ') || '—'}</span>
    </>
  );
}

function Status({ file }: { file: LibraryFile }) {
  if (file.meta.plates.some((p) => p.errors.length)) return <Badge tone="critical">Incompatible</Badge>;
  if (file.printed_failed) return <Badge tone="warning">{file.printed_ok} ok · {file.printed_failed} failed</Badge>;
  if (file.printed_ok) return <Badge tone="good">Printed {file.printed_ok}×</Badge>;
  if (file.simulated_ok + file.simulated_failed) return <Badge>Simulated only</Badge>;
  return <Badge>New</Badge>;
}

function Details({ file, folders, close, reload }: { file: LibraryFile; folders: Listing['folders']; close: () => void; reload: () => void }) {
  const { act, confirm } = useStore();
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    const keys = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [close]);
  return (
    <>
      <div className="fixed inset-0 z-30 bg-black/40" onClick={close} />
      <aside className="drawer-enter fixed inset-y-0 right-0 z-30 flex w-full max-w-xl flex-col border-l border-line bg-panel" role="dialog" aria-label={file.name}>
        <header className="flex items-start gap-2 border-b border-line p-4">
          <div className="min-w-0 flex-1">
            {name !== null ? (
              <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (await act(`/files/${file.id}`, { name }, { method: 'PATCH' })) { setName(null); reload(); } }}>
                <input className="field min-w-0 flex-1" autoFocus aria-label="File name" value={name} onChange={(e) => setName(e.target.value)} />
                <button className="btn-primary">Save</button><button type="button" className="btn" onClick={() => setName(null)}>Cancel</button>
              </form>
            ) : <h2 className="break-words text-base font-semibold">{file.name}</h2>}
            <p className="text-xs text-muted">Added {when(file.uploaded_at)} · {file.meta.plates.length} plate(s) · {(file.size / 1048576).toFixed(1)} MB{file.last_printed ? ` · last printed ${when(file.last_printed)}` : ''}</p>
          </div>
          <button className="btn-ghost btn-icon" aria-label="Close details" onClick={close}><X size={16} /></button>
        </header>
        <div className="flex-1 space-y-3 overflow-y-auto p-4">{file.meta.plates.map((p) => <PlateCard key={p.index} file={file} plate={p} />)}</div>
        <footer className="flex flex-wrap items-center gap-2 border-t border-line p-3">
          <button className="btn" onClick={() => setName(file.name)}><Pencil size={14} aria-hidden />Rename</button>
          <select className="field" aria-label="Move to folder" value={file.folder_id ?? ''} onChange={async (e) => { await act(`/files/${file.id}`, { folder_id: e.target.value ? Number(e.target.value) : null }, { method: 'PATCH' }); reload(); }}>
            <option value="">Unfiled</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
          <a className="btn" href={`/api/files/${file.id}/download`}><Download size={14} aria-hidden />Download</a>
          <button className="btn-danger ml-auto" onClick={async () => { if (await confirm(`Delete ${file.name} from the library?`)) { if (await act(`/files/${file.id}`, {}, { method: 'DELETE' })) close(); reload(); } }}><Trash2 size={14} aria-hidden />Delete</button>
        </footer>
      </aside>
    </>
  );
}

export default function Library() {
  const { act, confirm } = useStore();
  const { data, reload } = useData<Listing>('/files');
  const [search, setSearch] = useState('');
  const [folder, setFolder] = useState('all');
  const [filter, setFilter] = useState('all');
  const [material, setMaterial] = useState('all');
  const [sort, setSort] = useState<keyof typeof SORTS>('newest');
  const [view, setView] = useState<'grid' | 'list'>(() => (stored('library-view') === 'list' ? 'list' : 'grid'));
  const [open, setOpen] = useState<number | null>(null);
  const [newFolder, setNewFolder] = useState<string | null>(null);

  const materials = [...new Set(data?.files.flatMap(materialsOf) ?? [])].sort();
  const files = data?.files.filter((f) => {
    const text = `${f.name} ${materialsOf(f).join(' ')} ${f.meta.plates.flatMap((p) => p.objects.map((o) => o.name)).join(' ')}`.toLowerCase();
    return text.includes(search.toLowerCase())
      && (folder === 'all' || String(f.folder_id ?? '') === folder)
      && (material === 'all' || materialsOf(f).includes(material))
      && (filter === 'all' || (filter === 'never' ? !f.print_count : filter === 'failed' ? f.printed_failed > 0 : f.printed_ok > 0));
  }).sort(SORTS[sort][1]);
  const selected = data?.files.find((f) => f.id === open);

  const upload = (
    <Dropzone onUploaded={(f) => { reload(); setOpen(f.id); }} className="!border-0" button={false}>
      {(busy) => <span className="btn-primary pointer-events-none">{busy ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Upload size={14} aria-hidden />}{busy ? 'Reading…' : 'Upload'}</span>}
    </Dropzone>
  );

  return (
    <Page title="Library" description={data ? `${data.files.length} file${data.files.length === 1 ? '' : 's'}` : undefined} actions={upload}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-2.5 text-muted" aria-hidden />
          <input className="field w-full !pl-8" placeholder="Search name, material or object" aria-label="Search the library" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="field" value={folder} onChange={(e) => setFolder(e.target.value)} aria-label="Folder">
          <option value="all">All folders</option><option value="">Unfiled</option>
          {data?.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        <select className="field" value={material} onChange={(e) => setMaterial(e.target.value)} aria-label="Material">
          <option value="all">Any material</option>{materials.map((m) => <option key={m}>{m}</option>)}
        </select>
        <select className="field" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter">
          <option value="all">Any history</option><option value="never">Never printed</option><option value="ok">Printed successfully</option><option value="failed">Has failures</option>
        </select>
        <label className="flex items-center gap-1.5"><ArrowUpDown size={14} className="text-muted" aria-hidden />
          <select className="field" value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORTS)} aria-label="Sort by">
            {Object.entries(SORTS).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <Segmented label="View" value={view} onChange={(v) => { setView(v); write('library-view', v); }} options={[['grid', <><LayoutGrid size={14} aria-hidden /><span className="sr-only">Grid</span></>], ['list', <><List size={14} aria-hidden /><span className="sr-only">List</span></>]]} />
        {newFolder === null ? <button className="btn-ghost" onClick={() => setNewFolder('')}><FolderPlus size={14} aria-hidden />New folder</button> : (
          <form className="flex gap-1.5" onSubmit={async (e) => { e.preventDefault(); if (await act('/folders', { name: newFolder })) { setNewFolder(null); reload(); } }}>
            <input className="field w-32" autoFocus required aria-label="Folder name" placeholder="Folder name" value={newFolder} onChange={(e) => setNewFolder(e.target.value)} />
            <button className="btn">Create</button><button type="button" className="btn-ghost btn-icon" aria-label="Cancel new folder" onClick={() => setNewFolder(null)}><X size={14} /></button>
          </form>
        )}
        {folder !== 'all' && folder !== '' && (
          <button className="btn-danger" onClick={async () => { if (await confirm('Delete this folder? Files stay in the library.')) { await act(`/folders/${folder}`, {}, { method: 'DELETE' }); setFolder('all'); reload(); } }}>Delete folder</button>
        )}
      </div>

      {!files ? <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-56" />)}</div> : !files.length ? (
        <Card><Empty icon={LibraryIcon} title={data!.files.length ? 'No files match' : 'Your library is empty'}>
          {data!.files.length ? 'Try a different search or filter.' : 'Upload a sliced .gcode.3mf file to start. It stays on this computer.'}
        </Empty></Card>
      ) : view === 'grid' ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,13.5rem),1fr))] gap-3">
          {files.map((f) => (
            <li key={f.id}>
              <button className="group flex w-full cursor-pointer flex-col overflow-hidden rounded-[22px] border border-line bg-panel text-left transition-colors hover:border-line-strong" onClick={() => setOpen(f.id)}>
                <span className="relative block w-full">
                  <Thumb file={f} plate={f.meta.plates[0]} className="aspect-[4/3] w-full !rounded-none" />
                  <span className="absolute bottom-2 left-2 flex -space-x-1">{colours(f).map((c, i) => <i key={i} className="h-3.5 w-3.5 rounded-full border-2 border-panel" style={{ background: c ?? 'var(--line-strong)' }} />)}</span>
                </span>
                <span className="block w-full border-t border-line p-3">
                  <span className="block truncate text-[13px] font-medium" title={f.name}>{f.name}</span>
                  <span className="mt-0.5 flex gap-2 text-xs tabular-nums text-muted [&>span]:truncate"><Meta file={f} /></span>
                  <span className="mt-2 block"><Status file={f} /></span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Card className="overflow-hidden !p-0">
          <ul className="divide-rows">
            {files.map((f) => (
              <li key={f.id}>
                <button className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left hover:bg-panel-2" onClick={() => setOpen(f.id)}>
                  <Thumb file={f} plate={f.meta.plates[0]} className="h-11 w-11 shrink-0" />
                  <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium">{f.name}</span><span className="block text-xs text-muted">{when(f.uploaded_at)} · {f.meta.plates.length} plate(s)</span></span>
                  <span className="hidden w-80 grid-cols-4 gap-2 text-xs tabular-nums text-muted md:grid [&>span]:truncate"><Meta file={f} /></span>
                  <Status file={f} />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {selected && <Details key={selected.id} file={selected} folders={data!.folders} close={() => setOpen(null)} reload={reload} />}
    </Page>
  );
}
