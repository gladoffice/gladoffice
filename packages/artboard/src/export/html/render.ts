// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
import type { SiteForm } from '../../site/settings'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { flushSync, mount, unmount } from 'svelte'
import PageRenderer from '../../components/canvas/PageRenderer.svelte'
import type { ArtboardDocument, FormControlElement, Page } from '../../types'
import { anchorId, safeLinkUrl, slideStep } from '../../utils/links'
import { forEachElement, pageHeight } from '../../utils/pages'
import type { CanvasElement } from '../../types'
import { embedExportHtml } from '../../embed/embed'
import { clipSettings, isVideo } from '../../video/model'
import { isResult } from '../../calc/model'
import { calcModule } from '../../calc/load'
import { sanitizeField } from '../../lightfield/params'
import type { FlyThroughShot } from '../../fly-through/shot'
import { mediaFrameCss } from '../../media/frame'
import { SEAMLESS } from '../../media/seamless'
import { loopSoundOf } from '../../sound/loop-sound'
import { describeElement } from './described'
import { resolveKind } from './kind'
import { livingBox, livingMasks } from './living'

/** the element's layer name, or a readable stand-in */
function layerName(el: CanvasElement): string {
  if (el.name) return el.name
  if (el.type === 'text') return el.text.replace(/\s+/g, ' ').trim().slice(0, 40) || 'text'
  if (el.type === 'shape') return el.shapeId
  return el.type
}

/**
 * Write native controls' initial state after markup transformations. A textarea needs
 * an extra initial newline because the HTML parser consumes one after its opening tag.
 */
export function formMarkup(markup: string, page: Page, submit?: SiteForm): string {
  const forms = new Map<string, FormControlElement>()
  forEachElement(page, (el) => {
    if (el.type === 'form') forms.set(el.id, el)
  })
  if (!forms.size) return markup
  const tpl = document.createElement('template')
  tpl.innerHTML = trustedHtml(markup)
  for (const node of Array.from(tpl.content.querySelectorAll<HTMLElement>('[data-el-id]'))) {
    const el = forms.get(node.getAttribute('data-el-id') ?? '')
    const box = el ? node.querySelector<HTMLElement>('.artboard-form') : null
    if (!box || !el) continue
    box.removeAttribute('inert')
    box.style.removeProperty('pointer-events')
    const field = box.querySelector('input,textarea,select,button')!
    if (el.control === 'textarea')
      field.textContent = (el.value.startsWith('\n') ? '\n' : '') + el.value
    else if (el.control === 'select') {
      for (const option of Array.from(field.querySelectorAll('option')))
        option.toggleAttribute('selected', option.value === el.value)
    } else {
      // a ticked box without a value of its own would send nothing readable: a checkbox sends
      // "on" as in a browser, a radio which one of its group it is
      const ticked = el.control === 'checkbox' ? 'on' : el.control === 'radio' ? el.label : ''
      field.setAttribute('value', el.value || ticked)
      // a number input's stepper stops at its min and max (Interactive slides)
      if (el.control === 'number')
        for (const key of ['min', 'max'] as const) {
          const bound = el[key]
          if (bound !== undefined && Number.isFinite(bound)) field.setAttribute(key, String(bound))
          else field.removeAttribute(key)
        }
      if (el.control === 'checkbox' || el.control === 'radio')
        field.toggleAttribute('checked', el.checked)
    }
    // a website's form sends to the address set for it; without one a button stays a plain
    // button and nothing is sent (website-app.md, Form submission)
    if (submit) {
      field.setAttribute('form', FORM_ID)
      if (el.control === 'button') field.setAttribute('type', 'submit')
    }
  }
  if (submit) {
    const form = tpl.ownerDocument.createElement('form')
    form.id = FORM_ID
    form.setAttribute('action', submit.action)
    const mail = submit.action.startsWith('mailto:')
    form.setAttribute('method', mail ? 'post' : (submit.method ?? 'post'))
    if (mail) form.setAttribute('enctype', 'text/plain')
    tpl.content.append(form)
  }
  return tpl.innerHTML
}

/** the exported form every control of a page belongs to */
const FORM_ID = 'gladoffice-form'

