// SPDX-License-Identifier: Apache-2.0
// The texts of a Word or PowerPoint file for a translation, and writing them back on the package
// itself (docs/spec/translate-document.md): only paragraphs with a new text change.
import { isRtlLang } from '@gladoffice/i18n'
import {
  acceptTexts,
  markedText,
  translatedParts,
  type TextPlace,
  type TextRun,
  type TranslatableText,
} from '@gladoffice/i18n/translate-texts'
import { RTL_CHAR } from '@gladoffice/platform/text-direction'
import { Pkg } from '@gladoffice/ooxml-repair/pkg'
import { assertOfficeZip } from '@gladoffice/ooxml-repair/office-zip'
import {
  append,
  attr,
  child,
  children,
  decode,
  escapeText,
  insertChild,
  make,
  removeAttr,
  removeEl,
  serialize,
  setAttr,
  textOf,
  touch,
  walk,
  type El,
} from '@gladoffice/ooxml-repair/xml'

import { chartLabels, writeChartLabels, type ChartLabel } from './office-chart-texts'

type TextKind = 'docx' | 'pptx'

/** An element around runs (a link, an insertion, a field of a link): written again around them. */
interface Wrap {
  open: () => string
  close: () => string
  /** a content control has an id: words a translation puts apart from it stand beside it */
  once?: boolean
}

/** A run of a paragraph: what stands around it, and its XML with its own or with another text. */
interface Unit extends TextRun {
  wraps: readonly Wrap[]
  xml(text?: string): string
  /** runs with one key are one format */
  key?: string
  field?: 'begin' | 'separate' | 'end' | 'code'
  code?: string
}

interface Paragraph {
  p: El
  id: string
  place: TextPlace
  page?: number
  units: Unit[]
  /** a copy for older programs, which takes the text of its original */
  copy: boolean
  text: string | null
}

const tagOf = (el: El) => /^<([^\s/>]+)/.exec(el.open)![1]!
export const up = (el: El, test: (el: El) => boolean): El | null => {
  let at = el.parent
  while (at && !test(at)) at = at.parent
  return at
}

// ───────────────────────────── a paragraph's runs

/** what only a spelling check wrote */
const PROOF =
  /<w:(?:lang|noProof)\b[^>]*\/>|\s(?:lang|altLang|dirty|err|smtClean|noProof)=(?:"[^"]*"|'[^']*')(?=[^<]*>)/g

function unitsOf(parent: El, wraps: readonly Wrap[], link: boolean, lang: string): Unit[] {
  const units: Unit[] = []
  const atom = (kid: El): Unit => ({
    wraps,
    xml: () => serialize(kid),
    fixed: /(Start|End)$/.test(kid.name),
  })
  for (const kid of children(parent)) {
    if (/^(w:pPr|a:pPr|a:endParaRPr|w:proofErr|w:smartTagPr)$/.test(kid.name)) continue
    if (kid.name === 'w:r' || kid.name === 'a:r') units.push(...runUnits(kid, wraps, link, lang))
    else if (kid.name === 'w:sdt') units.push(...(controlUnits(kid, wraps, lang) ?? [atom(kid)]))
    else if (kid.name === 'w:smartTag') units.push(...unitsOf(kid, wraps, link, lang))
    else if (/^w:(hyperlink|ins|moveTo)$/.test(kid.name) && kid.close) {
      const wrap = { open: () => kid.open, close: () => kid.close }
      const inLink = link || kid.name === 'w:hyperlink'
      units.push(...unitsOf(kid, [...wraps, wrap], inLink, lang))
    } else units.push(atom(kid))
  }
  return units
}

/**
 * The words of a content control in a line; null for one that stays: locked, showing data, holding
 * a choice (a date, a list), or of several texts, which a translation could tear in two.
 */
