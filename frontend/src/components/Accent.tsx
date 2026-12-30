import { useState } from 'react';

const ACCENTS: [string, string][] = [['emerald', '#10b981'], ['blue', '#3b82f6'], ['violet', '#8b5cf6'], ['pink', '#ec4899'], ['orange', '#f97316']];

export function applyAccent(name: string) {
  document.documentElement.dataset.accent = name;
  try { localStorage.setItem('accent', name); } catch { /* not persisted */ }
}
try { applyAccent(localStorage.getItem('accent') ?? 'emerald'); } catch { /* default */ }

export function AccentPicker() {
  const [current, setCurrent] = useState(document.documentElement.dataset.accent ?? 'emerald');
  return (
    <div className="flex justify-center gap-2" role="group" aria-label="App colour">
      {ACCENTS.map(([name, hex]) => (
        <button key={name} aria-label={`${name} theme`} aria-pressed={current === name} title={`${name} theme`}
          className={`h-5 w-5 cursor-pointer rounded-full transition hover:scale-125 ${current === name ? 'ring-2 ring-ink ring-offset-2 ring-offset-panel' : ''}`}
          style={{ background: hex }} onClick={() => { applyAccent(name); setCurrent(name); }} />
      ))}
    </div>
  );
}
