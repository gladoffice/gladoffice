// SPDX-License-Identifier: Apache-2.0

/**
 * On whatever the editor draws on the page that no export writes: its handles, buttons and labels,
 * a chart's data grid, text deleted or hidden (docs-export-lifecycle.md, What an export leaves out).
 */
export const NOT_EXPORTED = { 'data-not-exported': '' }

export function notExported<T extends HTMLElement>(drawn: T): T {
  drawn.dataset.notExported = ''
  return drawn
}
