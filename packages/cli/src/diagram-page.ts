// SPDX-License-Identifier: Apache-2.0
// The page script of the CLI's diagram renderer (formats/diagrams.ts): bundled for the
// browser by build.mjs and run in a headless Chrome, where Mermaid can measure text and
// a canvas can draw the PNG fallback. It touches nothing outside the page.
import { renderDiagramImage } from '@gladoffice/markdown-docx/diagrams'

;(globalThis as { gladofficeDrawDiagram?: typeof renderDiagramImage }).gladofficeDrawDiagram =
  renderDiagramImage
