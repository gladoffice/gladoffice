// SPDX-License-Identifier: Apache-2.0
// Canvas filters where the browser has none (WebKit, Safari 26): the picture is drawn on a
// canvas of its own, goes through WebGL2 (a colour matrix, a Gaussian blur, a drop shadow) and
// back to the frame (docs/spec/editors/design-animation.md, Canvas filters without the
// browser's). Only the functions the export writes are known (draw.ts `filterString`,
// bloom.ts, look.ts, utils/image-filters.ts). Loaded with import() only in such a browser.
import type { Ctx2D } from './draw'
import { boxOf } from './scene'

type Canvas = HTMLCanvasElement | OffscreenCanvas
type Mat3 = readonly number[]
type DrawArgs = [CanvasImageSource, ...number[]]

export type FilterStep =
  /** rows first; `add` the same for each channel */
  | { kind: 'colour'; matrix: Mat3; add: number }
  | { kind: 'blur'; sigma: number }
  | { kind: 'shadow'; x: number; y: number; sigma: number; colour: string }

/** Draws `args` on `ctx` through `filter`; false when it cannot (nothing was drawn). */
export type FilterPass = (ctx: Ctx2D, filter: string, args: DrawArgs) => boolean

const LUMA = [0.2126, 0.7152, 0.0722]
const row = (i: number, k: number) => LUMA.map((l, j) => l * (1 - k) + (i === j ? k : 0))
/** saturate(k); grayscale(g) is saturate(1 − g) */
const saturation = (k: number): Mat3 => [0, 1, 2].flatMap((i) => row(i, k))
const scaling = (k: number): Mat3 => [k, 0, 0, 0, k, 0, 0, 0, k]
const SEPIA = [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131]

/** the matrices of Filter Effects 1, 13 (the values of Skia and WebKit) */
function hueRotation(degrees: number): Mat3 {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]
  const sine = [-0.213, -0.715, 0.928, 0.143, 0.14, -0.283, -0.787, 0.715, 0.072]
  const luma = [0.213, 0.715, 0.072]
  return sine.map((v, i) => {
    const l = luma[i % 3]!
    return l + c * ((i % 4 === 0 ? 1 : 0) - l) + s * v
  })
}

/** The steps of a filter string, in its order. */
export function filterSteps(filter: string): FilterStep[] {
  const colour = (matrix: Mat3, add = 0): FilterStep => ({ kind: 'colour', matrix, add })
  return [...filter.matchAll(/([a-z-]+)\(((?:[^()]|\([^()]*\))*)\)/g)].flatMap(([, name, arg]) => {
    const n = parseFloat(arg!)
    const v = arg!.endsWith('%') ? n / 100 : n
    const part = Math.min(1, v)
    if (name === 'blur') return n > 0 ? [{ kind: 'blur', sigma: n }] : []
    if (name === 'brightness') return [colour(scaling(v))]
    if (name === 'contrast') return [colour(scaling(v), 0.5 - v / 2)]
    if (name === 'saturate') return [colour(saturation(v))]
    if (name === 'grayscale') return [colour(saturation(1 - part))]
    if (name === 'sepia')
      return [colour(SEPIA.map((s, i) => s * part + (i % 4 === 0 ? 1 - part : 0)))]
    if (name === 'hue-rotate') return [colour(hueRotation(n))]
    if (name !== 'drop-shadow') return []
    const [x, y, sigma, ...rest] = arg!.split(' ')
    const [dx, dy, soft] = [parseFloat(x!), parseFloat(y!), parseFloat(sigma!)]
    return [{ kind: 'shadow', x: dx, y: dy, sigma: soft, colour: rest.join(' ') }]
  })
}

/** how far past a picture the steps draw, output px */
const reachOf = (steps: FilterStep[]) =>
  steps.reduce((sum, s) => {
    if (s.kind === 'colour') return sum
    const shift = s.kind === 'shadow' ? Math.max(Math.abs(s.x), Math.abs(s.y)) : 0
    return sum + Math.ceil(shift + 3 * s.sigma)
  }, 0)

