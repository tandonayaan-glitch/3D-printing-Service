import { SpoolShape } from '../components/AmsLite';

export function Spool({ color, size = 88 }: { color: string | null; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 108 100" aria-hidden>
      <SpoolShape cx={50} cy={50} r={46} color={color} />
    </svg>
  );
}
