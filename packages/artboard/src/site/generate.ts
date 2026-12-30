// SPDX-License-Identifier: Apache-2.0
// A website's generated standard pages (docs/spec/editors/website-app.md, Standard pages):
// article, text, Page not found and list pages made from the template's own design. Pure.
import type { ElementRole, SectionKind } from '../roles'
import { estimateTextHeight } from '../layout/cut'
import { isRtlDocument } from '../layout/direction'
import { relayoutPage } from '../layout/resolve'
import { allRuns, replaceRange } from '../text/runs'
import {
  NEUTRAL_FILTERS,
  type ArtboardDocument,
  type AutoLayout,
  type CanvasElement,
  type GroupElement,
  type ImageElement,
  type Page,
  type ShapeElement,
  type TextElement,
} from '../types'
import type { PagePost } from './settings'
import { groundOf } from '../components/responsive/frame'
import { parseColor } from '../utils/color'
import { forEachElement, remapSync } from '../utils/pages'
import { articleLayout, type ArticleLayout } from './article-layout'
import { roleStyles, textWidth, type RoleStyles, type RoleTextStyle } from './role-styles'
import { standardId, wantedStandardPages, withoutGenerated, type StandardKind } from './standard'
import type { StandardStrings } from './standard-strings'

interface GenerateOptions {
  id: string
  name: string
  strings: StandardStrings
  styles?: RoleStyles
  /** the editor's sample page: its previous and next show */
  sample?: boolean
  /** the list page's id: the footer gets a link to it (List pages on; no designed header change) */
  blog?: string
}

interface ListPost {
  page: string
  title: string
  date: string
  excerpt?: string
  category?: string
  picture?: string
}

const zero = { t: 0, r: 0, b: 0, l: 0 }
const column: AutoLayout = {
  direction: 'column',
  gap: 0,
  padding: zero,
  align: 'stretch',
  justify: 'start',
}

function box(id: string, width: number, height = 0) {
  return { id, width, height, x: 0, y: 0, opacity: 1, rotation: 0 }
}

function group(
  id: string,
  width: number,
  children: CanvasElement[],
  autoLayout: Partial<AutoLayout> = {},
): GroupElement {
  return {
    ...box(id, width),
    type: 'group',
    children,
    layout: { width: 'fill', height: 'hug' },
    autoLayout: { ...column, ...autoLayout, padding: { ...(autoLayout.padding ?? zero) } },
  }
}

function band(
  id: string,
  width: number,
  section: SectionKind,
  children: CanvasElement[],
  { side, bandPadding, gap }: ArticleLayout,
): GroupElement {
  return {
    ...group(id, width, children, {
      align: 'center',
      gap,
      padding: { ...bandPadding, l: side, r: side },
    }),
    role: 'section',
    section,
  }
}

function text(
  id: string,
  role: ElementRole | undefined,
  value: string,
  style: RoleTextStyle,
  width: number,
): TextElement {
  const { tablet, phone, ...base } = style
  const el: TextElement = {
    ...box(id, width),
    ...base,
    type: 'text',
    role,
    text: value,
    align: 'left',
    underline: false,
    strike: false,
    autoHeight: true,
    layout: { width: 'fill', height: 'hug' },
  }
  if (tablet !== undefined || phone !== undefined) {
    el.responsive = {}
    if (tablet !== undefined) el.responsive.tablet = { fontSize: tablet }
    if (phone !== undefined) el.responsive.phone = { fontSize: phone }
  }
  el.height = estimateTextHeight(el, width)
  return el
}

function inline(el: TextElement): TextElement {
  // Hug text has a stored max-content width in the layout engine.
  el.width = textWidth(el) + 8
  el.height = estimateTextHeight(el, el.width)
  el.layout = { height: 'hug', ...el.layout, width: 'hug' }
  return el
}

