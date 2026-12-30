// SPDX-License-Identifier: Apache-2.0
/** OMML read into a small element tree, and the helpers the two OMML readers share. */
import { XMLParser } from 'fast-xml-parser'

export interface El {
  name: string
  attrs: Record<string, string>
  kids: El[]
  /** the element's own text (m:t), whitespace kept */
  text: string
}

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '',
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  jPath: false,
  // for numeric references (&#8722;), which writers of ASCII XML use
  htmlEntities: true,
})

type Raw = Record<string, unknown>

/** Word's markup around parts of an equation; w:del and w:moveFrom are not current content */
const WRAPPERS = new Set([
  'w:ins',
  'w:moveTo',
  'w:sdt',
  'w:sdtContent',
  'w:smartTag',
  'w:hyperlink',
])

function convert(raw: Raw): El | null {
  const name = Object.keys(raw).find((k) => k !== ':@' && k !== '#text')
  if (!name) return null
  const el: El = { name, attrs: (raw[':@'] as Record<string, string>) ?? {}, kids: [], text: '' }
  const body = raw[name]
  if (Array.isArray(body)) {
    for (const child of body as Raw[]) {
      if ('#text' in child) el.text += String(child['#text'])
      else {
        const kid = convert(child)
        if (kid) el.kids.push(...(WRAPPERS.has(kid.name) ? kid.kids : [kid]))
      }
    }
  }
  return el
}

/** every <m:oMath> fragment of `xml`, in order (an oMathPara unwrapped) */
export function ommlFragmentsOf(xml: string): string[] {
  // `(?=[\s>])` keeps <m:oMathPara> from matching; oMath never nests
  return xml.match(/<m:oMath(?=[\s>])(?:\s[^>]*)?>[\s\S]*?<\/m:oMath>/g) ?? []
}

/** the <m:oMath> elements of `xml` (fragments or a bare body); [] when it is not XML */
export function readOmml(xml: string): El[] {
  const fragments = ommlFragmentsOf(xml)
  const sources =
    fragments.length > 0 ? fragments : xml.includes('<m:') ? [`<m:oMath>${xml}</m:oMath>`] : []
  const out: El[] = []
  for (const source of sources) {
    try {
      const parsed = parser.parse(source) as Raw[]
      for (const raw of parsed) {
        const el = convert(raw)
        if (el?.name === 'm:oMath') out.push(el)
      }
    } catch {
      // a broken fragment is skipped, as Word skips what it cannot read
    }
  }
  return out
}

export const child = (el: El | undefined, name: string): El | undefined =>
  el?.kids.find((k) => k.name === name)

export const children = (el: El | undefined, name: string): El[] =>
  el ? el.kids.filter((k) => k.name === name) : []

/** content children: no property bags (m:*Pr) */
export const content = (el: El | undefined): El[] =>
  el ? el.kids.filter((k) => !k.name.endsWith('Pr')) : []

/** m:val of a property (m:fPr/m:type …); undefined when absent */
export function prop(el: El, pr: string, name: string): string | undefined {
  const p = child(child(el, pr), name)
  if (!p) return undefined
  return p.attrs['m:val'] ?? ''
}

/** an on/off property: present without a value, or with a true value */
export function on(el: El, pr: string, name: string): boolean {
  const v = prop(el, pr, name)
  return v !== undefined && !['0', 'false', 'off'].includes(v.toLowerCase())
}

/** bold and italic of an ordinary-text run: Word's w:rPr, or PowerPoint's a:rPr */
export function textFace(r: El): { bold: boolean; italic: boolean } {
  const word = child(r, 'w:rPr')
  const drawing = child(r, 'a:rPr')?.attrs
  const has = (key: 'b' | 'i') => {
    const own = child(word, `w:${key}`)
    if (own) return !['0', 'false', 'off'].includes((own.attrs['w:val'] ?? '1').toLowerCase())
    return drawing?.[key] === '1' || drawing?.[key] === 'true'
  }
  return { bold: has('b'), italic: has('i') }
}

/** the text of a run's m:t children */
export const runText = (r: El): string =>
  r.kids
    .filter((k) => k.name === 'm:t')
    .map((k) => k.text)
    .join('')

/** a run's OMML font and whether it is ordinary text (m:nor) */
export function runFont(r: El): { scr?: string; sty?: string; nor: boolean } {
  const rPr = child(r, 'm:rPr')
  const nor = child(rPr, 'm:nor')
  return {
    nor: !!nor && !['0', 'false', 'off'].includes((nor.attrs['m:val'] ?? '1').toLowerCase()),
    ...(child(rPr, 'm:scr') ? { scr: child(rPr, 'm:scr')!.attrs['m:val'] ?? '' } : {}),
    ...(child(rPr, 'm:sty') ? { sty: child(rPr, 'm:sty')!.attrs['m:val'] ?? '' } : {}),
  }
}
