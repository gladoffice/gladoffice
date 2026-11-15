// SPDX-License-Identifier: Apache-2.0
// What the design editor reaches in the packages that depend on it (docs/spec/
// architecture.md, Artboard capabilities): registered here, before anything of artboard's
// is mounted or drawn, by the Design and Slides island (artboard-island.ts) and by the
// shell's modules that draw artboard pages. Each loader is a literal import(), so every
// module stays in its own lazy chunk and loads on its first use, as before.
import {
  registerArtboardCapabilities,
  type ArtboardCapabilities,
} from '@gladoffice/artboard/capabilities'

registerArtboardCapabilities({
  templates: () => import('@gladoffice/templates'),
  pptx: () => import('@gladoffice/pptx-artboard'),
  pptxEmbeddedFonts: () => import('@gladoffice/pptx-artboard/embedded-fonts'),
  pptxChart: () => import('@gladoffice/pptx-artboard/chart'),
  svgSamples: () => import('@gladoffice/svg/samples'),
  svgArtwork: () => import('@gladoffice/svg/artwork'),
  svgAssetPicker: () => import('@gladoffice/svg/asset-picker'),
  imageEditor: () => import('@gladoffice/image-editor'),
} satisfies ArtboardCapabilities)
