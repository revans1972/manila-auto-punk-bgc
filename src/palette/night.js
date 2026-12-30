// Shared night palette: the ONE place the night colours are defined (card m02).
// Sky, fog and every other night material import from here. Do not hardcode these colours elsewhere.
// Hex numbers (0xRRGGBB) for three.js.

export const skyTop = 0x080e24;       // deep blue-violet zenith
export const skyMid = 0x131c3a;       // violet band, mid-sky
export const horizonGlow = 0x8a5232;  // warm amber at the horizon
// Fog is literally the horizon glow: same number, so the city fades into the glow and cannot drift.
export const fogColor = horizonGlow;
export const roadBase = 0x2a2a33;     // dark wet asphalt
export const litWarmWhite = 0xfff1d6; // lit windows, warm white
export const litCyan = 0x3ef0ff;      // lit windows / signs, cyan
export const litMagenta = 0xff33cc;   // lit windows / signs, magenta

// Day-cycle fields (card m02b). Every palette file exports the same names; daycycle.js blends them.
export const fogNear = 160, fogFar = 1000;
export const hemiSky = 0xdff3ff, hemiGround = 0x5a4a3a, hemiInt = 1.2;
export const lightColor = 0xfff1d6, lightInt = 1.0;                   // moon/sun directional light
export const facadeColor = 0x080710;   // wall tint (windows are separate, see lightsOn)
export const discColor = 0xe8ecff;     // colour of the sun/moon disc when it is up (moon at night)
export const stars = 1;                // 0..1 star opacity
export const lights = 1;               // 0..1 lightsOn() value at this keyframe
export const worldShade = 0x7480a8;   // multiplies ground, road, pavement and park colours (registerTint)