function rewrite(el: TextElement, value: string | undefined): void {
  // Keep the text as a style source while a metadata field is empty.
  el.hidden = !value
  if (!value || value === el.text) return
  replaceRange(el, 0, el.text.length, value)
  if (el.layout?.width === 'hug') inline(el)
  else if (el.autoHeight !== false && el.layout?.height !== 'fixed')
    el.height = estimateTextHeight(el, el.width)
}

function sourceOf(doc: ArtboardDocument, styles?: RoleStyles) {
  const designed = withoutGenerated(doc).pages
  const home = designed.find((page) => page.role === 'home') ?? designed[0]
  const look = styles ?? roleStyles({ pages: designed })
  const pictures: ImageElement[] = []
  for (const page of designed)
    forEachElement(page, (el) => {
      if (el.type === 'image' && el.role === 'picture' && el.src) pictures.push(el)
    })
  return {
    home,
    designed,
    pictures,
    look,
    // the colour the role styles were chosen to read on
    background: look.background,
    article: articleLayout(look, doc.width),
  }
}

function copyElements<T extends CanvasElement>(
  elements: T[],
  prefix: string,
  local?: { from: string; to: string },
): T[] {
  // Document elements may be reactive proxies and their stored data is JSON.
  const copy = JSON.parse(JSON.stringify(elements)) as T[]
  const tree = { id: '', background: '', elements: copy }
  const ids = new Map<string, string>()
  forEachElement(tree, (el) => {
    const id = `${prefix}-${el.id}`
    ids.set(el.id, id)
    el.id = id
  })
  remapSync(copy, ids)
  forEachElement(tree, (el) => {
    if (el.type === 'line' && el.connector) {
      for (const end of [el.connector.start, el.connector.end])
        if (end) end.id = ids.get(end.id) ?? end.id
    }
    const link = el.link
    if (local && link && 'page' in link && link.page === local.from && link.element) {
      const target = ids.get(link.element)
      if (target) el.link = { ...link, page: local.to, element: target }
    }
  })
  return copy
}

/**
 * the home page's header band; one drawn inside the hero only with a ground of its own, as its
 * links are else chosen to read on the hero's picture
 */
function headerOf(home: Page): CanvasElement | undefined {
  const band = home.elements.find((el) => el.section === 'nav')
  if (band) return band
  let inner: GroupElement | undefined
  forEachElement(home, (el) => {
    if (inner || el.type !== 'group' || el.section !== 'nav') return
    const ground = groundOf(el)
    const fill = ground?.type === 'shape' && typeof ground.fill === 'string' ? ground.fill : ''
    if ((parseColor(fill)?.a ?? 0) >= 0.5) inner = el
  })
  if (!inner) return
  return { ...inner, layout: { ...inner.layout, absolute: false, width: 'fill', height: 'hug' } }
}

function finishPage(
  doc: ArtboardDocument,
  opts: GenerateOptions,
  source: ReturnType<typeof sourceOf>,
  role: 'article' | 'archive',
  bands: GroupElement[],
  post?: PagePost,
): Page {
  const { home, background, designed } = source
  const nav = home && headerOf(home)
  const footer = home?.elements.filter((el) => el.section === 'footer').at(-1)
  const chrome = copyElements(
    [nav, footer].filter((el): el is CanvasElement => !!el),
    `${opts.id}-h`,
    home && { from: home.id, to: opts.id },
  )
  const page: Page = {
    id: opts.id,
    name: opts.name,
    role,
    background,
    autoLayout: {
      ...(home?.autoLayout ?? column),
      padding: { ...(home?.autoLayout?.padding ?? zero) },
    },
    elements: [...(nav ? chrome.slice(0, 1) : []), ...bands, ...(footer ? chrome.slice(-1) : [])],
    ...(post ? { post: { ...post, ...(post.tags ? { tags: [...post.tags] } : {}) } } : {}),
  }
  forEachElement(page, (el) => {
    if (el.type === 'text' && el.navState) delete el.navState.active
  })
  if (footer && opts.blog) linkBlog(chrome.at(-1)!, opts, source.article.parts.nav)
  return relayoutPage(
    page,
    doc.width,
    (el, width, size) =>
      Math.abs(width - el.width) < 0.5 && size === el.fontSize
        ? el.height
        : estimateTextHeight(el, width, size),
    {
      kind: 'site',
      designHeight: doc.height,
      rtl: isRtlDocument({ pages: [...designed, page] }),
    },
  )
}

