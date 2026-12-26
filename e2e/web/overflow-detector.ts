// SPDX-License-Identifier: Apache-2.0
// The detector of the overflow walk (docs/testing/overflow.md, Detector): `measureOverflow` runs
// in a frame and returns the interface texts it saw and what is cut, spilled or overlapped.

export type FaultKind =
  /** cut off by a box that neither scrolls nor shows an ellipsis */
  | 'cut'
  /** cut at its top or bottom, or whole lines missing */
  | 'cut-height'
  /** an ellipsis, and no tooltip or label gives the full text */
  | 'ellipsis'
  /** runs out of its button, menu row or painted box */
  | 'spill'
  /** two texts, or a text and a control, on top of each other */
  | 'overlap'
  /** a control or text beyond the window or its dialog, out of reach */
  | 'outside'
  | 'offscreen'
  /** seen in English, wholly cut away in this language (the caller compares) */
  | 'gone'
  /** an empty field's hint is longer than the field */
  | 'placeholder'

export interface Fault {
  kind: FaultKind
  /** pixels over */
  over: number
  /** a control, or a surface whose close button or greater part is out of reach */
  control: boolean
  text: string
  /** the other text of an overlap, or the box that cuts */
  other?: string
  /** a path that finds the element again in another language */
  path: string
  /** the component file and line, with the element's tag and classes: the cause's name */
  where: string
  /** the component file and line of the box that cuts */
  by?: string
  /** only with letters 10 % wider, as another system font would give */
  wide?: true
  rect: { x: number; y: number; width: number; height: number }
}
export interface Measured {
  faults: Fault[]
  /** every visible interface text: path → text */
  texts: Record<string, string>
  /** the paths of the controls in sight */
  controls: string[]
  /** texts and controls that exist but are wholly cut away: path → text */
  gone: Record<string, string>
  /** the component files with something on the page */
  components: string[]
}