function controlUnits(control: El, wraps: readonly Wrap[], lang: string): Unit[] | null {
  const content = child(control, 'w:sdtContent')
  const settings = child(control, 'w:sdtPr')
  if (!content || keepsItsText(control) || (settings && children(settings).some(isChoice)))
    return null
  const head = children(control).filter((el) => el !== content)
  const wrap = {
    open: () => control.open + head.map(serialize).join('') + content.open,
    close: () => content.close + control.close,
    once: true,
  }
  // like a link it is never left empty
  const units = joined(unitsOf(content, [...wraps, wrap], true, lang))
  return units.length === 1 && units[0]!.text !== undefined ? units : null
}
const isChoice = (el: El) =>
  /:(?:bibliography|checkbox|citation|comboBox|date|docPart(?:List|Obj)|dropDownList|entityPicker|equation|group|picture|repeatingSection(?:Item)?)$/.test(
    el.name,
  )

function runUnits(run: El, wraps: readonly Wrap[], link: boolean, lang: string): Unit[] {
  const tag = tagOf(run)
  const prefix = tag.slice(0, -1)
  const word = run.name === 'w:r'
  const properties = child(run, word ? 'w:rPr' : 'a:rPr')
  const own = properties ? serialize(properties) : ''
  const clean = own.replace(PROOF, '').replace(/^<([^\s/>]+)\s*(?:\/>|>\s*<\/\1>)$/, '')
  const linked = link || (!word && !!properties && !!child(properties, 'a:hlinkClick'))
  const text = (words: string): Unit => ({
    wraps,
    text: words,
    link: linked,
    key: clean,
    xml: (now = words) => {
      // eslint-disable-next-line no-control-regex -- the characters XML 1.0 does not allow
      const shown = escapeText(now.replace(/[\0-\x08\v\f\x0e-\x1f]/g, ''))
      return word
        ? `<${tag}>${wordFormat(clean, prefix, lang, now)}<${prefix}t xml:space="preserve">${shown}</${prefix}t></${tag}>`
        : `<${tag}>${slideFormat(clean, prefix, lang)}<${prefix}t>${shown}</${prefix}t></${tag}>`
    },
  })
  return children(run).flatMap((kid): Unit[] => {
    if (kid === properties) return []
    if (kid.name === 'a:t') return [text(textOf(kid))]
    if (kid.name === 'w:t') {
      const words = textOf(kid)
      return [text(attr(kid, 'xml:space') === 'preserve' ? words : words.trim())]
    }
    if (kid.name === 'w:noBreakHyphen') return [text('\u2011')]
    if (/^w:(softHyphen|lastRenderedPageBreak)$/.test(kid.name)) return []
    const unit: Unit = { wraps, xml: () => `<${tag}>${own}${serialize(kid)}</${tag}>` }
    if (kid.name === 'w:fldChar')
      return [{ ...unit, field: attr(kid, 'w:fldCharType') as Unit['field'] }]
    if (kid.name === 'w:instrText') return [{ ...unit, field: 'code', code: textOf(kid) }]
    return [unit]
  })
}

/** Word reads a right-to-left run's bold, italic and size from their complex-script twins. */
function wordFormat(format: string, prefix: string, lang: string, text: string): string {
  const [own = '', ...tracked] = format.split(new RegExp(`(?=<${prefix}rPrChange)`))
  const plain = own.replace(new RegExp(`<${prefix}rtl\\b[^>]*/>`), '')
  if (!isRtlLang(lang) || !RTL_CHAR.test(text)) return plain + tracked.join('')
  const twins = ['b', 'i', 'sz'].flatMap((name) => {
    const set = new RegExp(`<${prefix}${name}(?=[\\s/>])[^>]*/>`).exec(own)?.[0]
    const has = new RegExp(`<${prefix}${name}Cs\\b`).test(own)
    return set && !has ? [set.replace(`${prefix}${name}`, () => `${prefix}${name}Cs`)] : []
  })
  const added = `${twins.join('')}<${prefix}rtl/>`
  if (!plain) return `<${prefix}rPr>${added}</${prefix}rPr>`
  const all = plain + tracked.join('')
  const at = tracked.length ? plain.length : all.lastIndexOf('</')
  return all.slice(0, at) + added + all.slice(at)
}

const slideFormat = (format: string, prefix: string, lang: string) =>
  format
    ? format.replace(/^<[^\s/>]+/, (open) => `${open} lang="${lang}"`)
    : `<${prefix}rPr lang="${lang}"/>`

