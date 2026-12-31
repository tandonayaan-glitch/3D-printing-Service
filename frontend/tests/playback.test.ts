import { describe, expect, it } from 'vitest';
import { advance, BASE_SECONDS, orderSegments } from '../src/lib/playback';

describe('print playback', () => {
  it('builds from the bed upwards, whichever tool printed each layer', () => {
    const ordered = orderSegments({ 0: [0, 0, 0.4, 1, 0, 0.4, 0, 0, 0.2, 1, 0, 0.2], 1: [2, 2, 0.2, 3, 2, 0.2] });
    expect(ordered.map((s) => [s.z, s.tool])).toEqual([[0.2, 0], [0.2, 1], [0.4, 0]]);
  });

  it('plays faster at a higher speed and stops at the end', () => {
    expect(advance(0, BASE_SECONDS / 4, 1)).toBeCloseTo(0.25);
    expect(advance(0, BASE_SECONDS / 4, 2)).toBeCloseTo(0.5);
    expect(advance(0.9, BASE_SECONDS, 16)).toBe(1);
  });
});
