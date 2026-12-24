// SPDX-License-Identifier: Apache-2.0
/**
 * The Optimized SVG export (docs/spec/svg-editor.md, Optimized SVG): the saved file's
 * artwork without the editor's model and editor-only attributes, through SVGO (MIT) with
 * the options of `svg-optimize-options.ts`. Loaded with `import()` only by that export; SVGO's
 * browser build loads with it (the same build runs in the CLI).
 */
import type { Config } from 'svgo/browser'
import { WEB_ADDRESS, type Project } from '../model/types'
import { savedArtwork } from './svg-file'
import { svgoConfig, type OptimizeOptions } from './svg-optimize-options'
import type { SvgText } from './svg-serialization'

export { withWebAddresses } from './svg-serialization'

/** Attributes only this editor reads: the layer names and the asset and bone markers. */
const editorAttribute = (name: string) =>
  name === 'data-name' || (name.startsWith('data-gladoffice-') && name !== WEB_ADDRESS)

/** An SVGO plugin that drops the editor-only attributes. */
const dropEditorAttributes = {
  name: 'gladofficeEditorAttributes',
  fn: () => ({
    element: {
      enter(node: { attributes: Record<string, string> }) {
        for (const name of Object.keys(node.attributes))
          if (editorAttribute(name)) delete node.attributes[name]
      },
    },
  }),
}

/** Runs SVGO over any SVG markup with these options. */
export async function optimizeMarkup(svg: string, options: OptimizeOptions): Promise<string> {
  const { optimize } = await import('svgo/browser')
  const config = svgoConfig(options, svg)
  // the plugin names are SVGO's own (svg-optimize-options.ts lists them)
  const plugins = [dropEditorAttributes, ...config.plugins] as Config['plugins']
  return optimize(svg, { ...config, plugins }).data
}

/** The drawing as an optimized plain SVG. */
export function optimizedSvg(
  project: Project,
  options: OptimizeOptions,
  text?: SvgText,
): Promise<string> {
  return optimizeMarkup(savedArtwork(project, text), options)
}
