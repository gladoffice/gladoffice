// SPDX-License-Identifier: Apache-2.0
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { groundOf } from '../../components/responsive/frame'
import { anchorId } from '../../utils/links'
import { isGradient } from '../../utils/fills'
import type { CanvasElement, GroupElement, Page, TextElement } from '../../types'
import { elementsIn, headingLevels, pageBands } from './semantic-headings'
import { retag } from './semantic'
import { semanticDate } from './semantic-date'

export { headingLevels } from './semantic-headings'

export const semanticTagsCss = (flow: boolean) => {
  const page = flow ? '.al-page' : '.artboard-page'
  return `
:where(${page}) :where(h1,h2,h3,h4,h5,h6,p,ul,ol,li,figure,figcaption,blockquote,address,cite,small,time){margin:0;padding:0;font:inherit;color:inherit;list-style:none;font-style:inherit}
:where(${page}) :where(main.gl-main){display:contents}
.gl-skip{position:absolute;inset-block-start:0;inset-inline-start:0;z-index:100;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.gl-skip:focus{width:auto;height:auto;clip-path:none;background:Canvas;color:CanvasText;padding:.5em}
`
}

export interface SemanticLabels {
  skip: string
  main: string
  footer: string
}

const SEMANTIC_LABELS = { skip: 'Skip to content', main: 'Main', footer: 'Footer' }

interface Options {
  lang: string
  labels?: SemanticLabels
  viewport?: number
  title?: string
  pageName?: (id: string) => string | undefined
  tagHref?: (tag: string) => string | undefined
  postIds?: ReadonlySet<string>
}

const LINK = 'a[href],[data-href]'
const INTERACTIVE = `${LINK},button`
const MENU = ':is(details.al-menu,details.r-menu)'
const isText = (element: CanvasElement): element is TextElement => element.type === 'text'
const ownBox = (node: HTMLElement) =>
  Array.from(node.children).find(
    (child): child is HTMLElement =>
      child.tagName === 'DIV' &&
      !child.hasAttribute('data-el-id') &&
      !child.matches('[data-reflection],[data-motion-part],.al-acc'),
  )

/** Inline semantic tags replace block boxes here. Preserve their display. */
function blockTag(node: HTMLElement, tag: string): HTMLElement {
  const out = node.localName === tag ? node : retag(node, tag)
  if (['span', 'time', 'small', 'cite'].includes(tag) && !out.style.display)
    out.style.display = 'block'
  return out
}

function textTag(node: HTMLElement, tag: string): HTMLElement {
  const box = ownBox(node)
  if (!box) return node.matches(INTERACTIVE) ? node : blockTag(node, tag)
  const paragraphs = Array.from(box.querySelectorAll<HTMLElement>(':scope > [data-para-index]'))
  if (tag === 'p' && paragraphs.length) {
    return paragraphs.map((paragraph) => blockTag(paragraph, 'p'))[0]!
  }
  // Paragraph divs cannot sit inside a p or a heading. Their existing boxes become block spans.
  if (/^h[1-6]$/.test(tag) || ['small', 'span', 'time', 'cite'].includes(tag))
    for (const paragraph of paragraphs) blockTag(paragraph, 'span')
  return blockTag(box, tag)
}

function landmarks(
  root: HTMLElement,
  header: HTMLElement | undefined,
  footer: HTMLElement | undefined,
  label: string,
) {
  const children = Array.from(root.children)
  const start = header?.parentElement === root ? children.indexOf(header) + 1 : 0
  const end = footer?.parentElement === root ? children.indexOf(footer) : children.length
  const main = root.ownerDocument.createElement('main')
  main.id = 'main'
  main.className = 'gl-main'
  root.insertBefore(main, children[start] ?? null)
  main.append(...children.slice(start, Math.max(start, end)))

  const skip = root.ownerDocument.createElement('a')
  skip.className = 'gl-skip'
  skip.href = '#main'
  skip.textContent = label
  root.prepend(skip)
}

