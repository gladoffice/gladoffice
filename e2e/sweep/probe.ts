// SPDX-License-Identifier: Apache-2.0
// The UI sweep's probe (docs/testing/ui-sweep.md, Findings): `probeDocument` runs in a
// frame and returns what it measured; `probeFindings` turns that into findings under Node.
import { hex, requiredRatio, textContrast } from './contrast'
import { keepsNativeLook, type Finding } from './report'

interface RawText {
  target: string
  /** the text of the first one seen */
  example: string
  area: 'shell' | 'editor'
  color: string
  /** background colours from the text outwards, to the first opaque one */
  backgrounds: string[]
  opacity: number
  fontSize: number
  fontWeight: number
}
interface RawClip {
  target: string
  /** the text of the first one seen */
  example: string
  area: 'shell' | 'editor'
  overflow: string
  ellipsis: boolean
}
interface RawNative {
  target: string
  /** the text of the first one seen */
  example: string
  area: 'shell' | 'editor'
  /** `select`, or the input's type */
  control: string
  appearance: string
}
interface RawOff {
  target: string
  /** the text of the first one seen */
  example: string
  area: 'shell' | 'editor'
  rect: string
}
interface Probe {
  texts: RawText[]
  clips: RawClip[]
  natives: RawNative[]
  offs: RawOff[]
}

/**
 * Runs in the page (Playwright serialises it): no reference to anything outside. `editorFrame`
 * is true in an editor's iframe, where everything is the editor's.
 */
export function probeDocument(editorFrame: boolean): Probe {
  const out: Probe = { texts: [], clips: [], natives: [], offs: [] }
  const vw = document.documentElement.clientWidth
  const vh = document.documentElement.clientHeight
  // the document's own content: the rendered pages, slides, cells and canvases
  const content =
    '[contenteditable=""], [contenteditable="true"], [data-artboard-page], .artboard-page-shell, ' +
    '.docx-page, .page, .pdf-page, .cm-editor, svg, canvas, video, iframe, [class*="thumb"], ' +
    '[class*="preview"], [class*="wordart"], [title^="WordArt"], [aria-label^="WordArt"]'
  const controls =
    'button, a, summary, label, [role="button"], [role="tab"], [role="menuitem"], ' +
    '[role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="link"]'
  const interactive =
    'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], ' +
    '[role="tab"], [role="menuitem"], [role="checkbox"], [role="switch"], [role="slider"]'

  const style = (el: Element) => getComputedStyle(el)
  const visible = (el: Element) => {
    const check = (el as Element & { checkVisibility?: (o: object) => boolean }).checkVisibility
    if (check && !check.call(el, { opacityProperty: true, visibilityProperty: true })) return false
    const rect = el.getBoundingClientRect()
    return rect.width >= 2 && rect.height >= 2
  }
  // what the editor opened over the page (a menu or dialog moved to the body) is the editor's
  const area = (el: Element): 'shell' | 'editor' =>
    editorFrame || el.closest('.editor-panel, [data-sweep-overlay]') ? 'editor' : 'shell'
  const label = (el: Element) =>
    (
      el.getAttribute('aria-label') ??
      el.getAttribute('title') ??
      (el.textContent ?? '').replace(/\s+/g, ' ').trim()
    ).slice(0, 40)
  /**
   * tag, test id or a hand-written id, classes, and the dialog or menu it is in; the text only
   * when nothing else tells it apart, so that a row of alike items is one finding
   */
  const describe = (el: Element) => {
    const given = el.getAttribute('data-testid') ?? el.id
    const id = given && !/\d/.test(given) ? `[${given}]` : ''
    const classes = [...el.classList]
      .filter((name) => !/^(s|svelte)-[\w-]{4,}$/.test(name))
      .slice(0, 3)
      .map((name) => `.${name}`)
      .join('')
    const where = el.parentElement?.closest('[role="dialog"], [role="menu"], dialog, header, nav')
    const named = where?.getAttribute('aria-label')
    const scope = where ? `${where.tagName.toLowerCase()}${named ? `[${named}]` : ''} › ` : ''
    const text = id || classes ? '' : ` "${label(el)}"`
    return `${scope}${el.tagName.toLowerCase()}${id}${classes}${text}`
  }
  const isOpaque = (colour: string) => /^rgb\(/.test(colour) || /\/\s*1\)$/.test(colour)

  // text: contrast, and clipping inside controls
  const parents = new Set<Element>()
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node && parents.size < 4000; node = walker.nextNode())
    if (node.textContent?.trim() && node.parentElement) parents.add(node.parentElement)
  const clipped = new Set<Element>()
  for (const el of parents) {
    if (el.closest(content) || el.closest('script, style, noscript, template')) continue
    if (!visible(el)) continue
    const own = style(el)
    if (own.clip === 'rect(0px, 0px, 0px, 0px)' || own.clipPath === 'inset(50%)') continue
    // contrast
    const disabled = el.closest(':disabled, [aria-disabled="true"], [inert], [data-disabled]')
    const fill = own.getPropertyValue('-webkit-text-fill-color')
    if (!disabled && !(fill && fill !== own.color)) {
      const backgrounds: string[] = []
      let opacity = 1
      let judged = true
      for (let at: Element | null = el; at; at = at.parentElement) {
        const s = style(at)
        opacity *= parseFloat(s.opacity) || 0
        if (backgrounds.length && isOpaque(backgrounds[backgrounds.length - 1])) continue
        if (s.backgroundImage !== 'none' || s.backdropFilter !== 'none' || s.filter !== 'none')
          judged = false
        if (at.matches('img, video, canvas, svg')) judged = false
        backgrounds.push(s.backgroundColor)
      }
      if (judged && opacity > 0)
        out.texts.push({
          target: describe(el),
          example: label(el),
          area: area(el),
          color: own.color,
          backgrounds,
          opacity,
          fontSize: parseFloat(own.fontSize),
          fontWeight: parseInt(own.fontWeight, 10) || 400,
        })
    }
    // clipping: the text's box or a box around it, up to its control, cuts it off
    const control = el.closest(controls) ?? (el.matches('h1, h2, h3, h4, th, legend') ? el : null)
    if (!control || clipped.has(control)) continue
    for (let at: Element | null = el; at; at = at.parentElement) {
      const s = style(at)
      const x = /hidden|clip/.test(s.overflowX) && at.scrollWidth > at.clientWidth + 1
      const y =
        /hidden|clip/.test(s.overflowY) &&
        at.scrollHeight > at.clientHeight + 2 &&
        at.clientHeight > 0
      if (x || y) {
        clipped.add(control)
        out.clips.push({
          target: describe(control),
          example: label(control),
          area: area(control),
          overflow: x
            ? `scrollWidth ${at.scrollWidth} > clientWidth ${at.clientWidth}`
            : `scrollHeight ${at.scrollHeight} > clientHeight ${at.clientHeight}`,
          ellipsis: s.textOverflow === 'ellipsis' || s.webkitLineClamp !== 'none',
        })
        break
      }
      if (at === control) break
    }
  }

  // native controls that keep the browser's look
  for (const el of document.querySelectorAll('select, input[type="range"], input[type="number"]')) {
    if (!visible(el) || el.closest(content)) continue
    const s = style(el)
    const appearance = s.appearance || s.getPropertyValue('-webkit-appearance')
    if (appearance && appearance !== 'none')
      out.natives.push({
        target: describe(el),
        example: label(el),
        area: area(el),
        control: el instanceof HTMLInputElement ? el.type : 'select',
        appearance,
      })
  }

  // interactive elements partly outside the viewport, not inside a scroll container
  const root = document.scrollingElement ?? document.documentElement
  const rootScrolls = {
    x: root.scrollWidth > root.clientWidth + 1,
    y: root.scrollHeight > root.clientHeight + 1,
  }
  for (const el of document.querySelectorAll(interactive)) {
    if (!visible(el)) continue
    const r = el.getBoundingClientRect()
    const outX = r.left < -1 || r.right > vw + 1
    const outY = r.top < -1 || r.bottom > vh + 1
    if (!outX && !outY) continue
    // wholly outside is deliberately hidden (a skip link, a closed drawer)
    if (r.right <= 0 || r.bottom <= 0 || r.left >= vw || r.top >= vh) continue
    if ((outX && rootScrolls.x) || (outY && rootScrolls.y)) continue
    let reachable = false
    for (let at = el.parentElement; at && at !== document.body; at = at.parentElement) {
      const s = style(at)
      const scrolls =
        (/auto|scroll|overlay/.test(s.overflowX) && at.scrollWidth > at.clientWidth) ||
        (/auto|scroll|overlay/.test(s.overflowY) && at.scrollHeight > at.clientHeight)
      if (scrolls) {
        reachable = true
        break
      }
      if (/hidden|clip/.test(s.overflowX + s.overflowY)) {
        const a = at.getBoundingClientRect()
        if (r.right <= a.left || r.left >= a.right || r.bottom <= a.top || r.top >= a.bottom) {
          reachable = true // cut away by its box: not shown at all
          break
        }
      }
    }
    if (reachable) continue
    const round = (n: number) => Math.round(n)
    out.offs.push({
      target: describe(el),
      example: label(el),
      area: area(el),
      rect: `x ${round(r.left)}–${round(r.right)}, y ${round(r.top)}–${round(r.bottom)} in ${vw}×${vh}`,
    })
  }
  return out
}

