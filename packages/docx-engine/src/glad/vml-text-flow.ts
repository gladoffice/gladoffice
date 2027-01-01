// SPDX-License-Identifier: Apache-2.0
// The way the text of a VML text box runs, in the words of wps:bodyPr vert.
import { vmlStyleProp } from '../parse-vml'
import type { TextboxVert } from '../types'

/** from the style of the v:textbox; undefined for text across the box */
export function vmlTextFlow(style: string): TextboxVert | undefined {
  const flow = vmlStyleProp(style, 'layout-flow')
  if (flow === 'vertical-ideographic') return 'eaVert'
  if (flow !== 'vertical') return undefined
  return vmlStyleProp(style, 'mso-layout-flow-alt') === 'bottom-to-top' ? 'vert270' : 'vert'
}
