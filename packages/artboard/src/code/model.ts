// SPDX-License-Identifier: Apache-2.0
// A code element's script and its starters (docs/spec/code-layer.md, 1 and 6).
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import type { CodeElement } from '../types'
import { uid } from '../utils/id'
import { fnv1a } from '../animation/random'
import { isCodeRuntime, type CodeInit, type CodeRuntime } from './protocol'

/** the script of a `src` as text */
export const codeText = (src: string): string =>
  new TextDecoder().decode(fromBase64(src.slice(src.indexOf(',') + 1)))

/** a script as the model keeps it (the codec writes it as `media/<hex>.js`) */
export const codeSrc = (text: string): string =>
  `data:text/javascript;base64,${toBase64(new TextEncoder().encode(text))}`

/** whether this version runs the element at all (trust aside) */
export const runnable = (el: CodeElement): boolean => el.seek === true && isCodeRuntime(el.runtime)

/** the host's seed for an element: the same id, the same numbers */
export const codeSeed = (el: Pick<CodeElement, 'id'>): number => fnv1a(el.id)

/** what the frame is started with */
export function codeInit(el: CodeElement, pixelRatio: number): CodeInit {
  return {
    script: codeText(el.src),
    runtime: el.runtime as CodeRuntime,
    // plain JSON: the model's objects may be reactive proxies, which a message cannot carry
    params: JSON.parse(JSON.stringify(el.params ?? {})) as Record<string, unknown>,
    seed: codeSeed(el),
    width: el.width,
    height: el.height,
    pixelRatio,
  }
}

const CANVAS2D = `// Draw the moment t (seconds on the page clock). glad.random() is seeded;
// never read the wall clock (docs: the code layer's seek contract).
const { ctx, width, height, params } = glad
const dots = Array.from({ length: 24 }, () => ({
  x: glad.random(),
  y: glad.random(),
  r: 0.05 + glad.random() * 0.12,
  hue: 190 + glad.random() * 140,
  speed: 0.3 + glad.random(),
}))

glad.render = (t) => {
  ctx.clearRect(0, 0, width, height)
  ctx.globalCompositeOperation = 'lighter'
  for (const d of dots) {
    const a = t * d.speed * (params.speed ?? 1)
    const x = (d.x + 0.1 * Math.sin(a)) * width
    const y = (d.y + 0.1 * Math.cos(a * 1.3)) * height
    const r = d.r * Math.min(width, height)
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r)
    glow.addColorStop(0, \`hsla(\${d.hue}, 80%, 60%, 0.8)\`)
    glow.addColorStop(1, \`hsla(\${d.hue}, 80%, 60%, 0)\`)
    ctx.fillStyle = glow
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r)
  }
  ctx.globalCompositeOperation = 'source-over'
}
`

const WEBGL2 = `// A fragment shader drawn for the moment t (seconds on the page clock).
const { gl, params } = glad
const compile = (type, source) => {
  const shader = gl.createShader(type)
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader))
  return shader
}
const program = gl.createProgram()
gl.attachShader(program, compile(gl.VERTEX_SHADER, \`#version 300 es
in vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }\`))
gl.attachShader(program, compile(gl.FRAGMENT_SHADER, \`#version 300 es
precision highp float;
uniform float t;
uniform vec2 size;
out vec4 color;
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  float v = sin(uv.x * 9.0 + t) + sin((uv.y * 9.0 + t) * 0.7) + sin((uv.x + uv.y) * 7.0 - t * 1.3);
  color = vec4(0.5 + 0.5 * cos(v + vec3(0.0, 2.0, 4.0)), 1.0);
}\`))
gl.linkProgram(program)
gl.useProgram(program)
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
const p = gl.getAttribLocation(program, 'p')
gl.enableVertexAttribArray(p)
gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0)
const time = gl.getUniformLocation(program, 't')
const size = gl.getUniformLocation(program, 'size')

glad.render = (t) => {
  gl.uniform1f(time, t * (params.speed ?? 1))
  gl.uniform2f(size, glad.canvas.width, glad.canvas.height)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
}
`

/** the script a new code element starts with, per runtime */
export const STARTERS: Readonly<Record<CodeRuntime, string>> = {
  canvas2d: CANVAS2D,
  webgl2: WEBGL2,
}

/** Insert › Code: the Canvas 2D starter in a box of the given size */
export function createCode({ width, height }: { width: number; height: number }): CodeElement {
  return {
    id: uid(),
    type: 'code',
    x: 0,
    y: 0,
    width,
    height,
    rotation: 0,
    opacity: 1,
    src: codeSrc(STARTERS.canvas2d),
    runtime: 'canvas2d',
    params: { speed: 1 },
    seek: true,
  }
}
