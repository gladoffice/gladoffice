// SPDX-License-Identifier: Apache-2.0
/**
 * `measure_text` (docs/spec/agent-editors.md, Design and Slides): the size a text takes
 * before it is placed, measured as Keeping content measures it (Pretext with the faces
 * loaded; the estimate where there is no canvas).
 */
import type { ToolExecution } from '@gladoffice/platform'
import { estimateMeasurer, textHeight } from '../keep/fit'
import { loadTextFonts, pretextMeasurer } from '../keep/measure'
import { setPlainText } from '../text/runs'
import type { ArtboardDocument, TextElement } from '../types'
import { createText } from '../utils/factory'
import { locate } from './op-common'
import { fontFamilies } from './validate'

/** wide enough for any paragraph to stay on one line */
const WIDE = 100_000
const RANGES = {
  fontSize: [6, 600, 'px'],
  fontWeight: [1, 1000, ''],
  lineHeight: [0.5, 4, '× the font size'],
  letterSpacing: [-1, 2, 'em'],
} as const

const fail = (error: string): ToolExecution => ({
  output: JSON.stringify({ error }),
  isError: true,
  summary: 'Rejected',
})

export async function measureText(
  doc: ArtboardDocument,
  input: Record<string, unknown>,
): Promise<ToolExecution> {
  const text = typeof input.text === 'string' && input.text ? input.text : undefined
  let el: TextElement
  if (input.id !== undefined) {
    const hit = locate(doc, String(input.id))
    if (!hit || hit.el.type !== 'text') return fail(`no text element "${String(input.id)}"`)
    el = structuredClone(hit.el)
    if (text) setPlainText(el, text)
  } else if (text) el = createText({ text })
  else return fail('give text or id')
  for (const [key, [min, max, unit]] of Object.entries(RANGES)) {
    const value = input[key]
    if (value === undefined) continue
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
      return fail(`${key} must be a number from ${min} to ${max}${unit ? ` (${unit})` : ''}`)
    Object.assign(el, { [key]: value })
  }
  if (input.fontFamily !== undefined) {
    if (typeof input.fontFamily !== 'string' || !fontFamilies().includes(input.fontFamily))
      return fail(`fontFamily must be a self-hosted family (guide fonts)`)
    el.fontFamily = input.fontFamily
  }
  const asked = input.width
  if (asked !== undefined && (typeof asked !== 'number' || !(asked > 0)))
    return fail('width must be a positive number (px)')
  delete el.fontScale
  delete el.lnSpcReduction
  delete el.autofit
  el.wrap = true
  await loadTextFonts([{ elements: [el] }]).catch(() => undefined)
  const measurer = await pretextMeasurer().catch(() => undefined)
  const m = measurer ?? estimateMeasurer
  const heightAt = (width: number) => {
    el.width = width
    return textHeight(el, m)
  }
  let width = asked as number | undefined
  if (width === undefined) {
    // the narrowest width that keeps every paragraph on its one line
    const target = heightAt(WIDE)
    let lo = 1
    let hi = WIDE
    while (hi - lo > 0.5) {
      const mid = (lo + hi) / 2
      if (heightAt(mid) <= target + 0.5) hi = mid
      else lo = mid
    }
    width = Math.ceil(hi)
  }
  const height = heightAt(width)
  const insets = (el.insets?.t ?? 0) + (el.insets?.b ?? 0)
  const lines = Math.max(1, Math.round((height - insets) / (el.fontSize * el.lineHeight)))
  return {
    output: JSON.stringify({
      width,
      height: Math.ceil(height),
      lines,
      fontFamily: el.fontFamily,
      fontSize: el.fontSize,
      ...(measurer ? {} : { estimate: true }),
    }),
    summary: 'Measured text',
  }
}
