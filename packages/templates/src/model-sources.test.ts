// SPDX-License-Identifier: MIT
// Library models in templates (docs/spec/fly-through.md, 4.1): a template names a model of the
// 3D model library as `model:<id>`; the tools read it from the library's fetched files.
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { modelSourceProblems } from '../scripts/validate-core.mjs'
import { inlineModelsFromDisk, libraryModelFile } from '../scripts/model-sources.mjs'
import { referenceModels } from '../tools/models-to-library.mjs'
import { flyThroughCheck } from '../tools/fly-through-check'
import type { Template } from '@gladoffice/artboard/types'

const GLB = 'data:model/gltf-binary;base64,Z2xURgIAAAA='
const deck = (src: string) => ({
  id: 'deck',
  pages: [
    {
      id: 'a',
      elements: [{ id: 'm', type: 'model3d', src }],
      flyThrough: { kind: 'space', objects: [{ id: 'o', src, pose: { at: [0, 0, 0] } }] },
    },
  ],
  flyThrough: { kind: 'model', src, bounds: { center: [0, 0, 0], radius: 1 } },
})
/** a model of the library whose file is fetched here (the `models` pack is optional) */
const fetched = libraryModelFile('kenney-space-rover') ? 'kenney-space-rover' : null

describe('library models in templates', () => {
  it('the validator refuses a GLB embedded in a template', () => {
    const problems = modelSourceProblems(deck(GLB))
    expect(problems).toHaveLength(3)
    expect(problems.join('\n')).toMatch(/model fly-through: embedded 3D model/)
    expect(problems.join('\n')).toMatch(/page 0 space object: embedded/)
    expect(problems.join('\n')).toMatch(/page 0 3D model: embedded/)
    expect(modelSourceProblems(deck('model:no-such-model'))[0]).toMatch(
      /model:no-such-model is not in the 3D model library/,
    )
    expect(modelSourceProblems(deck('model:kenney-space-rover'))).toEqual([])
  })

  it.skipIf(!fetched)('a fly-through check resolves library models from disk', () => {
    const { template, missing } = inlineModelsFromDisk(deck(`model:${fetched}`))
    expect(missing).toEqual([])
    expect((template.flyThrough as { src: string }).src).toMatch(
      /^data:model\/gltf-binary;base64,Z2xURg/,
    )
    const gone = inlineModelsFromDisk(deck('model:not-fetched-here'))
    expect(gone.missing).toHaveLength(3)
    expect(gone.template.flyThrough).toBeUndefined()
    expect(gone.template.pages[0]!.elements).toEqual([])
    // the template's fly-through checks as the editor will embed it
    const real = {
      id: 'deck',
      pages: [{ id: 'a', elements: [] }],
      flyThrough: {
        kind: 'model',
        src: `model:${fetched}`,
        bounds: { center: [0, 0.4, 0], radius: 0.6 },
      },
    } as unknown as Template
    expect(flyThroughCheck(real)).toEqual([])
  })

  it('the migration names an embedded library model by its id and leaves the others', () => {
    const text = JSON.stringify(deck(GLB), null, 2)
    const bytes = Buffer.from(GLB.split(',')[1]!, 'base64')
    const sha = createHash('sha256').update(bytes).digest('hex')
    const moved = referenceModels(text, new Map([[sha, 'kenney-test']]))
    expect(moved.moved).toEqual(['kenney-test', 'kenney-test', 'kenney-test'])
    expect(moved.text).not.toContain('data:model')
    expect(JSON.parse(moved.text).flyThrough.src).toBe('model:kenney-test')
    const left = referenceModels(text, new Map())
    expect(left.moved).toEqual([])
    expect(left.left).toHaveLength(3)
  })

  it('a road or 3D object template with a layer that does not fit the kind is refused', () => {
    const sky = { colors: ['#03050f', '#1a2150'] }
    const moving = { colors: ['#00ff00'], depth: 0.5 }
    const road = (layers: object[]) =>
      ({
        id: 'road-deck',
        pages: [{ id: 'a', elements: [] }],
        flyThrough: { kind: 'road', theme: 'neon', layers },
      }) as unknown as Template
    expect(flyThroughCheck(road([sky]))).toEqual([])
    expect(flyThroughCheck(road([sky, moving]))).toEqual([
      'road-deck.json: flyThrough: layer 2 does not fit a road (12.1)',
    ])
    // a 3D object takes a standing ground; a moving layer is refused
    const model = {
      id: 'model-deck',
      pages: [{ id: 'a', elements: [] }],
      flyThrough: {
        kind: 'model',
        src: GLB,
        bounds: { center: [0, 0, 0], radius: 1 },
        layers: [sky, { colors: ['#777777'], depth: 0 }, moving],
      },
    } as unknown as Template
    expect(flyThroughCheck(model)).toEqual([
      'model-deck.json: flyThrough: layer 3 does not fit a model (12.1)',
    ])
  })
})