const HEAD = `#version 300 es
precision highp float;
uniform sampler2D t, base;
uniform vec2 shift, scale, dir;
uniform float sigma, add;
uniform mat3 m;
uniform vec4 colour;
out vec4 o;
vec4 at(sampler2D s, vec2 p) { return texture(s, p / vec2(textureSize(s, 0))); }
`
const VERTEX = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1, 0, 1); }`
const SHADERS = {
  copy: 'void main() { o = at(t, gl_FragCoord.xy * scale + shift); }',
  // a filter function works on colours without their alpha, and each clamps its result
  colour: `void main() {
    vec4 c = texelFetch(t, ivec2(gl_FragCoord.xy), 0);
    if (c.a > 0.0) c.rgb = clamp((c.rgb / c.a) * m + add, 0.0, 1.0) * c.a;
    o = c;
  }`,
  blur: `void main() {
    vec4 sum = vec4(0); float all = 0.0; int r = int(ceil(3.0 * sigma));
    for (int i = -r; i <= r; i++) {
      float w = exp(-0.5 * float(i * i) / (sigma * sigma));
      sum += w * at(t, gl_FragCoord.xy + dir * float(i)); all += w;
    }
    o = sum / all;
  }`,
  shadow: `void main() {
    vec4 c = texelFetch(base, ivec2(gl_FragCoord.xy), 0);
    o = c + colour * at(t, gl_FragCoord.xy - shift).a * (1.0 - c.a);
  }`,
}
type Shader = keyof typeof SHADERS
/** the widest Gaussian drawn at full size, px: a wider one is drawn on the picture made smaller */
const WIDEST = 4

/** The pass on a WebGL2 canvas from `make`, or null where the browser has no WebGL2. */
export function filterPass(make: (w: number, h: number) => Canvas): FilterPass | null {
  const screen = make(1, 1)
  const source = make(1, 1)
  const gl = screen.getContext('webgl2', { depth: false }) as WebGL2RenderingContext | null
  const src = source.getContext('2d') as Ctx2D | null
  if (!gl || !src) return null
  const compile = (type: number, text: string) => {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, text)
    gl.compileShader(shader)
    return shader
  }
  const programs = {} as Record<Shader, WebGLProgram>
  for (const [name, body] of Object.entries(SHADERS)) {
    const program = (programs[name as Shader] = gl.createProgram())
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX))
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, HEAD + body))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  }
  const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  const frame = gl.createFramebuffer()
  const textures = [0, 1, 2, 3].map(() => {
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    return texture
  })
  let [width, height] = [0, 0]
  const target = (i: number) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures[i]!, 0)
  }
  const places = new Map<string, WebGLUniformLocation | null>()
  const placeIn = (shader: Shader, name: string) => {
    const key = `${shader} ${name}`
    if (!places.has(key)) places.set(key, gl.getUniformLocation(programs[shader], name))
    return places.get(key)!
  }

  type Values = Record<string, number | readonly number[]>
  /** `shader` over the lower left `w` × `h` of a texture that is neither `t` nor `base` */
  const draw = (shader: Shader, t: number, w: number, h: number, values: Values, base = t) => {
    const out = [1, 2, 3].find((i) => i !== t && i !== base)!
    target(out)
    // what an earlier pass left beside the picture would be blurred into it
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.viewport(0, 0, w, h)
    paint(shader, t, values, base)
    return out
  }
  const paint = (shader: Shader, t: number, values: Values, base = t) => {
    gl.useProgram(programs[shader])
    const at = (name: string) => placeIn(shader, name)
    for (const [unit, texture] of [t, base].entries()) {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, textures[texture]!)
    }
    gl.uniform1i(at('base'), 1)
    for (const [name, v] of Object.entries(values)) {
      if (typeof v === 'number') gl.uniform1f(at(name), v)
      else if (v.length === 2) gl.uniform2fv(at(name), v)
      else if (v.length === 4) gl.uniform4fv(at(name), v)
      // by columns, and the shader multiplies from the left: rows
      else gl.uniformMatrix3fv(at(name), false, v)
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  const blur = (t: number, sigma: number) => {
    if (!(sigma > 0)) return t
    let [small, w, h] = [1, width, height]
    while (sigma / small > WIDEST) {
      ;[w, h] = [Math.ceil(w / 2), Math.ceil(h / 2)]
      t = draw('copy', t, w, h, { scale: [2, 2], shift: [0, 0] })
      small *= 2
    }
    // making it smaller and larger again blurs by about half a small pixel already
    const rest = small > 1 ? Math.sqrt((sigma / small) ** 2 - 0.25) : sigma
    t = draw('blur', t, w, h, { sigma: rest, dir: [1, 0] })
    t = draw('blur', t, w, h, { sigma: rest, dir: [0, 1] })
    return small > 1
      ? draw('copy', t, width, height, { scale: [1 / small, 1 / small], shift: [0, 0] })
      : t
  }
  const apply = (t: number, step: FilterStep) => {
    if (step.kind === 'blur') return blur(t, step.sigma)
    if (step.kind === 'colour')
      return draw('colour', t, width, height, { m: step.matrix, add: step.add })
    // a blur takes every spare texture: the picture itself is kept in the first
    if (t) {
      target(t)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, textures[0]!)
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height)
    }
    const shadow = { colour: premultiplied(src, step.colour), shift: [step.x, step.y] }
    return draw('shadow', blur(0, step.sigma), width, height, shadow, 0)
  }

  return (ctx, filter, args) => {
    const steps = filterSteps(filter)
    const reach = reachOf(steps)
    const m = ctx.getTransform()
    const [x, y, w, h] = placeOf(args)
    // the part that shows, and what is blurred into it; a clear pixel stays around the picture
    const [x0, y0, x1, y1] = boxOf({ x, y, w, h }, [[m.a, m.b, m.c, m.d, m.e, m.f]], reach + 2)
    const left = Math.floor(Math.max(-reach, x0))
    const top = Math.floor(Math.max(-reach, y0))
    const wide = Math.ceil(Math.min(ctx.canvas.width + reach, x1)) - left
    const high = Math.ceil(Math.min(ctx.canvas.height + reach, y1)) - top
    if (wide <= 0 || high <= 0) return true
    if (Math.max(wide, high) > limit || gl.isContextLost()) return false
    if (wide !== width || high !== height) {
      source.width = width = wide
      source.height = height = high
      for (const texture of textures) {
        gl.bindTexture(gl.TEXTURE_2D, texture)
        const { TEXTURE_2D, RGBA, UNSIGNED_BYTE } = gl
        gl.texImage2D(TEXTURE_2D, 0, RGBA, width, height, 0, RGBA, UNSIGNED_BYTE, null)
      }
      // in steps: a mover's size changes with every frame. Smaller again too: drawing from a
      // canvas copies all of it
      const [sw, sh] = [Math.ceil(width / 128) * 128, Math.ceil(height / 128) * 128]
      if (screen.width !== sw) screen.width = sw
      if (screen.height !== sh) screen.height = sh
    }
    src.setTransform(1, 0, 0, 1, 0, 0)
    src.clearRect(0, 0, width, height)
    src.setTransform(m.a, m.b, m.c, m.d, m.e - left, m.f - top)
    // as Chromium: a picture is faded before its filter
    src.globalAlpha = ctx.globalAlpha
    src.imageSmoothingEnabled = ctx.imageSmoothingEnabled
    src.imageSmoothingQuality = ctx.imageSmoothingQuality
    ;(src.drawImage as (...a: DrawArgs) => void)(...args)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, textures[0]!)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source as HTMLCanvasElement)
    const done = steps.reduce(apply, 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, screen.height - height, width, height)
    gl.clear(gl.COLOR_BUFFER_BIT)
    // a canvas's first row is WebGL's last
    paint('copy', done, { scale: [1, -1], shift: [0, screen.height] })
    if (gl.isContextLost()) return false
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.filter = 'none'
    ctx.drawImage(screen as CanvasImageSource, 0, 0, width, height, left, top, width, height)
    ctx.restore()
    return true
  }
}

/** where `drawImage` puts its picture, in the context's own px */
function placeOf([image, ...n]: DrawArgs): number[] {
  if (n.length >= 4) return n.slice(-4)
  const { width, height } = image as { width: number; height: number }
  return [n[0]!, n[1]!, width, height]
}

/** a CSS colour as the canvas reads it, 0–1 and premultiplied */
function premultiplied(g: Ctx2D, css: string): number[] {
  g.fillStyle = '#000'
  g.fillStyle = css
  const s = g.fillStyle as string
  const hex = /^#(..)(..)(..)$/.exec(s)
  const n = hex ? hex.slice(1).map((h) => parseInt(h, 16)) : s.match(/[\d.]+/g)!.map(Number)
  const a = n[3] ?? 1
  return [...n.slice(0, 3).map((v) => (v / 255) * a), a]
}
