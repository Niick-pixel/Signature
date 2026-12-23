/**
 * The living wallpapers' drawings (components/glass/Wallpaper), as WebGL fragment shaders. They run on this
 * machine's graphics card: nothing is downloaded. Every one takes three colours and the page's ground, so the
 * same form can wear the theme, the trading session or the plan.
 *
 *   ribbon  a sheet of glass turning on itself, its edges catching the light
 *   waves   broad sheets lying over each other, each with its shadow
 *   sheets  folded planes, a bright line along every edge
 *   lines   fine lines flowing over a soft ground
 *   soft    two pools of colour drifting through each other, no edges
 *   silk    folds of cloth; adapted from "Silk Cascade" in Radiant (github.com/pbakaus/radiant),
 *           Copyright (c) 2025 Paul Bakaus, MIT License (docs/third-party.md)
 */

export const FORMS = ['ribbon', 'waves', 'silk', 'sheets', 'lines'] as const;
export type Form = (typeof FORMS)[number];

export const VERTEX = 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }';

const HEAD = `
precision highp float;
uniform vec2 u_res; uniform float u_t; uniform float u_dark;
uniform vec3 u_g, u_a, u_b, u_c;
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
/* A slow number between -1 and 1 that never settles into a loop: how each form wanders. */
float drift(float s){ return noise(vec2(u_t * 0.045 + s * 17.3, s * 5.1)) * 2.0 - 1.0; }
/* A little grain, so soft colour never bands. */
/* Room for words: labels sit straight on this. On a dark theme the highlights bend over before white (white text on a
   white streak vanished), keeping their hue; on a light one the deepest folds lift a little. */
vec3 legible(vec3 c){
  float y = dot(c, vec3(0.299, 0.587, 0.114));
  if (u_dark > 0.5) { float k = 0.26; if (y > k) c *= (k + (0.47 - k) * (1.0 - exp(-(y - k) / (0.47 - k)))) / y; return min(c, vec3(0.86)); }
  float f = 0.66; if (y < f) c = mix(c, vec3(1.0), (f - y) * 0.8);
  return c;
}
vec3 finish(vec3 c){ return clamp(c + (hash(gl_FragCoord.xy) - 0.5) * 0.012, 0.0, 1.0); }
`;

