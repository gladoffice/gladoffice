// SPDX-License-Identifier: Apache-2.0
// The shader backgrounds' presets (docs/spec/motion.md, 9.14): eleven small WebGL 1 fragment
// shaders we own and review, each with its colour roles, default colours and designed
// gradient. A document names a preset, never shader code.
//
// Time enters a shader only as the loop's phase, through the prelude's `orbit` (a point
// travelling a circle k whole turns a period), `cycle` (k whole turns) and `tick` (the
// frame of a stepped loop), so every preset is periodic in the period.
import type { GradientFill } from '../types'
import { scalePath } from '../utils/pathCommands'
import type { EffectContext } from './registry'
import { fnv1a, mulberry32 } from './random'
import type { ShaderPlan } from './shader'

export const SHADER_PRESETS = [
  'aurora',
  'mesh-gradient',
  'flow-field',
  'film-grain',
  'liquid-chrome',
  'noise-clouds',
  'sunset-bands',
  'starfield',
  'caustics',
  'plasma-soft',
  'grid-floor',
] as const

export type ShaderPreset = (typeof SHADER_PRESETS)[number]

/** uniforms, noise and the periodic time helpers every preset is built on */
export const SHADER_PRELUDE = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes;
uniform float uPhase;
uniform vec2 uSeed;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;
uniform float uInt;
uniform float uSpeed;
uniform float uFrames;
#define TAU 6.2831853
#define S max(1.0, floor(uSpeed + 0.5))
float hash(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = r * p * 2.02;
    a *= 0.5;
  }
  return v;
}
float cycle(float k) { return TAU * uPhase * k; }
vec2 orbit(float r, float k) { float a = cycle(k); return r * uSpeed * vec2(cos(a), sin(a)); }
float tick() { return floor(uPhase * uFrames); }
vec3 ramp4(float s) {
  s = clamp(s, 0.0, 1.0) * 3.0;
  if (s < 1.0) return mix(uC0, uC1, s);
  if (s < 2.0) return mix(uC1, uC2, s - 1.0);
  return mix(uC2, uC3, s - 2.0);
}
`

const MAIN = `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 c = shade(uv, uRes.x / uRes.y);
  c += (hash(gl_FragCoord.xy + uSeed) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`

interface Preset {
  /** default colours, in the preset's roles (docs/spec/motion.md, 9.14) */
  colors: string[]
  /** `vec3 shade(vec2 uv, float asp)`: uv 0–1 from the bottom left, asp the box's aspect */
  body: string
  /** the designed gradient of its colours: where no frame can be drawn */
  gradient: (c: string[]) => GradientFill
}

const linear = (angle: number, stops: [string, number][]): GradientFill => ({
  type: 'linear',
  angle,
  stops: stops.map(([color, offset]) => ({ color, offset })),
})

/** `a` mixed `k` of the way to `b`, as hex */
export function mixHex(a: string, b: string, k: number): string {
  const x = hexRgb(a)
  const y = hexRgb(b)
  return (
    '#' +
    x
      .map((v, i) =>
        Math.round((v + (y[i]! - v) * k) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

/** `#rrggbb` (or `#rgb`) as three numbers 0–1 */
export function hexRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '')
  if (h.length === 3) h = h.replace(/./g, (c) => c + c)
  const n = parseInt(h, 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

export const PRESETS: Record<ShaderPreset, Preset> = {
  aurora: {
    colors: ['#0b1626', '#5cf0a6', '#d96bc8', '#1d3b4f'],
    gradient: ([sky, core, fringe, horizon]) =>
      linear(0, [
        [horizon!, 0],
        [sky!, 0.35],
        [mixHex(sky!, core!, 0.35), 0.62],
        [mixHex(sky!, fringe!, 0.25), 0.8],
        [sky!, 1],
      ]),
    body: `
vec3 shade(vec2 uv, float asp) {
  vec2 p = vec2((uv.x - 0.5) * asp, uv.y);
  vec3 col = mix(uC3, uC0, smoothstep(0.0, 0.55, uv.y));
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    float x = p.x * (1.1 - fi * 0.25) + fi * 1.7 + uSeed.x;
    float warp = fbm(vec2(x * 1.3, fi * 3.1 + uSeed.y) + orbit(0.35, 1.)) * 0.9;
    float xw = x + warp;
    float base = 0.4 + fi * 0.14 + 0.18 * (fbm(vec2(xw * 0.6, 7.0 + fi) + orbit(0.25, 1.)) - 0.5);
    float v = (uv.y - base) / (0.36 + 0.1 * fi);
    float rays = fbm(vec2(xw * 3.4, fi * 5.0) + orbit(0.6, 1.));
    rays = pow(max(rays * 1.6 - 0.38, 0.0), 1.4);
    float profile = smoothstep(-0.1, 0.18, v) * exp(-2.2 * max(v, 0.0));
    vec3 cc = mix(uC1, uC2, smoothstep(0.35, 1.0, v));
    acc += cc * rays * profile * (1.0 - fi * 0.3);
  }
  vec2 g = uv * vec2(asp, 1.0) * 90.0;
  vec2 id = floor(g);
  float h = hash(id + uSeed);
  float star = step(0.985, h) * (1.0 - smoothstep(0.0, 0.12, length(fract(g) - 0.5)));
  star *= 0.6 + 0.4 * sin(cycle(3.) + h * 40.0);
  col += vec3(star) * 0.6 * smoothstep(0.3, 0.9, uv.y);
  return col + acc * (0.6 + 1.2 * uInt);
}
`,
  },
  'mesh-gradient': {
    colors: ['#6d5dfc', '#22c3e6', '#ff7ab6', '#ffd27a'],
    gradient: ([a, b, c, d]) =>
      linear(135, [
        [a!, 0],
        [b!, 0.35],
        [c!, 0.7],
        [d!, 1],
      ]),
    body: `
vec3 shade(vec2 uv, float asp) {
  vec2 w = vec2(fbm(uv * 1.5 + uSeed + orbit(0.4, 1.)), fbm(uv * 1.5 + uSeed.yx + 3.0 - orbit(0.4, 1.)));
  vec2 p = uv + (w - 0.5) * 0.35 * uInt;
  vec2 k = vec2(asp, 1.0) / max(asp, 1.0);
  vec2 a = (p - vec2(0.2, 0.25) - orbit(0.12, 1.)) * k;
  vec2 b = (p - vec2(0.8, 0.3) - orbit(0.1, -1.).yx) * k;
  vec2 c = (p - vec2(0.3, 0.8) - orbit(0.12, 2.) * 0.7) * k;
  vec2 d = (p - vec2(0.82, 0.78) - orbit(0.1, -2.).yx * 0.8) * k;
  float wa = exp(-dot(a, a) / 0.18);
  float wb = exp(-dot(b, b) / 0.18);
  float wc = exp(-dot(c, c) / 0.18);
  float wd = exp(-dot(d, d) / 0.18);
  return (uC0 * wa + uC1 * wb + uC2 * wc + uC3 * wd) / (wa + wb + wc + wd + 1e-6);
}
`,
  },
  'flow-field': {
    colors: ['#0e1a2b', '#e8f1f8', '#3a6ea5', '#0e1a2b'],
    gradient: ([ground, lines, tone]) =>
      linear(160, [
        [ground!, 0],
        [mixHex(ground!, lines!, 0.12), 0.5],
        [mixHex(ground!, tone!, 0.4), 1],
      ]),
    body: `
vec3 shade(vec2 uv, float asp) {
  vec2 p = vec2(uv.x * asp, uv.y) * 2.2 + uSeed;
  float psi = fbm(p * 0.7 + orbit(0.45, 1.)) + 0.5 * fbm(p * 1.4 - orbit(0.3, 1.));
  float f = fract(psi * 14.0);
  float line = smoothstep(0.0, 0.06, f) * (1.0 - smoothstep(0.06, 0.22, f));
  float tone = fbm(p * 0.4 + orbit(0.2, 1.));
  vec3 col = mix(uC0, mix(uC0, uC2, 0.6), tone);
  return mix(col, uC1, line * (0.25 + 0.6 * uInt));
}
`,
  },
  'film-grain': {
    colors: ['#2b2622', '#8a7a68', '#2b2622', '#8a7a68'],
    gradient: ([dark, light]) =>
      linear(180, [
        [light!, 0],
        [dark!, 1],
      ]),
    body: `
vec3 shade(vec2 uv, float asp) {
  vec2 q = (uv - 0.5) * vec2(asp, 1.0) / max(asp, 1.0);
  float n = fbm(uv * 1.2 + uSeed + orbit(0.2, 1.));
  vec3 col = mix(uC0, uC1, smoothstep(-0.1, 1.1, uv.y + 0.3 * (n - 0.5)));
  col *= 1.0 - 0.8 * uInt * dot(q, q);
  float fr = tick();
  float g = hash(floor(gl_FragCoord.xy) + vec2(fr * 17.13, fr * 3.71) + uSeed) - 0.5;
  return col + g * (0.06 + 0.14 * uInt);
}
`,
  },
  'liquid-chrome': {
    colors: ['#1b1d22', '#8c93a3', '#ffffff', '#b9c7ff'],
    gradient: ([dark, mid, light]) =>
      linear(160, [
        [dark!, 0],
        [mid!, 0.38],
        [light!, 0.5],
        [mid!, 0.62],
        [dark!, 1],
      ]),
    body: `
vec3 shade(vec2 uv, float asp) {
  vec2 p = vec2(uv.x * asp, uv.y) * 1.6 + uSeed;
  vec2 o = orbit(0.5, 1.);
  vec2 w = vec2(fbm(p + o), fbm(p + vec2(5.2, 1.3) - o)) * 1.8;
  float e = 0.01;
  float h = fbm(p + w);
  float hx = fbm(p + vec2(e, 0.0) + w) - h;
  float hy = fbm(p + vec2(0.0, e) + w) - h;
  vec3 n = normalize(vec3(-hx / e, -hy / e, 2.5));
  float env = 0.5 + 0.5 * n.y + 0.35 * n.x;
  float bands = 0.5 + 0.5 * cos(TAU * (env * 1.6 + h * 0.8));
  vec3 col = mix(uC0, uC1, smoothstep(0.15, 0.85, bands));
  float spec = pow(max(0.0, dot(n, normalize(vec3(-0.4, 0.6, 0.7)))), 24.0);
  col = mix(col, uC2, spec * (0.4 + 0.6 * uInt));
  return mix(col, col * uC3 * 1.3, 0.3);
}
`,
  },
  'noise-clouds': {
    colors: ['#5b8fd6', '#bcd7f2', '#ffffff', '#9fb1c8'],
    gradient: ([top, bottom, cloud]) =>
      linear(180, [
        [top!, 0],
        [mixHex(top!, cloud!, 0.35), 0.55],
        [bottom!, 1],
      ]),
    body: `
vec3 shade(vec2 uv, float asp) {
  vec2 p = vec2(uv.x * asp, uv.y) * 2.0 + uSeed;
  vec3 sky = mix(uC1, uC0, uv.y);
  float d = fbm(p + orbit(0.6, 1.) + 0.5 * fbm(p * 1.7 - orbit(0.4, 1.)));
  float cover = mix(0.62, 0.42, uInt);
  float c = smoothstep(cover, cover + 0.25, d);
  float sh = smoothstep(cover, cover + 0.5, fbm(p * 1.3 + vec2(0.15, 0.2) + orbit(0.6, 1.)));
  return mix(sky, mix(uC2, uC3, sh * 0.6), c);
}
`,
  },
  'sunset-bands': {
    colors: ['#2d1b4e', '#c2416b', '#f28c48', '#ffd27a'],
    gradient: ([a, b, c, d]) =>
      linear(180, [
        [a!, 0],
        [b!, 0.4],
        [c!, 0.7],
        [d!, 1],
      ]),
    body: `
vec3 shade(vec2 uv, float asp) {
  float wave = fbm(vec2(uv.x * asp * 1.5, uv.y * 3.0) + uSeed + orbit(0.35, 1.)) - 0.5;
  float y = uv.y + 0.06 * wave * (0.5 + uInt);
  float s = clamp(1.0 - y, 0.0, 1.0) * 8.0;
  vec3 col = ramp4((floor(s) + smoothstep(0.8, 1.0, fract(s))) / 8.0);
  vec2 d = (uv - vec2(0.5, 0.34)) * vec2(asp, 1.0);
  float sun = 1.0 - smoothstep(0.17, 0.175, length(d));
  float stripes = min(1.0, step(0.34, uv.y) + step(0.4, fract(uv.y * 30.0 - cycle(1.) / TAU)));
  return mix(col, mix(uC3, vec3(1.0), 0.35), sun * stripes * (0.5 + 0.5 * uInt));
}
`,
  },
  starfield: {
    colors: ['#05070f', '#2a2f6b', '#ffffff', '#05070f'],
    gradient: ([space, nebula]) => ({
      type: 'radial',
      angle: 0,
      stops: [
        { color: mixHex(space!, nebula!, 0.35), offset: 0 },
        { color: space!, offset: 1 },
      ],
    }),
    body: `
vec3 shade(vec2 uv, float asp) {
  vec2 p = vec2((uv.x - 0.5) * asp, uv.y - 0.5);
  vec3 col = uC0 + uC1 * 0.5 * uInt * smoothstep(0.4, 0.9, fbm(p * 2.0 + uSeed + orbit(0.25, 1.)));
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 q = p * (40.0 + fi * 45.0) + orbit(1.5 + fi * 1.5, 1.) + uSeed * (fi + 1.0);
    vec2 id = floor(q);
    vec2 f = fract(q) - 0.5;
    float h = hash(id + fi * 13.0);
    vec2 off = vec2(hash(id + 7.7), hash(id + 3.3)) - 0.5;
    float d = length(f - off * 0.7);
    float tw = 0.65 + 0.35 * sin(cycle(2.) * (1.0 + floor(fract(h * 91.0) * 3.0)) + h * 40.0);
    float m = step(0.9, h) * (1.0 - smoothstep(0.0, 0.09 - fi * 0.02, d));
    col += uC2 * m * tw * (1.0 - fi * 0.25);
  }
  return col;
}
`,
  },
  caustics: {
    colors: ['#04314a', '#bff6ff', '#0a7c99', '#04314a'],
    gradient: ([deep, light, shallow]) =>
      linear(180, [
        [mixHex(shallow!, light!, 0.2), 0],
        [shallow!, 0.35],
        [deep!, 1],
      ]),
    body: `
vec3 shade(vec2 uv, float asp) {
  vec2 p = vec2(uv.x * asp, uv.y) * 9.0 + uSeed - 250.0;
  float t = cycle(S);
  vec2 i = p;
  float c = 1.0;
  for (int n = 0; n < 4; n++) {
    float a = t * (n < 2 ? 1.0 : -1.0);
    i = p + vec2(cos(a - i.x) + sin(a + i.y), sin(a - i.y) + cos(a + i.x));
    c += 1.0 / length(vec2(p.x / (sin(i.x + a) / 0.005), p.y / (cos(i.y + a) / 0.005)));
  }
  c = 1.17 - pow(c / 4.0, 1.4);
  float k = pow(abs(c), 8.0);
  // the light blends in, under half strength at the default intensity (a subtle ripple)
  return mix(mix(uC0, uC2, uv.y * 0.6), uC1, clamp(k, 0.0, 1.0) * (0.15 + 0.5 * uInt));
}
`,
  },
  'plasma-soft': {
    colors: ['#ffd1dc', '#c9b6ff', '#a8e6ff', '#fff3b0'],
    gradient: ([a, b, c, d]) =>
      linear(120, [
        [a!, 0],
        [b!, 0.33],
        [c!, 0.66],
        [d!, 1],
      ]),
    body: `
vec3 shade(vec2 uv, float asp) {
  vec2 p = vec2(uv.x * asp, uv.y) * 2.0 + uSeed * 0.37;
  float t = cycle(S);
  float v = sin(p.x * 1.3 + t) + sin(p.y * 1.7 - t) + sin((p.x + p.y) * 1.1 + 2.0 * t);
  v += sin(length(p - vec2(1.0, 0.5) - 0.4 * vec2(cos(t), sin(t))) * 2.6);
  vec3 col = ramp4(smoothstep(0.0, 1.0, v * 0.125 + 0.5));
  return mix(ramp4(0.5), col, 0.5 + 0.5 * uInt);
}
`,
  },
  // the grid-scroll of docs/spec/motion/effects.md 2.9: a line passes every two seconds
  'grid-floor': {
    colors: ['#150524', '#ff4fc3', '#5a2a9c', '#150524'],
    gradient: ([ground, line, glow]) =>
      linear(180, [
        [ground!, 0],
        [glow!, 0.55],
        [mixHex(ground!, line!, 0.12), 0.62],
        [ground!, 1],
      ]),
    body: `
vec3 shade(vec2 uv, float asp) {
  float y = 0.45 - uv.y;
  vec3 col = mix(uC0, uC2, exp(-abs(y) * 9.0) * (0.35 + 0.65 * uInt));
  if (y < 0.004) return col;
  float z = 0.12 / y;
  vec2 g = vec2((uv.x - 0.5) * asp * z * 12.0, z * 5.0 + 10.0 * cycle(S) / TAU);
  // a line is 2 px wide at least, and fades where lines would be closer than their width
  vec2 px = vec2(12.0 * z, 5.0 * z / y) / uRes.y;
  vec2 w = max(vec2(0.02), px);
  vec2 d = abs(fract(g - 0.5) - 0.5);
  vec2 l = (1.0 - smoothstep(w * 0.5, w * 0.5 + px, d)) * clamp(0.2 / px - 1.0, 0.0, 1.0);
  return mix(col, uC1, max(l.x, l.y) * (0.3 + 0.6 * uInt));
}
`,
  },
}

const KNOWN = new Set<string>(SHADER_PRESETS)

/** a preset parameter as a preset: an unknown name plays aurora */
export const presetOf = (name: unknown): ShaderPreset =>
  KNOWN.has(String(name)) ? (name as ShaderPreset) : 'aurora'

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/

/**
 * The preset's four colours from a `colors` parameter (hex, comma separated, in the preset's
 * roles): a missing or malformed one takes the preset's own.
 */
export function presetColors(preset: ShaderPreset, param: unknown): string[] {
  const given = typeof param === 'string' ? param.split(',').map((c) => c.trim().toLowerCase()) : []
  return PRESETS[preset].colors.map((own, i) => {
    const c = given[i]
    if (!c || !HEX.test(c)) return own
    return c.length === 4 ? '#' + c.slice(1).replace(/./g, (x) => x + x) : c
  })
}

/** the full fragment shader of a preset */
export const fragmentSource = (preset: ShaderPreset): string =>
  SHADER_PRELUDE + PRESETS[preset].body + MAIN

/** the preset's designed gradient in its colours */
export const presetGradient = (preset: ShaderPreset, colors: string[]): GradientFill =>
  PRESETS[preset].gradient(colors)

/**
 * What the shader runtime draws for an element (shader.ts ShaderPlan). Its noise offset
 * comes from the element's id, so every renderer (the canvas, the exports, the player)
 * draws the same frame without the document.
 */
export function shaderPlan(
  ctx: Pick<EffectContext, 'params' | 'duration' | 'id' | 'seed' | 'route' | 'box'>,
): ShaderPlan {
  const p = presetOf(ctx.params.preset)
  const n = (v: unknown, d: number, lo: number, hi: number) => {
    const x = typeof v === 'number' ? v : Number(v)
    return Number.isFinite(x) && v !== '' ? Math.min(hi, Math.max(lo, x)) : d
  }
  const r = mulberry32(ctx.id ? fnv1a(`shader:${ctx.id}`) : ctx.seed)
  const sd: [number, number] = [Math.round(r() * 16e3) / 1e3, Math.round(r() * 16e3) / 1e3]
  const plan: ShaderPlan = {
    p,
    f: fragmentSource(p),
    c: presetColors(p, ctx.params.colors).flatMap(hexRgb),
    i: n(ctx.params.intensity, 0.6, 0, 1),
    s: n(ctx.params.speed, 1, 0.25, 4),
    st: n(ctx.params.still, 0, 0, 1e6),
    d: Math.max(1000, ctx.duration || 20000),
    sd,
  }
  // a shape that is not a rectangle clips the canvas to its outline (0–100 box → px)
  if (ctx.route && ctx.route.replace(/[\s,]/g, '') !== 'M00H100V100H0Z')
    plan.k = scalePath(ctx.route, ctx.box.width / 100, ctx.box.height / 100)
  return plan
}
