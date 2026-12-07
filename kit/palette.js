// Glasses Studio 8-bit kit: the palette as JS values, for canvas art.
// Same colors as the --px-* tokens in px.css (keep the two in sync).
// Everything is bright enough to emit light on an additive display; black is
// "off" (transparent on the glasses).

export const PAL = {
  black: '#000000',
  white: '#fff1e8',
  gray: '#c2c3c7',
  glass: '#c9f4ff',
  yellow: '#ffec27',
  amber: '#ffa300',
  peach: '#ffccaa',
  pink: '#ff77a8',
  red: '#ff2a5f',
  green: '#00e436',
  blue: '#29adff',
  // Neon set (added for pixel-gallery). Pink and purple lead; purple is the
  // dimmest on glass, so neon art pairs it with near-white cores.
  'neon-pink': '#ff3fd2',
  'neon-purple': '#b45cff',
  'neon-cyan': '#3ff4ff',
  'neon-core': '#fff0fb',
  'neon-orange': '#ff8a3d',
  // Muted light tones (added for CIGARETTE): read as white-ish without
  // reaching near-white, so a brighter accent (an ember) stays the brightest point.
  cream: '#c9bfae',
  paper: '#9a9284',
  smoke: '#8f97a8',
  // Laser set (added for laser-shooter): a pure red (no blue, hue ~0°), a
  // near-white warm core for daylight, hot orange for the burst, and a dim
  // red for the fade. `red` above is a pinkish red; keep it for other art.
  'laser-red': '#ff1a1a',
  'laser-core': '#fff2f2',
  'laser-orange': '#ff6a00',
  'laser-dim': '#7a0800',
  // Deliberately dim tones: read as "fading" light, never used for text.
  'dim-blue': '#1d4f8f',
  'dim-purple': '#4b2a7a',
  'dim-pink': '#7a1f5f',
};

/** Resolve a palette name, or a CSS "var(--px-name)" reference, to a color. */
export function color(c) {
  if (!c) return PAL.black;
  const m = /var\(--px-([a-z-]+)\)/.exec(c);
  if (m) return PAL[m[1]] || PAL.white;
  return PAL[c] || c;
}
