// SPDX-License-Identifier: Apache-2.0
// The categories and series names of a chart in a Word or PowerPoint file for a translation
// (docs/spec/translate-document.md): the file keeps them in the chart and in its workbook.
import type { Pkg } from '@gladoffice/ooxml-repair/pkg'
import {
  children,
  attr,
  escapeText,
  serialize,
  textOf,
  touch,
  walk,
  type El,
} from '@gladoffice/ooxml-repair/xml'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'

export interface ChartLabel {
  id: string
  text: string
  /** `category` or `series`, and its place among them */
  of: 'category' | 'series'
  index: number
  /** where the chart keeps it: once with each series */
  at: El[]
}

const inside = (el: El | undefined, ...path: string[]): El | undefined =>
  path.reduce<El | undefined>(
    (from, name) => from && children(from).find((each) => each.name === name),
    el,
  )

/** The labels of a chart; null when it has some that cannot be written to its workbook. */
export function chartLabels(root: El, name: string): ChartLabel[] | null {
  const all = walk(root)
  const series = all.filter((el) => el.name === 'c:ser')
  if (!series.length) return all.some((el) => el.name === 'cx:series') ? null : []
  // of a chart of two types the engine reads the first alone
  if (new Set(series.map((ser) => ser.parent)).size > 1) return null
  const categories = new Map<number, ChartLabel>()
  const names: ChartLabel[] = []
  let clear = true
  series.forEach((ser, index) => {
    const tx = inside(ser, 'c:tx')
    const value = inside(tx, 'c:strRef', 'c:strCache', 'c:pt', 'c:v') ?? inside(tx, 'c:v')
    if (value)
      names.push({
        id: `${name}/series${index + 1}`,
        text: textOf(value),
        of: 'series',
        index,
        at: [value],
      })
    const cat = inside(ser, 'c:cat')
    if (inside(cat, 'c:multiLvlStrRef')) clear = false
    for (const pt of children(inside(cat, 'c:strRef', 'c:strCache') ?? ser)) {
      const value = pt.name === 'c:pt' ? inside(pt, 'c:v') : undefined
      if (!value) continue
      const at = Number(attr(pt, 'idx'))
      const text = textOf(value)
      const known = categories.get(at)
      if (known) {
        clear &&= known.text === text
        known.at.push(value)
      } else
        categories.set(at, {
          id: `${name}/category${at + 1}`,
          text,
          of: 'category',
          index: at,
          at: [value],
        })
    }
  })
  return clear ? [...categories.values(), ...names] : null
}

/** Writes new labels into a chart and into its workbook, which Edit Data opens. */
export async function writeChartLabels(
  pkg: Pkg,
  part: string,
  labels: readonly ChartLabel[],
  given: readonly { label: ChartLabel; text: string }[],
): Promise<void> {
  // the workbook's table takes the name of a column once
  const taken = new Map(
    labels.flatMap((label) =>
      label.of === 'series' && !given.some((each) => each.label === label)
        ? [[label.text.toLowerCase(), label.text] as const]
        : [],
    ),
  )
  const changes = given.map(({ label, text: base }) => {
    if (label.of === 'category') return { label, text: base }
    let text = base
    const isTaken = () => (taken.get(text.toLowerCase()) ?? label.text) !== label.text
    for (let n = 2; isTaken(); n++) text = base + n
    taken.set(text.toLowerCase(), label.text)
    return { label, text }
  })
  const before = serialize(pkg.xml(part)!)
  for (const { label, text } of changes)
    for (const value of label.at) {
      value.kids = [escapeText(text)]
      touch(value)
    }
  const book = pkg.targets(part, 'package')[0]
  const held = book && pkg.bytesOf(book)
  if (!held) return
  const patch: { categories?: (string | null)[]; series?: ({ name: string } | null)[] } = {}
  for (const { label, text } of changes) {
    if (label.of === 'category') (patch.categories ??= [])[label.index] = text
    else (patch.series ??= [])[label.index] = { name: text }
  }
  if (patch.categories) patch.categories = Array.from(patch.categories, (each) => each ?? null)
  const { editWorkbook } = await import('@gladoffice/docx-engine/chart-workbook')
  // a formula there stays, and a workbook we cannot read never stops the translation
  const edited = await editWorkbook(toBase64(held), before, { partPath: part, patch }, true).catch(
    () => null,
  )
  if (edited) pkg.write(book, fromBase64(edited.base64))
}
