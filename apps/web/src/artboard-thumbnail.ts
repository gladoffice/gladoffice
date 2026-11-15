// SPDX-License-Identifier: Apache-2.0
// A file's thumbnail drawn by the design editor's renderer (thumbnails.ts), loaded on first
// use: its charts come through the one capability the shell's thumbnails reach
// (docs/spec/architecture.md, Artboard capabilities).
import { registerArtboardCapabilities } from '@gladoffice/artboard/capabilities'

registerArtboardCapabilities({ pptxChart: () => import('@gladoffice/pptx-artboard/chart') })

export { designThumbnail } from '@gladoffice/artboard/thumbnail'
