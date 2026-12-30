// SPDX-License-Identifier: Apache-2.0
/** Test helpers: what the canvas shows and what a file shows, compared by pixels (resvg). */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import { render } from '@testing-library/svelte'
import { beforeAll, expect } from 'vitest'
import CanvasNode from '../components/CanvasStage/CanvasNode.svelte'
import SceneDefs from '../components/CanvasStage/SceneDefs.svelte'
import type { Project } from '../model/types'

const SIZE = 100
const ROOT =
  'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="100" height="100"'

/** A drawing of 100 × 100 whose viewBox starts at `origin`. */
export const svg = (body: string, origin = '0 0') =>
  `<svg ${ROOT} viewBox="${origin} 100 100">${body}</svg>`

export const usePixels = () =>
  beforeAll(async () => {
    const wasm = createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm')
    await initWasm(readFileSync(wasm))
  })

/** The pixels of `text`; a text, which needs a font file here, is drawn as a box at its x and y. */
function pixels(text: string): Uint8Array {
  const boxed = text.replace(
    /<text\b([^>]*)>[^<]*<\/text>/g,
    '<rect$1 width="60" height="20"></rect>',
  )
  return new Resvg(boxed).render().pixels
}

/** How many pixels of two drawings differ clearly (an edge may round differently). */
export function difference(a: string, b: string): number {
  const [p, q] = [pixels(a), pixels(b)]
  expect(p.length).toBe(SIZE * SIZE * 4)
  let count = 0
  for (let at = 0; at < p.length; at += 4)
    if ([0, 1, 2, 3].some((channel) => Math.abs(p[at + channel]! - q[at + channel]!) > 40)) count++
  return count
}

/** The drawing as the canvas shows it. */
export function canvas(project: Project): string {
  const target = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  document.body.appendChild(target)
  const mounted = [
    render(SceneDefs, { target, props: { project } }),
    ...project.rootIds.map((id) =>
      render(CanvasNode, { target, props: { nodes: project.nodes, id } }),
    ),
  ]
  const body = Array.from(target.children)
    .map((child) => new XMLSerializer().serializeToString(child))
    .join('')
  for (const { unmount } of mounted) unmount()
  target.remove()
  return svg(body)
}
