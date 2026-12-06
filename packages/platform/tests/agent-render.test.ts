// SPDX-License-Identifier: Apache-2.0
// docs/spec/agent-editors.md, Render
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { renderTool as renderToolOnly } from '../src/agent-render-tool'
import {
  COMPACT_LONG_SIDE,
  compactSize,
  RENDER_LONG_SIDE,
  renderPages,
  renderRatio,
  renderScale,
  renderTool,
  ruledRatio,
} from '../src/agent-render'
import { rulerBands } from '../src/rulers'

describe('render tool inputs', () => {
  it('render pictures default to a 1568 px long side, scaled by the scale input', () => {
    expect(renderScale({})).toBe(1)
    expect(renderScale({ scale: 0.5 })).toBe(0.5)
    expect(() => renderScale({ scale: 0 })).toThrow(/scale must be/)
    expect(() => renderScale({ scale: '2' })).toThrow(/scale must be/)
    expect(renderRatio(1920, 1080, 1) * 1920).toBeCloseTo(RENDER_LONG_SIDE)
    expect(renderRatio(612, 792, 0.5) * 792).toBeCloseTo(RENDER_LONG_SIDE / 2)
    // a small page is enlarged at most three times
    expect(renderRatio(100, 50, 1)).toBe(3)
  })

  it('render pages are bounded, in range and numbered as the editor numbers them', () => {
    expect(renderPages({}, 5, 2, 1)).toEqual([2])
    expect(renderPages({ pages: [1, 3, 3] }, 5, 0, 1)).toEqual([0, 2])
    expect(renderPages({ pages: [0, 4] }, 5, 0, 0)).toEqual([0, 4])
    expect(() => renderPages({ pages: [6] }, 5, 0, 1)).toThrow(
      'Page 6 does not exist; pages run from 1 to 5.',
    )
    expect(() => renderPages({ pages: [1, 2, 3, 4, 5] }, 9, 0, 1)).toThrow(/1 to 4 page numbers/)
    expect(() => renderPages({ pages: [] }, 9, 0, 1)).toThrow(/1 to 4 page numbers/)
  })

  it('render is a read tool with the shared scale input', () => {
    const entry = renderTool('Pictures of pages.', { pages: { type: 'array' } })
    expect(entry.effect).toBe('read')
    expect(entry.tool.name).toBe('render')
    expect(Object.keys((entry.tool.inputSchema as { properties: object }).properties)).toEqual([
      'pages',
      'scale',
    ])
  })

  it('the render catalog entry comes without the drawing helpers, for a first open', () => {
    // Docs lists the tool at once; the rulers and the picture encoding load with a render
    const entryOnly = readFileSync(new URL('../src/agent-render-tool.ts', import.meta.url), 'utf8')
    expect(entryOnly).not.toMatch(/from '\.\/(?:rulers|base64|agent-surface)'/)
    expect(renderToolOnly).toBe(renderTool)
    const docs = readFileSync(
      new URL('../../../apps/docs/src/renderer/ai/render-tool.ts', import.meta.url),
      'utf8',
    )
    expect(docs).toContain("from '@gladoffice/platform/agent-render-tool'")
    expect(docs).not.toContain("from '@gladoffice/platform/agent-render'")
  })

  it('compact pictures keep a long side of at most 1280 px and are never enlarged', () => {
    expect(COMPACT_LONG_SIDE).toBe(1280)
    expect(compactSize(1568, 882)).toEqual({ width: 1280, height: 720 })
    expect(compactSize(882, 1568)).toEqual({ width: 720, height: 1280 })
    expect(compactSize(800, 600)).toEqual({ width: 800, height: 600 })
  })
})

describe('ruled pictures', () => {
  it('a ruled picture keeps both sides within the long side the render aims at', () => {
    for (const [w, h] of [
      [1000, 1001],
      [1001, 1000],
      [1920, 1080],
      [600, 3000],
      [1080, 1080],
    ] as const)
      for (const scale of [0.25, 0.5, 1]) {
        const target = Math.max(w, h) * renderRatio(w, h, scale)
        const r = ruledRatio(w, h, scale)
        const bands = rulerBands(w, h)
        const width = Math.round(w * r) + bands.left
        const height = Math.round(h * r) + bands.top
        expect(Math.max(width, height), `${w}×${h} at ${scale}`).toBeLessThanOrEqual(
          Math.round(target),
        )
      }
  })
})
