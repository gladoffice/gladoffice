// SPDX-License-Identifier: Apache-2.0
// The Design and Slides island (editor-runtime.ts, src/shell-registry.ts): what the design
// editor reaches in the packages that depend on it, registered before the island loads
// (docs/spec/architecture.md, Artboard capabilities). Each loader is a literal import()
// in this chunk, so every module stays in its own lazy chunk and loads on first use.
import {
  registerArtboardCapabilities,
  type ArtboardCapabilities,
} from '@gladoffice/artboard/capabilities'

registerArtboardCapabilities({
  templates: () => import('@gladoffice/templates'),
  pptx: () => import('@gladoffice/pptx-artboard'),
  pptxOpen: () => import('@gladoffice/pptx-artboard/open'),
  pptxEmbeddedFonts: () => import('@gladoffice/pptx-artboard/embedded-fonts'),
  pptxChart: () => import('@gladoffice/pptx-artboard/chart'),
  pptxPlayer: () => import('@gladoffice/pptx-artboard/preset-player'),
  svgSamples: () => import('@gladoffice/svg/samples'),
  svgArtwork: () => import('@gladoffice/svg/artwork'),
  imageEditor: () => import('@gladoffice/image-editor'),
} satisfies ArtboardCapabilities)

export * from '@gladoffice/artboard/island'
