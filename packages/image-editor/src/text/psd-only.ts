// SPDX-License-Identifier: Apache-2.0
// What a Photoshop text shows that the editor has no setting for (docs/spec/image-editor.md,
// Tools › Text stays editable: Opening). Loaded with the commit.
import type { LayerTextData, TextStyle } from 'ag-psd'
import type { Layer } from '../pixels'

/** the settings of a run that show, each with the value that changes nothing */
const PLAIN: Partial<TextStyle> = {
  tracking: 0,
  autoLeading: true,
  baselineShift: 0,
  fontCaps: 0,
  strikethrough: false,
  horizontalScale: 1,
  verticalScale: 1,
}

/** whether a text layer is still the type layer it was opened from and would look different drawn here */
export function psdOnly(layer: Layer): boolean {
  const raw = layer.text && (layer.psdKept?.text as LayerTextData | undefined)
  if (!raw) return false
  const { style, styleRuns = [], paragraphStyle, paragraphStyleRuns = [] } = raw
  const styles = [style, ...styleRuns.map((r) => r.style)]
  const paragraphs = [paragraphStyle, ...paragraphStyleRuns.map((r) => r.style)]
  return (
    paragraphs.some((p) => (p?.justification ?? 'left') !== 'left') ||
    Object.entries(PLAIN).some(([key, plain]) =>
      styles.some((s) => (s?.[key as keyof TextStyle] ?? plain) !== plain),
    )
  )
}