/**
 * the footer's links get one to the list page, like its last link (a `nav` text, else a text
 * linked to a page), else a link of its own in the colour of the footer's last text
 */
function linkBlog(footer: CanvasElement, opts: GenerateOptions, style: RoleTextStyle) {
  if (footer.type !== 'group') return
  const texts: { el: TextElement; row: GroupElement }[] = []
  const visit = (g: GroupElement) => {
    for (const el of g.children) {
      if (el.type === 'text' && !el.hidden) texts.push({ el, row: g })
      if (el.type === 'group') visit(el)
    }
  }
  visit(footer)
  const like =
    texts.filter(({ el }) => el.role === 'nav').at(-1) ??
    texts.filter(({ el }) => el.role !== 'brand' && el.link && 'page' in el.link).at(-1)
  const last = like?.el
  const link = last
    ? (JSON.parse(JSON.stringify(last)) as TextElement)
    : inline(text('', 'nav', '', { ...style, color: texts.at(-1)?.el.color ?? style.color }, 0))
  link.role = 'nav'
  link.id = `${opts.id}-blog-link`
  replaceRange(link, 0, link.text.length, opts.strings.Blog)
  for (const run of allRuns(link)) delete run.href
  link.link = { page: opts.blog! }
  if (link.layout?.width === 'hug' || !last) inline(link)
  const row = like?.row ?? footer
  row.children.splice(last ? row.children.indexOf(last) + 1 : row.children.length, 0, link)
}

function photo(
  id: string,
  src: string,
  width: number,
  style: ArticleLayout['picture'],
  source?: ImageElement,
): ImageElement {
  const ratio =
    source && source.height > 0 && source.width > 0 ? source.height / source.width : 9 / 16
  return {
    ...box(id, width, width * ratio),
    type: 'image',
    role: 'picture',
    layout: { width: 'fill', height: 'ratio' },
    src,
    picture: source?.picture,
    pictureOrigin: source?.pictureOrigin,
    assetId: source?.assetId,
    assetPack: source?.assetPack,
    alt: source?.alt,
    naturalAspect: source?.naturalAspect,
    cropX: source?.cropX ?? 0.5,
    cropY: source?.cropY ?? 0.5,
    cropScale: source?.cropScale ?? 1,
    flipH: false,
    flipV: false,
    filters: { ...NEUTRAL_FILTERS },
    radius: style?.radius === 9999 ? 'circle' : (style?.radius ?? 0),
    borderColor: style?.borderColor,
    borderWidth: style?.borderWidth,
    shadow: style?.shadow && { ...style.shadow },
  }
}

function framedLabel(
  label: TextElement,
  style: NonNullable<ArticleLayout['button']>,
): GroupElement {
  const { radius, paddingX, paddingY } = style
  const width = label.width + 2 * paddingX
  const height = label.height + 2 * paddingY
  const ground: ShapeElement = {
    ...box(`${label.id}-ground`, width, height),
    type: 'shape',
    fill: style.fill,
    shapeId: radius === 9999 ? 'pill' : radius ? 'rounded-rect' : 'rect',
    ...(radius > 0 && radius !== 9999
      ? { adjust: { adj: (100000 * radius) / Math.max(1, Math.min(width, height)) } }
      : {}),
    stroke: style.borderColor,
    strokeWidth: style.borderWidth ?? 0,
    layout: { absolute: true, constraints: { h: 'left-right', v: 'top-bottom' } },
  }
  return {
    ...group(`${label.id}-frame`, width, [ground, label], {
      direction: 'row',
      align: 'center',
      padding: { l: paddingX, r: paddingX, t: paddingY, b: paddingY },
    }),
    height,
    layout: { width: 'hug', height: 'hug' },
  }
}

