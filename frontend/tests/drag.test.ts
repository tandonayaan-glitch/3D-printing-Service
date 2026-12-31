import { describe, expect, it } from 'vitest';
import { dragDistance, project, SCALE, TRAVEL } from '../src/lib/drag';

describe('dragging the printer diagram', () => {
  it('moves only the axis being dragged, in the direction drawn', () => {
    expect(dragDistance('x', 12.2, 40)).toBe(12);
    expect(dragDistance('z', 0, -9)).toBe(10); // up raises the head
    // Y runs front to back: down and to the left brings the bed forward.
    expect(dragDistance('y', -SCALE.depthX * 40, SCALE.depthY * 40)).toBe(40);
    expect(dragDistance('y', SCALE.depthX * 40, -SCALE.depthY * 40)).toBe(-40);
  });

  it('allows long moves but never past the travel', () => {
    expect(dragDistance('x', 200, 0)).toBe(200);
    expect(dragDistance('x', 0.6, 0)).toBe(0);
    expect(dragDistance('x', 900, 0)).toBe(TRAVEL);
    expect(dragDistance('x', 200, 0, 100)).toBe(156);
    expect(dragDistance('x', -200, 0, 100)).toBe(-100);
  });

  it('draws depth up and to the right', () => {
    const [x0, y0] = project(0, 0, 0);
    const [x1, y1] = project(0, 100, 0);
    expect(x1).toBeGreaterThan(x0);
    expect(y1).toBeLessThan(y0);
  });
});
