// SPDX-License-Identifier: Apache-2.0
// The 3D switch in the design catalog (docs/spec/scene3d.md, Feature switch): Vitest builds
// with it off, so the ops that make 3D content are gone; with3d puts them back.
import { describe, expect, it } from 'vitest'
import { createDocument } from '../utils/factory'
import { applyDesignOps, designOpCatalogBody, designElementFields } from './design-ops'
import { artboardGuideTopics, artboardTools } from './tools'

const applyDescription = (with3d: boolean) =>
  artboardTools(with3d).common.find((c) => c.tool.name === 'design_apply')!.tool.description

const opEnum = (with3d: boolean) =>
  (
    artboardTools(with3d).common.find((c) => c.tool.name === 'design_apply')!.tool.inputSchema as {
      properties: { ops: { items: { properties: { op: { enum: string[] } } } } }
    }
  ).properties.ops.items.properties.op.enum

describe('the 3D switch in the design catalog', () => {
  it('in-app agent catalog excludes the ops that make 3D content when off', () => {
    expect(designOpCatalogBody().ops.map((o) => o.op)).not.toContain('addModel3d')
    expect(opEnum(false)).not.toContain('addModel3d')
    expect(applyDescription(false)).not.toContain('addModel3d')
    expect(designElementFields(false).join('\n')).not.toContain('addModel3d')
    const elements = artboardGuideTopics(false).find((t) => t.name === 'elements')!
    expect(elements.text()).not.toContain('addModel3d')
    // the ops on an existing 3D model stay
    expect(opEnum(false)).toEqual(
      expect.arrayContaining(['setModel3dCamera', 'setModel3dInteractive']),
    )
  })

  it('in-app agent catalog includes the ops that make 3D content when on', () => {
    expect(designOpCatalogBody(true).ops.map((o) => o.op)).toContain('addModel3d')
    expect(opEnum(true)).toContain('addModel3d')
    expect(applyDescription(true)).toContain('addModel3d')
    expect(designElementFields(true).join('\n')).toContain('addModel3d')
    const elements = artboardGuideTopics(true).find((t) => t.name === 'elements')!
    expect(elements.text()).toContain('addModel3d')
  })

  it('refuses addModel3d as an unknown op when off', () => {
    const doc = createDocument({ name: 'd', width: 800, height: 600 })
    const out = applyDesignOps(doc, [
      { op: 'addModel3d', page: 0, src: 'data:model/gltf-binary;base64,AAAA' },
    ])
    expect('failure' in out && out.failure.reason).toBe('unknown_op')
  })
})
