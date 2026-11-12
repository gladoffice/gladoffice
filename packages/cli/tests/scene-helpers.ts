// SPDX-License-Identifier: Apache-2.0
// Stand-ins for `@gladoffice/scene3d-core/recipe` in the scene tests (docs/spec/scene3d.md,
// AI and outside agents): until its branch is merged, recipes build as a box of their sizes.
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three'
import type { Recipe } from '../../scene3d-core/src/doc/index'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { newScene, saveScene, sceneLibrary, sceneRecipes } from '../src/formats/scene'
import { tempDir } from './helpers'

/** a real catalogue id whose file the stand-in library holds */
export const LIBRARY_CHAIR = 'kenney-furniture-chair'

/**
 * A stand-in for the fetched model library: the real catalogue, and one file, a saved box,
 * for LIBRARY_CHAIR. `missing()` points at a folder without files (not installed).
 */
export async function injectLibrary() {
  const dir = tempDir()
  mkdirSync(join(dir, 'models'))
  const doc = newScene()
  await doc.apply([{ op: 'add', node: { kind: 'primitive', shape: 'box' } }])
  writeFileSync(join(dir, 'models', `${LIBRARY_CHAIR}.glb`), await saveScene(doc))
  doc.dispose()
  sceneLibrary.dir = dir
  return {
    missing: () => (sceneLibrary.dir = tempDir()),
    restore: () => (sceneLibrary.dir = dir),
  }
}

const TABLE: Recipe = {
  name: 'Table',
  params: [
    { id: 'width', label: 'Width', value: 1.2, min: 0.4, max: 3 },
    { id: 'height', label: 'Height', value: 0.72, min: 0.3, max: 1.2 },
  ],
  parts: [],
}

/** sets the stand-ins on the CLI's scene format */
export function injectRecipes() {
  sceneRecipes.build = (_recipe, values = {}) => {
    const group = new Group()
    const { width = 1, height = 1 } = values
    group.add(
      new Mesh(
        new BoxGeometry(width, height, 0.7).translate(0, height / 2, 0),
        new MeshStandardMaterial(),
      ),
    )
    return group
  }
  sceneRecipes.source = async () => ({
    recipeGuide: async () => '# Recipes\n\nA recipe is plain JSON with params and parts.',
    galleryList: () => [{ id: 'table' }],
    loadGalleryRecipe: async () => structuredClone(TABLE),
  })
}
