// SPDX-License-Identifier: Apache-2.0
// The rules for a page's questions (docs/spec/knowledge-site.md, Questions; owner decision
// 2026-11-13), as far as they can be checked mechanically: the count, no question about the
// suite's promises, none that duplicates a conversion page, none that repeats the page itself.
import { canonical } from './format-icon'
import type { AppPage, ConvertPage, Faq, FormatPage, Issue, PageKind } from './schema'
import { linkTargets } from './text'

/** questions a page has when it has any (Questions, rule 4) */
export const FAQ_MIN = 2
export const FAQ_MAX = 4

/** suite-wide promises (Questions, rule 2): stated under the hero, never asked */
export const SUITE_QUESTION =
  /\boffline\b|\binternet connection\b|\bupload|\baccount\b|\bsign(?:-| )?(?:up|in)\b|\blog ?in\b|\bfree\b|\bcosts?\b|\bpay\b|\bprices?\b|\bwatermark|\bopen[- ]source\b|\btracking\b|\banalytics\b|\bprivacy\b|\bprivate\b|\bservers?\b|\bleave my (?:computer|device)\b|\binstall (?:anything|gladoffice)\b/i

/** questions that repeat a part every page of the kind has (Questions, rule 3) */
const REPEATS: Record<PageKind, [RegExp, string][]> = {
  apps: [
    [/\b(?:which|what) (?:files|formats|file types|kinds of files?)\b.*\bopen\b/i, 'the Opens row'],
  ],
  formats: [[/^what (?:is|are) (?:an? )?\.?[a-z0-9]+(?: files?)?\?$/i, 'the lead']],
  convert: [[/^how (?:do|can) (?:i|you) (?:convert|turn|change|save)\b/i, 'the steps']],
}

/** a format named in a question by a word other than its extension */
const NAMES: Record<string, string> = {
  word: 'docx',
  excel: 'xlsx',
  powerpoint: 'pptx',
  keynote: 'key',
  photoshop: 'psd',
  'web page': 'html',
  'plain text': 'txt',
  subtitles: 'srt',
}
/** extensions that are also ordinary English words: only their `.ext` or name counts */
const WORDS = new Set(['key', 'log', 'ts', 'sh'])
const CONVERT_VERB = /\b(?:convert|turn|make|save|export|change|into|get)\b/i

/** the format ids a question names */
function named(q: string, formats: ReadonlySet<string>): Set<string> {
  const found = new Set<string>()
  const lower = q.toLowerCase()
  for (const m of lower.matchAll(/(\.)?\b([a-z0-9]+)\b/g)) {
    const id = canonical(m[2]!)
    if (formats.has(id) && (m[1] || !WORDS.has(id))) found.add(id)
  }
  for (const [name, id] of Object.entries(NAMES))
    if (new RegExp(`\\b${name}\\b`).test(lower)) found.add(id)
  return found
}

/** the main words of a text: lower case, four letters or more, marks and links removed */
function words(text: string): Set<string> {
  const plain = text.replace(/\]\([^)]*\)/g, ' ').replace(/[`*[\]]/g, ' ')
  return new Set(plain.toLowerCase().match(/[a-z0-9][a-z0-9'-]{3,}/g) ?? [])
}

/** an answer that is mostly one of these texts (Questions, rule 3) */
const RESTATES = 0.7
function restates(answer: string, texts: string[]): string | undefined {
  const a = words(answer)
  if (a.size < 5) return undefined
  for (const t of texts) {
    const w = words(t)
    let shared = 0
    for (const x of a) if (w.has(x)) shared++
    if (shared / a.size >= RESTATES) return t
  }
  return undefined
}

interface QuestionPage {
  id: string
  kind: PageKind
  key: string
  en: AppPage | FormatPage | ConvertPage
}

/** The question findings of the English pages; `faq` is checked by the schema first. */
export function questionIssues(pages: readonly QuestionPage[]): Issue[] {
  const issues: Issue[] = []
  const pairs = pages
    .filter((p) => p.kind === 'convert')
    .map((p) => ({ id: p.id, from: p.key.split('-to-')[0]!, to: p.key.split('-to-')[1]! }))
  const formats = new Set([
    ...pages.filter((p) => p.kind === 'formats').map((p) => p.key),
    ...pairs.flatMap((p) => [p.from, p.to]),
  ])
  for (const page of pages) {
    const file = `content/en/${page.id}.json`
    const fail = (field: string, reason: string) => issues.push({ file, field, reason })
    const faq: Faq[] | undefined = page.en.faq
    if (!faq) continue
    if (faq.length < FAQ_MIN || faq.length > FAQ_MAX)
      fail('faq', `has ${faq.length} questions: two to four, or leave faq out (Questions)`)
    // the page's own texts an answer must not restate: hero, glance, facts
    const own = [page.en.lead]
    if (page.kind === 'apps') own.push(...(page.en as AppPage).glance.map((g) => g.text))
    if (page.kind === 'formats') own.push(...(page.en as FormatPage).facts.map((f) => f.value))
    faq.forEach((item, i) => {
      const at = `faq[${i}]`
      if (SUITE_QUESTION.test(item.q))
        fail(
          `${at}.q`,
          'asks about a promise of the whole suite; it is stated under the hero (Questions)',
        )
      for (const [re, part] of REPEATS[page.kind])
        if (re.test(item.q)) fail(`${at}.q`, `repeats ${part} of the page (Questions)`)
      const copy = restates(item.a, own)
      if (copy)
        fail(
          `${at}.a`,
          `restates the page's hero, glance or facts: "${copy.slice(0, 60)}" (Questions)`,
        )
      // conversion pages: their own questions only
      for (const target of linkTargets(item.a))
        if (target.startsWith('convert/') && target !== page.id)
          fail(
            `${at}.a`,
            `links to ${target}: that question belongs to the conversion page (Questions)`,
          )
      if (!CONVERT_VERB.test(item.q)) return
      const names = named(item.q, formats)
      if (page.kind === 'formats') names.add(page.key)
      if (page.kind === 'convert') names.add(page.key.split('-to-')[0]!)
      const self = new Set(page.kind === 'convert' ? page.key.split('-to-') : [])
      // a format page's question is about its own format: one side of the pair is it
      const mine = (p: { from: string; to: string }) =>
        page.kind !== 'formats' || p.from === page.key || p.to === page.key
      const dup = pairs.find(
        (p) =>
          !(self.has(p.from) && self.has(p.to)) && mine(p) && names.has(p.from) && names.has(p.to),
      )
      if (dup) fail(`${at}.q`, `asks for ${dup.id}, which has its own page (Questions)`)
    })
  }
  return issues
}
