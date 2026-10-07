// SPDX-License-Identifier: Apache-2.0
import { safePreviewHtml } from './safe-preview'
let previous: string | undefined
let prepared: string | undefined
let previousVersion: number | undefined
let reader: (() => { html: string; version?: number }) | undefined
export function getBrowserPreview(): string | undefined {
  const current = reader?.()
  if (current === undefined) return undefined
  if (current.html !== previous || current.version !== previousVersion) {
    previous = current.html
    previousVersion = current.version
    prepared = safePreviewHtml(current.html, current.version)
  }
  return prepared
}
export function setBrowserPreview(fn?: () => { html: string; version?: number }): void {
  reader = fn
  previous = undefined
  previousVersion = undefined
  prepared = undefined
}
