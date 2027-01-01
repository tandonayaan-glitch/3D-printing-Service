import { describe, expect, it } from 'vitest';
import { hitPlan } from '../src/lib/clear';

describe('where the tall clear hits', () => {
  it('matches what the server sends', () => {
    expect(hitPlan(200)).toMatchObject({ hit: 180, nozzle: 155, ok: true });
    expect(hitPlan(200, 150)).toMatchObject({ hit: 150, nozzle: 125, ok: true });
    expect(hitPlan(31)).toMatchObject({ hit: 27.9, nozzle: 2.9, ok: true });
  });

  it('refuses heights the rail should not hit at', () => {
    for (const bad of [20, 199, 260]) expect(hitPlan(200, bad).ok).toBe(false);
  });
});
