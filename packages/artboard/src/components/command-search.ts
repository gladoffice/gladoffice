// SPDX-License-Identifier: Apache-2.0
// Command search for the artboard editors: Design, Slides, Website & App and Video
// (docs/spec/command-search.md). Loaded on use from the top bar's quick-access group, so no
// first open carries it. It reads the commands where they are drawn now and shows one by
// opening what holds it; it never runs a command.
//
// The sources, in this order (a later one leaves out a name an earlier one has):
// 1. the bars as drawn: the top bar, the context toolbar (the page's controls with nothing
//    selected, else the selection's), the side panel's tabs, the slide or page strip, the
//    speaker notes, a video's timeline and the status bar: every shown control with a
//    `data-command` there;
// 2. what a drawn control opens: the top bar's Slide show menu, the toolbar's Position and
//    Line height & letter spacing popovers, and each side panel's commands (HOLDERS), listed
//    while their opener is drawn;
// 3. the Keyboard shortcuts list's rows (dialogs/shortcut-groups.ts): shortcut only;
// 4. the right-click menu of the page, or of the selection (canvas/contextMenu.ts).
// The design editor's former Commands palette is this search now (Ctrl/⌘K opens it): its
// commands are the controls above, its search words the aliases (aliases/artboard/en.ts).
// `reveal` gives back the control itself, the one whose click runs the command.
import { FEATURE_SVG } from '@gladoffice/platform/features'
import {
  commandSelector,
  isShown,
  waitForElement,
  type CommandSearchSource,
  type SearchCommand,
} from '@gladoffice/ui/command-search'
import { CHART_TYPES } from '../chart/data'
import { CHART_TYPE_UI } from '../chart/types-ui'
import { resolveKind } from '../export/html/kind'
import { t } from '../i18n'
import { en } from '../i18n/en'
import { locale } from '../i18n/locale.svelte'
import { canRecordScreen } from '../media/screenRecording'
import { SMARTART_LAYOUTS } from '../smartart/smartart'
import { editor, type PanelId } from '../store/editorStore.svelte'
import { isVideo } from '../video/model'
import { elementItems, pageItems } from './canvas/contextMenu'
import { shortcutGroups } from './dialogs/shortcut-groups'
import type { MenuItem } from './overlays.svelte'
import { TABS } from './panels/tabs'

export interface ArtboardSearchContext {
  /** the top bar (the File row): the editor is found from it */
  bar: () => HTMLElement | undefined
  /** whether the host has libraries (`EditorConfig.openLibrary`): their buttons show only then */
  libraries: boolean
}

/** A command a drawn control opens: its id, its English name, and when it is drawn there. */
interface Held {
  id: string
  label: string
  when?: () => boolean
  /** Run may click it (docs/spec/command-search.md, Run): false for a value it holds */
  value?: true
}

/** the bars searched as drawn, each with its place's name (outermost first) */
const REGIONS: [selector: string, path: () => string[]][] = [
  ['.gladoffice-file-row', () => [t('Top bar')]],
  ['.context-toolbar', () => [t('Toolbar')]],
  ['.panel-rail > .rail, [data-panel-tabs]', () => [t('Side panel')]],
  [
    '.pages-bar',
    () => [
      t(
        resolveKind(editor.doc) === 'deck' ? 'Slides' : isVideo(editor.doc) ? 'Scenes' : 'Pages',
      ),
    ],
  ],
  ['[data-video-timeline]', () => [t('Timeline')]],
  ['.notes-pane', () => [t('Speaker notes')]],
  ['.status-bar', () => [t('Status bar')]],
]
/** drawn in a bar, but the shared code lists them (the File menu, quick access) */
const SHARED = '.gladoffice-file-menu, .gladoffice-quick-access, [role="dialog"]'

const kind = () => resolveKind(editor.doc)
const deck = () => kind() === 'deck'
const web = () => kind() === 'site' || kind() === 'app'

