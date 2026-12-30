import { COLOURS } from './palette';

/** A grid of named colours plus a free picker and hex entry. */
export function Swatches({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  return (
    <div>
      <div className="grid grid-cols-8 gap-1.5">
        {COLOURS.map(([name, hex]) => (
          <button key={hex} type="button" title={name} aria-label={name} aria-pressed={value.toLowerCase() === hex.toLowerCase()}
            className={`aspect-square cursor-pointer rounded-lg border border-black/20 transition hover:scale-110 ${value.toLowerCase() === hex.toLowerCase() ? 'ring-2 ring-accent ring-offset-2 ring-offset-panel' : ''}`}
            style={{ background: hex }} onClick={() => onChange(hex)} />
        ))}
      </div>
      <div className="mt-2 flex items-center gap-2 text-sm">
        <input type="color" aria-label="Custom colour" className="h-9 w-12 cursor-pointer rounded-lg border border-line bg-field" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} />
        <input className="field w-28 font-mono" aria-label="Hex colour" defaultValue={value} key={value}
          onBlur={(e) => /^#?[0-9a-f]{6}$/i.test(e.target.value) && onChange('#' + e.target.value.replace('#', '').toUpperCase())}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      </div>
    </div>
  );
}
