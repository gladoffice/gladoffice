// Dev-only page driven by packages/templates/tools/render.mjs. Not part of the
// production build (vite only builds index.html unless told otherwise).
import { flushSync, mount, unmount } from 'svelte'
import {
  PageRenderer,
  ensureDocumentFonts,
  fontAvailability,
  type Template,
} from '@gladoffice/artboard'
import '@gladoffice/artboard/styles.css'

type MeasureItem = { id: string; kind: 'overflow' | 'wrapped' | 'offpage'; detail: string }

declare global {
  interface Window {
    __renderPage: (t: Template, pageIndex: number) => Promise<void>
    __measure: () => MeasureItem[]
  }
}

const root = document.getElementById('root')!
let current: Template | null = null
let currentPage = 0
let rendered: ReturnType<typeof mount> | null = null

window.__renderPage = async (t, pageIndex) => {
  current = t
  currentPage = pageIndex
  // long web pages are taller than the template's first screen
  const height = t.pages[pageIndex].height ?? t.height
  if (rendered) void unmount(rendered)
  root.innerHTML = `<div id="oab-page" style="width:${t.width}px;height:${height}px;position:relative;overflow:hidden"></div>`
  rendered = mount(PageRenderer, {
    target: document.getElementById('oab-page')!,
    props: { page: t.pages[pageIndex], width: t.width, height },
  })
  flushSync()
  ensureDocumentFonts(
    { pages: t.pages } as Parameters<typeof ensureDocumentFonts>[0],
    fontAvailability,
  )
  // fonts.check() is true while no @font-face matches yet, so first wait for the
  // Google Fonts stylesheets themselves to arrive
  await Promise.all(
    [...document.querySelectorAll<HTMLLinkElement>('link[id^="oab-font-"]')].map((link) =>
      link.sheet
        ? undefined
        : new Promise((r) => {
            link.addEventListener('load', r, { once: true })
            link.addEventListener('error', r, { once: true })
          }),
    ),
  )
  // wait for every family/weight actually used, not just "fonts.ready"
  const wanted = new Set<string>()
  const visit = (els: Template['pages'][number]['elements']) => {
    for (const el of els) {
      if (el.type === 'text')
        wanted.add(`${el.italic ? 'italic ' : ''}${el.fontWeight} 32px "${el.fontFamily}"`)
      if (el.type === 'group') visit(el.children)
    }
  }
  visit(t.pages[pageIndex].elements)
  const deadline = Date.now() + 15000
  for (const spec of wanted) {
    while (Date.now() < deadline) {
      await document.fonts.load(spec).catch(() => [])
      if (document.fonts.check(spec)) break
      await new Promise((r) => setTimeout(r, 100))
    }
  }
  await document.fonts.ready
  await Promise.all([...document.images].map((img) => img.decode().catch(() => undefined)))
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
}

window.__measure = () => {
  const out: MeasureItem[] = []
  if (!current) return out
  const pageBox = document.getElementById('oab-page')!.getBoundingClientRect()
  const autoHeight = new Set<string>()
  const authoredLines = new Map<string, number>()
  const collect = (els: Template['pages'][number]['elements']) => {
    for (const el of els) {
      if (el.type === 'text') authoredLines.set(el.id, el.text.split('\n').length)
      if (el.type === 'text' && el.autoHeight !== false) autoHeight.add(el.id)
      if (el.type === 'group') collect(el.children)
    }
  }
  collect(current.pages[currentPage].elements)
  for (const node of document.querySelectorAll<HTMLElement>('[data-el-type="text"]')) {
    const id = node.dataset.elId!
    const inner = node.firstElementChild as HTMLElement | null
    if (!inner) continue
    const contentH = inner.scrollHeight
    // auto-height boxes grow in the editor; only a big mismatch can collide with neighbours
    const slack = autoHeight.has(id) ? Math.max(2, node.clientHeight * 0.12) : 2
    if (contentH > node.clientHeight + slack)
      out.push({
        id,
        kind: 'overflow',
        detail: `content ${contentH}px > box ${node.clientHeight}px${
          autoHeight.has(id)
            ? ' (auto-height: the editor grows the box — check it clears what is below)'
            : ''
        }`,
      })
    // count rendered lines vs authored lines (\n): extra lines = unintended wrap
    const range = document.createRange()
    range.selectNodeContents(inner)
    const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top)))
    // from the model, not the DOM: list styles render one <div> per line
    const authored = authoredLines.get(id) ?? (inner.textContent ?? '').split('\n').length
    const rotated = node.style.transform.includes('rotate')
    if (!rotated && tops.size > authored)
      out.push({ id, kind: 'wrapped', detail: `${tops.size} lines rendered, ${authored} authored` })
  }
  for (const node of document.querySelectorAll<HTMLElement>(
    '#oab-page > [data-oab-page] > [data-el-id]',
  )) {
    const r = node.getBoundingClientRect()
    if (
      r.right < pageBox.left ||
      r.left > pageBox.right ||
      r.bottom < pageBox.top ||
      r.top > pageBox.bottom
    )
      out.push({ id: node.dataset.elId!, kind: 'offpage', detail: 'entirely outside the page' })
  }
  return out
}
