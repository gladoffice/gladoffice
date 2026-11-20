// SPDX-License-Identifier: Apache-2.0
// Command search in the artboard editors (docs/spec/command-search.md): the commands that are
// not drawn now, as data for the adapter's `more` (command-search.ts). What a drawn control
// opens (the top bar's Slide show menu, the toolbar's Position and Line height & letter
// spacing popovers, each side panel), listed while that control is drawn; the Keyboard
// shortcuts list's rows (shortcut only) and the right-click menu's (context only) that no
// drawn control has. The panels' lists are checked against the panels as drawn, in every
// mode, by command-search.test.ts.
import { isShown, waitForElement, type SearchCommand } from '@gladoffice/ui/command-search'
import { FEATURE_SVG } from '@gladoffice/platform/features'
import { CHART_TYPES } from '../chart/data'
import { CHART_TYPE_UI } from '../chart/types-ui'
import { resolveKind } from '../export/html/kind'
import { t } from '../i18n'
import { en } from '../i18n/en'
import { canRecordScreen } from '../media/screenRecording'
import { SMARTART_LAYOUTS } from '../smartart/smartart'
import { editor, type PanelId } from '../store/editorStore.svelte'
import { isVideo } from '../video/model'
import { elementItems, pageItems } from './canvas/contextMenu'
import { shortcutGroups } from './dialogs/shortcut-groups'
import { TABS } from './panels/tabs'

/** A command a drawn control opens: its id, its English name, and when it is drawn there. */
interface Held {
  id: string
  label: string
  when?: () => boolean
  /** a value chosen in place (a slider, a field): no Run */
  value?: true
}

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
    {
      id: 'panel.elements.Add background music',
      label: 'Add background music',
      when: () => !video,
    },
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
        {
          id: 'panel.design.Back to the template’s design',
          label: 'Back to the template’s design',
        },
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
        { id: 'panel.text.header-footer', label: 'Header & Footer…', when: pages },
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
      return [{ id: 'panel.comments.New comment', label: 'New comment', value: true }]
    default:
      return []
  }
}

/** what a drawn control opens: its opener's command id and the commands inside */
function holders(libraries: boolean): { opener: string; path: () => string[]; items: Held[] }[] {
  const selection = () => editor.selection.length
  return [
    {
      opener: 'toolbar.top.Slide show options',
      path: () => [t('Top bar'), t('Slide show options')],
      items: [
        { id: 'toolbar.top.From beginning', label: 'From beginning' },
        { id: 'toolbar.top.From current slide', label: 'From current slide' },
        { id: 'toolbar.top.Custom slide show…', label: 'Custom slide show…' },
      ],
    },
    {
      opener: 'toolbar.context.Position',
      path: () => [t('Toolbar'), t('Position')],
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
      path: () => [t('Toolbar'), t('Line height & letter spacing')],
      items: ['Line height', 'Letter spacing', 'Space before', 'Space after'].map((label) => ({
        id: `toolbar.text.${label}`,
        label,
        value: true as const,
      })),
    },
    ...TABS.map((tab) => ({
      opener: `panel.tab.${tab.id}`,
      path: () => [t(tab.label)],
      items: panelItems(tab.id, libraries),
    })),
  ]
}

/** commands whose control removes something without asking first: no Run */
export const DESTRUCTIVE = [
  'toolbar.context.Delete',
  'toolbar.page.Delete page',
  'toolbar.page.Delete scene',
  'panel.draw.Erase all ink on the slide',
  'responsive.frame.Remove auto layout',
]

/** a drawn control by command id (compared, not a selector: ids hold any text) */
export const control = (root: Element | null | undefined, id: string) =>
  [...(root?.querySelectorAll<HTMLElement>('[data-command]') ?? [])].find(
    (element) => element.dataset.command === id && isShown(element),
  ) ?? null

/** a name as compared: no context, no trailing ellipsis */
const plain = (name: string) => name.split('|')[0]!.replace(/…$/, '').trim().toLowerCase()

/** the held commands of the last listing: id → its opener */
const held = new Map<string, string>()

/** The commands not drawn now in the editor `root`. */
export function notDrawn(root: Element | null | undefined, libraries: boolean): SearchCommand[] {
  const out: SearchCommand[] = []
  const drawn = [...(root?.querySelectorAll<HTMLElement>('[data-command]') ?? [])].filter(isShown)
  const names = new Set(
    drawn.map((element) =>
      plain(
        element.getAttribute('aria-label') ??
          element.getAttribute('title')?.replace(/\s*\([^()]*\)$/, '') ??
          element.textContent ??
          '',
      ),
    ),
  )
  const english = (name: string, label: string) =>
    label !== name ? { nameEn: label.split('|')[0]! } : {}
  held.clear()
  for (const { opener, items, path } of holders(libraries)) {
    if (!control(root, opener)) continue
    for (const item of items) {
      if (item.when && !item.when()) continue
      held.set(item.id, opener)
      const name = t(item.label)
      out.push({
        id: item.id,
        name,
        ...english(name, item.label),
        path: path(),
        place: opener.startsWith('panel.tab.') ? 'panel' : 'toolbar',
        ...(item.value || DESTRUCTIVE.includes(item.id) ? {} : { direct: true }),
      })
    }
  }
  for (const group of shortcutGroups(kind()))
    for (const [keys, label] of group.rows) {
      const name = t(label)
      // the search itself, the list's own key, and what a control does
      if (label === 'Search commands' || label === 'This list' || names.has(plain(name))) continue
      names.add(plain(name))
      out.push({
        id: `shortcut.${label}`,
        name,
        ...english(name, label),
        path: [],
        shortcut: t(keys),
        place: 'shortcut',
      })
    }
  const english_ = new Map(Object.keys(en).map((key) => [t(key), key]))
  for (const item of editor.selectedElements.length ? elementItems() : pageItems()) {
    if (typeof item !== 'object' || !('label' in item) || names.has(plain(item.label))) continue
    names.add(plain(item.label))
    const label = english_.get(item.label) ?? item.label
    out.push({
      id: `context.${label}`,
      name: item.label,
      ...english(item.label, label),
      path: [],
      ...(item.shortcut ? { shortcut: item.shortcut } : {}),
      ...(item.disabled ? { disabled: true } : {}),
      place: 'context',
    })
  }
  return out
}

/** Opens what holds a command not drawn now, as a click on its opener would, and returns it. */
export async function revealNotDrawn(
  root: Element | null | undefined,
  id: string,
): Promise<HTMLElement | null> {
  const shown = control(root, id)
  const opener = held.get(id)
  if (shown || !opener) return shown
  const button = control(root, opener)
  if (!button) return null
  // a pressed side panel tab has its panel open already: a click would close it
  if (
    button.getAttribute('aria-pressed') !== 'true' &&
    button.getAttribute('aria-expanded') !== 'true'
  )
    button.click()
  return waitForElement(() => control(root, id), 3000)
}