/** A field begun in one paragraph and ended in a later one, such as a table of contents. */
export type OpenFields = { result: boolean; code: string }[]
/** fields whose result is a list of the document's own words */
export const LIST_FIELD = /^\s*(TOC|TOA|INDEX|HYPERLINK)\b/i

/**
 * A field is one thing, its value computed; a link's words are text inside it, and so are the
 * lines of a table of contents.
 */
function foldFields(units: Unit[], open: OpenFields): Unit[] {
  const out: Unit[] = []
  for (let i = 0; i < units.length; i++) {
    const unit = units[i]!
    if (unit.field === 'begin') {
      let depth = 0
      let separate = -1
      let code = ''
      let end = i
      for (; end < units.length; end++) {
        const { field } = units[end]!
        if (field === 'begin') depth++
        else if (field === 'end' && --depth === 0) break
        else if (field === 'separate' && depth === 1) separate = end
        else if (field === 'code' && depth === 1 && separate < 0) code += units[end]!.code
      }
      if (end < units.length) {
        const whole = units.slice(i, end + 1)
        const { wraps } = unit
        const alike = whole.every((each) => each.wraps === wraps)
        const xml = (list: Unit[]) => () => list.map((each) => each.xml()).join('')
        if (alike && separate > 0 && /^\s*HYPERLINK\b/i.test(code)) {
          const wrap = { open: xml(units.slice(i, separate + 1)), close: xml([units[end]!]) }
          const inside = [...wraps, wrap]
          const words = units.slice(separate + 1, end)
          out.push(
            ...foldFields(
              words.map((each) => ({ ...each, wraps: inside, link: true })),
              [],
            ),
          )
        } else
          out.push(alike ? { wraps, xml: xml(whole) } : { wraps: [], xml: () => written(whole) })
        i = end
        continue
      }
    }
    const computed = open.some(({ result, code }) => !result || !LIST_FIELD.test(code))
    if (unit.field === 'begin') open.push({ result: false, code: '' })
    else if (unit.field === 'code' && open.length) open.at(-1)!.code += unit.code
    else if (unit.field === 'separate' && open.length) open.at(-1)!.result = true
    else if (unit.field === 'end') open.pop()
    if (!unit.field && !computed) out.push(unit)
    else out.push({ wraps: unit.wraps, xml: () => unit.xml(), fixed: true })
  }
  return out
}

function joined(units: Unit[]): Unit[] {
  const out: Unit[] = []
  for (const unit of units) {
    const last = out.at(-1)
    if (
      unit.text !== undefined &&
      last?.text !== undefined &&
      last.wraps === unit.wraps &&
      last.key === unit.key &&
      last.link === unit.link
    )
      out[out.length - 1] = { ...last, text: last.text + unit.text }
    else out.push(unit)
  }
  return out
}

/** Units as XML, neighbours with the same elements around them inside one copy of these. */
function written(units: readonly { wraps: readonly Wrap[]; xml(): string }[]): string {
  let out = ''
  const used = new Set<Wrap>()
  let around: Wrap[] = []
  units.forEach(({ wraps, xml }, i) => {
    if (units[i - 1]?.wraps !== wraps) {
      around = wraps.filter((wrap) => !wrap.once || !used.has(wrap))
      for (const wrap of around) used.add(wrap)
      out += around.map((wrap) => wrap.open()).join('')
    }
    out += xml()
    if (units[i + 1]?.wraps !== wraps)
      out += around
        .reverse()
        .map((wrap) => wrap.close())
        .join('')
  })
  return out
}

// ───────────────────────────── a file's paragraphs

interface Story {
  part: string
  place: TextPlace
  page?: number
  copy?: boolean
}

