// SPDX-License-Identifier: Apache-2.0
// A text box's drawn height in the page's own pixels (docs/spec/editors.md, Canvas
// performance, Measuring texts): its laid-out height, which neither the canvas zoom nor a
// turn of the box or of a group around it changes. A bounding rectangle grows with a turn
// (a 760 px line turned by 6° is 99 px tall on the screen) and would store that as the height.
export function boxHeight(n: HTMLElement): number {
  const cs = getComputedStyle(n)
  const px = (v: string) => parseFloat(v) || 0
  const h = px(cs.height)
  if (cs.boxSizing === 'border-box') return h
  return h + px(cs.paddingTop) + px(cs.paddingBottom) + px(cs.borderTopWidth) + px(cs.borderBottomWidth)
}
