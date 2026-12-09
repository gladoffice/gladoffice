// SPDX-License-Identifier: Apache-2.0
// The in-page probe of e2e/web/ui-consistency.spec.ts (docs/testing/ui-consistency.md): it runs
// in the shell page, follows the open editor into its frame, and returns plain measurements,
// one call per state, so a kind costs a handful of round trips.

/** what the spec asks the probe for; each answer is plain data */
export interface Probe {
  /** `tile`: the tab's tile id, which names its kind colour tokens */
  file(tile: string): FileButton
  rows(): string[]
  menu(): Menu
  focus(): Focus
  contrast(): string[]
  clipping(): string[]
  dialogPrimary(): Colour | null
  nativeControls(): string[]
}

export interface Colour {
  background: string
  color: string
  ratio: number
}
export interface FileButton extends Colour {
  /** the kind colour the shell's tokens give this tab: `--kind-<tile>-accent` and its hover */
  kind: string | null
  kindHover: string | null
}
export interface Menu {
  labels: string[]
  radius: number
  rowHeights: number[]
  /** the panel's border against its own background (1 without a border) */
  border: number
}
export interface Focus {
  /** the focused element shows an outline or a box shadow as `:focus-visible` */
  ring: boolean
  /** the ring's colours (outline, box shadow), canonical rgb */
  colours: string[]
  at: string
}

declare global {
  interface Window {
    __uiProbe?: Probe
  }
}

/**
 * Installs `window.__uiProbe` (an init script, so it is there after every load). Everything it
 * needs lives inside: Playwright sends the function's source, not its closure.
 */