/** the element whose own text node is the box's whole text (a plain text box's inner div) */
function textHolder(node: HTMLElement): Element | null {
  const text = (node.textContent ?? '').trim()
  for (const el of [node, ...Array.from(node.querySelectorAll('*'))]) {
    const own = Array.from(el.childNodes).filter((c) => c.nodeType === 3 && c.nodeValue?.trim())
    if (own.length) return own.length === 1 && el.textContent?.trim() === text ? el : null
  }
  return null
}

/**
 * Static markup of one page (the same renderer as the canvas). Elements with a link become
 * `<a>`: page links get `hrefFor(pageId, via)` (null = the page is gone: no link; `via`:
 * the id of the element the link is on, for an app's arrivals), web links open in a new tab.
 * Pictures and clips are drawn from the document's own addresses (its data URLs, which
 * load nothing) and only the finished markup names `fileFor(url)`: an element of the
 * live document with a relative address would be fetched from the editor's own server.
 */
export function renderPageMarkup(
  doc: ArtboardDocument,
  pageIndex: number,
  hrefFor: (pageId: string, via?: string) => string | null,
  fileFor: (url: string) => string = (url) => url,
  /** the fly-through behind the page, its still made (docs/spec/fly-through.md, 5) */
  flyThrough?: FlyThroughShot,
  /** the export's running code: each element's `data-code-run` by id (code/site-text.ts) */
  code?: ReadonlyMap<string, string>,
): string {
  const page = doc.pages[pageIndex]
  const host = document.createElement('div')
  const app = mount(PageRenderer, {
    target: host,
    props: {
      page,
      width: doc.width,
      height: pageHeight(doc, page),
      number: pageIndex + 1,
      flyThrough,
    },
  })
  flushSync()
  const tpl = document.createElement('template')
  // without the empty comments Svelte keeps as block anchors
  tpl.innerHTML = trustedHtml(host.innerHTML.replace(/<!---->/g, ''))
  void unmount(app)
  // the template's content is inert: from here on, an address loads nothing
  const inert = tpl.content.ownerDocument
  for (const img of Array.from(tpl.content.querySelectorAll('img[src]')))
    img.setAttribute('src', fileFor(img.getAttribute('src')!))
  // the canvas asks for CORS (to rasterise); exported pages load plain files, also from file://
  for (const img of Array.from(tpl.content.querySelectorAll('img[crossorigin]')))
    img.removeAttribute('crossorigin')
  // a shader background's still frame: the page draws it live and keeps the designed
  // gradient underneath (docs/spec/motion.md, 9.14)
  for (const still of Array.from(tpl.content.querySelectorAll('[data-shader-still]')))
    still.remove()
  // layer names and stable classes, for whoever rebuilds the page from this export
  const byId = new Map<string, CanvasElement>()
  forEachElement(page, (el) => byId.set(el.id, el))
  for (const node of Array.from(tpl.content.querySelectorAll<HTMLElement>('[data-el-id]'))) {
    const el = byId.get(node.getAttribute('data-el-id') ?? '')
    if (!el) continue
    node.classList.add('artboard-el', `artboard-${el.type}`)
    node.setAttribute('data-name', layerName(el))
    // a living picture plays over its photo (docs/spec/living-photo.md, 5)
    if (el.type === 'image')
      for (const box of Array.from(node.querySelectorAll('[data-living]'))) {
        const masks = livingMasks(el)
        livingBox(box, masks && fileFor(masks))
      }
    // a light field plays from its field (docs/spec/editors/design-objects.md, Light fields):
    // read again as a file's field is, and written as an attribute value, never as markup
    const field = el.type === 'lightfield' ? sanitizeField(el.field) : null
    if (field)
      node
        .querySelector(':scope > [data-lightfield]')
        ?.setAttribute('data-field', JSON.stringify(field))
    // trusted code runs in the page, over its poster, which the drawn document holds in the
    // code element's place under its id (code-layer.md, 5 and 7)
    const run = code?.get(el.id)
    if (run) node.setAttribute('data-code-run', run)
  }
  // a tiled rectangle (a texture on a frame or section): its tiles are the box's CSS
  // background, which keeps their size when a flow page resizes the box; the SVG keeps the
  // outline (docs/spec/editors.md, Shades and procedural textures)
  for (const node of Array.from(tpl.content.querySelectorAll<HTMLElement>('[data-el-id]'))) {
    const el = byId.get(node.getAttribute('data-el-id') ?? '')
    const image = el?.type === 'shape' ? el.fillImage : undefined
    const path = node.querySelector('path[data-shape-d]')
    if (
      el?.type !== 'shape' ||
      el.shapeId !== 'rect' ||
      // a freeform or preset outline of its own is not the box: it keeps its SVG pattern
      el.path ||
      el.shadow ||
      el.flipH ||
      el.flipV ||
      image?.mode !== 'tile' ||
      !image.tile ||
      !path?.getAttribute('fill')?.endsWith('-picture)')
    )
      continue
    const tiles = inert.createElement('div')
    tiles.setAttribute('data-fill-tile', '')
    tiles.setAttribute(
      'style',
      `position:absolute;inset:0;pointer-events:none;background-image:url(${JSON.stringify(image.src)});` +
        `background-size:${image.tile.width}px ${image.tile.height}px;background-repeat:repeat` +
        (image.transparency ? `;opacity:${1 - image.transparency}` : ''),
    )
    path.setAttribute('fill', 'none')
    path.closest('svg')?.querySelector(`pattern[id$="-picture"]`)?.closest('defs')?.remove()
    path.closest('svg')?.before(tiles)
  }
  // a clip plays where the page is opened: the browser's own player, not the editor's
  // poster and play button (whose handler stays in the editor)
  for (const node of Array.from(tpl.content.querySelectorAll<HTMLElement>('[data-el-id]'))) {
    const el = byId.get(node.getAttribute('data-el-id') ?? '')
    const box = el?.type === 'media' ? node.querySelector('.artboard-media') : null
    if (!box || el?.type !== 'media') continue
    const player = inert.createElement(el.kind)
    player.setAttribute('src', fileFor(el.src))
    player.setAttribute('controls', '')
    player.setAttribute('preload', 'metadata')
    if (el.loop) player.setAttribute('loop', '')
    if (loopSoundOf(el)) player.setAttribute(SEAMLESS, '')
    if (el.volume !== undefined && el.volume !== 1)
      player.setAttribute('data-volume', String(el.volume))
    // a video's clip (docs/spec/video.md, 11): the page's media runtime starts it there
    if (isVideo(doc)) {
      const clip = clipSettings(el)
      if (clip.offset) player.setAttribute('data-media-start', String(clip.offset / 1000))
      if (clip.rate !== 1) player.setAttribute('data-playback-rate', String(clip.rate))
      if (clip.muted) player.setAttribute('muted', '')
      // its fades ramp the volume there; the fade out ends at the clip's end when it has one
      if (clip.fadeIn) player.setAttribute('data-fade-in', String(clip.fadeIn / 1000))
      if (clip.fadeOut) player.setAttribute('data-fade-out', String(clip.fadeOut / 1000))
      const { start = 0, end } = el.time ?? {}
      if ((clip.fadeIn || clip.fadeOut) && end !== undefined && end > start)
        player.setAttribute(
          'data-media-end',
          String((clip.offset + (end - start) * clip.rate) / 1000),
        )
    }
    if (el.kind === 'video') {
      player.setAttribute('playsinline', '')
      if (el.poster) player.setAttribute('poster', fileFor(el.poster))
    }
    player.setAttribute(
      'style',
      `width:100%;height:100%${el.kind === 'video' ? `;${mediaFrameCss(el)}` : ''}`,
    )
    box.replaceChildren(player)
  }
  // an embed is its frame where the page is opened (docs/spec/editors.md, Embeds)
  for (const node of Array.from(tpl.content.querySelectorAll<HTMLElement>('[data-el-id]'))) {
    const el = byId.get(node.getAttribute('data-el-id') ?? '')
    const box = el?.type === 'embed' ? node.querySelector('.artboard-embed') : null
    if (box && el?.type === 'embed') box.innerHTML = trustedHtml(embedExportHtml(el))
  }
  // a calculated result carries its formula for the page's live script (calc/walker.ts):
  // on the element that holds its text, so its styling stays (docs/spec/editors/presentation.md,
  // Interactive slides, Exports). The evaluator is loaded by the export (`exportHtmlFiles`)
  // when the document has a result; without it, or with a broken formula, the stored text stays.
  const calc = calcModule()
  if (calc)
    for (const node of Array.from(tpl.content.querySelectorAll<HTMLElement>('[data-el-id]'))) {
      const el = byId.get(node.getAttribute('data-el-id') ?? '')
      if (!el || !isResult(el)) continue
      const payload = calc.calcPayload(doc, el.calc)
      const holder = payload && textHolder(node)
      if (holder) holder.setAttribute('data-calc', JSON.stringify(payload))
    }
  // the elements links name get an id to scroll to (docs/spec/motion.md, 9.11)
  const targets = new Set<string>()
  for (const p of doc.pages)
    forEachElement(p, (el) => {
      if (el.link && 'page' in el.link && el.link.element) targets.add(el.link.element)
    })
  for (const node of Array.from(tpl.content.querySelectorAll<HTMLElement>('[data-el-id]'))) {
    const id = node.getAttribute('data-el-id') ?? ''
    if (targets.has(id) && byId.has(id)) node.id = anchorId(id)
  }
  // a link that repeats the link around it (a button group and its label to the same page)
  // is dropped, so the element around it is an ordinary anchor (docs/spec/motion.md, 9.21)
  const LINK_ATTRS = ['data-link-page', 'data-link-url', 'data-link-element', 'data-link-show']
  const LINKED = '[data-link-page],[data-link-url],[data-link-show]'
  const sameLink = (a: Element, b: Element) =>
    LINK_ATTRS.every((k) => a.getAttribute(k) === b.getAttribute(k))
  for (const el of Array.from(tpl.content.querySelectorAll<HTMLElement>(LINKED))) {
    const outer = el.parentElement?.closest(LINKED)
    if (outer && sameLink(el, outer)) for (const k of LINK_ATTRS) el.removeAttribute(k)
  }
  // innermost first: a link inside a linked element (a card's own button) stays the anchor,
  // and the element around it links without being one (docs/spec/motion.md, 9.21)
  for (const el of Array.from(tpl.content.querySelectorAll<HTMLElement>(LINKED)).reverse()) {
    const pageId = el.getAttribute('data-link-page')
    const url = el.getAttribute('data-link-url')
    const target = el.getAttribute('data-link-element')
    // a slide step is an in-page anchor the deck's runtime follows (design-editing.md, Slide links)
    const step = slideStep(el.getAttribute('data-link-show'))
    el.removeAttribute('data-link-element')
    el.removeAttribute('data-link-show')
    const via = el.closest('[data-el-id]')?.getAttribute('data-el-id') ?? undefined
    let href = step ? `#${step}` : pageId ? hrefFor(pageId, via) : safeLinkUrl(url)
    // a link to an element: on this page an anchor, on another the page at the anchor (a
    // deck's slide link, `#n`, stays the slide's)
    if (href && pageId && target && !href.startsWith('#'))
      href = (pageId === page?.id ? '' : href) + '#' + anchorId(target)
    if (!href) {
      el.removeAttribute('data-link-page')
      el.removeAttribute('data-link-url')
      continue
    }
    // nested anchors fall apart in the browser: the outer link is a keyboard-reachable
    // `role="link"` the page's link runtime follows (links.ts)
    if (el.querySelector('a[href]')) {
      el.removeAttribute('data-link-page')
      el.removeAttribute('data-link-url')
      el.setAttribute('data-href', href)
      if (url) el.setAttribute('data-blank', '')
      el.setAttribute('role', 'link')
      el.setAttribute('tabindex', '0')
      el.style.cursor = 'pointer'
      continue
    }
    // curved words are SVG, which does not draw an HTML anchor
    const svg = el.namespaceURI === 'http://www.w3.org/2000/svg'
    const a = document.createElementNS(el.namespaceURI, 'a') as HTMLElement
    for (const attr of Array.from(el.attributes)) a.setAttribute(attr.name, attr.value)
    a.setAttribute('href', href)
    if (url) {
      a.setAttribute('target', '_blank')
      a.setAttribute('rel', 'noopener noreferrer')
    }
    // a run's anchor stays in its line; an element's is the element's box
    a.style.display = svg || el.hasAttribute('data-run') ? 'inline' : 'block'
    a.style.color = 'inherit'
    a.style.textDecoration = 'none'
    while (el.firstChild) a.appendChild(el.firstChild)
    el.replaceWith(a)
  }
  // once the links are anchors: a described group may hold one
  const slide = resolveKind(doc) === 'deck' ? pageIndex : undefined
  for (const node of Array.from(tpl.content.querySelectorAll<HTMLElement>('[data-el-id]'))) {
    const el = byId.get(node.getAttribute('data-el-id') ?? '')
    if (el) describeElement(node, el, slide)
  }
  return formMarkup(tpl.innerHTML, page)
}
