// SPDX-License-Identifier: Apache-2.0
// After an overflow walk (docs/testing/overflow.md, Output): every part in the output folder
// becomes finds.jsonl, and its finds grouped by cause become groups.json and GROUPS.md.
// `bun e2e/web/overflow-report.ts <output folder>`
import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Find, Part } from './overflow-walk'

const out = resolve(process.argv[2] ?? '.')
const root = resolve(import.meta.dirname, '../..')
/** a folder's parts by file name, their crops named from the output folder */
const partsOf = (folder: string) =>
  globSync('*.json', { cwd: join(out, folder, 'parts') }).map((name): [string, Part] => {
    const part = JSON.parse(readFileSync(join(out, folder, 'parts', name), 'utf8')) as Part
    for (const find of part.finds) if (find.crop) find.crop = join(folder, find.crop)
    return [name, part]
  })
// the first pass (each editor as it opens) speaks for an editor the walk did not come to
const parts = [...new Map([...partsOf('first'), ...partsOf('')]).values()]
const all = parts.flatMap((part) => part.finds)
// long content is to blame only for what the same place does not do with its own English text
const inEnglish = new Set(
  all.filter((f) => f.variant === 'en').map((f) => `${f.selector}|${f.kind}|${f.text}`),
)
// a control that is gone takes its text with it: one find
const goneControls = new Set(
  all
    .filter((f) => f.kind === 'gone' && f.control)
    .map((f) => `${f.editor}|${f.width}|${f.variant}|${f.text}`),
)
const finds = all.filter(
  (f) =>
    (f.kind !== 'gone' ||
      f.control ||
      !goneControls.has(`${f.editor}|${f.width}|${f.variant}|${f.text}`)) &&
    (!f.variant.startsWith('long') || !inEnglish.has(`${f.selector}|${f.kind}|${f.text}`)),
)
writeFileSync(join(out, 'finds.jsonl'), finds.map((find) => JSON.stringify(find)).join('\n') + '\n')

type Rank = 'P1' | 'P2' | 'P3'
const rank = (find: Find): Rank => {
  if (find.wide || find.kind === 'ellipsis' || find.kind === 'placeholder') return 'P3'
  // the tail of a letter, no more
  if (find.kind === 'cut-height' && find.over <= 2.5) return 'P3'
  if (find.kind === 'offscreen' && find.control) return 'P1'
  if (find.control && (find.kind === 'gone' || (find.kind === 'outside' && find.over > 8)))
    return 'P1'
  return 'P2'
}
interface Group {
  rank: Rank
  kind: string
  selector: string
  by?: string
  /** the places: one text of one editor, in however many languages, widths and surfaces */
  finds: number
  editors: string[]
  widths: number[]
  variants: string[]
  /** also in English: no language is to blame */
  english: boolean
  over: number
  texts: string[]
  surfaces: string[]
  crops: string[]
}
const groups = new Map<string, Group>()
const places = new Set<string>()
const add = <T>(list: T[], item: T | undefined, most = Infinity) => {
  if (item !== undefined && list.length < most && !list.includes(item)) list.push(item)
}
for (const find of finds) {
  // the component's element is the cause, wherever it stands
  const id = `${find.kind}|${find.selector}`
  let group = groups.get(id)
  if (!group)
    groups.set(
      id,
      (group = {
        rank: rank(find),
        kind: find.kind,
        selector: find.selector,
        by: find.by,
        finds: 0,
        editors: [],
        widths: [],
        variants: [],
        english: false,
        over: 0,
        texts: [],
        surfaces: [],
        crops: [],
      }),
    )
  const place = `${id}|${find.editor.split('+')[0]}|${find.key ?? find.text}`
  if (!places.has(place)) group.finds++
  places.add(place)
  if (rank(find) < group.rank) group.rank = rank(find)
  group.english ||= find.variant === 'en'
  group.over = Math.max(group.over, find.over)
  add(group.editors, find.editor)
  add(group.widths, find.width)
  add(group.variants, find.variant)
  add(group.texts, find.text.slice(0, 70), 4)
  add(group.surfaces, find.surface, 6)
  add(group.crops, find.crop, 4)
}
const sorted = [...groups.values()].sort(
  (a, b) => a.rank.localeCompare(b.rank) || b.finds - a.finds,
)
writeFileSync(join(out, 'groups.json'), JSON.stringify(sorted, null, 1))

/** the source's own count: components that draw a menu, a dialog or a popover */
const opens =
  /role="(dialog|alertdialog|menu|listbox)"|<dialog\b|\bpopover(=|\b)|<(Dropdown|MenuSelect|Dialog|Popover)\b/
const surfaces = globSync('{apps,packages}/*/src/**/*.svelte', { cwd: root }).filter(
  (file) => !/styles-site/.test(file) && opens.test(readFileSync(join(root, file), 'utf8')),
)
const shown = new Set(
  parts
    .flatMap((part) => part.components)
    .map((file) => file.replace(/^.*?\/?((?:apps|packages)\/)/, '$1')),
)
const unseen = surfaces.filter((file) => !shown.has(file.replace(/^apps\/web\//, ''))).sort()

const count = (list: { reason: string }[]) => {
  const by = new Map<string, number>()
  for (const { reason } of list) {
    const short = reason.replace(/^the way there: /, '').slice(0, 60)
    by.set(short, (by.get(short) ?? 0) + 1)
  }
  return [...by].sort((a, b) => b[1] - a[1]).map(([reason, n]) => `${reason}: ${n}`)
}
const lines = [
  '# Overflow walk: groups',
  '',
  '| editor | width | surfaces reached | openers not reached | finds | s |',
  '| --- | --- | --- | --- | --- | --- |',
  ...parts.map(
    (part) =>
      `| ${part.editor} | ${part.width} | ${part.surfaces.length} | ${part.missed.length} | ${part.finds.length} | ${Math.round(part.ms / 1000)} |`,
  ),
  '',
  `Components that draw a menu, dialog or popover: ${surfaces.length} in the source, ${surfaces.length - unseen.length} seen by the walk.`,
  '',
  '## Not reached, by reason',
  '',
  ...count(parts.flatMap((part) => part.missed)).map((line) => `- ${line}`),
  '',
  '## Components not seen',
  '',
  ...unseen.map((file) => `- ${file}`),
  '',
  ...(['P1', 'P2', 'P3'] as const).flatMap((r) => [
    `## ${r}`,
    '',
    '| places | kind | element | over | widths | variants | editors | text | crop |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...sorted
      .filter((group) => group.rank === r)
      .map(
        (g) =>
          `| ${g.finds} | ${g.kind} | ${g.selector} | ${g.over} | ${g.widths.join(' ')} | ${g.variants.join(' ')} | ${g.editors.join(' ')} | ${g.texts[0]?.replaceAll('|', '/')} | ${g.crops[0] ?? ''} |`,
      ),
    '',
  ]),
]
writeFileSync(join(out, 'GROUPS.md'), lines.join('\n'))
console.log(
  `${finds.length} finds in ${sorted.length} groups: ${(['P1', 'P2', 'P3'] as const).map((r) => `${r} ${sorted.filter((g) => g.rank === r).length}`).join(', ')}; ${surfaces.length - unseen.length} of ${surfaces.length} components seen`,
)