/** findings of one probe, for the kind and state it ran in */
export function probeFindings(
  probe: Probe,
  kind: string,
  state: string,
  screenshot: string | undefined,
): Finding[] {
  const findings: Finding[] = []
  const add = (
    raw: { area: 'shell' | 'editor'; target: string; example: string },
    finding: Omit<Finding, 'kind' | 'state' | 'screenshot' | 'target' | 'example'>,
  ) =>
    findings.push({
      kind: raw.area === 'shell' ? 'shell' : kind,
      target: raw.target,
      example: raw.example,
      state,
      screenshot,
      ...finding,
    })
  for (const text of probe.texts) {
    const result = textContrast(text.color, text.backgrounds, text.opacity)
    if (!result) continue
    const need = requiredRatio(text.fontSize, text.fontWeight)
    if (result.ratio >= need) continue
    add(text, {
      type: 'low-contrast',
      detail: `${result.ratio.toFixed(2)}:1 (${hex(result.fg)} on ${hex(result.bg)}, ${text.fontSize}px/${text.fontWeight}), needs ${need}:1`,
      note: result.ratio < 1.5 ? 'invisible' : undefined,
    })
  }
  for (const clip of probe.clips)
    add(clip, {
      type: 'clipped-text',
      detail: 'text larger than its box',
      measure: clip.overflow,
      note: clip.ellipsis ? 'ellipsis' : undefined,
    })
  for (const native of probe.natives)
    if (keepsNativeLook(native.control, native.appearance))
      add(native, {
        type: 'native-control',
        detail: `appearance: ${native.appearance}`,
      })
  for (const off of probe.offs)
    add(off, {
      type: 'off-viewport',
      detail: 'partly outside the viewport',
      measure: off.rect,
    })
  return findings
}
