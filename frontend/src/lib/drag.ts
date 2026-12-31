/** Turning a drag on the printer diagram into one bounded jog. */
export type Axis = 'x' | 'y' | 'z';

/** The server refuses longer jogs. */
export const MAX_DRAG = 50;

/**
 * dx and dy are in diagram units (one unit is one millimetre), y pointing down.
 * X+ moves the head right, Y+ brings the bed forward (down the screen), Z+ raises the head.
 * Small wobbles move nothing.
 */
export function dragDistance(axis: Axis, dx: number, dy: number): number {
  const raw = axis === 'x' ? dx : axis === 'y' ? dy : -dy;
  const rounded = Math.round(raw * 2) / 2;
  if (Math.abs(rounded) < 1) return 0;
  return Math.max(-MAX_DRAG, Math.min(MAX_DRAG, rounded));
}