/** the Elements panel's commands (panels/ElementsPanel.svelte), as it draws them */
function elementsItems(libraries: boolean): Held[] {
  const video = isVideo(editor.doc)
  const media: [string, string][] = video
    ? [['video', 'Insert video']]
    : [
        ['video', 'Insert video'],
        ['audio', 'Insert audio'],
      ]
  const form: [string, string][] = [
    ['text', 'Text input'],
    ['email', 'Email'],
    ['number', 'Number input'],
    ['textarea', 'Textarea'],
    ['checkbox', 'Checkbox'],
    ['radio', 'Radio'],
    ['select', 'Select'],
    ['button', 'Button'],
  ]
  return [
    { id: 'panel.elements.Image library', label: 'Image library', when: () => libraries },
    {
      id: 'panel.elements.SVG vector asset library',
      label: 'SVG vector asset library',
      when: () => libraries && FEATURE_SVG,
    },
    { id: 'panel.icons.Add a QR code', label: 'Add a QR code' },
    ...form.map(([control, label]) => ({
      id: `panel.elements.form.${control}`,
      label,
      when: web,
    })),
    { id: 'panel.elements.Number input', label: 'Number input', when: deck },
    {
      id: 'panel.elements.Calculated result',
      label: 'Calculated result',
      when: () => web() || deck(),
    },
    ...media.map(([kind, label]) => ({ id: `panel.elements.media.${kind}`, label })),
    { id: 'panel.elements.Embed', label: 'Embed' },
    { id: 'panel.elements.Add background music', label: 'Add background music', when: () => !video },
    {
      id: 'panel.elements.Sound effects library',
      label: 'Sound effects library',
      when: () => !video && libraries,
    },
    { id: 'panel.elements.Screen recording', label: 'Screen recording', when: canRecordScreen },
    ...SMARTART_LAYOUTS.map((layout) => ({
      id: `panel.elements.smartart.${layout.id}`,
      label: layout.label,
    })),
    { id: 'panel.elements.Equation', label: 'Equation' },
    { id: 'panel.elements.Slide Zoom', label: 'Slide Zoom', when: deck },
    { id: 'panel.elements.Section Zoom', label: 'Section Zoom', when: deck },
    { id: 'panel.elements.Summary Zoom', label: 'Summary Zoom', when: deck },
    ...CHART_TYPES.map((type) => ({
      id: `panel.elements.chart.${type}`,
      label: CHART_TYPE_UI[type].name,
    })),
    { id: 'panel.elements.Insert table', label: 'Insert table' },
    { id: 'panel.elements.More rows and columns…', label: 'More rows and columns…' },
  ]
}

/** each side panel's commands, as the panel draws them (panels/*.svelte) */
function panelItems(id: PanelId, libraries: boolean): Held[] {
  switch (id) {
    case 'templates':
      return [
        {
          id: 'panel.templates.Open template library',
          label: 'Open template library',
          when: () => libraries,
        },
      ]
    case 'design':
      return [
        { id: 'panel.design.Back to the template’s design', label: 'Back to the template’s design' },
        {
          id: 'panel.design.Import DESIGN.md…',
          label: 'Import DESIGN.md…',
          when: () => !!editor.designService?.importDesignMd,
        },
        {
          id: 'panel.design.Make shades from the selection',
          label: 'Make shades from the selection',
        },
        { id: 'panel.design.Change layout', label: 'Change layout' },
      ]
    case 'elements':
      return elementsItems(libraries)
    case 'text': {
      const pages = () => !isVideo(editor.doc)
      return [
        { id: 'panel.text.preset.heading', label: 'Add a heading' },
        { id: 'panel.text.preset.subheading', label: 'Add a subheading' },
        { id: 'panel.text.preset.body', label: 'Add a little body text' },
        { id: 'panel.text.Slide number', label: 'Slide number', when: pages },
        { id: 'panel.text.Header & Footer…', label: 'Header & Footer…', when: pages },
      ]
    }
    case 'uploads':
      return [{ id: 'panel.uploads.Upload', label: 'Upload images, video or audio' }]
    case 'draw':
      return [
        { id: 'panel.draw.Eraser', label: 'Eraser' },
        { id: 'panel.draw.Erase all ink on the slide', label: 'Erase all ink on the slide' },
      ]
    case 'animate': {
      // with nothing selected, the panel offers to animate the page or all of them
      const scenes = isVideo(editor.doc)
      const nothing = () => !editor.selection.length
      return [
        {
          id: 'panel.animate.Auto-animate this page',
          label: scenes ? 'Auto-animate this scene' : 'Auto-animate this page',
          when: nothing,
        },
        {
          id: 'panel.animate.Auto-animate all pages',
          label: scenes ? 'Auto-animate all scenes' : 'Auto-animate all pages',
          when: nothing,
        },
      ]
    }
    case 'comments':
      return [{ id: 'panel.comments.New comment', label: 'New comment' }]
    default:
      return []
  }
}

