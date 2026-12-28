// Shared night palette: the ONE place the night colours are defined (card m02).
// Sky, fog and every other night material import from here. Do not hardcode these colours elsewhere.
// Hex numbers (0xRRGGBB) for three.js.

export const skyTop = 0x1a0f3d;       // deep blue-violet zenith
export const skyMid = 0x3a1d5c;       // violet band, mid-sky
export const horizonGlow = 0xff9a3c;  // warm amber at the horizon
// Fog is literally the horizon glow: same number, so the city fades into the glow and cannot drift.
export const fogColor = horizonGlow;
export const roadBase = 0x2a2a33;     // dark wet asphalt
export const litWarmWhite = 0xfff1d6; // lit windows, warm white
export const litCyan = 0x3ef0ff;      // lit windows / signs, cyan
export const litMagenta = 0xff33cc;   // lit windows / signs, magenta
