/** Playing a print back in the 3D view. Display only: nothing here talks to the printer. */

/** Extrusion paths as the server sends them: per tool, x0 y0 z x1 y1 z in millimetres. */
export interface Toolpath { tools: Record<string, number[]>; layers: number; layer_step: number; segments: number }

export interface Segment { tool: number; x0: number; y0: number; x1: number; y1: number; z: number }

export interface PreviewState {
  /** Changes when a different print is chosen. */
  id: string;
  /** null plays the built-in sample shape. */
  path: Toolpath | null;
  colours: Record<number, string>;
  /** 0 to 1. */
  progress: number;
}

/** A whole print plays in this long at 1x. */
export const BASE_SECONDS = 60;
export const SPEEDS = [0.5, 1, 2, 4, 8, 16];

/** Bottom to top; within a layer each tool keeps the order it was printed in. */
export function orderSegments(tools: Toolpath['tools']): Segment[] {
  const all: Segment[] = [];
  for (const [tool, p] of Object.entries(tools)) {
    for (let i = 0; i + 5 < p.length; i += 6) all.push({ tool: Number(tool), x0: p[i], y0: p[i + 1], x1: p[i + 3], y1: p[i + 4], z: p[i + 5] });
  }
  return all.sort((a, b) => a.z - b.z);
}

export function advance(progress: number, seconds: number, speed: number): number {
  return Math.min(1, Math.max(0, progress + (seconds * speed) / BASE_SECONDS));
}

/** The share of the segments printed once `layer` of `total` layers are done. */
export function layerProgress(tools: Toolpath['tools'], layer: number, total: number): number {
  const segments = orderSegments(tools);
  if (!segments.length || total <= 0) return 0;
  const limit = (segments[segments.length - 1].z * Math.min(layer, total)) / total + 1e-6;
  return segments.filter((s) => s.z <= limit).length / segments.length;
}
