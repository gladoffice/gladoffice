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
  pptxEmbeddedFonts: () => import('@gladoffice/pptx-artboard/embedded-fonts'),
  pptxChart: () => import('@gladoffice/pptx-artboard/chart'),
  svgSamples: () => import('@gladoffice/svg/samples'),
  svgArtwork: () => import('@gladoffice/svg/artwork'),
  svgAssetPicker: () => import('@gladoffice/svg/asset-picker'),
  imageEditor: () => import('@gladoffice/image-editor'),
} satisfies ArtboardCapabilities)