function navigation(band: HTMLElement, label: string, primary: boolean) {
  const marked = band.querySelectorAll<HTMLElement>('.site-nav__link')
  const links =
    marked.length || !primary
      ? Array.from(marked)
      : Array.from(band.querySelectorAll<HTMLElement>(LINK)).filter(
          (link) => !link.closest(MENU) && !link.classList.contains('site-header__brand'),
        )
  const menus = Array.from(band.querySelectorAll<HTMLElement>(MENU))
  for (const menu of menus) {
    const nav = menu.querySelector('nav')
    if (!nav) continue
    nav.setAttribute('aria-label', label)
    if (!menu.classList.contains('al-menu')) continue
    const current = links.find((link) => link.getAttribute('aria-current') === 'page')
    for (const link of nav.querySelectorAll('a[href]')) {
      if (
        link.getAttribute('href') === current?.getAttribute('href') &&
        link.textContent?.trim() === current?.textContent?.trim()
      )
        link.setAttribute('aria-current', 'page')
    }
  }
  if (!links.length) return
  let holder = links[0]!.parentElement
  while (holder && holder !== band && [...links, ...menus].some((node) => !holder!.contains(node)))
    holder = holder.parentElement
  if (!holder) return
  if (holder === band) {
    const box = ownBox(band)
    if (box && [...links, ...menus].every((node) => box.contains(node))) holder = box
  }
  if (holder === band || holder.matches(INTERACTIVE)) return
  const nav = retag(holder, 'nav')
  nav.setAttribute('aria-label', label)
  if (primary) nav.classList.add('site-nav')
  for (const copy of nav.querySelectorAll(`${MENU} nav`)) copy.setAttribute('role', 'none')
}

function listOfText(node: HTMLElement, element: TextElement) {
  const box = ownBox(node)
  if (!box) return
  const rows = Array.from(box.querySelectorAll<HTMLElement>(':scope > [data-para-index]'))
  if (!rows.length) {
    node.setAttribute('role', 'list')
    box.setAttribute('role', 'listitem')
    return
  }
  const ordered =
    element.listStyle === 'number' ||
    rows.every((row) => /^\s*\d+[.)]/u.test(row.textContent ?? ''))
  blockTag(box, ordered ? 'ol' : 'ul')
  for (const row of rows) {
    const item = blockTag(row, 'li')
    // The list marker already has its own box and appearance.
    item.querySelector('[data-list-marker]')?.setAttribute('aria-hidden', 'true')
    if (!item.style.display) item.style.display = 'block'
  }
}

function filled(element: CanvasElement): boolean {
  if (element.type === 'shape')
    return isGradient(element.fill) || !/^(?:none|transparent|)$/i.test(element.fill)
  if (element.type === 'text')
    return !!element.backgroundColor && !/^(?:none|transparent)$/i.test(element.backgroundColor)
  if (element.type !== 'group') return false
  const ground = groundOf(element) ?? element.children.find((child) => child.type === 'shape')
  return !!ground && (ground.type === 'image' || filled(ground))
}

const paragraphClass: Partial<Record<NonNullable<CanvasElement['role']>, string>> = {
  eyebrow: '__eyebrow',
  subtitle: '__lead',
  lead: '__lead',
  location: '__location',
  caption: '__caption',
  label: '__label',
  stat: 'stat__value',
  'stat-label': 'stat__label',
  contact: 'contact',
  name: 'person__name',
  'role-title': 'person__role',
  price: 'price',
  footer: 'site-footer__text',
}

interface FigureParts {
  kind: 'quote' | 'figure'
  main: CanvasElement
  caption: TextElement
}

