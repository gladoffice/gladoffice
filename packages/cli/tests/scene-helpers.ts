// SPDX-License-Identifier: Apache-2.0
// Stand-ins for `@gladoffice/scene3d-core/recipe` in the scene tests (docs/spec/scene3d.md,
// AI and outside agents): until its branch is merged, recipes build as a box of their sizes.
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three'
import type { Recipe } from '../../scene3d-core/src/doc/index'
import { sceneRecipes } from '../src/formats/scene'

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