/** Runs in the page (Playwright serialises it): it refers to nothing outside. */
export async function measureOverflow({
  wide,
  content,
}: {
  /** a second pass with letters 10 % wider; its finds are marked */
  wide: boolean
  /** selectors of document content, which is not interface */
  content: string
}): Promise<Measured> {
  type Box = { l: number; t: number; r: number; b: number }
  type Meta = Element & { __svelte_meta?: { loc?: { file: string; line: number } } }
  const CONTROL =
    'button, a[href], summary, select, [role="button"], [role="tab"], [role="menuitem"], ' +
    '[role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="combobox"], ' +
    '[role="switch"], [role="treeitem"], input:not([type="hidden"], [type="file"]), textarea'
  const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()))
  const styles = new Map<Element, CSSStyleDeclaration>()
  const style = (el: Element) => {
    let value = styles.get(el)
    if (!value) styles.set(el, (value = getComputedStyle(el)))
    return value
  }
  const visible = (el: Element) =>
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  const rectOf = (el: Element): Box => {
    const r = el.getBoundingClientRect()
    return { l: r.left, t: r.top, r: r.right, b: r.bottom }
  }
  const classes = (el: Element) =>
    [...el.classList]
      .filter((name) => !/^(s|svelte)-[\w-]{4,}$/.test(name))
      .slice(0, 3)
      .map((name) => `.${name}`)
      .join('')
  const clean = (text: string) => text.replace(/\s+/g, ' ').trim()
  const file = (el: Element | null): string => {
    for (let at = el; at; at = at.parentElement) {
      const loc = (at as Meta).__svelte_meta?.loc
      if (loc) return `${loc.file.replace(/^.*?\/?((?:apps|packages)\/)/, '$1')}:${loc.line}`
    }
    return ''
  }
  const where = (el: Element) => `${file(el)} ${el.tagName.toLowerCase()}${classes(el)}`.trim()
  const path = (el: Element, text?: Node): string => {
    const parts: string[] = []
    if (text)
      parts.push(
        `text(${[...el.childNodes].filter((n) => n.nodeType === 3).indexOf(text as ChildNode)})`,
      )
    for (let at: Element | null = el; at && at !== document.body; at = at.parentElement) {
      const id = at.getAttribute('data-command') ?? at.getAttribute('data-testid')
      const parent: Element | null = at.parentElement
      const tag = at.tagName.toLowerCase()
      const same = parent ? [...parent.children].filter((c) => c.tagName === at!.tagName) : []
      parts.unshift(`${tag}${same.length > 1 ? `:${same.indexOf(at) + 1}` : ''}`)
      if (id && document.querySelectorAll(`[data-command="${CSS.escape(id)}"]`).length === 1) {
        parts[0] = `[${id}]`
        break
      }
    }
    return parts.join('>')
  }

  const dir = document.documentElement
  let sheet: HTMLStyleElement | undefined
  if (wide) {
    sheet = document.createElement('style')
    sheet.textContent = '* { letter-spacing: 0.055em !important }'
    document.head.append(sheet)
    // toolbars that fold by their width answer a resize observer
    for (let i = 0; i < 4; i++) await frame()
  }

  const canvas = document.createElement('canvas').getContext('2d')!
  /** how far the letters reach above and below the text's own line box */
  const ink = (text: string, s: CSSStyleDeclaration, height: number) => {
    canvas.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`
    const m = canvas.measureText(s.textTransform === 'uppercase' ? text.toUpperCase() : text)
    const em = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent || 1
    const scale = height / em
    return {
      above: (m.fontBoundingBoxAscent - m.actualBoundingBoxAscent) * scale,
      below: (m.fontBoundingBoxDescent - m.actualBoundingBoxDescent) * scale,
    }
  }

  interface Clip {
    /** what is left to see; null when nothing is */
    box: Box | null
    x: number
    y: number
    by?: Element
    ellipsis: boolean
    /** the rest can be scrolled to */
    scrolls: boolean
  }
  /** the boxes around `from` applied to `box`, as painting does */
  const clip = (from: Element, box: Box): Clip => {
    const left = { ...box }
    const out: Clip = { box: left, x: 0, y: 0, ellipsis: false, scrolls: false }
    // an absolutely placed box is cut only by the positioned boxes around it, a fixed one by none
    let need: 'any' | 'positioned' | 'none' = 'any'
    for (let at: Element | null = from; at && at !== dir; at = at.parentElement) {
      const s = style(at)
      const holds =
        need === 'any' ||
        s.transform !== 'none' ||
        s.contain.includes('paint') ||
        (need === 'positioned' && s.position !== 'static')
      if (holds) {
        need = 'any'
        if (at !== document.body && s.display !== 'inline' && s.display !== 'contents') {
          const r = at.getBoundingClientRect()
          const el = at as HTMLElement
          const inner = {
            l: r.left + el.clientLeft,
            t: r.top + el.clientTop,
            r: r.left + el.clientLeft + el.clientWidth,
            b: r.top + el.clientTop + el.clientHeight,
          }
          for (const axis of ['x', 'y'] as const) {
            const mode = axis === 'x' ? s.overflowX : s.overflowY
            if (mode === 'visible') continue
            const [low, high] = axis === 'x' ? (['l', 'r'] as const) : (['t', 'b'] as const)
            const over = Math.max(inner[low] - left[low], left[high] - inner[high])
            if (/auto|scroll/.test(mode)) {
              if (over > 1) out.scrolls = true
            } else if (over > 1) {
              const cut = left[low] < inner[high] && left[high] > inner[low]
              if (cut && over > out[axis] && !out.scrolls) {
                out[axis] = over
                out.by ??= at
              }
              if (
                (axis === 'x' && s.textOverflow === 'ellipsis') ||
                (axis === 'y' && s.webkitLineClamp !== 'none')
              )
                out.ellipsis = true
            }
            left[low] = Math.max(left[low], inner[low])
            left[high] = Math.min(left[high], inner[high])
            if (left[high] - left[low] < 1) {
              out.box = null
              return out
            }
          }
        }
      }
      if (s.position === 'fixed') need = 'none'
      else if (s.position === 'absolute' && need !== 'none') need = 'positioned'
    }
    return out
  }

  /** whether a tooltip or a label gives the whole text, also one that is set on hover */
  const readable = async (el: Element, text: string): Promise<boolean> => {
    const want = clean(text).toLowerCase()
    const chain: Element[] = []
    for (let at: Element | null = el; at && chain.length < 6; at = at.parentElement) {
      chain.push(at)
      if (at !== el && at.matches(CONTROL)) break
    }
    const told = () =>
      chain.some((at) =>
        ['title', 'data-tip', 'data-tip-detail', 'aria-label', 'data-tooltip'].some((name) =>
          clean(at.getAttribute(name) ?? '')
            .toLowerCase()
            .includes(want),
        ),
      )
    if (told()) return true
    for (const at of chain) {
      at.dispatchEvent(new PointerEvent('pointerenter'))
      at.dispatchEvent(new MouseEvent('mouseenter'))
    }
    el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
    el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    await frame()
    const found = told()
    for (const at of chain) {
      at.dispatchEvent(new PointerEvent('pointerleave'))
      at.dispatchEvent(new MouseEvent('mouseleave'))
    }
    return found
  }

  // elementsFromPoint leaves out what takes no pointer, such as a toast laid over the page
  const hit = document.createElement('style')
  hit.textContent = '* { pointer-events: auto !important }'
  document.head.append(hit)
  const solid = (el: Element) => {
    const s = style(el)
    return (
      !/, 0\)$|transparent|\/ 0(\.\d+)?\)$/.test(s.backgroundColor) || s.backgroundImage !== 'none'
    )
  }
  /** a panel, a menu or a dialog is laid over the element on purpose */
  const under = (el: Element, above: Element[]) =>
    above.some((cover) => {
      if (cover.contains(el) || el.contains(cover) || !solid(cover)) return false
      for (let at: Element | null = cover; at && !at.contains(el); at = at.parentElement)
        if (!/static|relative/.test(style(at).position)) return true
      return false
    })
  /** what lies behind a dialog is measured without it */
  const hidden = (el: Element, box: Box) => {
    const modal = document.querySelector('[aria-modal="true"], dialog:modal')
    if (modal && visible(modal) && !modal.contains(el) && box.t > innerHeight) return true
    const x = (Math.max(box.l, 0) + Math.min(box.r, innerWidth)) / 2
    const y = (Math.max(box.t, 0) + Math.min(box.b, innerHeight)) / 2
    const stack = document.elementsFromPoint(x, y)
    const at = stack.findIndex((other) => other === el || other.contains(el))
    return at > 0 && under(el, stack.slice(0, at))
  }

  const out: Measured = { faults: [], texts: {}, controls: [], gone: {}, components: [] }
  const round = (n: number) => Math.round(n * 10) / 10
  const add = (
    kind: FaultKind,
    el: Element,
    text: string,
    over: number,
    box: Box,
    at: string,
    more: Partial<Fault> = {},
  ) =>
    !hidden(el, box) &&
    out.faults.push({
      kind,
      over: round(over),
      control: !!el.closest(CONTROL),
      text: clean(text).slice(0, 160),
      path: at,
      where: where(el),
      ...(wide && { wide: true }),
      rect: {
        x: round(box.l),
        y: round(box.t),
        width: round(box.r - box.l),
        height: round(box.b - box.t),
      },
      ...more,
    })
  /** text for screen readers only: it or a box around it is clipped away on purpose */
  const forReaders = (el: Element) => {
    for (let at: Element | null = el, i = 0; at && i < 4; at = at.parentElement, i++) {
      const s = style(at)
      if (s.clipPath === 'inset(50%)' || s.clip === 'rect(0px, 0px, 0px, 0px)') return true
      const r = at.getBoundingClientRect()
      if (r.width <= 2 && r.height <= 2 && (s.overflow !== 'visible' || s.position === 'absolute'))
        return true
    }
    return false
  }
  const screen: Box = { l: 0, t: 0, r: dir.clientWidth, b: dir.clientHeight }
  const pageScrolls = (document.scrollingElement?.scrollWidth ?? 0) > dir.clientWidth + 1
  const pageScrollsDown = (document.scrollingElement?.scrollHeight ?? 0) > dir.clientHeight + 1
  const dialogs = '[role="dialog"], [role="alertdialog"], dialog'
  const surfaces = `${dialogs}, [role="menu"], [role="listbox"], :popover-open:not([role="status"], [role="alert"])`
  const seen: { el: Element; box: Box; text: string; path: string; node?: Node }[] = []

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement
    const text = node.textContent ?? ''
    if (!el || !text.trim() || el.closest('script, style, noscript, template, option')) continue
    if (el.closest(`${content}, svg, [inert], .ui-screentip`) || !visible(el)) continue
    const s = style(el)
    if (forReaders(el)) continue
    if (parseFloat(s.fontSize) < 2 || s.color === 'rgba(0, 0, 0, 0)') continue
    const range = document.createRange()
    range.selectNodeContents(node)
    const lines = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5)
    if (!lines.length) continue
    const at = path(el, node)
    const upright = s.writingMode === 'horizontal-tb'
    const reach = upright ? ink(text, s, lines[0]!.height) : { above: 0, below: 0 }
    const clips = lines.map((r) => {
      const box = { l: r.left, t: r.top + reach.above, r: r.right, b: r.bottom - reach.below }
      return { box, ...{ clip: clip(el, box) } }
    })
    const shown = clips.filter((line) => line.clip.box)
    if (!shown.length) {
      if (!clips.some((line) => line.clip.scrolls)) out.gone[at] = clean(text)
      continue
    }
    const inWindow = shown.some(
      ({ clip: c }) => c.box!.r > 0 && c.box!.l < screen.r && c.box!.b > 0 && c.box!.t < screen.b,
    )
    if (!inWindow && !shown.some((line) => line.clip.scrolls)) {
      out.gone[at] = clean(text)
      continue
    }
    if (inWindow) out.texts[at] = clean(text)
    for (const line of shown)
      seen.push({ el, box: line.clip.box!, text: clean(text), path: at, node })

    // cut
    const x = Math.max(...clips.map((line) => line.clip.x))
    const missing = clips.some((line) => !line.clip.box && !line.clip.scrolls)
    const y = missing
      ? Math.max(...clips.map((line) => line.box.b)) - Math.max(...shown.map((l) => l.clip.box!.b))
      : Math.max(...clips.map((line) => line.clip.y))
    const by = clips.find((line) => line.clip.by)?.clip.by
    const bounds: Box = {
      l: Math.min(...shown.map((l) => l.clip.box!.l)),
      t: Math.min(...shown.map((l) => l.clip.box!.t)),
      r: Math.max(...shown.map((l) => l.clip.box!.r)),
      b: Math.max(...shown.map((l) => l.clip.box!.b)),
    }
    // Chromium gives a text with an ellipsis its full box or its shown one: ask the box as well
    let dots: Element | null = null
    for (let box: Element | null = el, i = 0; box && i < 4; box = box.parentElement, i++) {
      const b = style(box)
      const cutX = b.textOverflow === 'ellipsis' && b.overflowX !== 'visible'
      const cutY = b.webkitLineClamp !== 'none' && b.overflowY !== 'visible'
      if (
        (cutX && box.scrollWidth > box.clientWidth + 1) ||
        (cutY && box.scrollHeight > box.clientHeight + 2)
      )
        dots = box
      if (cutX || cutY || box.matches(CONTROL)) break
    }
    const ellipsis = dots ?? (clips.some((line) => line.clip.ellipsis) ? by : null)
    if (ellipsis) {
      if (!(await readable(el, text)))
        add(
          'ellipsis',
          el,
          text,
          Math.max(x, ellipsis.scrollWidth - ellipsis.clientWidth),
          bounds,
          at,
          {
            by: where(ellipsis),
          },
        )
    } else if (x > 1) add('cut', el, text, x, bounds, at, { by: by && where(by) })
    else if (y > 1) add('cut-height', el, text, y, bounds, at, { by: by && where(by) })
    else {
      // out of its own button or painted box; a badge placed on purpose is left alone
      let placed = false
      for (let box: Element | null = el, i = 0; box && i < 6 && !placed; i++) {
        const b = style(box)
        const painted =
          b.display !== 'inline' &&
          b.display !== 'contents' &&
          (parseFloat(b.borderRightWidth) > 0 || !/, 0\)$|transparent/.test(b.backgroundColor))
        if (box.matches(CONTROL) || painted) {
          const r = rectOf(box)
          const beyond = Math.max(
            ...clips.map(({ box: t }) =>
              Math.max(r.l - t.l, t.r - r.r, upright ? r.t - t.t : 0, upright ? t.b - r.b : 0),
            ),
          )
          const scrolled = clips.some((line) => line.clip.scrolls)
          if (beyond > 1.5 && !scrolled && r.r - r.l > 4 && r.b - r.t > 4)
            add('spill', el, text, beyond, bounds, at, { by: where(box) })
          break
        }
        placed = /absolute|fixed/.test(b.position)
        box = box.parentElement
      }
      const beyond = Math.max(bounds.r - screen.r, screen.l - bounds.l)
      if (beyond > 1 && !pageScrolls && !clips.some((line) => line.clip.scrolls))
        add('outside', el, text, beyond, bounds, at)
    }
  }

  const reachable = (el: Element, box: Box) => {
    const view = { ...screen }
    for (let at = el; at !== dir;) {
      if (style(at).position === 'fixed' || at.matches(':popover-open, :modal')) break
      at = at.parentElement!
      // When the root's overflow is visible, the body sets the viewport's scrolling.
      const s = style(at === dir && style(dir).overflow === 'visible' ? document.body : at)
      if (/auto|scroll/.test(s.overflowX) || (at === dir && s.overflowX === 'visible')) {
        const width = at.scrollWidth - at.clientWidth
        const left = at.scrollLeft + (s.direction === 'rtl' ? width : 0)
        view.l -= left
        view.r += width - left
      }
      if (/auto|scroll/.test(s.overflowY) || (at === dir && s.overflowY === 'visible')) {
        view.t -= at.scrollTop
        view.b += at.scrollHeight - at.clientHeight - at.scrollTop
      }
    }
    const w = Math.min(box.r, view.r) - Math.max(box.l, view.l)
    const h = Math.min(box.b, view.b) - Math.max(box.t, view.t)
    return {
      over: Math.max(view.l - box.l, box.r - view.r, view.t - box.t, box.b - view.b),
      area: Math.max(0, w) * Math.max(0, h),
    }
  }

  // fields: a hint longer than the empty field, and controls out of reach
  for (const el of document.querySelectorAll<HTMLElement>(`${CONTROL}, ${surfaces}`)) {
    if (el.closest(`${content}, [inert]`) || !visible(el)) continue
    const box = rectOf(el)
    if (box.r - box.l <= 2 || box.b - box.t <= 2) continue
    const name = clean(
      el.getAttribute('aria-label') ?? el.getAttribute('title') ?? el.textContent ?? '',
    )
    const at = path(el)
    if (el.matches(surfaces)) {
      if (el.role === 'listbox' && !/absolute|fixed/.test(style(el).position)) continue
      const { over, area } = reachable(el, box)
      if (over <= 1) continue
      const close = el.querySelector(
        '[data-close], button[class*="-close"], button[aria-label="Close" i]',
      )
      const control =
        area * 2 < (box.r - box.l) * (box.b - box.t) ||
        (!!close && visible(close) && !reachable(close, rectOf(close)).area)
      add('offscreen', el, name, over, box, at, { control })
      continue
    }
    if (
      (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
      el.placeholder &&
      !el.value
    ) {
      const s = style(el)
      canvas.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`
      const room = el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)
      const need = canvas.measureText(el.placeholder).width * (wide ? 1.1 : 1)
      out.texts[`${at}@placeholder`] = el.placeholder
      if (el instanceof HTMLInputElement && need > room + 1)
        add('placeholder', el, el.placeholder, need - room, box, `${at}@placeholder`)
    }
    const c = clip(el, box)
    if (!c.box) {
      if (!c.scrolls) out.gone[at] = name
      continue
    }
    if (c.scrolls) continue
    const beyond = Math.max(
      box.r - screen.r,
      screen.l - box.l,
      pageScrollsDown ? 0 : box.b - screen.b,
      pageScrollsDown ? 0 : screen.t - box.t,
    )
    const inside = box.r > 0 && box.l < screen.r && box.b > 0 && box.t < screen.b
    if (!inside) {
      if (!pageScrolls && !pageScrollsDown) out.gone[at] = name
      continue
    }
    out.controls.push(at)
    if (beyond > 1 && !pageScrolls) {
      add('outside', el, name, beyond, box, at, { control: true })
      continue
    }
    const dialog = el.closest(dialogs)
    // the dialog's own box can be a full window layer: only a painted one is its edge
    if (dialog && !/, 0\)$|transparent/.test(style(dialog).backgroundColor)) {
      const d = rectOf(dialog)
      const past = Math.max(box.r - d.r, d.l - box.l, box.b - d.b, d.t - box.t)
      let placed = false
      for (let p: Element | null = el; p && p !== dialog; p = p.parentElement)
        placed ||= /absolute|fixed/.test(style(p).position)
      if (past > 1.5 && !placed) add('outside', el, name, past, box, at, { control: true })
    }
    // a control without letters of its own (an icon, a field) for the overlaps; of a field only
    // its text counts, as a unit or an icon stands inside its box
    if (el.textContent?.trim()) continue
    const own = { ...c.box }
    if (el instanceof HTMLInputElement && !/^(checkbox|radio|range|color)$/.test(el.type)) {
      const s = style(el)
      if (!el.value || s.textAlign === 'center') continue
      canvas.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`
      const ltr = (s.direction === 'ltr') === !/right|end/.test(s.textAlign)
      const long = Math.min(
        canvas.measureText(el.value).width,
        el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight),
      )
      if (ltr) own.r = Math.min(own.r, (own.l += parseFloat(s.paddingLeft)) + long)
      else own.l = Math.max(own.l, (own.r -= parseFloat(s.paddingRight)) - long)
    }
    // a button laid over a whole card draws nothing of its own
    else if (el.localName !== 'input' && !solid(el) && !el.querySelector('svg, img')) continue
    seen.push({ el, box: own, text: `<${name.slice(0, 40)}>`, path: at })
  }

  // overlaps: neighbours by their top edge
  seen.sort((a, b) => a.box.t - b.box.t)
  const pairs = new Set<string>()
  for (let i = 0; i < seen.length; i++) {
    const a = seen[i]!
    for (let j = i + 1; j < seen.length; j++) {
      const b = seen[j]!
      if (b.box.t >= a.box.b - 2) break
      const dx = Math.min(a.box.r, b.box.r) - Math.max(a.box.l, b.box.l)
      const dy = Math.min(a.box.b, b.box.b) - Math.max(a.box.t, b.box.t)
      if (dx <= 2 || dy <= 2 || a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el))
        continue
      if (!a.node && !b.node) continue
      const px = Math.max(a.box.l, b.box.l) + dx / 2
      const py = Math.max(a.box.t, b.box.t) + dy / 2
      const stack = document.elementsFromPoint(px, py)
      // a text outside its own box is not in the stack: its nearest ancestor there stands for it
      const depth = (el: Element) => {
        for (let at: Element | null = el; at; at = at.parentElement) {
          const i = stack.indexOf(at)
          if (i >= 0) return i
        }
        return -1
      }
      const ia = depth(a.el)
      const ib = depth(b.el)
      if (ia < 0 || ib < 0) continue
      if (under(a.el, stack.slice(0, ia)) || under(b.el, stack.slice(0, ib))) continue
      const key = `${a.path}|${b.path}`
      if (pairs.has(key)) continue
      pairs.add(key)
      const [first, second] = a.node ? [a, b] : [b, a]
      add('overlap', first.el, first.text, Math.min(dx, dy), first.box, first.path, {
        other: second.text,
        by: where(second.el),
      })
    }
  }

  hit.remove()

  const components = new Set<string>()
  for (const el of document.querySelectorAll('*')) {
    const loc = (el as Meta).__svelte_meta?.loc
    if (loc && !components.has(loc.file) && visible(el)) components.add(loc.file)
  }
  out.components = [...components]
  sheet?.remove()
  if (wide) for (let i = 0; i < 2; i++) await frame()
  return out
}

/** what the user's document holds, and what pictures it: not interface */
export const CONTENT = [
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '.cm-content',
  '[data-artboard-page]',
  '.artboard-page-shell',
  '[data-viewer-content]',
  '.docx-page',
  '.page-break-watermark',
  // a formula's glyphs, in the sample buttons of the equation dialogs
  'math',
  '.pdf-page',
  '.music-score',
  '.editor-scroll',
  'canvas',
].join(', ')
