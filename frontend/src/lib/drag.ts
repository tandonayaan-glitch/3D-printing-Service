/** Turning a drag on the printer diagram into one jog. */
export type Axis = 'x' | 'y' | 'z';

/** The longest move there is room for. */
export const TRAVEL = 256;

/** Diagram units per millimetre. The view is from the front, a little to the right
 *  and above, so depth runs up and to the right. */
export const SCALE = { x: 1, z: 0.9, depthX: 0.45, depthY: 0.38 };

/** Where a point is drawn: x across, depth away from the front, height up. */
export function project(x: number, depth: number, height: number): [number, number] {
  return [150 + x * SCALE.x + depth * SCALE.depthX, 440 - height * SCALE.z - depth * SCALE.depthY];
}

/**
 * dx and dy are in diagram units, y pointing down. X+ moves the head right, Y+
 * brings the bed forward (towards you, down and left), Z+ raises the head.
 * Small wobbles move nothing. A known position keeps the move inside the travel.
 */
export function dragDistance(axis: Axis, dx: number, dy: number, at: number | null = null): number {
  const { depthX, depthY } = SCALE;
  const raw = axis === 'x' ? dx / SCALE.x : axis === 'z' ? -dy / SCALE.z
    : (dy * depthY - dx * depthX) / (depthX * depthX + depthY * depthY);
  let distance = Math.round(raw * 2) / 2;
  if (Math.abs(distance) < 1) return 0;
  distance = Math.max(-TRAVEL, Math.min(TRAVEL, distance));
  if (at !== null) distance = Math.round((Math.max(0, Math.min(TRAVEL, at + distance)) - at) * 100) / 100;
  return distance;
}