function storiesOf(pkg: Pkg, kind: TextKind): Story[] {
  const inside = (part: string, page?: number): Story[] =>
    (
      [
        ['chart', 'chart'],
        ['diagramData', 'diagram'],
        ['diagramDrawing', 'diagram'],
      ] as const
    ).flatMap(([type, place]) =>
      pkg
        .targets(part, type)
        .map((target) => ({ part: target, place, page, copy: type === 'diagramDrawing' })),
    )
  if (kind === 'docx') {
    const stories = [
      { part: pkg.main, place: 'text' as TextPlace },
      ...(['header', 'footer'] as const).flatMap((place) =>
        pkg.targets(pkg.main, place).map((part) => ({ part, place })),
      ),
      ...pkg.targets(pkg.main, 'footnotes').map((part) => ({ part, place: 'footnote' as const })),
      ...pkg.targets(pkg.main, 'endnotes').map((part) => ({ part, place: 'endnote' as const })),
      ...pkg.targets(pkg.main, 'comments').map((part) => ({ part, place: 'comment' as const })),
    ]
    return stories.flatMap((story) => [story, ...inside(story.part)])
  }
  const root = pkg.xml(pkg.main)
  const rels = new Map(pkg.rels(pkg.main).map((rel) => [rel.id, rel.part]))
  const slides = (root ? walk(root) : [])
    .filter((el) => el.name === 'p:sldId')
    .map((el) => {
      const prefix = [...el.scope].find(([, ns]) =>
        /officeDocument\/(20\d\d\/)?relationships$/.test(ns),
      )
      return rels.get(attr(el, `${prefix?.[0] ?? 'r'}:id`) ?? '') ?? ''
    })
    .filter((part) => pkg.has(part))
  return slides.flatMap((part, i) => [
    { part, place: 'text' as const, page: i + 1 },
    ...inside(part, i + 1),
    ...pkg
      .targets(part, 'notesSlide')
      .map((notes) => ({ part: notes, place: 'notes' as const, page: i + 1 })),
  ])
}

export const isFallback = (el: El) => el.name === 'mc:Fallback'
const isDeleted = (el: El) => /^w:(del|moveFrom)$/.test(el.name)
/** a content control whose text is locked, or comes from the file's data */
export const keepsItsText = (el: El): boolean => {
  const settings = el.name === 'w:sdt' && child(el, 'w:sdtPr')
  if (!settings) return false
  const lock = child(settings, 'w:lock')
  return (
    children(settings).some((each) => /dataBinding$/.test(each.name)) ||
    (!!lock && /contentLocked/i.test(attr(lock, 'w:val') ?? ''))
  )
}

/** a chart's categories and series names */
interface Labels {
  part: string
  page?: number
  labels: ChartLabel[]
}

interface AltText {
  el: El
  id: string
  page?: number
  copy: boolean
  text: string
}

const inLine = (el: El) => up(el, (each) => /^w:(p|txbxContent)$/.test(each.name))?.name === 'w:p'

function read(pkg: Pkg, kind: TextKind, lang: string) {
  const paragraphs: Paragraph[] = []
  const altTexts: AltText[] = []
  const roots = new Set<El>()
  const charts: Labels[] = []
  let controls = false
  let labelsStay = false
  for (const { part, place, page, copy } of storiesOf(pkg, kind)) {
    const root = pkg.xml(part)
    if (!root || roots.has(root)) continue
    roots.add(root)
    const name = part.replace(/^.*\/|\.xml$/g, '')
    const fields = new Map<El, OpenFields>()
    let count = 0
    let pictures = 0
    for (const el of walk(root)) {
      if (/^(w:p|wp:docPr|pic:cNvPr)$/.test(el.name) && up(el, isDeleted)) continue
      const older = copy || !!up(el, isFallback)
      if (/^(wp:docPr|pic:cNvPr|p:cNvPr)$/.test(el.name)) {
        const text = decode(attr(el, 'descr') ?? '')
        const id = `${name}/alt${++pictures}`
        // a picture repeats its drawing's
        if (markedText([{ text }]))
          altTexts.push({ el, id, page, text, copy: older || el.name === 'pic:cNvPr' })
        continue
      }
      if (el.name === 'w:sdt' && /\p{L}/u.test(textOf(el)))
        controls ||= keepsItsText(el) || (inLine(el) && !controlUnits(el, [], lang))
      if (el.name !== 'w:p' && el.name !== 'a:p') continue
      const id = `${name}/${++count}`
      const box = up(el, (each) => each.name === 'w:txbxContent')
      const story = box ?? root
      if (!fields.has(story)) fields.set(story, [])
      const units = joined(foldFields(unitsOf(el, [], false, lang), fields.get(story)!))
      const kept = !!up(el, keepsItsText)
      paragraphs.push({
        p: el,
        id,
        place: box
          ? 'textBox'
          : up(el, (each) => each.name === 'w:tbl' || each.name === 'a:tbl')
            ? 'table'
            : place,
        page,
        units,
        copy: older,
        text: kept ? null : markedText(units),
      })
    }
    if (place === 'chart') {
      const labels = chartLabels(root, name)
      labelsStay ||= !labels
      charts.push({ part, page, labels: labels ?? [] })
    }
  }
  return { paragraphs, altTexts, charts, controls, labelsStay, roots }
}

