// SPDX-License-Identifier: Apache-2.0
// The svg area's headless export routes (exports/types.ts): data only, loaded at startup.
// The SVG Vector editor's own exporters (docs/spec/svg-editor.md, Samples, (f)).
import type { ExportArea } from './types'

export const SVG_EXPORTS: ExportArea = {
  name: 'svg',
  routes: {
    // webp and Lottie JSON: `svg export` (the MCP schema budget keeps this list short)
    svg: ['pdf', 'png', 'gif', 'mp4', 'webm', 'zip', 'lottie', 'svg'],
  },
  notes: [
    "svg → pdf (vector, no browser), png/webp (a frame), gif/mp4/webm/zip (the animation; zip = PNG frames) (local Chrome), json/lottie (Lottie, dotLottie), svg (Optimized SVG through SVGO, --svgo <json>): the SVG Vector editor's exporters; --time, --fps, --resolution",
  ],
  load: () => import('./svg'),
}