/** what a drawn control opens: its opener's command id and the commands inside */
function holders(libraries: boolean): { opener: string; items: Held[] }[] {
  const selection = () => editor.selection.length
  return [
    {
      opener: 'toolbar.top.Slide show options',
      items: [
        { id: 'toolbar.top.From beginning', label: 'From beginning' },
        { id: 'toolbar.top.From current slide', label: 'From current slide' },
        { id: 'toolbar.top.Custom slide show…', label: 'Custom slide show…' },
      ],
    },
    {
      opener: 'toolbar.context.Position',
      items: [
        ...[
          'Align left',
          'Align center',
          'Align right',
          'Align top',
          'Align middle',
          'Align bottom',
        ].map((label) => ({ id: `toolbar.context.${label}`, label })),
        {
          id: 'toolbar.context.Distribute H',
          label: 'Distribute horizontally',
          when: () => selection() >= 3,
        },
        {
          id: 'toolbar.context.Distribute V',
          label: 'Distribute vertically',
          when: () => selection() >= 3,
        },
        ...['Bring to front', 'Bring forward', 'Send backward', 'Send to back'].map((label) => ({
          id: `toolbar.context.${label}`,
          label,
        })),
        {
          id: 'toolbar.context.Rotate',
          label: 'Rotate',
          when: () => selection() === 1,
          value: true,
        },
      ],
    },
    {
      opener: 'toolbar.text.Line height & letter spacing',
      items: ['Line height', 'Letter spacing', 'Space before', 'Space after'].map((label) => ({
        id: `toolbar.text.${label}`,
        label,
        value: true as const,
      })),
    },
    ...TABS.map((tab) => ({
      opener: `panel.tab.${tab.id}`,
      items: panelItems(tab.id, libraries),
    })),
  ]
}

/** "Name (Ctrl+K)": the name and, when the brackets hold keys, the shortcut */
/**
 * Commands whose control removes something without asking first: Run leaves them out
 * (docs/spec/command-search.md, Run), the person clicks them where they are.
 */
const DESTRUCTIVE = new Set([
  'toolbar.context.Delete',
  'toolbar.page.Delete page',
  'toolbar.page.Delete scene',
  'panel.draw.Erase all ink on the slide',
  'responsive.frame.Remove auto layout',
])

/**
 * Whether Run may click a drawn control: a button that does its command, not a field, a
 * slider or a picker (a popover's trigger, a menu's button), and not a destructive one.
 */
function runs(element: HTMLElement): boolean {
  const id = element.dataset.command!
  if (DESTRUCTIVE.has(id) || id === 'zoom.level') return false
  if (element.localName !== 'button') return false
  const popup = element.getAttribute('aria-haspopup')
  if (popup && popup !== 'false' && popup !== 'dialog') return false
  const anchor = element.closest('[data-popover-anchor]')
  return !anchor || !anchor.firstElementChild?.contains(element)
}

function splitShortcut(text: string): { name: string; shortcut?: string } {
  const match = /^(.*\S)\s*\(([^()]+)\)$/.exec(text.trim())
  const keys = match?.[2]
  return keys && (/[+⌘⌥⇧⌃]/.test(keys) || /^(?:[A-Z0-9?]|F\d{1,2}|Space|Esc|Del)$/.test(keys))
    ? { name: match[1]!, shortcut: keys }
    : { name: text.trim() }
}

/** a name without its context (`Bold|icon weight`) and with no trailing ellipsis to compare */
const plain = (name: string) => name.split('|')[0]!.replace(/…$/, '').trim().toLowerCase()