function chip(id: string, value: string, style: RoleTextStyle, page?: string): GroupElement {
  const label = inline(text(id, 'tag', value, style, 0))
  if (page) label.link = { page }
  return framedLabel(label, {
    fill: 'transparent',
    borderColor: style.color,
    borderWidth: 1,
    radius: 9999,
    paddingX: style.fontSize * 0.65,
    paddingY: style.fontSize * 0.15,
  })
}

/** Build an article, a text page or a page-not-found page with the template's design. */
export function articlePage(
  doc: ArtboardDocument,
  opts: GenerateOptions & { variant: 'post' | 'text' | '404'; post?: PagePost },
): Page {
  const { id, name, strings, variant } = opts
  const post = variant === 'post' ? opts.post : undefined
  const source = sourceOf(doc, opts.styles)
  const layout = source.article
  const { measure, gap, headingGap, parts } = layout
  const title =
    variant === '404'
      ? strings['Page not found']
      : variant === 'post'
        ? strings['Make something with your hands']
        : name
  const body =
    strings[
      'Choose something you can finish in one sitting. A small bowl, a folded notebook or a simple print gives you room to try a technique and see what happens.'
    ]
  const titleBox = text(`${id}-title`, 'title', title, parts.title, measure)
  const contents: CanvasElement[] = [titleBox]
  if (variant === 'post') {
    const category = text(
      `${id}-category`,
      'eyebrow',
      post?.category ?? '',
      parts.category,
      measure,
    )
    const date = inline(text(`${id}-date`, 'date', post?.date ?? '', parts.meta, measure))
    const author = inline(text(`${id}-author`, 'author', post?.author ?? '', parts.meta, measure))
    category.hidden = !post?.category
    date.hidden = !post?.date
    author.hidden = !post?.author
    const meta = group(`${id}-meta`, measure, [date, author], {
      direction: 'row',
      gap: gap / 2,
      wrap: true,
    })
    meta.hidden = date.hidden && author.hidden
    const [lead, figure = lead] = source.pictures
    const heading = text(
      `${id}-heading`,
      'heading',
      strings['Start with one small project'],
      parts.heading,
      measure,
    )
    heading.layout!.margin = { ...zero, t: headingGap - gap }
    const tagRow = group(
      `${id}-tags`,
      measure,
      (post?.tags?.length ? post.tags : [strings['Getting started|sample post tag']]).map(
        (tag, i) => chip(`${id}-tag-${i}`, tag, parts.tag),
      ),
      { direction: 'row', gap: gap / 2, wrap: true },
    )
    tagRow.hidden = !post?.tags?.length
    const nav = group(
      `${id}-navigation`,
      measure,
      [
        inline(
          text(
            `${id}-prev`,
            'nav',
            strings['Previous|website post navigation'],
            parts.nav,
            measure,
          ),
        ),
        inline(
          text(`${id}-next`, 'nav', strings['Next|website post navigation'], parts.nav, measure),
        ),
      ],
      { direction: 'row', gap, wrap: true, justify: 'space-between' },
    )
    // previous and next link other posts: shown on the sample, set by the export
    nav.hidden = !opts.sample
    contents.unshift(category)
    contents.push(
      meta,
      text(
        `${id}-lead`,
        'lead',
        strings[
          'A few hours at the workbench can change the pace of your week. Here is how to get started, even if you have never taken a workshop before.'
        ],
        parts.lead,
        measure,
      ),
      ...(lead ? [photo(`${id}-lead-picture`, lead.src, measure, layout.picture, lead)] : []),
      heading,
      text(`${id}-body-0`, 'body', body, parts.body, measure),
      text(
        `${id}-body-1`,
        'body',
        strings[
          'Leave a little time at the end to compare notes with the people around you. Ask what they would do again and what they would change next time.'
        ],
        parts.body,
        measure,
      ),
      {
        ...text(
          `${id}-list`,
          'list',
          strings[
            'Bring clothes you can work in. • Choose one technique to try. • Take a photo of what you make.'
          ]
            .split(' • ')
            .join('\n'),
          parts.list,
          measure,
        ),
        listStyle: 'bullet',
      },
      group(
        `${id}-quotation`,
        measure,
        [
          text(
            `${id}-quote`,
            'quote',
            strings['The best part is seeing how differently everyone uses the same tools.'],
            parts.quote,
            measure,
          ),
          text(
            `${id}-attribution`,
            'attribution',
            strings['A first-time workshop participant|sample quote attribution'],
            parts.caption,
            measure,
          ),
        ],
        { gap: gap / 3 },
      ),
      ...(figure
        ? [
            group(
              `${id}-figure`,
              measure,
              [
                photo(`${id}-figure-picture`, figure.src, measure, layout.picture, figure),
                text(
                  `${id}-caption`,
                  'caption',
                  strings['A quiet moment between workshop sessions.'],
                  parts.caption,
                  measure,
                ),
              ],
              { gap: gap / 3 },
            ),
          ]
        : []),
      tagRow,
      nav,
    )
  } else {
    const message = variant === '404' ? strings['The page you are looking for is not here.'] : body
    contents.push(text(`${id}-body`, 'body', message, parts.body, measure))
    if (variant === '404') {
      const label = inline(
        text(
          `${id}-cta`,
          'cta',
          strings['Back to the home page'],
          source.look.text.cta ?? parts.nav,
          measure,
        ),
      )
      if (source.home) label.link = { page: source.home.id }
      const button = framedLabel(
        label,
        layout.button ?? {
          fill: 'transparent',
          borderColor: label.color,
          borderWidth: 1,
          radius: 4,
          paddingX: 16,
          paddingY: 8,
        },
      )
      button.layout!.width = 'fixed'
      contents.push(button)
    }
  }
  const prose = group(`${id}-prose`, measure, contents, { gap })
  prose.layout!.width = 'fixed'
  return finishPage(
    doc,
    opts,
    source,
    'article',
    [band(`${id}-article`, doc.width, 'article', [prose], layout)],
    post,
  )
}

