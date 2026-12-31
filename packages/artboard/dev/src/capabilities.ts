// SPDX-License-Identifier: Apache-2.0
// The dev harness's pages register the artboard's capabilities before anything else
// (docs/spec/architecture.md, Artboard capabilities), as the web build does.
import {
  registerArtboardCapabilities,
  type ArtboardCapabilities,
} from '../../src/host/capabilities'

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
