const SECTOR_PALETTE = ["#16a34a", "#2563eb", "#dc2626", "#d97706", "#9333ea", "#0891b2", "#db2777", "#65a30d", "#ea580c", "#4f46e5", "#0d9488", "#ca8a04"];
/** Suggested color for a new sector: first palette color not already in use (mirrors the server). */
export function nextSectorColor(used: string[]): string {
  const taken = new Set(used.map((c) => c.toLowerCase()));
  return SECTOR_PALETTE.find((c) => !taken.has(c)) ?? SECTOR_PALETTE[used.length % SECTOR_PALETTE.length];
}

function hexToHsl(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const l = (max + min) / 2;
  if (d === 0) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s * 100, l * 100];
}

/**
 * `count` shades of one sector color: same hue, varying lightness.
 * Index 0 (the largest holding) is the darkest and the last is the lightest.
 */
export function shades(hex: string, count: number): string[] {
  if (count <= 0) return [];
  const [h, s] = hexToHsl(hex);
  if (count === 1) return [hex];
  const lo = 30, hi = 72;
  return Array.from({ length: count }, (_, i) => `hsl(${h.toFixed(0)}, ${Math.max(s, 35).toFixed(0)}%, ${(lo + ((hi - lo) * i) / (count - 1)).toFixed(0)}%)`);
}
