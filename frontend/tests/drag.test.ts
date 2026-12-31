import { describe, expect, it } from 'vitest';
import { dragDistance, MAX_DRAG } from '../src/lib/drag';

describe('dragging the printer diagram', () => {
  it('moves only the axis being dragged, in the direction drawn', () => {
    expect(dragDistance('x', 12.2, 40)).toBe(12);
    expect(dragDistance('y', 40, 12.3)).toBe(12.5);  // down the screen brings the bed forward
    expect(dragDistance('z', 0, -8)).toBe(8);        // up raises the head
  });

  it('ignores wobbles and never exceeds one jog', () => {
    expect(dragDistance('x', 0.6, 0)).toBe(0);
    expect(dragDistance('x', 500, 0)).toBe(MAX_DRAG);
    expect(dragDistance('z', 0, 500)).toBe(-MAX_DRAG);
  });
});
