export function Spool({ color, size = 88 }: { color: string | null; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden>
      <circle cx="50" cy="50" r="47" fill="var(--panel-2)" stroke="var(--line)" strokeWidth="3" />
      <circle cx="50" cy="50" r="33" fill="none" stroke={color ?? 'var(--line)'} strokeWidth="20" />
      {[26, 31, 36, 41].map((r) => <circle key={r} cx="50" cy="50" r={r} fill="none" stroke="#00000030" strokeWidth="0.8" />)}
      <circle cx="50" cy="50" r="13" fill="var(--panel)" stroke="var(--line)" strokeWidth="3" />
      <circle cx="50" cy="50" r="4" fill="var(--line)" />
    </svg>
  );
}
