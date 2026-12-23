// SPDX-License-Identifier: Apache-2.0
// What a file holds beside its scene survives a save, or is named (docs/spec/scene3d.md,
// Saving and opening › What a file holds beside its scene).
import { afterEach, describe, expect, test, vi } from 'vitest'
import { SceneDoc } from '../src/doc'
import { OTHER_ANIMATIONS, loadModel, saveModel } from '../src/io'
import { gltfWith, glbPictures, png2x2, texturedGlb } from './io-node-helpers'

const saved = async (change: Parameters<typeof gltfWith>[0]) => {
  const doc = await SceneDoc.open(gltfWith(change), 'tile.gltf')
  const { json } = glbPictures(await doc.save())
  return { doc, json }
}

afterEach(() => vi.unstubAllGlobals())

describe('what a file holds beside its scene', () => {
  test('a saved scene keeps the copyright of its file', async () => {
    const { doc, json } = await saved((g) => (g.asset.copyright = '2026 A. Maker, CC0'))
    expect(json.asset.copyright).toBe('2026 A. Maker, CC0')
    expect(doc.rest.notKept).toEqual([])
    // and a copy of the model as GLB too
    const { object, rest } = await loadModel(
      gltfWith((g) => (g.asset.copyright = 'M')),
      'm.gltf',
    )
    const copy = glbPictures(await saveModel(object, 'glb', rest?.credit))
    expect(copy.json.asset.copyright).toBe('M')
  })

  test('a saved scene keeps the author, licence and source in its asset extras', async () => {
    const extras = { author: 'A. Maker', license: 'CC0', source: 'https://example.com/tile' }
    const { json } = await saved((g) => (g.asset.extras = extras))
    expect(json.asset.extras).toEqual(extras)
    const { object, rest } = await loadModel(
      gltfWith((g) => (g.asset.extras = extras)),
      'm.gltf',
    )
    const copy = glbPictures(await saveModel(object, 'glb', rest?.credit))
    expect(copy.json.asset.extras).toEqual(extras)
  })

  test('the shown scene keeps its name', async () => {
    const { json } = await saved((g) => {
      g.scenes = [
        { name: 'Front hall: day', nodes: [0] },
        { name: 'Front hall: day', nodes: [0] },
      ]
      g.scene = 1
    })
    expect(json.scenes.map((s: { name?: string }) => s.name)).toEqual([
      'Front hall: day',
      'Front hall: day',
    ])
  })

  test('a light keeps its children on every open and save, in the shown scene and another', async () => {
    let bytes = gltfWith((g) => {
      g.extensionsUsed = ['KHR_lights_punctual']
      g.extensions = {
        KHR_lights_punctual: { lights: [{ type: 'directional' }, { type: 'spot' }] },
      }
      const light = (index: number) => ({ extensions: { KHR_lights_punctual: { light: index } } })
      g.nodes = [
        { ...light(0), name: 'sun', children: [2] },
        { ...light(1), name: 'other sun', children: [3] },
        { mesh: 0, name: 'shade' },
        { name: 'socket' },
      ]
      g.scenes = [{ nodes: [0] }, { nodes: [1] }]
    })
    const counts: number[][] = []
    for (const name of ['a.gltf', 'a.glb', 'a.glb']) {
      bytes = await (await SceneDoc.open(bytes, name)).save()
      const { json } = glbPictures(bytes)
      counts.push(json.scenes.map((s: any) => json.nodes[s.nodes[0]].children.length))
      expect(json.nodes.map((n: { name?: string }) => n.name)).toEqual(
        expect.arrayContaining(['shade', 'socket']),
      )
    }
    // its own child and the target three writes as an empty node
    expect(counts).toEqual([
      [2, 2],
      [2, 2],
      [2, 2],
    ])
  })

  test('the old specular-glossiness material is named and left out, as it would override an edit', async () => {
    const { doc, json } = await saved((g) => {
      g.extensionsUsed = ['KHR_materials_pbrSpecularGlossiness']
      g.materials[0].extensions = {
        KHR_materials_pbrSpecularGlossiness: { diffuseFactor: [0.5, 0.5, 0.5, 0.5] },
      }
    })
    expect(doc.rest.notKept).toEqual(['KHR_materials_pbrSpecularGlossiness'])
    expect(json.materials[0].extensions).toBeUndefined()
  })

  test('the other scenes of a file are written back after the shown one', async () => {
    const { doc, json } = await saved((g) => {
      g.nodes = [
        { mesh: 0, name: 'tile' },
        { mesh: 0, name: 'big tile', scale: [2, 2, 2], extras: { note: 'kept' } },
        { children: [1], name: 'pair of' },
      ]
      g.scenes = [{ name: 'Second', nodes: [2, 0] }, { nodes: [0] }]
      g.scene = 1
    })
    expect(doc.describe().map((n) => n.name)).toEqual(['tile'])
    expect(json.scene).toBe(0)
    expect(json.scenes).toHaveLength(2)
    const second = json.scenes[1]
    expect(second.name).toBe('Second')
    const [pair, tile] = second.nodes.map((n: number) => json.nodes[n])
    expect(pair.name).toBe('pair of')
    expect(json.nodes[pair.children[0]]).toMatchObject({
      name: 'big tile',
      scale: [2, 2, 2],
      extras: { note: 'kept' },
    })
    expect(tile.mesh).toBeDefined()
    // one mesh and one picture, shared as before
    expect(json.images).toHaveLength(1)
    // a second open and save changes nothing more
    const again = await SceneDoc.open(await doc.save(), 'tile.glb')
    expect(again.rest.scenes).toHaveLength(1)
    expect(again.rest.notKept).toEqual([])
    // editing the shown scene leaves the other one as it was
    const id = again.describe()[0]!.id
    await again.apply([{ op: 'material', id, material: { color: '#ff0000' } }])
    const edited = glbPictures(await again.save()).json
    const colour = (scene: number) => {
      const node = edited.scenes[scene].nodes.map((n: number) => edited.nodes[n]).at(-1)
      const { material } = edited.meshes[node.mesh].primitives[0]
      return edited.materials[material].pbrMetallicRoughness.baseColorFactor
    }
    expect(colour(0)).toEqual([1, 0, 0, 1])
    expect(colour(1)).toBeUndefined()
  })

  test('the scene keeps its animation beside another scene, whose own animations are named', async () => {
    const animate = (node: number) => (g: Record<string, any>) => {
      g.nodes = [{ mesh: 0, name: 'tile' }, { name: 'other' }]
      g.scenes = [{ nodes: [0] }, { nodes: [1] }]
      // two keys: the times and the places are read from the triangle's own numbers
      g.accessors.push(
        { bufferView: 0, byteOffset: 8, componentType: 5126, count: 2, type: 'SCALAR' },
        { bufferView: 0, componentType: 5126, count: 2, type: 'VEC3' },
      )
      g.animations = [
        {
          name: 'move',
          channels: [{ sampler: 0, target: { node, path: 'translation' } }],
          samplers: [{ input: 2, output: 3 }],
        },
      ]
    }
    const shown = await saved(animate(0))
    expect(shown.doc.rest.notKept).toEqual([])
    expect(shown.json.scenes).toHaveLength(2)
    expect(shown.json.animations).toHaveLength(1)
    const other = await saved(animate(1))
    expect(other.doc.rest.notKept).toEqual([OTHER_ANIMATIONS])
  })

  test('a picture outside the file is written back as its address', async () => {
    const doc = await SceneDoc.open(texturedGlb('textures/tile.png'), 'tile.glb')
    const { json } = glbPictures(
      await SceneDoc.open(await doc.save(), 'tile.glb').then((d) => d.save()),
    )
    expect(json.images).toEqual([{ uri: 'textures/tile.png' }])
    expect(json.textures[0].source).toBe(0)
    expect(json.materials[0].pbrMetallicRoughness.baseColorTexture.index).toBe(0)
    // a WebP goes through its extension, as in the file it came from
    const webp = await SceneDoc.open(texturedGlb('tile.webp'), 'tile.glb')
    const out = glbPictures(await webp.save()).json
    expect(out.textures[0].extensions.EXT_texture_webp.source).toBe(0)
    expect(out.images).toEqual([{ uri: 'tile.webp' }])
  })

  test('a model added to a scene brings no address of an outside picture', async () => {
    const doc = SceneDoc.create()
    const asset = await doc.addAsset(texturedGlb('textures/tile.png'), 'tile.glb')
    await doc.apply([{ op: 'add', node: { kind: 'model', asset } }])
    expect(JSON.stringify(glbPictures(await doc.save()).json)).not.toContain('textures/tile.png')
  })

  test('an unknown extension that refers to nothing is written back where it was', async () => {
    const wind = { mode: 'gusts', strength: 0.4, tags: ['a', 'b'] }
    const { doc, json } = await saved((g) => {
      g.extensionsUsed = ['ACME_wind', 'ACME_paint']
      g.nodes[0].extensions = { ACME_wind: wind }
      g.materials[0].extensions = { ACME_paint: { finish: 'matt' } }
      g.scenes[0].extensions = { ACME_wind: { mode: 'calm' } }
    })
    expect(doc.rest.notKept).toEqual([])
    expect(json.nodes[json.scenes[0].nodes[0]].extensions).toEqual({ ACME_wind: wind })
    expect(json.materials[0].extensions).toEqual({ ACME_paint: { finish: 'matt' } })
    expect(json.scenes[0].extensions).toEqual({ ACME_wind: { mode: 'calm' } })
    expect(json.extensionsUsed.sort()).toEqual(['ACME_paint', 'ACME_wind'])
    // as extensions, not as extras no other program reads
    expect(JSON.stringify(json)).not.toContain('gltfExtensions')
  })

  test('an unknown extension that may refer to another part, or that the file needs, is named and left out', async () => {
    const { doc, json } = await saved((g) => {
      g.extensionsRequired = ['ACME_needed']
      g.extensionsUsed = ['ACME_needed', 'KHR_materials_variants', 'MSFT_lod', 'ACME_pointer']
      g.extensions = { KHR_materials_variants: { variants: [{ name: 'red' }] } }
      g.meshes[0].primitives[0].extensions = {
        KHR_materials_variants: { mappings: [{ material: 0, variants: [0] }] },
      }
      g.nodes[0].extensions = {
        MSFT_lod: { ids: [0] },
        ACME_pointer: { at: '/nodes/0/scale' },
        ACME_needed: { on: true },
      }
      // what an earlier export left in extras: references to the parts of another file
      g.nodes[0].extras = { gltfExtensions: { MSFT_lod: { ids: [7] } }, note: 'mine' }
    })
    expect(doc.rest.notKept.sort()).toEqual([
      'ACME_needed',
      'ACME_pointer',
      'KHR_materials_variants',
      'MSFT_lod',
    ])
    expect(json.extensionsUsed).toBeUndefined()
    const node = json.nodes[json.scenes[0].nodes[0]]
    expect(node.extensions).toBeUndefined()
    expect(node.extras).toMatchObject({ note: 'mine' })
    expect(JSON.stringify(json)).not.toContain('gltfExtensions')
  })

  test('the extensions the writer knows are not named', async () => {
    const { doc, json } = await saved((g) => {
      g.extensionsUsed = ['KHR_materials_ior', 'KHR_materials_diffuse_roughness']
      g.materials[0].extensions = { KHR_materials_ior: { ior: 1.4 } }
    })
    expect(doc.rest.notKept).toEqual([])
    expect(json.materials[0].extensions.KHR_materials_ior.ior).toBe(1.4)
    const rough = await saved((g) => {
      g.materials[0].extensions = {
        KHR_materials_diffuse_roughness: { diffuseRoughnessFactor: 0.5 },
      }
    })
    expect(rough.doc.rest.notKept).toEqual(['KHR_materials_diffuse_roughness'])
  })

  test('in a browser an outside picture is drawn blank and written back as its address', async () => {
    // the browser's branch of the picture reader (three's reader also names `self`)
    vi.stubGlobal('self', globalThis)
    const drawn: string[] = []
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
      drawn.push(blob.type)
      return { width: 1, height: 1, close() {} }
    })
    const doc = await SceneDoc.open(texturedGlb('textures/tile.png'), 'tile.glb')
    expect(drawn).toEqual(['image/png'])
    expect(glbPictures(await doc.save()).json.images).toEqual([{ uri: 'textures/tile.png' }])
    // a picture inside the file is written as its bytes
    const inside = await SceneDoc.open(texturedGlb(), 'tile.glb')
    expect(glbPictures(await inside.save()).images[0]!.bytes).toEqual(png2x2())
  })
})