/*
  A ribbon: its middle runs along y = c(x) and it turns about that line by phi(x). A point s (-1 to 1) across it
  sits at height c + s·w·cos(phi), so the s under a pixel, and the surface's normal there, have exact answers.
*/
const RIBBON = `
vec3 room(vec3 r){
  /* What the ribbon mirrors: a bright softbox above, the three colours around it, dark below. */
  float up = r.y * 0.5 + 0.5, side = r.x * 0.5 + 0.5;
  vec3 k = mix(u_c * 0.28, u_a, smoothstep(0.12, 0.55, up + 0.16 * sin(side * 5.0)));
  k = mix(k, u_b, smoothstep(0.52, 0.8, side + 0.2 * r.y) * 0.75);
  k = mix(k, mix(u_a, vec3(1.0), 0.8), smoothstep(0.62, 0.95, up));
  return mix(k, u_c, smoothstep(0.16, 0.0, abs(up - 0.42 - 0.1 * side)) * 0.45);
}
vec4 band(vec2 p, float seed, float w0, float tilt, float blur){
  float k = 1.55 + 0.25 * drift(seed + 1.0), sp = u_t * 0.05 + seed * 2.4;
  float c = tilt * p.x + 0.16 * sin(p.x * 1.3 + sp * 1.4 + seed) + 0.12 * drift(seed + 2.0);
  float dc = tilt + 0.208 * cos(p.x * 1.3 + sp * 1.4 + seed);
  float w = w0 * (1.0 + 0.16 * sin(p.x * 0.9 - sp + seed));
  float phi = p.x * k + sp + 0.55 * sin(p.x * 0.8 - sp * 0.7) + 0.7 * drift(seed + 3.0);
  float dphi = k + 0.44 * cos(p.x * 0.8 - sp * 0.7);
  float co = cos(phi), si = sin(phi), span = w * abs(co) + 0.012;
  float s = (p.y - c) / (co < 0.0 ? -span : span);
  float px = max(1.6 / u_res.y, blur) / span;
  float cover = 1.0 - smoothstep(max(1.0 - px, 0.0), 1.0 + px, abs(s));
  if (cover <= 0.0) return vec4(0.0);
  vec3 n = normalize(vec3(dc * si - s * w * dphi, -si, co));
  if (n.z < 0.0) n = -n;
  /* The sheet is a little thick: its rims roll away from you. */
  float rim = smoothstep(0.72, 1.0, abs(s));
  n = normalize(n + vec3(0.0, sign(s) * (co < 0.0 ? -1.0 : 1.0) * rim * 0.9, 0.0));
  vec3 r = reflect(vec3(0.0, 0.0, -1.0), n);
  vec3 col = room(r.xyz + vec3(0.0, 0.25, 0.0));
  float f = pow(1.0 - n.z, 2.2);
  /* Thin-film colour where it turns edge-on. */
  vec3 film = 0.5 + 0.5 * cos(6.2831 * (f * 1.15 + vec3(0.0, 0.33, 0.62)) + s * 1.2);
  col = mix(col, mix(film * u_b * 1.5, u_c * 0.35, smoothstep(0.55, 1.0, f)), smoothstep(0.25, 0.85, f) * 0.54);
  col += pow(max(dot(n, normalize(vec3(-0.35, 0.7, 0.75))), 0.0), 42.0) * 0.55;
  return vec4(col, cover);
}
void main(){
  vec2 p = (gl_FragCoord.xy - 0.5 * u_res) / u_res.y;
  float y = gl_FragCoord.y / u_res.y;
  vec3 col = mix(u_g, mix(u_g, u_a, u_dark > 0.5 ? 0.16 : 0.24), 0.35 + 0.65 * y);
  vec4 far = band(p * 1.35 + vec2(0.7, -0.24), 4.0, 0.3, -0.34, 0.0);
  col = mix(col, mix(far.rgb, col, 0.42), far.a);
  vec4 near = band(p + vec2(0.05, 0.03), 1.0, 0.37, 0.2, 0.0);
  /* Its soft shadow on what is behind. */
  vec4 sh = band(p + vec2(0.05, 0.09), 1.0, 0.37, 0.2, 0.075);
  col *= 1.0 - 0.24 * sh.a * (1.0 - near.a);
  col = mix(col, near.rgb, near.a);
  gl_FragColor = vec4(finish(legible(mix(col, u_g, u_dark > 0.5 ? 0.22 : 0.12))), 1.0);
}`;

const WAVES = `
void main(){
  vec2 p = gl_FragCoord.xy / u_res.y; float asp = u_res.x / u_res.y;
  vec3 col = mix(mix(u_a, u_g, 0.45), mix(u_b, u_g, 0.3), smoothstep(0.35, 1.1, p.y + 0.12 * p.x));
  for (int i = 0; i < 6; i++){
    float k = float(i), z = k / 5.0;
    float sp = u_t * (0.035 + 0.012 * k);
    float x = p.x * (1.15 - 0.09 * k) + k * 1.7;
    float slope = (0.16 - 0.05 * k) * (p.x - asp * 0.5);
    float h = 0.88 - 0.15 * k + slope
      + (0.10 + 0.012 * k) * sin(x * 1.7 + sp * 2.0 + k * 1.3)
      + 0.05 * sin(x * 3.1 - sp * 1.6 + k * 2.1) + 0.05 * drift(k + 3.0);
    float d = h - p.y;
    float sheet = smoothstep(-1.2 / u_res.y, 1.2 / u_res.y, d);
    /* The shadow this sheet lays on the one behind it. */
    col *= 1.0 - (u_dark > 0.5 ? 0.42 : 0.2) * exp(-max(-d, 0.0) * 13.0) * (1.0 - sheet);
    vec3 tone = z < 0.5 ? mix(u_b, u_a, z * 2.0) : mix(u_a, u_c, z * 2.0 - 1.0);
    float lit = 0.5 + 0.5 * sin(x * 1.7 + sp * 2.0 + k * 1.3 + 1.1);
    vec3 face = mix(tone * (0.52 + 0.2 * lit), mix(tone, vec3(1.0), 0.34), smoothstep(0.42, 0.0, d) * (0.35 + 0.65 * lit));
    face += vec3(0.32) * exp(-max(d, 0.0) * 150.0) * lit;
    col = mix(col, face, sheet);
  }
  gl_FragColor = vec4(finish(legible(mix(col, u_g, u_dark > 0.5 ? 0.3 : 0.2))), 1.0);
}`;