/** A control's own text, its key caps left out (the top bar's Commands shows ⌘K). */
function ownText(element: Element): string {
  let text = ''
  for (const node of element.childNodes) {
    if (node.nodeType === 3) text += node.textContent
    else if (node.nodeType === 1 && (node as Element).localName !== 'kbd')
      text += ownText(node as Element)
  }
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * A drawn control's name, as its source string: its accessible label; else its tooltip when
 * short (Hide pages), else its text (Position, whose tooltip explains it); else its field's
 * label (a number field's caption).
 */
function sourceName(element: HTMLElement): string {
  const aria = element.getAttribute('aria-label')?.trim()
  if (aria) return aria
  const title = element.getAttribute('title')?.trim() ?? ''
  const text = ownText(element)
  if (title && (!text || splitShortcut(title).name.length <= 30)) return title
  if (text) return text
  return (element as HTMLInputElement).labels?.[0]?.textContent?.trim() ?? ''
}

/** the interface strings back to their English sources, for the English names */
let english: { lang: string; names: Map<string, string> } | null = null
function englishOf(text: string): string | undefined {
  if (locale.current === 'en') return undefined
  if (english?.lang !== locale.current) {
    const names = new Map<string, string>()
    for (const key of Object.keys(en)) names.set(t(key), key.split('|')[0]!)
    english = { lang: locale.current, names }
  }
  return english.names.get(text)
}

/** The adapter for the artboard editor whose top bar is `context.bar()`. */
export function source(context: ArtboardSearchContext): CommandSearchSource {
  /** the editor's own part of the page: its bars, panels and dialogs */
  const scope = () => context.bar()?.closest('.gladoffice-artboard') ?? null
  const find = (id: string) =>
    [...(scope()?.querySelectorAll<HTMLElement>(commandSelector(id)) ?? [])].find(isShown) ??
    null
  /** the held commands of the last listing: id → its opener */
  let held = new Map<string, string>()

  function commands(): SearchCommand[] {
    const root = scope()
    if (!root) return []
    const out: SearchCommand[] = []
    const ids = new Set<string>()
    const names = new Set<string>()
    const nameEn = (name: string, english: string | undefined) =>
      english && english !== name ? { nameEn: english } : {}
    const add = (command: SearchCommand) => {
      if (ids.has(command.id) || !command.name) return
      ids.add(command.id)
      names.add(plain(command.name))
      out.push(command)
    }
    const taken = (name: string) => names.has(plain(name))

    // the File menu and quick access, which the shared code lists: their names are taken
    for (const element of root.querySelectorAll<HTMLElement>(
      '.gladoffice-quick-access [aria-label], .gladoffice-file-menu-label',
    ))
      names.add(plain(element.getAttribute('aria-label') ?? element.textContent ?? ''))

    // 1. the bars as drawn
    const places = new Map<string, string[]>()
    for (const element of root.querySelectorAll<HTMLElement>('[data-command]')) {
      const region = REGIONS.find(([selector]) => element.closest(selector))
      if (!region || element.closest(SHARED) || !isShown(element)) continue
      if (!element.matches('button, input:not([type="file"]), select, textarea, [role]')) continue
      const raw = sourceName(element)
      const { name, shortcut } = splitShortcut(raw)
      const title = splitShortcut(element.getAttribute('title') ?? '').shortcut
      const path = region[1]()
      const id = element.dataset.command!
      places.set(id, [...path, name])
      add({
        id,
        name,
        ...nameEn(name, englishOf(raw) && splitShortcut(englishOf(raw)!).name),
        path,
        ...((shortcut ?? title) ? { shortcut: shortcut ?? title } : {}),
        ...((element as HTMLButtonElement).disabled ||
        element.getAttribute('aria-disabled') === 'true'
          ? { disabled: true }
          : {}),
        place: 'toolbar',
        direct: runs(element),
      })
    }

    // 2. what a drawn control opens
    held = new Map()
    for (const { opener, items } of holders(context.libraries)) {
      const path = places.get(opener)
      if (!path) continue
      for (const item of items) {
        if (item.when && !item.when()) continue
        held.set(item.id, opener)
        const label = item.label.split('|')[0]!
        const name = t(item.label)
        add({
          id: item.id,
          name,
          ...nameEn(name, label),
          path,
          place: opener.startsWith('panel.tab.') ? 'panel' : 'toolbar',
          direct: !item.value && !DESTRUCTIVE.has(item.id),
        })
      }
    }

    // 3. the Keyboard shortcuts list: shortcut only
    for (const group of shortcutGroups(kind()))
      for (const [keys, label] of group.rows) {
        // the search itself, and the list's own key
        if (label === 'Search commands' || label === 'This list') continue
        const name = t(label)
        if (taken(name)) continue
        add({
          id: `shortcut.${label}`,
          name,
          ...nameEn(name, label),
          path: [],
          shortcut: t(keys),
          place: 'shortcut',
        })
      }

    // 4. the right-click menu: the selection's, or the page's
    const menu: MenuItem[] = editor.selectedElements.length ? elementItems() : pageItems()
    for (const item of menu) {
      if (typeof item !== 'object' || !('label' in item) || taken(item.label)) continue
      const label = englishOf(item.label) ?? item.label
      add({
        id: `context.${label}`,
        name: item.label,
        ...nameEn(item.label, englishOf(item.label)),
        path: [],
        ...(item.shortcut ? { shortcut: item.shortcut } : {}),
        ...(item.disabled ? { disabled: true } : {}),
        place: 'context',
      })
    }
    return out
  }

  async function reveal(id: string): Promise<Element | null> {
    const opener = held.get(id)
    if (!opener) return find(id)
    const shown = find(id)
    if (shown) return shown
    const button = find(opener)
    if (!button) return null
    // a side panel's tab that is pressed has its panel open already: a click would close it
    if (
      button.getAttribute('aria-pressed') !== 'true' &&
      button.getAttribute('aria-expanded') !== 'true'
    )
      button.click()
    return waitForElement(() => find(id), 3000)
  }

  return { editor: 'artboard', commands, reveal }
}