function donorOf(pages: Page[]) {
  let best:
    { collection: GroupElement; item: GroupElement; count: number; dated: number } | undefined
  for (const page of pages) {
    forEachElement(page, (collection) => {
      if (collection.type !== 'group' || collection.role !== 'collection') return
      const items = collection.children.filter(
        (el): el is GroupElement => el.type === 'group' && el.role === 'item',
      )
      if (!items.length) return
      let count = 0
      let dated = 0
      for (const item of items) {
        let heading = false
        let picture = false
        let date = false
        forEachElement({ ...page, elements: item.children }, (el) => {
          if (el.type === 'text' && el.role === 'heading') heading = true
          if (el.type === 'text' && el.role === 'date') date = true
          if (el.type === 'image' && el.role === 'picture') picture = true
        })
        if (heading && picture) {
          count++
          if (date) dated++
        }
      }
      if (
        count &&
        (!best ||
          Number(dated > 0) > Number(best.dated > 0) ||
          (Boolean(dated) === Boolean(best.dated) && count > best.count))
      )
        best = { collection, item: items[0]!, count, dated }
    })
  }
  return best
}

const samples = [
  ['What to bring to your first workshop', 'A short list of what to pack and what you can borrow.'],
  ['A closer look at the workbench', 'Meet the everyday tools we reach for again and again.'],
  [
    'Leave time to share what you made',
    'A quick round of show and tell can give everyone an idea for their next project.',
  ],
] as const

