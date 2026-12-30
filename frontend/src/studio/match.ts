import type { Tray } from '../lib/types';
import { distance } from './palette';

interface Filament { id: number; material: string | null; color: string | null }

/** Give each filament a slot of the same material in the closest colour, without
 *  using a slot twice. Filaments with no free match get -1. */
export function matchSlots(filaments: Filament[], slots: Tray[]): Record<number, number> {
  const pairs = filaments.flatMap((f) => slots
    .filter((s) => s.material && (!f.material || s.material.toUpperCase() === f.material.toUpperCase()))
    .map((s) => ({ f: f.id, s: s.id, d: f.color && s.color ? distance(f.color, s.color) : 0 })))
    .sort((a, b) => a.d - b.d);
  const result: Record<number, number> = Object.fromEntries(filaments.map((f) => [f.id, -1]));
  const used = new Set<number>();
  for (const p of pairs) {
    if (result[p.f] === -1 && !used.has(p.s)) { result[p.f] = p.s; used.add(p.s); }
  }
  return result;
}