export function installProbe(): void {
  if (window.top !== window) return
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const paint = canvas.getContext('2d', { willReadFrequently: true })!
  const parsed = new Map<string, number[]>()
  /** any CSS colour as [r, g, b, a] (0-255, alpha 0-1), through a canvas */
  const rgba = (colour: string): number[] => {
    const known = parsed.get(colour)
    if (known) return known
    paint.clearRect(0, 0, 1, 1)
    paint.fillStyle = '#000'
    paint.fillStyle = colour
    paint.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data
    const value = [r!, g!, b!, a! / 255]
    parsed.set(colour, value)
    return value
  }
  const css = ([r, g, b]: number[]) => `rgb(${r}, ${g}, ${b})`
  const over = (top: number[], below: number[]) =>
    [0, 1, 2].map((i) => top[i]! * top[3]! + below[i]! * (1 - top[3]!)).concat(1)
  const luminance = (rgb: number[]) => {
    const [r, g, b] = rgb.slice(0, 3).map((v) => {
      const c = v / 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  }
  const ratio = (a: number[], b: number[]) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return Math.round(((hi! + 0.05) / (lo! + 0.05)) * 100) / 100
  }
  const style = (element: Element) => element.ownerDocument.defaultView!.getComputedStyle(element)
  /** the element's parent, or the frame element around its document */
  const up = (element: Element): Element | null =>
    element.parentElement ?? element.ownerDocument.defaultView?.frameElement ?? null

  /**
   * The colour behind the element: its own and its ancestors' backgrounds composed until one
   * is opaque, across the editor's frame. Null when a picture or gradient decides it.
   */
  const backdrop = (element: Element): number[] | null => {
    const layers: number[][] = []
    for (let at: Element | null = element; at; at = up(at)) {
      const s = style(at)
      if (s.backgroundImage !== 'none') return null
      const colour = rgba(s.backgroundColor)
      if (colour[3]! > 0) layers.push(colour)
      if (colour[3] === 1) break
    }
    if (layers.at(-1)?.[3] !== 1) return null
    return layers.reduceRight((below, top) => over(top, below))
  }
  /** the text colour as seen: its alpha and its ancestors' opacity over the backdrop */
  const textOn = (element: Element, behind: number[]) => {
    const colour = rgba(style(element).color)
    let alpha = colour[3]!
    for (let at: Element | null = element; at; at = up(at)) alpha *= Number(style(at).opacity)
    return over([colour[0]!, colour[1]!, colour[2]!, alpha], behind)
  }
  /** `tag.class.class "text"`, without Svelte's hashed classes */
  const describe = (element: Element) => {
    const name = element.tagName.toLowerCase()
    const classes = String(element.getAttribute('class') ?? '')
      .split(/\s+/)
      .filter((c) => c && !/^s(velte)?-/.test(c))
      .slice(0, 2)
    const text = (element.getAttribute('aria-label') ?? element.textContent ?? '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 30)
    return `${name}${classes.map((c) => `.${c}`).join('')}${text ? ` "${text}"` : ''}`
  }

  /** the active tab's editor: its root element (in its frame's document, for an island) */
  const root = (): Element => {
    const panel = document.querySelector('.editor-panel:not([hidden])')!
    const page = panel.querySelector('.editor-page')
    if (page) return page
    const frames = panel.querySelectorAll<HTMLIFrameElement>('iframe[data-editor-kind]')
    return [...frames].at(-1)!.contentDocument!.body
  }
  const trigger = () => root().querySelector<HTMLElement>('.gladoffice-file-menu-trigger')!
  const finishAnimations = (scope: Element) => {
    for (const animation of scope.ownerDocument.getAnimations()) {
      // a running loop (a spinner, a playhead) has no end to jump to
      if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish()
    }
  }
  const visible = (element: Element) => {
    const box = element.getBoundingClientRect()
    return (
      box.width > 1 &&
      box.height > 1 &&
      element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
  }
  const inView = (element: Element) => {
    const box = element.getBoundingClientRect()
    const view = element.ownerDocument.defaultView!
    return (
      box.right > 0 && box.bottom > 0 && box.left < view.innerWidth && box.top < view.innerHeight
    )
  }
  /** document content, not chrome: what the user's document holds */
  const CONTENT = [
    '[contenteditable="true"]',
    '.cm-content',
    'canvas',
    '[data-artboard-page]',
    '[data-viewer-content]',
    '.editor-scroll',
    '#univer-container',
    '.music-score',
  ].join(', ')
  const CONTROLS = [
    'button',
    'a[href]',
    '[role="button"]',
    '[role="tab"]',
    '[role="menuitem"]',
    'select',
    'textarea',
    'input:not([type="hidden"], [type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="file"], [type="image"])',
  ].join(', ')
  const disabled = (element: Element) =>
    element.matches(':disabled') || !!element.closest('[aria-disabled="true"], [inert]')
  /** the control and the elements in it that hold their own text */
  const texts = (control: Element): Element[] => {
    if (control.matches('input, select, textarea'))
      return (control as HTMLInputElement).value ? [control] : []
    return [control, ...control.querySelectorAll('*')].filter(
      (element) =>
        !element.closest('svg') &&
        [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent!.trim()),
    )
  }
  const rings = (element: Element) => {
    const s = style(element)
    const colours: string[] = []
    if (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0)
      colours.push(css(rgba(s.outlineColor)))
    if (s.boxShadow !== 'none')
      for (const match of s.boxShadow.matchAll(
        /(?:rgba?|color|oklch|oklab|lab|lch)\([^)]*\)|#\w+/g,
      ))
        colours.push(css(rgba(match[0])))
    return colours
  }
  const kindColour = (tile: string, suffix: string) => {
    const value = getComputedStyle(document.documentElement)
      .getPropertyValue(`--kind-${tile}-${suffix}`)
      .trim()
    return value ? css(rgba(value)) : null
  }

  window.__uiProbe = {
    file(tile) {
      const button = trigger()
      finishAnimations(button)
      const s = style(button)
      const behind = backdrop(button)!
      return {
        background: css(rgba(s.backgroundColor)),
        color: css(rgba(s.color)),
        ratio: ratio(textOn(button, behind), behind),
        kind: kindColour(tile, 'accent'),
        kindHover: kindColour(tile, 'accent-hover'),
      }
    },
    rows() {
      // the File row's parts in order: File, Quick access, a library button, anything else
      const row = trigger().closest('.gladoffice-file-row')!
      const parts = [
        ...row.querySelectorAll(
          '.gladoffice-file-menu, .gladoffice-quick-access, .gladoffice-library-button, .music-library-button, button, a[href], input, select',
        ),
      ].filter((element) => visible(element) && !element.closest('.gladoffice-file-menu-panel'))
      const outer = parts.filter(
        (part) => !parts.some((other) => other !== part && other.contains(part)),
      )
      return outer.map((part) =>
        part.matches('.gladoffice-file-menu')
          ? 'file'
          : part.matches('.gladoffice-quick-access')
            ? 'quick-access'
            : part.matches('.gladoffice-library-button, .music-library-button')
              ? 'library'
              : describe(part),
      )
    },
    menu() {
      const panel = trigger().parentElement!.querySelector('.gladoffice-file-menu-panel')!
      finishAnimations(panel)
      const s = style(panel)
      const rows = [...panel.querySelectorAll(':scope > :is(button, a)')].filter(visible)
      const background = rgba(s.backgroundColor)
      return {
        labels: rows.map((row) =>
          (row.firstElementChild?.textContent ?? row.textContent ?? '').trim(),
        ),
        radius: parseFloat(s.borderTopLeftRadius),
        rowHeights: rows.map((row) => Math.round(row.getBoundingClientRect().height)),
        border:
          s.borderTopStyle === 'none' || parseFloat(s.borderTopWidth) === 0
            ? 1
            : ratio(over(rgba(s.borderTopColor), background), background),
      }
    },
    focus() {
      let doc: Document = document
      let element = doc.activeElement
      while (element instanceof HTMLIFrameElement && element.contentDocument) {
        doc = element.contentDocument
        element = doc.activeElement
      }
      if (!element || element === doc.body) return { ring: false, colours: [], at: 'body' }
      finishAnimations(element)
      const colours = rings(element)
      const editable = (element as HTMLElement).isContentEditable
      return {
        ring: element.matches(':focus-visible') && !editable && colours.length > 0,
        colours,
        at: describe(element),
      }
    },
    contrast() {
      const scope = root()
      finishAnimations(scope)
      const failures: string[] = []
      for (const control of scope.querySelectorAll(CONTROLS)) {
        if (control.closest(CONTENT) || disabled(control)) continue
        if (!visible(control) || !inView(control)) continue
        for (const element of texts(control)) {
          // a card's picture of a page (a template's thumbnail) is content too
          if (element.closest(CONTENT) || !visible(element)) continue
          const behind = backdrop(element)
          if (!behind) continue
          const s = style(element)
          const size = parseFloat(s.fontSize)
          const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700)
          const seen = textOn(element, behind)
          const value = ratio(seen, behind)
          if (value < (large ? 3 : 4.5))
            failures.push(`${describe(element)} ${value}:1 (${css(seen)} on ${css(behind)})`)
        }
      }
      return [...new Set(failures)]
    },
    clipping() {
      const scope = root()
      const row = trigger().closest('.gladoffice-file-row')!
      const failures: string[] = []
      // a row that scrolls sideways on purpose (Sheets' tabs on a phone) is not clipped
      const slides = ['auto', 'scroll'].includes(style(row).overflowX)
      if (!slides && row.scrollWidth > row.clientWidth + 1)
        failures.push(`the File row scrolls: ${row.scrollWidth} > ${row.clientWidth}`)
      const view = scope.ownerDocument.defaultView!
      /** inside a deliberate horizontal scroller (a phone toolbar strip) */
      const scrolls = (element: Element) => {
        for (let at = element.parentElement; at; at = at.parentElement) {
          const x = style(at).overflowX
          if ((x === 'auto' || x === 'scroll') && at.scrollWidth > at.clientWidth) return true
        }
        return false
      }
      for (const control of scope.querySelectorAll(CONTROLS)) {
        if (control.closest(CONTENT) || !visible(control)) continue
        if (control.closest('[popover]:not(:popover-open), dialog:not([open])')) continue
        const box = control.getBoundingClientRect()
        // parked far off screen on purpose (a closed menu's rows), not clipped
        if (box.right < -view.innerWidth || box.left > 2 * view.innerWidth) continue
        if ((box.right > view.innerWidth + 1 || box.left < -1) && !scrolls(control))
          failures.push(
            `${describe(control)} at ${Math.round(box.left)}-${Math.round(box.right)} of ${view.innerWidth}`,
          )
      }
      return failures
    },
    dialogPrimary() {
      // the shell's dialogs are in its page; an island's own in its frame
      const dialog = [document, root().ownerDocument]
        .flatMap((doc) => [
          ...doc.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"]'),
        ])
        .find(visible)
      if (!dialog) return null
      // the primary action: the last filled button (dialogs end with it)
      const primary = [...dialog.querySelectorAll('button')]
        .filter((button) => visible(button) && !disabled(button) && button.textContent!.trim())
        .filter((button) => rgba(style(button).backgroundColor)[3] === 1)
        .at(-1)
      if (!primary) return null
      const behind = backdrop(primary)!
      return {
        background: css(rgba(style(primary).backgroundColor)),
        color: css(rgba(style(primary).color)),
        ratio: ratio(textOn(primary, behind), behind),
      }
    },
    nativeControls() {
      // shell.md, Selects are our own: a file input stays native, document content too
      const native =
        'select, input:is([type="date"], [type="time"], [type="datetime-local"], [type="month"], [type="week"], [type="color"])'
      return [...new Set([document, root().ownerDocument])]
        .flatMap((doc) => [...doc.querySelectorAll(native)])
        .filter((control) => !control.closest(CONTENT) && visible(control))
        .map((control) => `${describe(control)} type=${control.getAttribute('type') ?? ''}`)
    },
  }
}
