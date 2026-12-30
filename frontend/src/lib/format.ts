export const duration = (seconds: number | null | undefined) => {
  if (seconds === null || seconds === undefined) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
};
export const when = (ts: number | null | undefined) => (ts ? new Date(ts * 1000).toLocaleString() : '—');
export const value = (v: number | string | null | undefined, unit = '') =>
  v === null || v === undefined || v === '' ? '—' : `${v}${unit}`;
/** The printer reports the upload name; show the file's own name. */
export const jobName = (name: string | null | undefined) =>
  name ? name.replace(/_[0-9a-f]{8}$/, '').replaceAll('_', ' ') : 'Unnamed job';