const SILK = `
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 3; i++){ v += a * noise(p); p = mat2(0.8, -0.6, 0.6, 0.8) * p * 2.0; a *= 0.5; } return v; }
vec3 fold(vec2 p, float t, float seed, float f){
  vec2 q = (p + seed * 3.7) * 1.2;
  vec2 w = p + 0.55 * vec2(fbm(q + vec2(1.7 + seed, 9.2) + t * 0.15), fbm(q + vec2(8.3, 2.8 + seed) - t * 0.12));
  float a = w.x * f * 0.7 + w.y * f * 0.4 + t * 0.3 + seed * 2.1;
  float b = -w.x * f * 0.3 + w.y * f * 0.9 + t * 0.25 + seed * 1.3;
  float c = (w.x + w.y) * f * 0.6 + t * 0.2 + seed * 4.5;
  return vec3(sin(a) * 0.35 + sin(b) * 0.25 + sin(c) * 0.18,
    cos(a) * 0.35 * f * vec2(0.7, 0.4) + cos(b) * 0.25 * f * vec2(-0.3, 0.9) + cos(c) * 0.18 * f * vec2(0.6));
}
/* Cloth shines along its threads, not at a point (Kajiya and Kay). */
float sheen(vec2 g, vec3 l, float shine){
  float m = dot(g, g); if (m < 1e-4) return 0.0;
  float d = dot(vec3(vec2(-g.y, g.x) / sqrt(m), 0.0), normalize(l + vec3(0, 0, 1)));
  return pow(sqrt(max(1.0 - d * d, 0.0)), shine);
}
vec4 cloth(vec2 p, float t, float seed, float f, vec3 tone, float alpha, float shine, vec3 l){
  vec3 h = fold(p, t, seed, f);
  vec3 n = normalize(vec3(-h.yz * 0.9, 1.0));
  float depth = smoothstep(-0.8, 0.45, h.x), lit = max(dot(n, l), 0.0) * depth;
  vec3 c = mix(tone * (u_dark > 0.5 ? 0.16 : 0.5), tone, smoothstep(0.02, 0.5, lit));
  c = mix(c, mix(tone, vec3(1.0), 0.6), smoothstep(0.4, 0.95, lit) * 0.6);
  c += mix(tone, vec3(1.0), 0.75) * pow(sheen(h.yz, l, shine), 3.0) * depth * 0.6;
  return vec4(c, alpha * (0.65 + 0.35 * depth));
}
void main(){
  vec2 p = (gl_FragCoord.xy - 0.5 * u_res) / u_res.y;
  float t = u_t * 0.42;
  vec3 l = normalize(vec3(0.4 + 0.3 * drift(1.0), 0.9 + 0.15 * drift(2.0), 0.8));
  vec3 col = mix(u_g, u_c, 0.3);
  vec4 k = cloth(p * 0.8 + vec2(0.15, t * 0.015), t * 0.5, 0.0, 3.4, u_c, 0.8, 26.0, l); col = mix(col, k.rgb, k.a);
  k = cloth(p + vec2(t * 0.012, -0.1), t * 0.75, 1.0, 4.6, u_b, 0.5, 40.0, l); col = mix(col, k.rgb, k.a);
  k = cloth(p * 1.15 + vec2(-t * 0.008, t * 0.02), t, 2.0, 6.0, u_a, 0.55, 60.0, l); col = mix(col, k.rgb, k.a);
  gl_FragColor = vec4(finish(legible(mix(col, u_g, u_dark > 0.5 ? 0.26 : 0.18))), 1.0);
}`;

