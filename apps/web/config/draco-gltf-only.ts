// SPDX-License-Identifier: Apache-2.0
import type { Plugin } from 'vite'

/**
 * The glTF decoders (docs/spec/scene3d.md, Saving and opening): three's DRACOLoader also
 * names its default, non-glTF decoder files, which the 3D model code never uses (it sets
 * DRACO_GLTF_CONFIG); dropping those three references keeps the files out of the build.
 * The glTF build's files and KTX2Loader's Basis transcoder stay: Vite emits them into
 * assets/ from three's own `new URL(…, import.meta.url)`.
 */
export function dracoGltfOnly(): Plugin {
  const defaults =
    /new URL\( '\.\.\/libs\/draco\/draco_\w+\.(?:js|wasm)', import\.meta\.url \)\.toString\(\)/g
  return {
    name: 'gladoffice-draco-gltf-only',
    enforce: 'pre',
    transform(code, id) {
      if (!/[\\/]three[\\/]examples[\\/]jsm[\\/]loaders[\\/]DRACOLoader\.js$/.test(id)) return null
      if (code.match(defaults)?.length !== 3)
        this.error('DRACOLoader no longer names its three default decoder files as expected')
      return code.replace(defaults, "''")
    },
  }
}