function figureParts(children: CanvasElement[]): FigureParts | undefined {
  const quote = children.find((child) => child.role === 'quote')
  const credited = children.find(
    (child): child is TextElement =>
      isText(child) && (child.role === 'attribution' || child.role === 'name'),
  )
  if (quote && credited) return { kind: 'quote', main: quote, caption: credited }
  const pictures = children.filter((child) => child.role === 'picture' && !child.deco)
  const caption = children.find(
    (child): child is TextElement => isText(child) && child.role === 'caption',
  )
  if (pictures.length === 1 && caption) return { kind: 'figure', main: pictures[0]!, caption }
}

/** Retag the final page DOM. Existing layout boxes, link targets and positions stay in place. */
export function semanticTags(page: Page, markup: string, options: Options): string {
  const tpl = document.createElement('template')
  tpl.innerHTML = trustedHtml(markup)
  const root = tpl.content.querySelector<HTMLElement>('[data-artboard-page]')
  if (!root) return markup
  if (!root.classList.contains('al-page')) root.classList.add('artboard-page')
  const labels = options.labels ?? SEMANTIC_LABELS
  const bands = pageBands(page, options.viewport)
  const levels = headingLevels(page, bands)
  const bandById = new Map(bands.map((band) => [band.frame.id, band]))
  const elements = [...elementsIn(page.elements)]
  const byId = new Map(elements.map((element) => [element.id, element]))
  const nodes = new Map(
    Array.from(root.querySelectorAll<HTMLElement>('[data-el-id]'), (node) => [
      node.getAttribute('data-el-id')!,
      node,
    ]),
  )
  const items = new Map<string, 'li' | 'listitem'>()
  const headings = new Map<string, HTMLElement>()
  const counters = new Map<string, number>()
  const primaryGroups = new Set<Element>()
  const navigationBands: HTMLElement[] = []
  let header: HTMLElement | undefined
  let footer: HTMLElement | undefined

  const linkLabel = (node: HTMLElement, element: CanvasElement) => {
    const link = byId.get(node.getAttribute('data-el-id') ?? '')?.link ?? element.link
    const target = link && 'page' in link ? link.page : undefined
    return (
      (target && options.pageName?.(target)) ||
      node.getAttribute('href') ||
      node.getAttribute('data-href') ||
      ''
    )
  }
  const brand = elements.find(
    (element): element is TextElement => isText(element) && element.role === 'brand',
  )

  function visit(
    children: CanvasElement[],
    context: { block: string; inItem?: boolean; figure?: FigureParts },
  ) {
    for (const element of children) {
      let node = nodes.get(element.id)
      if (!node) continue
      if (element.deco) {
        node.setAttribute('aria-hidden', 'true')
        for (const image of node.querySelectorAll('img')) image.alt = ''
        continue
      }
      const { role } = element
      const band = bandById.get(element.id)
      const kind = band?.kind
      const block = band
        ? kind === 'nav'
          ? 'site-header'
          : kind === 'footer'
            ? 'site-footer'
            : (kind ?? 'section')
        : context.block
      const inItem = context.inItem || role === 'item'
      const part = context.figure
      const add = (target: HTMLElement, name: string) => {
        target.classList.add(name.startsWith('__') ? block + name : name)
      }
      const link = node.matches(LINK) ? node : node.querySelector<HTMLElement>(LINK)

      if (role === 'cta' && (node.matches(INTERACTIVE) || node.closest(INTERACTIVE) || link)) {
        const button = node.closest<HTMLElement>(INTERACTIVE) ?? link!
        const owner = byId.get(button.getAttribute('data-el-id') ?? '') ?? element
        if (!button.classList.contains('button')) {
          const group = button.parentElement!
          const isPrimary = !primaryGroups.has(group) && filled(owner)
          button.classList.add('button', isPrimary ? 'button--primary' : 'button--secondary')
          if (isPrimary) primaryGroups.add(group)
        }
      } else if (role === 'nav') {
        const anchor = node.closest<HTMLElement>(LINK) ?? link
        if (anchor) {
          anchor.classList.add('site-nav__link')
          if (isText(element) && element.navState?.active)
            anchor.setAttribute('aria-current', 'page')
        }
      } else if (role === 'brand') {
        add(node.closest<HTMLElement>(LINK) ?? link ?? node, 'site-header__brand')
      }

      const level = levels.get(element.id)
      if (level !== undefined) {
        const heading = textTag(node, `h${level}`)
        add(
          heading,
          role === 'title'
            ? '__title'
            : inItem
              ? 'card__title'
              : level === 1
                ? '__title'
                : '__heading',
        )
        headings.set(element.id, heading)
      } else if (isText(element) && !['cta', 'nav', 'brand'].includes(role ?? '')) {
        if (part?.caption === element) {
          const caption =
            node.matches(INTERACTIVE) && ownBox(node)
              ? textTag(node, 'figcaption')
              : blockTag(node, 'figcaption')
          add(caption, part.kind === 'quote' ? 'quote__cite' : 'figure__caption')
          if (part.kind === 'quote' && ownBox(caption)) textTag(caption, 'cite')
        } else if (role === 'list') {
          listOfText(node, element)
          add(node, '__list')
        } else if (role === 'date' || role === 'time') {
          const date = semanticDate(element.text, options.lang)
          const time = textTag(node, date ? 'time' : 'span')
          if (date) time.setAttribute('datetime', date)
          add(time, '__date')
        } else if (role === 'tag') {
          const href = options.tagHref?.(element.text)
          const tag = textTag(node, 'span')
          if (href && !tag.closest(INTERACTIVE) && !tag.querySelector(INTERACTIVE)) {
            const anchor = retag(tag, 'a')
            anchor.setAttribute('href', href)
            // The role adds a destination to an already styled label.
            anchor.style.textDecoration = 'none'
            add(anchor, 'tag')
          } else add(link ?? tag, 'tag')
        } else if (role === 'author' || role === 'legal' || role === 'quote') {
          const tag = role === 'author' ? 'span' : role === 'legal' ? 'small' : 'blockquote'
          add(
            textTag(node, tag),
            { author: 'article__author', legal: 'site-footer__legal', quote: 'quote__text' }[role],
          )
        } else if (
          role === 'body' ||
          (role && paragraphClass[role]) ||
          (role === 'heading' && block === 'site-footer')
        ) {
          const address = role === 'contact' && ['site-footer', 'contact'].includes(block)
          const paragraph = textTag(node, address ? 'address' : 'p')
          add(paragraph, role === 'body' ? '__text' : (paragraphClass[role!] ?? '__heading'))
        }
      }

      if (role === 'icon') {
        add(node, 'icon')
        const owner = node.closest<HTMLElement>(LINK) ?? link
        if (owner && !owner.textContent?.trim() && !owner.hasAttribute('aria-label'))
          owner.setAttribute('aria-label', linkLabel(owner, element))
        if (owner === node) {
          for (const child of node.children) child.setAttribute('aria-hidden', 'true')
        } else node.setAttribute('aria-hidden', 'true')
      }
      if (element.type === 'image' || role === 'icon' || role === 'qr') {
        const owner = node.closest<HTMLElement>(LINK) ?? link
        const alt =
          role === 'icon'
            ? ''
            : role === 'logo'
              ? brand?.text || options.title || ''
              : element.type === 'image' && element.generated?.kind === 'qr'
                ? `QR code: ${element.generated.text}`
                : element.type === 'image'
                  ? element.alt?.trim() ||
                    (part?.main === element && part.kind === 'figure'
                      ? part.caption.text.trim()
                      : '')
                  : ''
        for (const image of node.querySelectorAll('img')) {
          if (image.closest('[aria-hidden="true"],[data-reflection]')) continue
          image.alt =
            role !== 'icon' &&
            role !== 'logo' &&
            role !== 'qr' &&
            owner &&
            !owner.textContent?.trim()
              ? linkLabel(owner, element) || alt
              : alt
        }
        if (role === 'picture' || role === 'logo')
          add(node, role === 'logo' ? 'site-header__logo' : '__picture')
      }
      if (element.type === 'chart') {
        const chart = (node.matches(INTERACTIVE) ? ownBox(node) : node) ?? node
        const figure = retag(chart, 'figure')
        figure.classList.add('chart')
        figure.setAttribute('role', 'img')
        figure.setAttribute(
          'aria-label',
          [element.chart.title, ...element.chart.series.map((s) => s.name)]
            .filter(Boolean)
            .join(', '),
        )
      }

      if (element.type !== 'group') continue
      const itemKind = items.get(element.id)
      if (itemKind === 'li') node = retag(node, 'li')
      if (itemKind === 'listitem') {
        const item = node.matches(INTERACTIVE) ? (ownBox(node) ?? node) : node
        item.setAttribute('role', 'listitem')
      }
      if (role === 'item') add(node, 'card')
      if (role === 'collection') collection(node, element, block)
      const figure = figureParts(element.children.filter((child) => nodes.has(child.id)))
      const post =
        role === 'item' &&
        (block === 'posts' ||
          [...elementsIn([element])].some(
            (child) => child.link && 'page' in child.link && options.postIds?.has(child.link.page),
          ))
      if (figure || post) {
        const target = itemKind === 'li' || node.matches(INTERACTIVE) ? ownBox(node) : node
        if (target) {
          const tagged = retag(target, figure ? 'figure' : 'article')
          if (figure) tagged.classList.add(figure.kind)
          if (target === node) node = tagged
        }
        if (post) add(node, 'card--post')
      }
      visit(element.children, { block, inItem, figure })
      if (band && !node.matches(INTERACTIVE)) {
        const bandNode = node
        const heading = [...elementsIn(element.children)]
          .map((child) => headings.get(child.id))
          .find((heading) => heading && bandNode.contains(heading))
        const tag =
          kind === 'nav' && !header
            ? 'header'
            : kind === 'footer' && !footer
              ? 'footer'
              : kind === 'article'
                ? 'article'
                : heading
                  ? 'section'
                  : 'div'
        node = retag(node, tag)
        if (tag === 'header') {
          header = node
          node.setAttribute('role', 'banner')
        } else if (tag === 'footer') {
          footer = node
          node.setAttribute('role', 'contentinfo')
        }
        if (kind === 'nav' || kind === 'footer') navigationBands.push(node)
        add(node, block)
        const count = (counters.get(block) ?? 0) + 1
        if (count > 1) add(node, `${block}--${count}`)
        counters.set(block, count)
        node.id ||= anchorId(element.id)
        if (heading && (tag === 'section' || tag === 'article')) {
          heading.id ||= `${node.id}-heading`
          node.setAttribute('aria-labelledby', heading.id)
        }
      }
    }
  }

  function collection(node: HTMLElement, element: GroupElement, block: string) {
    const box = ownBox(node) ?? node
    box.classList.add(`${block}__list`)
    const flow = Array.from(box.children).filter((child) => {
      const model = byId.get(child.getAttribute('data-el-id') ?? '')
      return !model?.layout?.absolute && model?.layout?.pin !== 'stay'
    })
    const native =
      flow.length > 0 &&
      flow.every((child) => {
        const id = child.getAttribute('data-el-id') ?? ''
        return byId.get(id)?.role === 'item' && !child.matches(INTERACTIVE)
      }) &&
      !box.matches(INTERACTIVE)
    if (native) retag(box, 'ul')
    else box.setAttribute('role', 'list')
    const markItems = (children: CanvasElement[]) => {
      for (const child of children) {
        if (child.role === 'item')
          items.set(child.id, native && flow.includes(nodes.get(child.id)!) ? 'li' : 'listitem')
        else if (child.type === 'group' && !child.role) markItems(child.children)
      }
    }
    markItems(element.children)
  }

  visit(page.elements, { block: 'page' })
  for (const band of navigationBands)
    navigation(band, band === footer ? labels.footer : labels.main, band !== footer)
  landmarks(root, header, footer, labels.skip)
  return tpl.innerHTML
}
