// SPDX-License-Identifier: Apache-2.0
// The page script of the CLI's diagram renderer (formats/diagrams.ts): bundled for the
// browser by build.mjs and run in a headless Chrome, where Mermaid can measure text and
// a canvas can draw the PNG fallback. It touches nothing outside the page.
import { diagramImage, renderDiagramImage } from '@gladoffice/markdown-docx/diagrams'

;(globalThis as { gladofficeDrawDiagram?: typeof renderDiagramImage }).gladofficeDrawDiagram =
  renderDiagramImage
// a finished SVG (the music score) as a PNG at twice its width
;(
  globalThis as { gladofficeRasterSvg?: (svg: string, width: number) => Promise<string | null> }
).gladofficeRasterSvg = async (svg, width) => (await diagramImage(svg, width))?.base64 ?? null