/** Build a list page, using the template's collection item when one fits. */
export function listPage(
  doc: ArtboardDocument,
  opts: GenerateOptions & {
    title: string
    posts: ListPost[] | 'sample'
    categories: { name: string; page?: string }[]
    prev?: string
    next?: string
    /** Day to date the sample posts from. */
    today?: string
  },
): Page {
  const { id, strings } = opts
  const source = sourceOf(doc, opts.styles)
  const layout = source.article
  const { parts, side, gap } = layout
  const width = Math.max(0, doc.width - 2 * side)
  const spacing = source.look.section.gap || gap
  const donor = donorOf(source.designed)
  const posts: ListPost[] =
    opts.posts === 'sample'
      ? samples.map(([title, excerpt], i) => {
          const day = new Date(opts.today ?? doc.createdAt)
          day.setUTCDate(day.getUTCDate() - i - 1)
          return {
            page: standardId('article'),
            title: strings[title],
            excerpt: strings[excerpt],
            date: day.toISOString().slice(0, 10),
            picture: source.pictures.length
              ? source.pictures[i % source.pictures.length]!.src
              : undefined,
          }
        })
      : opts.posts
  const cards = posts.map((post, i) => {
    const key = `${id}-post-${i}`
    const picture = source.pictures.find((el) => el.src === post.picture)
    const cardWidth = donor?.item.width ?? Math.min(380, Math.max(260, (width - 2 * spacing) / 3))
    const item = donor
      ? copyElements([donor.item], key)[0]!
      : group(key, cardWidth, [], { gap: gap / 2 })
    const fields = { heading: post.title, date: post.date, body: post.excerpt, lead: post.excerpt }
    const used = new Set<'heading' | 'date' | 'excerpt' | 'picture'>()
    const labels: TextElement[] = []
    forEachElement({ id, background: '', elements: item.children }, (el) => {
      delete el.link
      if (el.type === 'image' && el.role === 'picture') {
        if (used.has('picture') || !post.picture) {
          el.hidden = true
          used.add('picture')
          return
        }
        used.add('picture')
        Object.assign(el, {
          src: post.picture,
          picture: picture?.picture,
          pictureOrigin: picture?.pictureOrigin,
          assetId: picture?.assetId,
          assetPack: picture?.assetPack,
          alt: picture?.alt,
          naturalAspect: picture?.naturalAspect,
        })
      }
      if (el.type !== 'text') return
      for (const run of allRuns(el)) delete run.href
      if (el.role === 'heading' || el.role === 'date' || el.role === 'body' || el.role === 'lead') {
        const slot = el.role === 'body' || el.role === 'lead' ? 'excerpt' : el.role
        rewrite(el, used.has(slot) ? undefined : fields[el.role])
        used.add(slot)
      }
      if (el.role === 'label' || el.role === 'eyebrow') labels.push(el)
      if (el.role === 'cta') el.hidden = true
    })
    const label = labels.shift()
    if (label) {
      if (used.has('date')) rewrite(label, post.category)
      else {
        label.role = 'date'
        rewrite(label, post.date)
        used.add('date')
      }
    }
    for (const other of labels) other.hidden = true
    const extra: CanvasElement[] = []
    if (!used.has('picture') && post.picture)
      extra.push(photo(`${key}-picture`, post.picture, cardWidth, layout.picture, picture))
    if (!used.has('date')) extra.push(text(`${key}-date`, 'date', post.date, parts.meta, cardWidth))
    if (!used.has('heading'))
      extra.push(text(`${key}-heading`, 'heading', post.title, parts.heading, cardWidth))
    if (!used.has('excerpt') && post.excerpt)
      extra.push(text(`${key}-excerpt`, 'body', post.excerpt, parts.body, cardWidth))
    for (const el of extra) {
      if (!item.autoLayout) {
        el.y = item.height + gap / 2
        item.height = el.y + el.height
      }
      item.children.push(el)
    }
    item.role = 'item'
    item.link = { page: post.page }
    item.layout = {
      ...item.layout,
      absolute: false,
      pin: undefined,
      width: 'fixed',
      height: item.autoLayout ? 'hug' : 'fixed',
    }
    return item
  })
  const donorLayout = donor?.collection.autoLayout
  const collection = group(`${id}-collection`, width, cards, {
    direction: 'row',
    gap: spacing,
    justify: 'start',
    ...donorLayout,
    wrap: true,
  })
  collection.role = 'collection'
  const categories = group(
    `${id}-categories`,
    width,
    opts.categories.map(({ name, page }, i) => chip(`${id}-category-${i}`, name, parts.tag, page)),
    { direction: 'row', gap: spacing, wrap: true },
  )
  categories.hidden = !opts.categories.length
  const title = text(`${id}-title`, 'title', opts.title, parts.title, width)
  const prev = inline(text(`${id}-prev`, 'nav', strings['Newer posts'], parts.nav, width))
  const next = inline(text(`${id}-next`, 'nav', strings['Older posts'], parts.nav, width))
  if (opts.prev) prev.link = { page: opts.prev }
  else prev.hidden = true
  if (opts.next) next.link = { page: opts.next }
  else next.hidden = true
  const pagination = group(`${id}-pagination`, width, [prev, next], {
    direction: 'row',
    gap: spacing,
    wrap: true,
    justify: 'space-between',
  })
  pagination.hidden = !opts.prev && !opts.next
  return finishPage(doc, opts, source, 'archive', [
    band(`${id}-hero`, doc.width, 'hero', [title, categories], layout),
    band(`${id}-posts`, doc.width, 'posts', [collection, pagination], layout),
  ])
}

