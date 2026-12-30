import { describe, expect, it } from 'vitest';
import type { Tray } from '../src/lib/types';
import { matchSlots } from '../src/studio/match';

const tray = (id: number, material: string | null, color: string): Tray => ({ id, label: `slot ${id}`, material, name: null, color, nozzle_min: null, nozzle_max: null });
const slots = [tray(0, 'PLA', '#FF0000'), tray(1, 'PLA', '#0000FF'), tray(2, 'PETG', '#00FF00'), tray(3, null, '#00FF00')];

describe('slot matching', () => {
  it('pairs by material and closest colour, one slot each', () => {
    expect(matchSlots([{ id: 1, material: 'PLA', color: '#0000EE' }, { id: 2, material: 'PLA', color: '#0000FF' }], slots)).toEqual({ 2: 1, 1: 0 });
  });
  it('never guesses across materials or into unknown slots', () => {
    expect(matchSlots([{ id: 1, material: 'ABS', color: '#00FF00' }], slots)).toEqual({ 1: -1 });
  });
});
