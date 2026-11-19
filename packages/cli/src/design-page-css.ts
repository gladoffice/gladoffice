// SPDX-License-Identifier: Apache-2.0
// The editor's stylesheets on the CLI's design page (design-page.ts): what the canvas draws
// with, for `render` and for the Export dialog's exports run on the page
// (design-page-files.ts), added once.
import resetCss from '@gladoffice/artboard/reset.css?raw'
import themeCss from '@gladoffice/artboard/theme.css?raw'
import editorCss from '@gladoffice/artboard/editor.css?raw'
import { exportAnimationCss } from '@gladoffice/artboard/animation/keyframes'

/**
 * The sheets src/styles.css imports, in its order, then the player's hidden state for
 * elements waiting for their entrance (render --time).
 */
export function useArtboardCss(): void {
  if (document.getElementById('gladoffice-artboard-css')) return
  const style = document.createElement('style')
  style.id = 'gladoffice-artboard-css'
  style.textContent = [resetCss, themeCss, editorCss].join('\n') + exportAnimationCss()
  document.head.append(style)
  document.body.style.margin = '0'
}
