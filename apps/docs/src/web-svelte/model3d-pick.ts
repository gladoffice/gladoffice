// SPDX-License-Identifier: Apache-2.0
/**
 * The file picker of Insert › 3D model and Replace model (docs/spec/docs-model3d.md,
 * Editor), opened in the click itself so the browser allows it; the model is read later.
 */
const ACCEPT = '.glb,.gltf,.obj,.stl,model/gltf-binary,model/gltf+json,model/obj,model/stl'

/** a model file the user picks, or null when they cancel */
export function pickModelFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = ACCEPT
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true })
    input.addEventListener('cancel', () => resolve(null), { once: true })
    input.click()
  })
}