interface PostLinks {
  prev?: { page: string; title: string }
  next?: { page: string; title: string }
  tagPage?: (tag: string) => string | undefined
}

function tagLabel(chip: CanvasElement): TextElement | undefined {
  if (chip.type === 'text') return chip.role === 'tag' ? chip : undefined
  if (chip.type !== 'group' || chip.section) return undefined
  const labels = chip.children.filter((el) => el.type === 'text')
  const label = labels[0]
  return labels.length === 1 && label?.type === 'text' && label.role === 'tag' ? label : undefined
}

/**
 * Set a post's metadata and links by role, leaving its header and footer alone: in the
 * article band the `eyebrow` is the category, `date`, `author` and `tag` come from `post`,
 * and of its `nav` texts the first is Previous and the last Next.
 */
export function applyPost(page: Page, post: PagePost | undefined, links?: PostLinks): Page {
  const hasArticle = page.elements.some((el) => el.section === 'article')
  const navs: TextElement[] = []
  const update = (
    children: CanvasElement[],
    inArticle: boolean,
    frame?: GroupElement,
  ): CanvasElement[] => {
    const chips = inArticle ? children.filter((el) => !!tagLabel(el)) : []
    const seed = chips[0]
    if (seed) {
      const tags = post?.tags ?? []
      const items = (tags.length ? tags : [tagLabel(seed)!.text]).map((tag, i) => {
        const card = i ? copyElements([seed], `${frame?.id ?? page.id}-chip-${i}`)[0]! : seed
        const label = tagLabel(card)!
        rewrite(label, tag)
        const target = links?.tagPage?.(tag)
        if (card !== label) delete card.link
        for (const run of allRuns(label)) delete run.href
        label.link = tags.length && target ? { page: target } : undefined
        card.hidden = !tags.length
        return card
      })
      if (frame && children.every((el) => chips.includes(el) || !!el.deco))
        frame.hidden = !tags.length
      children = children.flatMap((el) => (el === seed ? items : chips.includes(el) ? [] : [el]))
    }
    for (const el of children) {
      if (el.section === 'nav' || el.section === 'footer') continue
      const metadata = inArticle || el.section === 'article'
      if (el.type === 'group' && !tagLabel(el)) {
        el.children = update(el.children, metadata, el)
      }
      if (el.type !== 'text') continue
      if (metadata) {
        if (el.role === 'eyebrow') rewrite(el, post?.category)
        if (el.role === 'date') rewrite(el, post?.date)
        if (el.role === 'author') rewrite(el, post?.author)
        if (el.role === 'nav') navs.push(el)
      }
    }
    return children
  }
  const elements = page.elements.map((el) =>
    el.section === 'nav' || el.section === 'footer'
      ? el
      : (JSON.parse(JSON.stringify(el)) as CanvasElement),
  )
  const out = update(elements, !hasArticle)
  const ends = navs.length > 1 ? ([navs[0]!, navs.at(-1)!] as const) : undefined
  if (ends)
    ends.forEach((el, i) => {
      const link = links?.[i ? 'next' : 'prev']
      rewrite(el, link?.title)
      for (const run of allRuns(el)) delete run.href
      el.link = link ? { page: link.page } : undefined
    })
  // a row of metadata or of previous and next goes with its texts
  hideEmptyRows(out)
  return { ...page, elements: out }
}

