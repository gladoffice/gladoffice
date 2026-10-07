// SPDX-License-Identifier: Apache-2.0
/** Shared bundled subsets are requested only for document text using that script.
 * Canvas drawing alone does not initiate @font-face fetches in all browsers. */
const pending = new Map<string, Promise<unknown>>()
export function documentFallbackFamily(text: string): string | undefined {
  if (/[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]/u.test(text)) return 'Noto Sans Arabic'
  if (/[\u2e80-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff00-\uffef]/u.test(text))
    return 'Noto Sans CJK GO'
  return undefined
}
export async function loadDocumentSubsets(text: string): Promise<void> {
  const families = [
    /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]/u.test(text) ? 'Noto Sans Arabic' : '',
    /[\u2e80-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff00-\uffef]/u.test(text) ? 'Noto Sans CJK GO' : '',
  ].filter(Boolean)
  await Promise.all(
    families.map((family) => {
      let load = pending.get(family)
      if (!load) {
        load = document.fonts.load(`16px ${JSON.stringify(family)}`, text).catch(() => {
          console.warn(`GladOffice: ${family} is unavailable; the browser will use a local fallback.`)
          return []
        })
        pending.set(family, load)
      }
      return load
    }),
  )
}
export function installDocumentFontTail(): void {
  const proto = CanvasRenderingContext2D.prototype
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'font')
  if (!descriptor?.set || !descriptor.get || !descriptor.configurable) return
  const previous = descriptor.set
  Object.defineProperty(proto, 'font', {
    ...descriptor,
    set(value: string) {
      const next = value.includes('Noto Sans CJK GO')
        ? value
        : value.replace(
            /,\s*(sans-serif|serif)(?=,|$)/i,
            ', "Noto Sans CJK GO", "Noto Sans Arabic", $1',
          )
      previous.call(this, next)
    },
  })
}

/** Inspect text without serializing a whole OOXML model (anchors can be huge). */
export async function loadValueFonts(value: unknown): Promise<void> {
  let cjk = false
  let arabic = false
  const visit = (part: unknown): void => {
    if (cjk && arabic) return
    if (typeof part === 'string') {
      cjk ||= /[\u2e80-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff00-\uffef]/u.test(part)
      arabic ||= /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]/u.test(part)
    } else if (Array.isArray(part)) {
      for (const child of part) {
        visit(child)
        if (cjk && arabic) break
      }
    } else if (part && typeof part === 'object') {
      for (const [key, child] of Object.entries(part)) {
        if (!['anchor', 'originalXml', 'base64', 'bytes'].includes(key)) visit(child)
        if (cjk && arabic) break
      }
    }
  }
  visit(value)
  await loadDocumentSubsets((cjk ? '中' : '') + (arabic ? 'ع' : ''))
}
