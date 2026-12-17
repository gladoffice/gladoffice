// SPDX-License-Identifier: Apache-2.0
// The curve tracer (rust/src/lib.rs): a label map in, fitted outlines out, as text from the
// WebAssembly or, in the desktop app, from its native copy (native.ts).
import type { Regions } from './regions'
import type { SubPath, TracedShape } from './types'

export interface CoreOptions {
  cutout: boolean
  /** degrees: a turn sharper than this is a corner */
  cornerThreshold: number
  /** px: shortest segment kept */
  lengthThreshold: number
  /** degrees */
  spliceThreshold: number
  /** px; 0 = off */
  simplify: number
  maxIterations: number
  decimals: number
}

export interface Core {
  /**
   * outlines of each region, in picture pixels (map pixels / scale); a shape's `color` is
   * its region's palette index
   */
  trace(regions: Regions, options: CoreOptions): Promise<TracedShape[]>
}

/** The tracer's text for a map and its seven parameters (`params`, rust/src/lib.rs) */
export type TraceText = (map: Regions, params: number[]) => string | Promise<string>

interface Exports {
  memory: WebAssembly.Memory
  alloc(n: number): number
  dealloc(ptr: number, n: number): void
  trace(
    labels: number,
    width: number,
    height: number,
    colors: number,
    params: number,
    outLen: number,
  ): number
}

export async function loadTraceText(source: WebAssembly.Module | BufferSource): Promise<TraceText> {
  const module = source instanceof WebAssembly.Module ? source : await WebAssembly.compile(source)
  const instance = async () =>
    (await WebAssembly.instantiate(module, {})).exports as unknown as Exports
  let wasm: Exports | undefined = await instance()
  return async (map, p) => {
    wasm ??= await instance()
    try {
      return traceText(wasm, map, p)
    } catch (error) {
      // a trap or a full heap leaves its buffers allocated and the heap in an unknown state,
      // and a memory never shrinks: the next trace starts on a fresh instance
      wasm = undefined
      throw error
    }
  }
}

function traceText(wasm: Exports, map: Regions, p: number[]): string {
  const alloc = (n: number) => {
    const at = wasm.alloc(n)
    // 0 is Rust's null: the heap could not grow, and writing there overwrites its own data
    if (at === 0) throw new Error('The image tracer ran out of memory')
    return at
  }
  const size = map.labels.length * 4
  const labels = alloc(size)
  new Uint32Array(wasm.memory.buffer, labels, map.labels.length).set(map.labels)
  const params = alloc(7 * 8)
  new Float64Array(wasm.memory.buffer, params, 7).set(p)
  const outLen = alloc(4)
  const out = wasm.trace(labels, map.width, map.height, map.color.length, params, outLen)
  if (out === 0) throw new Error('The image tracer ran out of memory')
  const length = new Uint32Array(wasm.memory.buffer, outLen, 1)[0]!
  const text = new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, out, length))
  wasm.dealloc(out, length)
  wasm.dealloc(outLen, 4)
  wasm.dealloc(params, 7 * 8)
  wasm.dealloc(labels, size)
  return text
}

/** the tracer's `params` array */
function traceParams(map: Regions, o: CoreOptions): number[] {
  return [
    o.cutout ? 1 : 0,
    o.cornerThreshold,
    o.lengthThreshold,
    o.spliceThreshold,
    o.simplify,
    o.maxIterations,
    // decimals of the label map; the coordinates are divided by its scale after
    o.decimals + (map.scale > 1 ? 1 : 0),
  ]
}

export function coreOf(text: TraceText): Core {
  return {
    async trace(map, o) {
      return parseShapes(await text(map, traceParams(map, o)), 1 / map.scale).map((shape) => ({
        ...shape,
        color: map.color[shape.color]!,
        region: shape.color,
      }))
    },
  }
}

export async function loadCore(source: WebAssembly.Module | BufferSource): Promise<Core> {
  return coreOf(await loadTraceText(source))
}

/** "<region> M x y L x y C … Z" a line, coordinates times `k` */
function parseShapes(text: string, k: number): TracedShape[] {
  const shapes: TracedShape[] = []
  for (const line of text.split('\n')) {
    if (!line) continue
    const t = line.split(' ')
    const subpaths: SubPath[] = []
    let sub: SubPath = []
    const n = (i: number) => Number(t[i]) * k
    for (let i = 1; i < t.length;) {
      const c = t[i]
      if (c === 'M') {
        sub = [{ type: 'M', x: n(i + 1), y: n(i + 2) }]
        subpaths.push(sub)
        i += 3
      } else if (c === 'L') {
        sub.push({ type: 'L', x: n(i + 1), y: n(i + 2) })
        i += 3
      } else if (c === 'C') {
        sub.push({
          type: 'C',
          x1: n(i + 1),
          y1: n(i + 2),
          x2: n(i + 3),
          y2: n(i + 4),
          x: n(i + 5),
          y: n(i + 6),
        })
        i += 7
      } else {
        sub.push({ type: 'Z' })
        i += 1
      }
    }
    shapes.push({ color: Number(t[0]), subpaths })
  }
  return shapes
}
