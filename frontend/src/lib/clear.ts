/** Where the tall clear will hit, shown as you type. The server (eject.py) decides what is sent. */

/** The X rail is this far above the nozzle tip (Bambu Studio's A1 profile, not measured). */
export const ROD_ABOVE_NOZZLE = 25;
const BEST_HIT = 0.9;  // high up gives the most leverage to tip the part loose

const tenth = (v: number) => Math.round(v * 10) / 10;

export function hitPlan(height: number, custom: number | null = null) {
  const lowest = tenth(Math.max(ROD_ABOVE_NOZZLE + 2, height * 0.5));
  const highest = tenth(height - 2);
  const hit = tenth(custom ?? height * BEST_HIT);
  return { hit, nozzle: tenth(hit - ROD_ABOVE_NOZZLE), lowest, highest, ok: hit >= lowest && hit <= highest };
}
