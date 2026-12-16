// SPDX-License-Identifier: Apache-2.0
// The export without the dialog (EditorHandle.exportAs): its raster frames carry the embedded
// fonts as the dialog's do (docs/spec/svg-editor.md, "PNG, Video, GIF and Frame sequence ...
// always carry the embedded fonts").
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDefaultProject, createText } from '../model/factories'
import type { Project } from '../model/types'
import { exportSvgAs } from './headless-export'

const seen = vi.hoisted(() => ({
  media: [] as Record<string, unknown>[],
  fonts: null as null | { fontCss?: string; missing: string[] },
}))

// the encoders need a browser: what matters here is what they are given
vi.mock('./video-export', async (actual) => ({
  ...(await actual<typeof import('./video-export')>()),
  exportVideo: async (_project: Project, options: Record<string, unknown>) => {
    seen.media.push(options)
    return { bytes: new Uint8Array([0x47]), mimeType: 'image/gif', extension: 'gif' }
  },
}))

// the fonts come from the font site; the family list is what is checked
vi.mock('./svg-text-export', async (actual) => ({
  ...(await actual<typeof import('./svg-text-export')>()),
  prepareSvgText: async (_project: Project, mode: string) => {
    if (mode !== 'embed') throw new Error(`asked for ${mode}`)
    if (!seen.fonts) throw new Error('offline')
    return seen.fonts
  },
}))

function animated(withText: boolean): Project {
  const project = createDefaultProject()
  const text = createText({ id: 'label', text: 'Hello', fontFamily: 'Inter, sans-serif' })
  const nodes = withText ? { ...project.nodes, label: text } : project.nodes
  return {
    ...project,
    nodes,
    rootIds: withText ? [...project.rootIds, 'label'] : project.rootIds,
    duration: 1000,
    tracks: [
      {
        id: 'fade',
        nodeId: withText ? 'label' : project.rootIds[0]!,
        property: 'opacity',
        keyframes: [
          { id: 'k0', time: 0, value: 0, easing: { kind: 'linear' } },
          { id: 'k1', time: 1000, value: 1, easing: { kind: 'linear' } },
        ],
      },
    ],
  }
}

const t = (key: string, vars?: Record<string, string | number>) =>
  vars ? `${key} ${JSON.stringify(vars)}` : key

beforeEach(() => {
  seen.media = []
  seen.fonts = null
})

describe('exportSvgAs raster frames', () => {
  it('a GIF made without the dialog carries the embedded fonts', async () => {
    seen.fonts = { fontCss: '@font-face{font-family:"Inter"}', missing: [] }
    const result = await exportSvgAs(animated(true), 'gif', { name: 'Logo', t })
    expect(result.name).toBe('Logo.gif')
    expect(seen.media).toHaveLength(1)
    expect(seen.media[0]!.text).toEqual(
      expect.objectContaining({ fontCss: '@font-face{font-family:"Inter"}' }),
    )
    expect(result.notices).toEqual([])
  })

  it('fonts that cannot be embedded are named in a notice, and the GIF is still made', async () => {
    const result = await exportSvgAs(animated(true), 'gif', { name: 'Logo', t })
    expect(seen.media).toHaveLength(1)
    expect(seen.media[0]!.text).toEqual({ missing: ['Inter'] })
    expect(result.notices).toEqual([`export.text.notCarried ${JSON.stringify({ fonts: 'Inter' })}`])
  })

  it('a drawing without text asks for no fonts', async () => {
    await exportSvgAs(animated(false), 'gif', { name: 'Logo', t })
    expect(seen.media).toHaveLength(1)
    expect(seen.media[0]!.text).toBeUndefined()
  })
})