const offered = ({ paragraphs, altTexts, charts }: ReturnType<typeof read>): TranslatableText[] => [
  ...paragraphs.flatMap(({ id, place, page, units, copy, text }) =>
    copy || text === null
      ? []
      : [
          {
            id,
            place,
            ...(page ? { page } : {}),
            text,
            runs: units.map(({ text, link, fixed }) => ({ text, link, fixed })),
          },
        ],
  ),
  ...charts.flatMap(({ page, labels }) =>
    labels.flatMap(({ id, text }) => {
      const marked = markedText([{ text }])
      const place = 'chart' as const
      return marked === null
        ? []
        : [{ id, place, ...(page ? { page } : {}), text: marked, runs: [{ text }] }]
    }),
  ),
  ...altTexts.flatMap(({ id, page, text, copy }) =>
    copy
      ? []
      : [
          {
            id,
            place: 'altText' as const,
            ...(page ? { page } : {}),
            text: markedText([{ text }])!,
            runs: [{ text }],
          },
        ],
  ),
]

/**
 * The file's texts in reading order; `controls`: it has content controls that stay, `labels`:
 * charts whose categories and series names do.
 */
export async function officeTexts(
  bytes: Uint8Array,
  kind: TextKind,
): Promise<{ texts: TranslatableText[]; controls: boolean; labels: boolean }> {
  await assertOfficeZip(bytes, kind)
  const found = read(Pkg.open(bytes), kind, 'en')
  return { texts: offered(found), controls: found.controls, labels: found.labelsStay }
}

/**
 * The file with `given` (translations by id) written in and the direction of `lang`. Throws, and
 * writes nothing, when an id is unknown or a text's marks are wrong.
 */
