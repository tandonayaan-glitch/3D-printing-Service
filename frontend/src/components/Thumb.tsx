import { Box } from 'lucide-react';
import type { LibraryFile, Plate } from '../lib/types';

/** The slicer's picture of a plate, or a placeholder tinted with its first filament. */
export function Thumb({ file, plate, className = '' }: { file: LibraryFile; plate: Plate; className?: string }) {
  return (
    <div className={`grid place-items-center overflow-hidden rounded-lg bg-panel-2 ${className}`}>
      {plate.thumbnail
        ? <img src={`/api/files/${file.id}/plates/${plate.index}/thumbnail`} alt={`Plate ${plate.index} preview`} loading="lazy" className="h-full w-full object-contain p-1" />
        : <Box size={36} strokeWidth={1.25} style={{ color: plate.filaments[0]?.color ?? 'var(--muted)' }} aria-label="No preview" />}
    </div>
  );
}
