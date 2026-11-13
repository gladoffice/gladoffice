// SPDX-License-Identifier: Apache-2.0
// The example links of a style's prompt (docs/spec/styles-site.md, Style page, Prompt): the
// style's live web page, its showcase pictures and previews of its templates, as absolute
// addresses on our own sites, for each choice of Made for.
import type {
  PageKind,
  PromptExample,
  PromptKind,
} from '../../../../packages/stylepick/src/prompt/index'
import type { Style, TemplateCard } from './types'

type ExampleChoice = PromptKind | 'any'

/** the template categories that show a prompt kind in use */
const KIND_CATEGORIES: Record<PageKind | 'video', readonly string[]> = {
  deck: ['presentation'],
  site: ['website', 'mobile-app'],
  poster: ['poster', 'flyer', 'announcement', 'banner'],
  doc: ['doc', 'newsletter', 'resume', 'brochure', 'letterhead', 'menu', 'worksheet'],
  social: ['social-post', 'social-story', 'youtube-thumbnail', 'quote'],
  card: ['card', 'invitation', 'business-card', 'certificate'],
  video: ['video', 'mobile-video', 'social-story'],
}
const KINDS = Object.keys(KIND_CATEGORIES) as (PageKind | 'video')[]

/** links in all: the section stays within eight lines with its intro */
export const MAX_EXAMPLES = 7
const MAX_PICTURES = 2

interface ExampleUrls {
  /** a template's live web page in the page's language, or none */
  page: (id: string) => string | undefined
  picture: (name: string) => string
  preview: (id: string) => string
}

/** templates taking turns by category, newest first within each, so a mix shows variety */
function mixed(templates: readonly TemplateCard[]): TemplateCard[] {
  const groups = new Map<string, TemplateCard[]>()
  for (const t of [...templates].sort((a, b) => a.at - b.at))
    groups.set(t.category, [...(groups.get(t.category) ?? []), t])
  const out: TemplateCard[] = []
  for (let i = 0; out.length < templates.length; i++)
    for (const g of groups.values()) if (g[i]) out.push(g[i]!)
  return out
}

/**
 * The example links for each Made for choice. Up to four of a kind's own template previews
 * come first (a website: its live web page before them), then the style's pictures, the live
 * web page, and other previews; Any
 * starts with the pictures and the live web page, then a mix of the templates. DESIGN.md
 * takes the website's.
 */
export function promptExamples(
  style: Pick<Style, 'pictures' | 'templates' | 'hero'>,
  templates: ReadonlyMap<string, TemplateCard>,
  urls: ExampleUrls,
): Record<ExampleChoice, PromptExample[]> {
  const pageUrl = style.hero?.kind === 'site' ? urls.page(style.hero.id) : undefined
  const page: PromptExample[] = pageUrl ? [{ kind: 'page', url: pageUrl }] : []
  const pictures: PromptExample[] = style.pictures
    .slice(0, MAX_PICTURES)
    .map((p) => ({ kind: 'picture', url: urls.picture(p.name) }))
  const cards = mixed(
    style.templates
      .map((id) => templates.get(id))
      .filter((t): t is TemplateCard => !!t && t.id !== style.hero?.id),
  )
  const previews = (list: readonly TemplateCard[]): PromptExample[] =>
    list.map((t) => ({ kind: 'preview', url: urls.preview(t.id) }))
  const cap = (list: PromptExample[]) => list.slice(0, MAX_EXAMPLES)
  const out = {
    any: cap([...pictures, ...page, ...previews(cards)]),
    picture: [] as PromptExample[],
  } as Record<ExampleChoice, PromptExample[]>
  for (const kind of KINDS) {
    const own = cards.filter((t) => KIND_CATEGORIES[kind].includes(t.category))
    const rest = cards.filter((t) => !own.includes(t))
    const first = previews(own.slice(0, 4))
    const later = [...previews(own.slice(4)), ...previews(rest)]
    out[kind] = cap(
      kind === 'site'
        ? [...page, ...first, ...pictures, ...later]
        : [...first, ...pictures, ...page, ...later],
    )
  }
  // a DESIGN.md is for websites and apps first
  out.designmd = out.site
  return out
}