/*
  Folded sheets: straight-cut planes lying over each other at their own angles, each darker away from its edge,
  with a thin line of light along the edge that travels.
*/
const SHEETS = `
void main(){
  vec2 p = (gl_FragCoord.xy - 0.5 * u_res) / u_res.y;
  vec3 col = mix(u_c, u_g, 0.2);
  for (int i = 0; i < 7; i++){
    float k = float(i);
    float ang = 0.95 + 0.5 * sin(k * 2.4 + 0.6) + 0.07 * drift(k);
    vec2 n = vec2(cos(ang), sin(ang));
    float v = dot(p, n), u = dot(p, vec2(-n.y, n.x));
    float bend = 0.13 * sin(u * 1.25 + k * 1.9 + u_t * 0.045) + 0.035 * sin(u * 2.7 - u_t * 0.06 + k * 3.1);
    float d = 0.98 - 0.29 * k + bend + 0.07 * drift(k + 9.0) - v;
    float px = 1.2 / u_res.y, sheet = smoothstep(-px, px, d);
    col *= 1.0 - (u_dark > 0.5 ? 0.5 : 0.3) * exp(-max(-d, 0.0) * 11.0) * (1.0 - sheet);
    float m = mod(k, 3.0);
    vec3 tone = m < 0.5 ? u_a : m < 1.5 ? u_c : u_b;
    float lit = 0.5 + 0.5 * sin(u * 1.6 + k * 1.7 - u_t * 0.09);
    vec3 face = mix(tone * 0.62, mix(tone, vec3(1.0), 0.18), exp(-max(d, 0.0) * 3.2) * (0.5 + 0.5 * lit));
    face = mix(face, mix(tone, vec3(1.0), 0.86), exp(-max(d, 0.0) * 230.0) * (0.35 + 0.65 * lit));
    col = mix(col, face, sheet);
  }
  gl_FragColor = vec4(finish(legible(mix(col, u_g, u_dark > 0.5 ? 0.12 : 0.1))), 1.0);
}`;

/* Fine lines: the heights of a slow landscape, drawn as a map draws them. */
const LINES = `
float land(vec2 p){
  return p.y * 1.15 + 0.3 * sin(p.x * 1.15 + u_t * 0.05) + 0.17 * sin(p.x * 2.3 - p.y * 1.4 - u_t * 0.065)
    + 0.12 * sin(p.x * 0.7 + p.y * 2.2 + u_t * 0.04) + 0.1 * drift(2.0);
}
void main(){
  vec2 p = (gl_FragCoord.xy - 0.5 * u_res) / u_res.y;
  float e = 1.0 / u_res.y, f = land(p);
  vec2 g = vec2(land(p + vec2(e, 0.0)) - f, land(p + vec2(0.0, e)) - f) / e;
  float steep = max(length(g), 0.25), rows = 15.0;
  float s = 0.5 + 0.5 * sin(f * 2.6 + 0.7);
  vec3 col = mix(mix(u_c, u_a, 0.35), u_b, s);
  if (u_dark > 0.5) col *= 0.42;
  col *= 0.9 + 0.16 * dot(normalize(vec3(-g * 0.6, 1.0)), normalize(vec3(-0.4, 0.8, 0.9)));
  float near = abs(fract(f * rows) - 0.5) / (rows * steep);
  float lit = 0.5 + 0.5 * sin(p.x * 1.9 + floor(f * rows) * 0.55 - u_t * 0.16);
  float line = 1.0 - smoothstep(0.7 * e, 2.0 * e, near);
  float halo = exp(-near * 120.0);
  col = mix(col, mix(u_b, vec3(1.0), 0.85), line * (0.22 + 0.7 * lit) + halo * 0.14 * lit);
  gl_FragColor = vec4(finish(legible(mix(col, u_g, u_dark > 0.5 ? 0.16 : 0.12))), 1.0);
}`;

export const FRAGMENT: Record<Form, string> = { ribbon: HEAD + RIBBON, waves: HEAD + WAVES, silk: HEAD + SILK, sheets: HEAD + SHEETS, lines: HEAD + LINES };
