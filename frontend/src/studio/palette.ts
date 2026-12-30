export const COLOURS: [string, string][] = [
  ['White', '#F8FAFC'], ['Ivory', '#FEF3C7'], ['Silver', '#CBD5E1'], ['Grey', '#64748B'], ['Charcoal', '#334155'], ['Black', '#111827'],
  ['Red', '#E63946'], ['Crimson', '#B91C1C'], ['Coral', '#FB7185'], ['Pink', '#EC4899'], ['Magenta', '#D946EF'], ['Purple', '#7C3AED'],
  ['Lavender', '#A78BFA'], ['Indigo', '#4338CA'], ['Navy', '#1E3A8A'], ['Blue', '#1D4ED8'], ['Sky', '#38BDF8'], ['Cyan', '#06B6D4'],
  ['Teal', '#0D9488'], ['Mint', '#6EE7B7'], ['Green', '#2BA84A'], ['Forest', '#166534'], ['Lime', '#84CC16'], ['Olive', '#708238'],
  ['Yellow', '#FFD60A'], ['Amber', '#F59E0B'], ['Orange', '#F97316'], ['Bronze', '#B45309'], ['Brown', '#78350F'], ['Skin', '#F1C27D'],
  ['Gold', '#D4AF37'], ['Sand', '#D6BC8B'],
];
export const colourName = (hex: string) => COLOURS.find((c) => c[1].toLowerCase() === hex.toLowerCase())?.[0] ?? hex.toUpperCase();

export const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
export const distance = (a: string, b: string) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]));