export async function writeOfficeTexts(
  bytes: Uint8Array,
  kind: TextKind,
  given: Readonly<Record<string, string>>,
  lang: string,
): Promise<Uint8Array> {
  await assertOfficeZip(bytes, kind)
  const pkg = Pkg.open(bytes)
  const found = read(pkg, kind, lang)
  const parts = acceptTexts(offered(found), given)
  const byText = new Map(
    offered(found).flatMap(({ id, place, text }) =>
      id in given ? [[`${place} ${text}`, given[id]!]] : [],
    ),
  )
  /** what goes into a text: a copy's own runs take the translation of its original */
  const partsFor = (
    { id, text, copy }: Pick<Paragraph, 'id' | 'text' | 'copy'>,
    place: TextPlace,
    runs: readonly TextRun[],
  ) => {
    const translation = copy ? byText.get(`${place} ${text}`) : undefined
    return translation === undefined ? parts.get(id) : translatedParts(runs, translation)
  }

  direct(pkg, found.roots, isRtlLang(lang))
  for (const alt of found.altTexts) {
    const translated = partsFor({ ...alt, text: markedText([alt]) }, 'altText', [alt])?.[0]?.text
    if (translated !== undefined)
      setAttr(alt.el, 'descr', escapeText(translated).replace(/"/g, '&quot;'))
  }
  // a text box's paragraphs before the one it stands in, whose XML holds them
  for (const paragraph of [...found.paragraphs].reverse()) {
    const { p, units } = paragraph
    const translated = partsFor(paragraph, paragraph.place, units)
    if (!translated) continue
    const now = translated.map(({ run, text }) => ({
      wraps: units[run]!.wraps,
      xml: () => units[run]!.xml(text),
    }))
    const first = children(p).filter((el) => /^[wa]:pPr$/.test(el.name))
    const last = children(p).filter((el) => el.name === 'a:endParaRPr')
    p.kids = [...first, written(now), ...last]
    touch(p)
  }
  for (const { part, labels } of found.charts) {
    const changes = labels.flatMap((label) => {
      const text = parts.get(label.id)?.[0]?.text
      return text === undefined || text === label.text ? [] : [{ label, text }]
    })
    if (changes.length) await writeChartLabels(pkg, part, labels, changes)
  }
  if (kind === 'docx') setLanguage(pkg, lang)
  return pkg.save(kind)
}

// ───────────────────────────── direction and language

/** Every paragraph and table of the stories in the direction of the language. */
function direct(pkg: Pkg, roots: Iterable<El>, rtl: boolean): void {
  const styles = pkg.xml(pkg.targets(pkg.main, 'styles')[0] ?? '')
  const isOn = (el: El | undefined) => !!el && !/^(0|false|off)$/.test(attr(el, 'w:val') ?? '')
  const rtlStyles = !!styles && walk(styles).some((el) => el.name === 'w:bidi' && isOn(el))
  const setWord = (el: El, holder: string, name: string, inherited: boolean) => {
    let properties = child(el, holder)
    const had = properties && child(properties, name)
    if (rtl ? isOn(had) : !had && !inherited) return
    if (!properties) insertChild(el, (properties = make(el, `<${holder}/>`)), 0)
    if (had) removeEl(had)
    if (rtl || inherited)
      append(properties, make(properties, `<${name}${rtl ? '' : ' w:val="0"'}/>`))
  }
  for (const root of roots)
    for (const el of walk(root)) {
      if (el.name === 'w:p') setWord(el, 'w:pPr', 'w:bidi', rtlStyles)
      else if (el.name === 'w:tbl') setWord(el, 'w:tblPr', 'w:bidiVisual', false)
      else if (el.name === 'a:p' || el.name === 'a:tbl') {
        const holder = el.name === 'a:p' ? 'a:pPr' : 'a:tblPr'
        let properties = child(el, holder)
        if ((properties && attr(properties, 'rtl') === '1') === rtl || (!rtl && !properties))
          continue
        if (!properties) insertChild(el, (properties = make(el, `<${holder}/>`)), 0)
        if (rtl) setAttr(properties, 'rtl', '1')
        else removeAttr(properties, 'rtl')
        if (el.name === 'a:p') mirror(el, properties, rtl)
      }
    }
}

/** PowerPoint aligns to a side of the box, whatever the direction. */
function mirror(p: El, properties: El, rtl: boolean): void {
  const side = attr(properties, 'algn')
  if (side === 'l' || side === 'r') setAttr(properties, 'algn', side === 'l' ? 'r' : 'l')
  else if (side === undefined && rtl) {
    // a title's own alignment is its layout's, often centred
    const shape = up(p, (el) => el.name === 'p:sp')
    const placeholder = shape && walk(shape).find((el) => el.name === 'p:ph')
    if (!/title/i.test((placeholder && attr(placeholder, 'type')) ?? ''))
      setAttr(properties, 'algn', 'r')
  }
}

/** The document's language for spelling and hyphenation, where Word keeps it for each script. */
function setLanguage(pkg: Pkg, lang: string): void {
  const styles = pkg.xml(pkg.targets(pkg.main, 'styles')[0] ?? '')
  const defaults = styles && walk(styles).find((el) => el.name === 'w:rPrDefault')
  if (!defaults) return
  let format = child(defaults, 'w:rPr')
  if (!format) append(defaults, (format = make(defaults, '<w:rPr/>')))
  let language = child(format, 'w:lang')
  if (!language) append(format, (language = make(format, '<w:lang/>')))
  const script = isRtlLang(lang) ? 'bidi' : /^(zh|ja|ko)/.test(lang) ? 'eastAsia' : 'val'
  setAttr(language, `w:${script}`, lang === 'zh' ? 'zh-CN' : lang)
}
