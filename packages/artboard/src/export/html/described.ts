// SPDX-License-Identifier: Apache-2.0
// What a listener gets of an exported page's pictures, charts, described groups and slide titles
// (docs/spec/document-accessibility.md, Part D). A website's own tags come after it, in
// semantic-tags.ts.
import type { CanvasElement, ChartElement } from '../../types'

export const chartLabel = ({ alt, chart }: ChartElement): string =>
  alt ?? [chart.title, ...chart.series.map((s) => s.name)].filter(Boolean).join(', ')

const ACTIVE = 'a[href],[role="link"],button,input,select,textarea,audio,video,iframe'

/** `slide`: 0-based, when the page is a slide, whose title is a heading. */
export function describeElement(node: HTMLElement, el: CanvasElement, slide?: number): void {
  if (el.type === 'image') {
    const alt = el.equation ?? el.alt
    const own = [...node.querySelectorAll('img')].find((img) => !img.closest('[aria-hidden]'))
    if (alt && own) own.alt = alt
    return
  }
  const active = node.matches(ACTIVE)
  if (slide !== undefined && el.type === 'text') {
    if (active || (el.role !== 'title' && el.placeholder !== 'title') || !el.text.trim()) return
    node.setAttribute('role', 'heading')
    node.setAttribute('aria-level', slide ? '2' : '1')
  }
  const label = el.type === 'chart' ? chartLabel(el) : el.type === 'group' ? el.alt : undefined
  if (label === undefined) return
  const holds = !!node.querySelector(ACTIVE)
  if (label) {
    node.setAttribute('aria-label', label)
    // a picture's parts are not read, so what holds a link stays a group
    if (!active) node.setAttribute('role', holds ? 'group' : 'img')
  } else if (!active && !holds) node.setAttribute('aria-hidden', 'true')
}