/** a text applyPost writes: category, date, author, tag or previous/next */
function isPostPart(el: CanvasElement): boolean {
  if (el.type === 'group') return !!tagLabel(el)
  return el.type === 'text' && ['date', 'author', 'tag', 'nav'].includes(el.role ?? '')
}

/** groups of post parts whose parts are all hidden are hidden, and shown again otherwise */
function hideEmptyRows(els: CanvasElement[]) {
  for (const el of els) {
    if (el.type !== 'group' || el.section === 'nav' || el.section === 'footer') continue
    hideEmptyRows(el.children)
    if (el.children.length && el.children.some(isPostPart) && !tagLabel(el))
      el.hidden = el.children.every((child) => !!child.hidden)
  }
}

/** Read the post's card data from its title, picture and body. */
export function postSummary(page: Page & { post: PagePost }): ListPost {
  let title: string | undefined
  let body: string | undefined
  let picture: string | undefined
  forEachElement(page, (el) => {
    if (el.type === 'text' && el.role === 'title') title ??= el.text.trim() || undefined
    if (el.type === 'text' && el.role === 'body')
      body ??= el.text.trim().replace(/\s+/g, ' ') || undefined
    if (el.type === 'image' && el.role === 'picture') picture ??= el.src || undefined
  })
  const { date, category, excerpt } = page.post
  const end = body?.lastIndexOf(' ', 160) ?? -1
  return {
    page: page.id,
    title: title ?? page.name ?? '',
    date,
    category,
    picture,
    excerpt:
      excerpt ?? (body && body.length > 160 ? `${body.slice(0, end > 0 ? end : 160)}…` : body),
  }
}

/** Build the preview of one standard page. */
export function generateStandard(
  doc: ArtboardDocument,
  kind: StandardKind,
  strings: StandardStrings,
  today: string,
): Page {
  const id = standardId(kind)
  const category = strings['Workshops|sample post category']
  const blog = wantedStandardPages(doc).includes('blog') ? standardId('blog') : undefined
  return { ...sample(), generated: kind }
  function sample(): Page {
    if (kind === 'blog') {
      return listPage(doc, {
        id,
        blog,
        name: strings.Blog,
        strings,
        title: strings.Blog,
        posts: 'sample',
        today,
        categories: [{ name: strings['All posts'] }, { name: category }],
      })
    }
    if (kind === '404')
      return articlePage(doc, {
        id,
        blog,
        name: strings['Page not found'],
        strings,
        variant: '404',
      })
    return articlePage(doc, {
      id,
      blog,
      name: strings.Article,
      strings,
      variant: 'post',
      sample: true,
      post: {
        date: today,
        category,
        author: strings['The workshop team|sample post author'],
        tags: [strings['Getting started|sample post tag'], strings['Studio notes|sample post tag']],
      },
    })
  }
}
