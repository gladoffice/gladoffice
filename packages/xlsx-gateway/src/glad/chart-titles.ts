// SPDX-License-Identifier: Apache-2.0
// A new text in an axis title that keeps its font, turn and place, as a chart's own title does.

const TITLE = /<c:title>[\s\S]*?<\/c:title>/

/** The axis with `escaped` as its title's text; undefined when the title has no format to keep. */
export function retitledAxis(axisInner: string, escaped: string): string | undefined {
  const title = TITLE.exec(axisInner)?.[0]
  if (!title || !/<a:(?:rPr|defRPr)\b|<a:bodyPr\s/.test(title)) return undefined
  let first = true
  const retitled = title.replace(/<a:t>[\s\S]*?<\/a:t>|<a:t\/>/g, () => {
    const text = first ? escaped : ''
    first = false
    return `<a:t>${text}</a:t>`
  })
  return first ? undefined : axisInner.replace(TITLE, () => retitled)
}
