// SPDX-License-Identifier: Apache-2.0
let reader: (() => string) | undefined
export function getBrowserPreview(): string | undefined {
  return reader?.()
}
export function setBrowserPreview(fn?: () => string): void {
  reader = fn
}
