// Sunset palette, about 18:20 (card m02b, rebuilt look2c). Same export names as night.js.
// look2c: the old one had an orange horizon used as FOG and a pink world tint, so road, walls and air all came out one red. Now: a low sun that is orange and strong
// (the directional light does the warm work and casts long shadows), a BLUE sky fill so shade is cool, a peach horizon, neutral-warm ground.
export const skyTop = 0x2c4f9c, skyMid = 0xcf93a8, horizonGlow = 0xf2a46c;
export const fogColor = horizonGlow;
export const fogNear = 120, fogFar = 900;
export const hemiSky = 0x7fa6f0, hemiGround = 0x5e4c46, hemiInt = 1.5;
export const lightColor = 0xffa457, lightInt = 3.6;
export const facadeColor = 0x76686e;
export const discColor = 0xff8a3a;
export const stars = 0.0;
export const lights = 0.6;
export const worldShade = 0xb59f98;   // multiplies ground, road, pavement and park colours (registerTint)
